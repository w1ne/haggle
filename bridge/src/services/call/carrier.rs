//! The Twilio call behind a session, when there is one.

use std::time::Duration;

use tokio::sync::oneshot;
use tokio::time::timeout;
use tracing::debug;

/// Longer than the Twilio request timeout, so a pending create always settles first.
const SID_WAIT: Duration = Duration::from_secs(12);

pub(crate) struct CarrierLeg {
    /// Always of the form [`is_call_sid`] accepts: it goes into a Twilio REST path.
    call_sid: Option<String>,
    /// The sid of an outbound call that Twilio is still creating. The sender is
    /// dropped without a value when Twilio refused the call.
    pending: Option<oneshot::Receiver<String>>,
}

#[derive(Debug, PartialEq, Eq)]
pub(crate) enum SidUpdate {
    Known,
    Refused,
}

impl CarrierLeg {
    pub(crate) fn none() -> Self {
        Self {
            call_sid: None,
            pending: None,
        }
    }

    pub(crate) fn known(call_sid: Option<String>) -> Self {
        Self {
            call_sid: call_sid.and_then(accept),
            pending: None,
        }
    }

    pub(crate) fn pending(receiver: oneshot::Receiver<String>) -> Self {
        Self {
            call_sid: None,
            pending: Some(receiver),
        }
    }

    pub(crate) fn is_pending(&self) -> bool {
        self.pending.is_some()
    }

    /// Waits for the pending sid. Never resolves when nothing is pending.
    pub(crate) async fn next_update(&mut self) -> SidUpdate {
        let Some(receiver) = self.pending.as_mut() else {
            return std::future::pending().await;
        };
        let result = receiver.await;
        self.pending = None;
        match result {
            Ok(call_sid) => {
                self.call_sid = accept(call_sid);
                SidUpdate::Known
            }
            Err(_) => SidUpdate::Refused,
        }
    }

    /// The `callSid` from the stream's `start`, used when no sid is known yet.
    pub(crate) fn learn(&mut self, call_sid: Option<String>) {
        if self.call_sid.is_none() {
            self.call_sid = call_sid.and_then(accept);
        }
    }

    /// The sid to hang up, waiting a bounded time for a pending one.
    pub(crate) async fn settled_sid(&mut self) -> Option<String> {
        if self.is_pending() {
            let _ = timeout(SID_WAIT, self.next_update()).await;
        }
        self.call_sid.clone()
    }
}

/// The sid when it has Twilio's form. Every sid enters `CarrierLeg` through here.
fn accept(call_sid: String) -> Option<String> {
    if is_call_sid(&call_sid) {
        Some(call_sid)
    } else {
        debug!("a call sid of an unexpected form is ignored");
        None
    }
}

/// `CA` followed by 32 hex digits.
fn is_call_sid(text: &str) -> bool {
    text.strip_prefix("CA").is_some_and(|digits| {
        digits.len() == 32 && digits.bytes().all(|byte| byte.is_ascii_hexdigit())
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const VALID: &str = "CA0123456789abcdef0123456789ABCDEF";

    #[test]
    fn is_call_sid_accepts_only_twilio_call_sids() {
        assert!(is_call_sid(VALID));
        assert!(
            !is_call_sid("CA0123456789abcdef0123456789ABCDE"),
            "31 digits"
        );
        assert!(
            !is_call_sid("CA0123456789abcdef0123456789ABCDEF0"),
            "33 digits"
        );
        assert!(!is_call_sid("XX0123456789abcdef0123456789ABCDEF"), "prefix");
        assert!(
            !is_call_sid("ca0123456789abcdef0123456789abcdef"),
            "lower-case prefix"
        );
        assert!(
            !is_call_sid("CA0123456789abcdef0123456789ABCDEg"),
            "not hex"
        );
        assert!(!is_call_sid("CA../../Accounts/AC0000000000000000"), "path");
        assert!(
            !is_call_sid("CA0123456789abcdef0123456789ABCD\u{e9}"),
            "non-ASCII"
        );
        assert!(!is_call_sid(""));
    }

    #[tokio::test]
    async fn every_source_ignores_a_sid_of_another_form() {
        assert_eq!(
            CarrierLeg::known(Some("CA123".to_owned()))
                .settled_sid()
                .await,
            None
        );
        assert_eq!(
            CarrierLeg::known(Some(VALID.to_owned()))
                .settled_sid()
                .await,
            Some(VALID.to_owned())
        );

        let mut learned = CarrierLeg::none();
        learned.learn(Some("CA/../x".to_owned()));
        assert_eq!(learned.settled_sid().await, None);
        learned.learn(Some(VALID.to_owned()));
        assert_eq!(learned.settled_sid().await, Some(VALID.to_owned()));

        let (sender, receiver) = oneshot::channel();
        let mut pending = CarrierLeg::pending(receiver);
        sender.send("CAnot-a-sid".to_owned()).unwrap();
        assert_eq!(pending.next_update().await, SidUpdate::Known);
        assert_eq!(pending.settled_sid().await, None);
    }
}
