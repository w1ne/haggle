//! Time limits on socket writes and closes, so a peer that stops reading cannot stall
//! a call task.

use std::time::Duration;

/// The longest wait for one WebSocket message to be written.
pub(crate) const WRITE_TIMEOUT: Duration = Duration::from_secs(5);

/// The longest wait for a WebSocket close.
pub(crate) const CLOSE_TIMEOUT: Duration = Duration::from_secs(2);
