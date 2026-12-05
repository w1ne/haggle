//! What happens after a call: hang up and, after an inbound call, the WhatsApp follow-up.

use tracing::{info, warn};

use super::carrier::CarrierLeg;
use crate::models::{Brief, CallId, Outcome};
use crate::services::context::AppContext;

/// Ends the Twilio call, if there is one.
pub(crate) async fn hang_up(context: &AppContext, id: CallId, carrier: &mut CarrierLeg) {
    let Some(twilio) = &context.twilio else {
        return;
    };
    let Some(call_sid) = carrier.settled_sid().await else {
        return;
    };
    match twilio.hang_up(&call_sid).await {
        Ok(()) => info!(call = %id, "hung up"),
        Err(error) => warn!(call = %id, "hang-up failed: {error}"),
    }
}

/// The same message `voice/server.ts` sends after an inbound call.
pub(crate) async fn send_follow_up(
    context: &AppContext,
    id: CallId,
    brief: &Brief,
    outcome: &Outcome,
) {
    let Some(twilio) = &context.twilio else {
        return;
    };
    let Some(settings) = &context.config.twilio else {
        return;
    };
    let to = format!("whatsapp:{}", brief.to);
    let body = format!(
        "Pariti here. From our call: {}\n\nSend me a photo or PDF of the document and I'll start.",
        outcome.summary()
    );
    if let Err(error) = twilio
        .send_whatsapp(&settings.whatsapp_from, &to, &body)
        .await
    {
        warn!(call = %id, "follow-up failed: {error}");
    }
}
