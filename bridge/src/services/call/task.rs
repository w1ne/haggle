//! One task per call, from prewarm to hang-up.

use std::sync::Arc;

use tokio::sync::oneshot;
use tokio::time::Instant;
use tracing::{info, warn};

use super::carrier::CarrierLeg;
use super::ending::{hang_up, send_follow_up};
use super::live::{CallEnd, LiveCall, LiveResult, LiveSetup};
use super::phone_link::{PhoneAttach, PhoneLink};
use crate::config::TurnMode;
use crate::gemini::{
    ActivityDetection, GeminiSession, ServerMessage, SetupSettings, setup_message,
};
use crate::models::{Brief, CallId, CallRecord, CallStatus};
use crate::services::context::AppContext;
use crate::services::metrics::Stage;
use crate::services::prewarm::{Waited, open_session, wait_for_phone};
use crate::services::prompt::instructions;
use crate::services::recorder::RecorderEvent;

pub(crate) struct NewCall {
    pub(crate) id: CallId,
    pub(crate) brief: Brief,
    pub(crate) status: CallStatus,
    /// When the request that created the call arrived.
    pub(crate) requested_at: Instant,
    pub(crate) carrier: CarrierLeg,
}

/// Records the call, makes it claimable on `/media` and starts its task.
pub(crate) async fn start_call(context: &Arc<AppContext>, call: NewCall) {
    let phone = context.registry.register(call.id);
    let record = CallRecord::new(call.status);
    context
        .recorder
        .report_reliably(RecorderEvent::CallCreated {
            id: call.id,
            record: Box::new(record),
        })
        .await;
    tokio::spawn(run_call(Arc::clone(context), call, phone));
}

async fn run_call(context: Arc<AppContext>, call: NewCall, phone: oneshot::Receiver<PhoneAttach>) {
    let NewCall {
        id,
        brief,
        requested_at,
        mut carrier,
        ..
    } = call;
    let setup = setup_for(&context, &brief);
    let hold_greeting = context.config.hold_greeting;
    let mut session = match open_session(&context.gemini, &setup, hold_greeting).await {
        Ok(session) => session,
        Err(error) => {
            warn!(call = %id, "prewarm failed: {error}");
            context.registry.forget(id);
            set_status(&context, id, CallStatus::Failed).await;
            hang_up(&context, id, &mut carrier).await;
            return;
        }
    };
    context.recorder.report(RecorderEvent::Latency {
        stage: Stage::Prewarm,
        duration: requested_at.elapsed(),
    });
    info!(call = %id, "model session ready after {} ms", requested_at.elapsed().as_millis());

    let deadline = requested_at + context.config.prewarm_ttl;
    let (attach, held) =
        match await_attach(&context, id, &mut session, phone, &mut carrier, deadline).await {
            Ok(attached) => attached,
            Err(status) => {
                session.close().await;
                set_status(&context, id, status).await;
                hang_up(&context, id, &mut carrier).await;
                return;
            }
        };
    carrier.learn(attach.call_sid.clone());
    let result = talk(&context, id, attach, session, held).await;
    finish(&context, id, &brief, &mut carrier, result).await;
}

/// The attached phone and the held model messages, or the status to end with.
async fn await_attach(
    context: &AppContext,
    id: CallId,
    session: &mut GeminiSession,
    mut phone: oneshot::Receiver<PhoneAttach>,
    carrier: &mut CarrierLeg,
    deadline: Instant,
) -> Result<(PhoneAttach, Vec<ServerMessage>), CallStatus> {
    let mut held = Vec::new();
    let waited = wait_for_phone(session, &mut phone, carrier, &mut held, deadline).await;
    context.registry.forget(id);
    match waited {
        Waited::Attached(attach) => Ok((*attach, held)),
        Waited::Expired => {
            // A stream may have claimed the id just before `forget`.
            phone.close();
            if let Ok(attach) = phone.try_recv() {
                return Ok((attach, held));
            }
            info!(call = %id, "no phone within the prewarm TTL");
            Err(CallStatus::NoAnswer)
        }
        Waited::CarrierRefused => {
            info!(call = %id, "Twilio did not create the call; closing the session");
            Err(CallStatus::Failed)
        }
        Waited::ModelEnded(reason) => {
            warn!(call = %id, "model session ended before the phone attached: {reason}");
            Err(CallStatus::Failed)
        }
    }
}

async fn talk(
    context: &AppContext,
    id: CallId,
    attach: PhoneAttach,
    session: GeminiSession,
    held: Vec<ServerMessage>,
) -> LiveResult {
    set_status(context, id, CallStatus::Talking).await;
    info!(call = %id, "phone attached");
    let setup = LiveSetup {
        id,
        turn: context.config.turn,
        max_call: context.config.max_call,
        send_kickoff: !context.config.hold_greeting,
        phone_started_at: attach.started_at,
        recorder: context.recorder.clone(),
    };
    let phone = PhoneLink::new(attach.socket, &attach.stream_sid);
    LiveCall::new(setup, phone, session).run(held).await
}

async fn finish(
    context: &AppContext,
    id: CallId,
    brief: &Brief,
    carrier: &mut CarrierLeg,
    result: LiveResult,
) {
    let LiveResult {
        end,
        outcome,
        phone,
        model,
    } = result;
    info!(call = %id, "call ended: {end:?}");
    // A phone that stopped reading must not delay the model close or the status.
    tokio::spawn(phone.close());
    model.close().await;
    if end != CallEnd::PhoneHungUp {
        hang_up(context, id, carrier).await;
    }
    let status = match (&end, &outcome) {
        (CallEnd::ModelEnded(_), None) => CallStatus::Failed,
        _ => CallStatus::Ended,
    };
    set_status(context, id, status).await;
    if let Some(outcome) = &outcome
        && brief.is_inbound()
    {
        send_follow_up(context, id, brief, outcome).await;
    }
}

fn setup_for(context: &AppContext, brief: &Brief) -> String {
    let config = &context.config;
    let system_instruction = instructions(brief, &config.call_language);
    let activity_detection = match config.turn.mode {
        TurnMode::Server => ActivityDetection::Automatic {
            silence_ms: config.turn.silence_ms,
        },
        TurnMode::Early => ActivityDetection::Manual,
    };
    setup_message(&SetupSettings {
        model: &config.gemini.model,
        system_instruction: &system_instruction,
        language_code: (!brief.is_inbound()).then_some(config.call_language_code.as_str()),
        voice: config.gemini.voice.as_deref(),
        activity_detection,
        tool: &context.report_outcome,
    })
}

async fn set_status(context: &AppContext, id: CallId, status: CallStatus) {
    context
        .recorder
        .report_reliably(RecorderEvent::Status { id, status })
        .await;
}
