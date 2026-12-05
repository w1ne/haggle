//! The cold side: one task owns every call record and the metrics. Others send it
//! events through a bounded channel and ask it for snapshots.

use std::collections::{HashMap, VecDeque};
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Duration;

use tokio::sync::{mpsc, oneshot};
use tracing::warn;

use super::metrics::{Counter, Metrics, Stage, StatsView};
use crate::models::{CallId, CallRecord, CallStatus, CallView, Outcome, Speaker};

const CHANNEL_CAPACITY: usize = 8_192;
/// Finished calls kept for `GET /calls/{id}`. Calls in progress are always kept.
const MAX_FINISHED_CALLS: usize = 1_000;

pub(crate) enum RecorderEvent {
    CallCreated {
        id: CallId,
        record: Box<CallRecord>,
    },
    Status {
        id: CallId,
        status: CallStatus,
    },
    Transcript {
        id: CallId,
        who: Speaker,
        text: String,
    },
    Outcome {
        id: CallId,
        outcome: Outcome,
    },
    Latency {
        stage: Stage,
        duration: Duration,
    },
    Count(Counter),
    CallQuery {
        id: CallId,
        reply: oneshot::Sender<Option<CallView>>,
    },
    StatsQuery {
        reply: oneshot::Sender<StatsView>,
    },
}

/// Cheap to clone; every call task holds one.
#[derive(Clone)]
pub(crate) struct RecorderHandle {
    sender: mpsc::Sender<RecorderEvent>,
    dropped: Arc<AtomicU64>,
}

impl RecorderHandle {
    /// Never waits: when the channel is full the event is dropped and counted.
    /// Use it on the audio path.
    pub(crate) fn report(&self, event: RecorderEvent) {
        if self.sender.try_send(event).is_err() {
            self.dropped.fetch_add(1, Ordering::Relaxed);
        }
    }

    /// Waits for room in the channel. Use it only off the audio path.
    pub(crate) async fn report_reliably(&self, event: RecorderEvent) {
        if self.sender.send(event).await.is_err() {
            warn!("the recorder has stopped; an event is lost");
        }
    }

    pub(crate) async fn call_view(&self, id: CallId) -> Option<CallView> {
        let (reply, answer) = oneshot::channel();
        self.report_reliably(RecorderEvent::CallQuery { id, reply })
            .await;
        answer.await.ok().flatten()
    }

    pub(crate) async fn stats(&self) -> Option<StatsView> {
        let (reply, answer) = oneshot::channel();
        self.report_reliably(RecorderEvent::StatsQuery { reply })
            .await;
        answer.await.ok()
    }
}

/// Starts the recorder task and returns its handle.
pub(crate) fn spawn_recorder(metrics: Metrics) -> RecorderHandle {
    let (sender, receiver) = mpsc::channel(CHANNEL_CAPACITY);
    let dropped = Arc::new(AtomicU64::new(0));
    let recorder = Recorder::new(metrics, Arc::clone(&dropped), MAX_FINISHED_CALLS);
    tokio::spawn(recorder.run(receiver));
    RecorderHandle { sender, dropped }
}

struct Recorder {
    calls: HashMap<CallId, CallRecord>,
    /// Finished calls, oldest first.
    finished: VecDeque<CallId>,
    max_finished: usize,
    metrics: Metrics,
    dropped: Arc<AtomicU64>,
}

impl Recorder {
    fn new(metrics: Metrics, dropped: Arc<AtomicU64>, max_finished: usize) -> Self {
        Self {
            calls: HashMap::new(),
            finished: VecDeque::new(),
            max_finished,
            metrics,
            dropped,
        }
    }

    async fn run(mut self, mut receiver: mpsc::Receiver<RecorderEvent>) {
        while let Some(event) = receiver.recv().await {
            self.apply(event);
        }
    }

    fn apply(&mut self, event: RecorderEvent) {
        match event {
            RecorderEvent::CallCreated { id, record } => {
                self.calls.insert(id, *record);
                self.metrics.count(Counter::Calls);
            }
            RecorderEvent::Status { id, status } => self.set_status(id, status),
            RecorderEvent::Transcript { id, who, text } => {
                if let Some(call) = self.calls.get_mut(&id) {
                    call.append_transcript(who, &text);
                }
            }
            RecorderEvent::Outcome { id, outcome } => {
                if let Some(call) = self.calls.get_mut(&id) {
                    call.outcome = Some(outcome);
                }
            }
            RecorderEvent::Latency { stage, duration } => self.metrics.record(stage, duration),
            RecorderEvent::Count(counter) => self.metrics.count(counter),
            RecorderEvent::CallQuery { id, reply } => {
                let _ = reply.send(self.calls.get(&id).map(CallRecord::view));
            }
            RecorderEvent::StatsQuery { reply } => {
                let dropped = self.dropped.load(Ordering::Relaxed);
                let _ = reply.send(self.metrics.view(dropped));
            }
        }
    }

    fn set_status(&mut self, id: CallId, status: CallStatus) {
        let Some(call) = self.calls.get_mut(&id) else {
            return;
        };
        let was_finished = call.is_finished();
        call.set_status(status);
        if was_finished || !call.is_finished() {
            return;
        }
        self.finished.push_back(id);
        while self.finished.len() > self.max_finished {
            if let Some(oldest) = self.finished.pop_front() {
                self.calls.remove(&oldest);
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn recorder(max_finished: usize) -> Recorder {
        Recorder::new(
            Metrics::new().unwrap(),
            Arc::new(AtomicU64::new(0)),
            max_finished,
        )
    }

    fn create(recorder: &mut Recorder) -> CallId {
        let id = CallId::new_random();
        recorder.apply(RecorderEvent::CallCreated {
            id,
            record: Box::new(CallRecord::new(CallStatus::Dialing)),
        });
        id
    }

    fn finish(recorder: &mut Recorder, id: CallId) {
        recorder.apply(RecorderEvent::Status {
            id,
            status: CallStatus::Ended,
        });
    }

    #[test]
    fn the_oldest_finished_call_is_evicted_and_calls_in_progress_stay() {
        let mut recorder = recorder(2);
        let in_progress: Vec<CallId> = (0..3).map(|_| create(&mut recorder)).collect();
        let first = create(&mut recorder);
        let second = create(&mut recorder);
        let third = create(&mut recorder);
        finish(&mut recorder, first);
        finish(&mut recorder, second);
        // A second final status does not count the call twice.
        finish(&mut recorder, second);
        assert!(recorder.calls.contains_key(&first));

        finish(&mut recorder, third);
        assert!(
            !recorder.calls.contains_key(&first),
            "oldest finished call evicted"
        );
        assert!(recorder.calls.contains_key(&second));
        assert!(recorder.calls.contains_key(&third));
        for id in &in_progress {
            assert!(
                recorder.calls.contains_key(id),
                "a call in progress is never evicted"
            );
        }
        assert_eq!(recorder.calls.len(), 5);
    }
}
