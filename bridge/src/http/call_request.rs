//! The `POST /call` body and its validation.

use serde::Deserialize;
use utoipa::ToSchema;
use utoipa::openapi::schema::{Array, ArrayBuilder, ObjectBuilder, Type};

use crate::models::{Brief, Direction};

const MAX_NAME: usize = 200;
const MAX_JOB: usize = 2_000;
const MAX_EMAIL: usize = 254;
const MAX_OFFER: usize = 1_000;
const MAX_ASKS: usize = 20;
const MAX_ASK: usize = 500;

/// What the agent must do on the call. The bridge trims spaces from each text before the
/// checks, and lengths count characters. A blank `email` or `bestOffer` counts as not sent.
/// Fields that are not listed here are ignored.
#[derive(Debug, Deserialize, ToSchema)]
#[serde(rename_all = "camelCase")]
pub(crate) struct CallRequest {
    /// The number to call, in E.164 form: `+` and 8 to 15 digits. It may be empty or left out
    /// only when the bridge has no carrier (no Twilio settings); then no phone call is placed.
    #[serde(default)]
    #[schema(pattern = r"^\+[0-9]{8,15}$", examples("+36201234567"))]
    to: String,
    /// The name of the customer the agent speaks for.
    #[serde(default)]
    #[schema(
        required = true,
        min_length = 1,
        max_length = 200,
        examples("Test Customer")
    )]
    customer: String,
    /// The work to get a price or terms for.
    #[serde(default)]
    #[schema(
        required = true,
        min_length = 1,
        max_length = 2000,
        examples("Replace the front brake pads of a car")
    )]
    job: String,
    /// An address where the business can send a written quote.
    #[schema(max_length = 254, examples("customer@example.com"))]
    email: Option<String>,
    /// The best offer the customer already has, as free text.
    #[schema(max_length = 1000, examples("45000 HUF from another garage"))]
    best_offer: Option<String>,
    #[serde(default)]
    #[schema(schema_with = asks_schema)]
    asks: Vec<String>,
}

fn asks_schema() -> Array {
    let ask = ObjectBuilder::new()
        .schema_type(Type::String)
        .min_length(Some(1))
        .max_length(Some(MAX_ASK));
    ArrayBuilder::new()
        .items(ask)
        .max_items(Some(MAX_ASKS))
        .description(Some(
            "Contract changes to ask for, in order. When the list is not empty, \
             the call is about terms, not a price.",
        ))
        .examples([serde_json::json!(["Payment 30 days after the work"])])
        .build()
}

impl CallRequest {
    /// The brief, or a message that says what is wrong. Without a carrier `to` may be empty.
    pub(crate) fn into_brief(self, carrier_enabled: bool) -> Result<Brief, String> {
        let to = self.to.trim().to_owned();
        let to_may_be_empty = !carrier_enabled && to.is_empty();
        if !to_may_be_empty && !is_e164(&to) {
            return Err("`to` must be an E.164 number: + and 8 to 15 digits.".to_owned());
        }
        let customer = required("customer", &self.customer, MAX_NAME)?;
        let job = required("job", &self.job, MAX_JOB)?;
        let email = optional("email", self.email.as_deref(), MAX_EMAIL)?;
        let best_offer = optional("bestOffer", self.best_offer.as_deref(), MAX_OFFER)?;
        if self.asks.len() > MAX_ASKS {
            return Err(format!("At most {MAX_ASKS} asks."));
        }
        let asks = self
            .asks
            .iter()
            .map(|ask| required("asks[]", ask, MAX_ASK))
            .collect::<Result<Vec<_>, _>>()?;
        Ok(Brief {
            to,
            customer,
            job,
            email,
            best_offer,
            asks,
            direction: Direction::Outbound,
        })
    }
}

pub(crate) fn is_e164(number: &str) -> bool {
    number.strip_prefix('+').is_some_and(|digits| {
        (8..=15).contains(&digits.len()) && digits.bytes().all(|byte| byte.is_ascii_digit())
    })
}

fn required(name: &str, value: &str, max_chars: usize) -> Result<String, String> {
    let value = value.trim();
    if value.is_empty() {
        return Err(format!("`{name}` is required."));
    }
    bounded(name, value, max_chars)
}

fn optional(name: &str, value: Option<&str>, max_chars: usize) -> Result<Option<String>, String> {
    match value.map(str::trim) {
        None | Some("") => Ok(None),
        Some(text) => bounded(name, text, max_chars).map(Some),
    }
}

fn bounded(name: &str, value: &str, max_chars: usize) -> Result<String, String> {
    if value.chars().count() > max_chars {
        return Err(format!("`{name}` is longer than {max_chars} characters."));
    }
    Ok(value.to_owned())
}

#[cfg(test)]
mod tests {
    use utoipa::PartialSchema as _;

    use super::*;

    fn request(to: &str) -> CallRequest {
        CallRequest {
            to: to.to_owned(),
            customer: "Anna".to_owned(),
            job: "Paint a room".to_owned(),
            email: Some(String::new()),
            best_offer: None,
            asks: vec![],
        }
    }

    #[test]
    fn e164() {
        assert!(is_e164("+36301234567"));
        assert!(is_e164("+12345678"));
        assert!(is_e164("+123456789012345"));
        assert!(!is_e164("+1234567"));
        assert!(!is_e164("+1234567890123456"));
        assert!(!is_e164("36301234567"));
        assert!(!is_e164("+3630 123 4567"));
        assert!(!is_e164(""));
    }

    #[test]
    fn empty_to_is_allowed_only_without_a_carrier() {
        assert!(request("").into_brief(false).is_ok());
        assert!(request("").into_brief(true).is_err());
        assert!(request("+36301234567").into_brief(true).is_ok());
        assert!(request("not a number").into_brief(false).is_err());
    }

    #[test]
    fn blank_optional_fields_become_none() {
        let brief = request("").into_brief(false).unwrap();
        assert_eq!(brief.email, None);
    }

    #[test]
    fn lengths_are_bounded() {
        let mut long = request("");
        long.job = "x".repeat(MAX_JOB + 1);
        assert!(long.into_brief(false).is_err());
        let mut many = request("");
        many.asks = vec!["a".to_owned(); MAX_ASKS + 1];
        assert!(many.into_brief(false).is_err());
        let mut missing = request("");
        missing.customer = "  ".to_owned();
        assert!(missing.into_brief(false).is_err());
    }

    #[test]
    fn schema_limits_match_the_validation() {
        let schema = serde_json::to_value(CallRequest::schema()).unwrap();
        let properties = &schema["properties"];
        for (field, max) in [
            ("customer", MAX_NAME),
            ("job", MAX_JOB),
            ("email", MAX_EMAIL),
            ("bestOffer", MAX_OFFER),
        ] {
            assert_eq!(properties[field]["maxLength"], max, "{field}");
        }
        assert_eq!(properties["asks"]["maxItems"], MAX_ASKS);
        assert_eq!(properties["asks"]["items"]["maxLength"], MAX_ASK);
        assert_eq!(schema["required"], serde_json::json!(["customer", "job"]));
    }
}
