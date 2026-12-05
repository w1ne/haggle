//! The committed `openapi.json` matches the code, and every route of the router is in it.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

use std::fs;
use std::path::Path;

use serde_json::Value;

const REGENERATE: &str = "cd bridge && cargo run --quiet --bin print-openapi > openapi.json";

fn generated() -> String {
    haggle_bridge::openapi_json().unwrap()
}

#[test]
fn committed_file_matches_the_code() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("openapi.json");
    let committed = fs::read_to_string(&path).unwrap_or_default();
    let generated = generated();
    if committed == generated {
        return;
    }
    let first_difference = committed
        .lines()
        .zip(generated.lines())
        .position(|(old, new)| old != new)
        .map_or_else(
            || "one file is a prefix of the other".to_owned(),
            |index| {
                let old = committed.lines().nth(index).unwrap_or_default();
                let new = generated.lines().nth(index).unwrap_or_default();
                format!("line {}: file has {old:?}, code gives {new:?}", index + 1)
            },
        );
    panic!(
        "bridge/openapi.json is out of date ({first_difference}).\n\
         Regenerate it with: {REGENERATE}"
    );
}

/// `(path, method)` of every `.route("path", method(handler))` call in the router.
fn router_routes() -> Vec<(String, String)> {
    let server = Path::new(env!("CARGO_MANIFEST_DIR")).join("src/http/server.rs");
    let source = fs::read_to_string(server).unwrap();
    source
        .split(".route(\"")
        .skip(1)
        .map(|rest| {
            let (path, after) = rest.split_once('"').unwrap();
            let method = after
                .trim_start_matches([',', ' ', '\n'])
                .split('(')
                .next()
                .unwrap();
            (path.to_owned(), method.to_owned())
        })
        .collect()
}

#[test]
fn every_route_of_the_router_is_described() {
    let document: Value = serde_json::from_str(&generated()).unwrap();
    let routes = router_routes();
    let paths: Vec<&str> = routes.iter().map(|(path, _)| path.as_str()).collect();
    for expected in [
        "/healthz",
        "/call",
        "/voice",
        "/calls/{id}",
        "/stats",
        "/media",
    ] {
        assert!(paths.contains(&expected), "router parse lost {expected}");
    }
    for (path, method) in &routes {
        assert!(
            document["paths"][path][method].is_object(),
            "{method} {path} is in the router but not in the OpenAPI document; \
             add #[utoipa::path] to its handler and list it in src/http/openapi.rs"
        );
    }
}

#[test]
fn secret_routes_name_the_voice_secret_scheme() {
    let document: Value = serde_json::from_str(&generated()).unwrap();
    let scheme = &document["components"]["securitySchemes"]["voice_secret"];
    assert_eq!(scheme["in"], "header");
    assert_eq!(scheme["name"], "x-voice-secret");
    for (path, method) in [("/call", "post"), ("/calls/{id}", "get"), ("/stats", "get")] {
        assert_eq!(
            document["paths"][path][method]["security"],
            serde_json::json!([{ "voice_secret": [] }]),
            "{method} {path}"
        );
    }
    assert!(document["paths"]["/healthz"]["get"]["security"].is_null());
}

#[test]
fn every_schema_reference_resolves() {
    fn walk<'a>(value: &'a Value, found: &mut Vec<&'a str>) {
        match value {
            Value::Object(map) => {
                if let Some(Value::String(target)) = map.get("$ref") {
                    found.push(target);
                }
                map.values().for_each(|child| walk(child, found));
            }
            Value::Array(items) => items.iter().for_each(|child| walk(child, found)),
            _ => {}
        }
    }
    let document: Value = serde_json::from_str(&generated()).unwrap();
    let mut references = Vec::new();
    walk(&document, &mut references);
    assert!(references.contains(&"#/components/schemas/CallView"));
    for reference in references {
        let name = reference
            .strip_prefix("#/components/schemas/")
            .unwrap_or_else(|| panic!("unexpected reference {reference}"));
        assert!(
            document["components"]["schemas"][name].is_object(),
            "{reference} does not resolve"
        );
    }
}
