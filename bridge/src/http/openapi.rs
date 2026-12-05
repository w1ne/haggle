//! The OpenAPI description of the HTTP surface, built from the handler annotations and the
//! request and response types. `print-openapi` writes it to `openapi.json`.

use std::borrow::Cow;

use serde_json::Value;
use utoipa::openapi::RefOr;
use utoipa::openapi::schema::{ArrayBuilder, ArrayItems, ObjectBuilder, Schema, SchemaType, Type};
use utoipa::openapi::security::{ApiKey, ApiKeyValue, SecurityScheme};
use utoipa::{Modify, OpenApi, PartialSchema, ToSchema};

use super::auth::VOICE_SECRET_HEADER;
use super::handlers::{incoming_call, media_stream, place_call, reports};
use crate::models::Outcome;
use crate::services::metrics::StageStats;
use crate::services::outcome_tool::report_outcome_declaration;

/// The name the `security(...)` lists of the handlers use.
const VOICE_SECRET_SCHEME: &str = "voice_secret";

#[derive(OpenApi)]
#[openapi(
    info(
        title = "Pariti phone bridge",
        description = "Places and answers phone calls in which a voice model talks for a \
            customer. Clients start calls and read the transcript, the outcome and latency \
            statistics; Twilio carries the call audio.",
        version = env!("CARGO_PKG_VERSION"),
    ),
    paths(
        reports::health,
        place_call::place_call,
        incoming_call::incoming_call,
        reports::call_status,
        reports::stats,
        media_stream::media_stream,
    ),
    components(schemas(StageStats)),
    tags(
        (name = "calls", description = "Start calls and read their results."),
        (name = "twilio", description = "Called by Twilio, not by clients."),
        (name = "monitoring", description = "Health and latency."),
    ),
    modifiers(&NotDerived),
)]
struct ApiDoc;

/// The parts of the document that no Rust type gives.
struct NotDerived;

impl Modify for NotDerived {
    fn modify(&self, openapi: &mut utoipa::openapi::OpenApi) {
        // The derive fills the licence from `CARGO_PKG_LICENSE`, which is empty here.
        openapi.info.license = None;
        let scheme = ApiKeyValue::with_description(
            VOICE_SECRET_HEADER,
            "The shared secret from the `VOICE_SECRET` setting.",
        );
        openapi
            .components
            .get_or_insert_with(Default::default)
            .add_security_scheme(
                VOICE_SECRET_SCHEME,
                SecurityScheme::ApiKey(ApiKey::Header(scheme)),
            );
    }
}

/// The OpenAPI document as pretty JSON with a final newline.
///
/// # Errors
/// `serde_json::Error` when the document does not serialize.
pub fn openapi_json() -> Result<String, serde_json::Error> {
    // serde_json's `Map` sorts keys (its `preserve_order` feature is off), so the key order
    // is stable.
    let document = serde_json::to_value(ApiDoc::openapi())?;
    let mut text = serde_json::to_string_pretty(&document)?;
    text.push('\n');
    Ok(text)
}

impl PartialSchema for Outcome {
    fn schema() -> RefOr<Schema> {
        let declaration = report_outcome_declaration();
        let parameters = &declaration["parameters"];
        let required = parameters["required"].as_array().map_or_default(|names| {
            names
                .iter()
                .filter_map(Value::as_str)
                .map(|name| format!("`{name}`"))
                .collect::<Vec<_>>()
                .join(", ")
        });
        let description = format!(
            "What the model reported with its `report_outcome` tool, kept as the model sent it; \
             null until the model reports. The properties come from the tool declaration. The \
             tool asks for {required}, but the bridge checks nothing: the model may leave out \
             fields or add others."
        );
        let mut schema = live_schema(parameters);
        if let RefOr::T(Schema::Object(object)) = &mut schema {
            object.description = Some(description);
        }
        schema
    }
}

impl ToSchema for Outcome {
    fn name() -> Cow<'static, str> {
        Cow::Borrowed("Outcome")
    }
}

/// An OpenAPI schema for a Live API function schema (upper-case `type` names), without its
/// `required` lists: nothing enforces them on what the model sends.
fn live_schema(live: &Value) -> RefOr<Schema> {
    let description = live["description"].as_str().map(str::to_owned);
    match live["type"].as_str().unwrap_or_default() {
        "ARRAY" => ArrayBuilder::new()
            .items(ArrayItems::RefOrSchema(Box::new(live_schema(
                &live["items"],
            ))))
            .description(description)
            .into(),
        "OBJECT" => {
            let properties = live["properties"].as_object().into_iter().flatten();
            properties
                .fold(
                    ObjectBuilder::new()
                        .schema_type(Type::Object)
                        .description(description),
                    |object, (name, property)| object.property(name, live_schema(property)),
                )
                .into()
        }
        scalar => {
            let schema_type = match scalar {
                "STRING" => Type::String,
                "NUMBER" => Type::Number,
                "INTEGER" => Type::Integer,
                "BOOLEAN" => Type::Boolean,
                _ => {
                    return ObjectBuilder::new()
                        .schema_type(SchemaType::AnyValue)
                        .description(description)
                        .into();
                }
            };
            ObjectBuilder::new()
                .schema_type(schema_type)
                .enum_values(live["enum"].as_array().cloned())
                .description(description)
                .into()
        }
    }
}
