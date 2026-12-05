//! The model session opens while the phone rings, and waits for the phone stream.

use std::time::Duration;

use tokio::sync::oneshot;
use tokio::time::{Instant, MissedTickBehavior, interval_at, sleep_until};
use tracing::warn;

use super::call::{CarrierLeg, PhoneAttach, SidUpdate};
use crate::error::Error;
use crate::gemini::{GeminiConnector, GeminiSession, ServerMessage, kickoff};

pub(crate) const PING_INTERVAL: Duration = Duration::from_secs(15);
/// More than a greeting needs; protects memory if the model keeps talking to nobody.
const MAX_HELD_MESSAGES: usize = 4_096;

pub(crate) enum Waited {
    Attached(Box<PhoneAttach>),
    /// No phone before the deadline.
    Expired,
    /// Twilio did not create the call.
    CarrierRefused,
    /// The model ended the session.
    ModelEnded(String),
}

/// Connects and sets up the session. With `hold_greeting` it also sends the kickoff,
/// so the greeting is generated while the phone rings.
pub(crate) async fn open_session(
    connector: &GeminiConnector,
    setup: &str,
    hold_greeting: bool,
) -> Result<GeminiSession, Error> {
    let mut session = connector.open(setup).await?;
    if hold_greeting {
        session.send(kickoff()).await?;
    }
    Ok(session)
}

/// Keeps the session alive and stores every server message until the phone attaches.
///
/// Not verified against the live service: whether an idle prewarmed session times
/// out. A close or `goAway` during the wait is reported as `ModelEnded`.
pub(crate) async fn wait_for_phone(
    session: &mut GeminiSession,
    phone: &mut oneshot::Receiver<PhoneAttach>,
    carrier: &mut CarrierLeg,
    held: &mut Vec<ServerMessage>,
    deadline: Instant,
) -> Waited {
    let mut ping = interval_at(Instant::now() + PING_INTERVAL, PING_INTERVAL);
    ping.set_missed_tick_behavior(MissedTickBehavior::Delay);
    loop {
        tokio::select! {
            attach = &mut *phone => {
                return attach.map_or(Waited::Expired, |attach| Waited::Attached(Box::new(attach)));
            }
            message = session.next_message() => {
                let Some(message) = message else {
                    return Waited::ModelEnded(session.close_reason().to_owned());
                };
                if message.go_away.is_some() {
                    return Waited::ModelEnded("goAway before the phone attached".to_owned());
                }
                hold_message(held, message);
            }
            update = carrier.next_update(), if carrier.is_pending() => {
                if update == SidUpdate::Refused {
                    return Waited::CarrierRefused;
                }
            }
            _ = ping.tick() => {
                if let Err(error) = session.ping().await {
                    return Waited::ModelEnded(error.to_string());
                }
            }
            () = sleep_until(deadline) => return Waited::Expired,
        }
    }
}

fn hold_message(held: &mut Vec<ServerMessage>, message: ServerMessage) {
    if held.len() < MAX_HELD_MESSAGES {
        held.push(message);
    } else {
        warn!("model message dropped: {MAX_HELD_MESSAGES} messages already held before attach");
    }
}
