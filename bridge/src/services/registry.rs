//! Calls that wait for their phone stream. Each id can be claimed once.

use std::collections::HashMap;
use std::sync::{Mutex, PoisonError};

use tokio::sync::oneshot;

use super::call::PhoneAttach;
use crate::models::CallId;

/// Touched only when a call is created, when a stream attaches and when a call
/// ends: never on the audio path.
#[derive(Default)]
pub(crate) struct PhoneRegistry {
    waiting: Mutex<HashMap<CallId, oneshot::Sender<PhoneAttach>>>,
}

impl PhoneRegistry {
    pub(crate) fn register(&self, id: CallId) -> oneshot::Receiver<PhoneAttach> {
        let (sender, receiver) = oneshot::channel();
        self.lock().insert(id, sender);
        receiver
    }

    /// The sender for `id`, removed so that no second stream can claim it.
    pub(crate) fn claim(&self, id: CallId) -> Option<oneshot::Sender<PhoneAttach>> {
        self.lock().remove(&id)
    }

    pub(crate) fn forget(&self, id: CallId) {
        self.lock().remove(&id);
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, HashMap<CallId, oneshot::Sender<PhoneAttach>>> {
        self.waiting.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
