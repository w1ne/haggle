//! Latency histograms and counters. Only the recorder task writes them.

use std::collections::BTreeMap;
use std::time::Duration;

use hdrhistogram::Histogram;
use serde::Serialize;
use utoipa::ToSchema;
use utoipa::openapi::schema::{Object, ObjectBuilder, Ref};

use crate::error::Error;

/// Largest recorded value: one hour, in microseconds.
const HIGHEST_MICROS: u64 = 3_600_000_000;
const SIGNIFICANT_DIGITS: u8 = 3;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Stage {
    /// `POST /call` or `POST /voice` to `setupComplete`.
    Prewarm,
    /// Phone `start` to the first agent audio sent to the phone.
    Greeting,
    /// The callee's last speech sample to the first agent audio sent to the phone.
    AnswerGap,
    /// Bridge time for one phone frame, receipt to hand-off to the Gemini socket.
    PhoneToModel,
    /// Bridge time for one model audio part, receipt to hand-off to the phone socket.
    ModelToPhone,
}

const STAGES: [Stage; 5] = [
    Stage::Prewarm,
    Stage::Greeting,
    Stage::AnswerGap,
    Stage::PhoneToModel,
    Stage::ModelToPhone,
];

impl Stage {
    fn name(self) -> &'static str {
        match self {
            Self::Prewarm => "prewarm",
            Self::Greeting => "greeting",
            Self::AnswerGap => "answer_gap",
            Self::PhoneToModel => "phone_to_model_processing",
            Self::ModelToPhone => "model_to_phone_processing",
        }
    }

    fn index(self) -> usize {
        match self {
            Self::Prewarm => 0,
            Self::Greeting => 1,
            Self::AnswerGap => 2,
            Self::PhoneToModel => 3,
            Self::ModelToPhone => 4,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Counter {
    Calls,
    Turns,
    FalseStarts,
}

pub(crate) struct Metrics {
    histograms: Vec<Histogram<u64>>,
    calls: u64,
    turns: u64,
    false_starts: u64,
}

/// The `GET /stats` answer: latency per stage since the process started, and counters.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub(crate) struct StatsView {
    #[schema(schema_with = stages_schema)]
    pub(crate) stages: BTreeMap<&'static str, StageStats>,
    pub(crate) counters: Counters,
}

fn stages_schema() -> Object {
    let described = ObjectBuilder::new().description(Some(
        "One entry per stage. `prewarm`: `POST /call` or `POST /voice` to the model's \
         `setupComplete`. `greeting`: the phone's `start` to the first agent audio sent to the \
         phone. `answer_gap`: the callee's last speech sample to the first agent audio sent to \
         the phone. The two `*_processing` stages: the bridge's own time for one audio frame in \
         each direction.",
    ));
    STAGES
        .iter()
        .fold(described, |object, stage| {
            object
                .property(stage.name(), Ref::from_schema_name(StageStats::name()))
                .required(stage.name())
        })
        .build()
}

/// Latency of one stage in milliseconds, from a histogram with 3 significant digits.
/// Every value is 0 while `count` is 0.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub(crate) struct StageStats {
    pub(crate) count: u64,
    pub(crate) p10_ms: f64,
    pub(crate) p50_ms: f64,
    pub(crate) p90_ms: f64,
    pub(crate) p95_ms: f64,
    pub(crate) p99_ms: f64,
    pub(crate) max_ms: f64,
}

/// Totals since the process started.
#[derive(Debug, Clone, Serialize, ToSchema)]
pub(crate) struct Counters {
    /// Calls created, outbound and inbound.
    pub(crate) calls: u64,
    /// Model turns that completed.
    pub(crate) turns: u64,
    /// Answers cancelled because the callee spoke again before the commit (`early` mode).
    pub(crate) false_starts: u64,
    /// Recorder events lost because the recorder's channel was full.
    pub(crate) dropped_events: u64,
}

impl Metrics {
    pub(crate) fn new() -> Result<Self, Error> {
        let histograms = STAGES
            .iter()
            .map(|_| Histogram::new_with_bounds(1, HIGHEST_MICROS, SIGNIFICANT_DIGITS))
            .collect::<Result<Vec<_>, _>>()
            .map_err(|error| Error::Metrics(error.to_string()))?;
        Ok(Self {
            histograms,
            calls: 0,
            turns: 0,
            false_starts: 0,
        })
    }

    pub(crate) fn record(&mut self, stage: Stage, duration: Duration) {
        let micros = u64::try_from(duration.as_micros()).unwrap_or(u64::MAX);
        if let Some(histogram) = self.histograms.get_mut(stage.index()) {
            histogram.saturating_record(micros.max(1));
        }
    }

    pub(crate) fn count(&mut self, counter: Counter) {
        let value = match counter {
            Counter::Calls => &mut self.calls,
            Counter::Turns => &mut self.turns,
            Counter::FalseStarts => &mut self.false_starts,
        };
        *value += 1;
    }

    pub(crate) fn view(&self, dropped_events: u64) -> StatsView {
        let stages = STAGES
            .iter()
            .zip(&self.histograms)
            .map(|(stage, histogram)| (stage.name(), stage_stats(histogram)))
            .collect();
        StatsView {
            stages,
            counters: Counters {
                calls: self.calls,
                turns: self.turns,
                false_starts: self.false_starts,
                dropped_events,
            },
        }
    }
}

fn stage_stats(histogram: &Histogram<u64>) -> StageStats {
    StageStats {
        count: histogram.len(),
        p10_ms: micros_to_ms(histogram.value_at_quantile(0.10)),
        p50_ms: micros_to_ms(histogram.value_at_quantile(0.50)),
        p90_ms: micros_to_ms(histogram.value_at_quantile(0.90)),
        p95_ms: micros_to_ms(histogram.value_at_quantile(0.95)),
        p99_ms: micros_to_ms(histogram.value_at_quantile(0.99)),
        max_ms: micros_to_ms(histogram.max()),
    }
}

#[allow(clippy::cast_precision_loss)] // microsecond values far below 2^52
fn micros_to_ms(micros: u64) -> f64 {
    micros as f64 / 1_000.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn view_reports_percentiles_in_milliseconds() {
        let mut metrics = Metrics::new().unwrap();
        for millis in 1..=100 {
            metrics.record(Stage::AnswerGap, Duration::from_millis(millis));
        }
        metrics.count(Counter::FalseStarts);
        let view = metrics.view(3);
        let gap = &view.stages["answer_gap"];
        assert_eq!(gap.count, 100);
        assert!((gap.p10_ms - 10.0).abs() < 0.1, "p10 {}", gap.p10_ms);
        assert!((gap.p50_ms - 50.0).abs() < 0.1, "p50 {}", gap.p50_ms);
        assert!((gap.p90_ms - 90.0).abs() < 0.1, "p90 {}", gap.p90_ms);
        assert!((gap.max_ms - 100.0).abs() < 0.1, "max {}", gap.max_ms);
        assert_eq!(view.stages["prewarm"].count, 0);
        assert_eq!(view.counters.false_starts, 1);
        assert_eq!(view.counters.dropped_events, 3);
    }
}
