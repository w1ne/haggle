//! The live part of a call: one task owns the phone socket and the model socket and
//! selects over both. No queue between them, no lock, no disk.

mod call;
mod model_side;
mod phone_side;

pub(crate) use call::{CallEnd, LiveCall, LiveResult, LiveSetup};
