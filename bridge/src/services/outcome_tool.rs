//! The `report_outcome` function the model calls at the end of a call. Same fields and
//! descriptions as `voice/server.ts`; Live API schema types are upper case.

use serde_json::{Value, json};

pub(crate) const REPORT_OUTCOME: &str = "report_outcome";

pub(crate) fn report_outcome_declaration() -> Value {
    json!({
        "name": REPORT_OUTCOME,
        "description": "Record the result of the call and hang up. Call it once, after saying goodbye.",
        "parameters": {
            "type": "OBJECT",
            "properties": {
                "reached_person": {"type": "BOOLEAN"},
                "quoted_price": {"type": "NUMBER", "description": "All-in price they gave, if any"},
                "currency": {"type": "STRING"},
                "earliest_date": {"type": "STRING"},
                "written_quote_promised": {"type": "BOOLEAN"},
                "terms": {
                    "type": "ARRAY",
                    "description": "For a call about contract changes: where each requested change stands, in the order asked",
                    "items": {
                        "type": "OBJECT",
                        "properties": {
                            "outcome": {"type": "STRING", "enum": ["accepted", "partly", "refused", "unanswered"]},
                            "note": {"type": "STRING", "description": "What they said or proposed, in English"}
                        },
                        "required": ["outcome"]
                    }
                },
                "summary": {"type": "STRING", "description": "Two sentences in English"}
            },
            "required": ["reached_person", "summary"]
        }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn declaration_requires_reached_person_and_summary() {
        let declaration = report_outcome_declaration();
        assert_eq!(declaration["name"], "report_outcome");
        assert_eq!(
            declaration["parameters"]["required"],
            json!(["reached_person", "summary"])
        );
        assert_eq!(
            declaration["parameters"]["properties"]["terms"]["items"]["properties"]["outcome"]["enum"],
            json!(["accepted", "partly", "refused", "unanswered"])
        );
    }
}
