use serde::Serialize;
use serde_json::Value;

/// The arguments of the model's `report_outcome` call, kept as the model sent them.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(transparent)]
pub(crate) struct Outcome(Value);

impl Outcome {
    pub(crate) fn new(arguments: Value) -> Self {
        Self(arguments)
    }

    pub(crate) fn summary(&self) -> &str {
        self.0
            .get("summary")
            .and_then(Value::as_str)
            .unwrap_or_default()
    }
}
