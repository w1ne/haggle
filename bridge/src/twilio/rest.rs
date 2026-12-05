//! Twilio REST API: place a call, hang up, send a WhatsApp message.

use std::time::Duration;

use serde::Deserialize;

use crate::config::{Secret, TwilioSettings};
use crate::error::Error;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(3);
const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);

/// One shared HTTP client with its connection pool.
#[derive(Clone)]
pub(crate) struct TwilioClient {
    http: reqwest::Client,
    /// `{api_base}/2010-04-01/Accounts/{sid}`.
    account_url: String,
    account_sid: String,
    auth_token: Secret,
}

pub(crate) struct OutboundCall<'a> {
    pub(crate) to: &'a str,
    pub(crate) from: &'a str,
    pub(crate) twiml: &'a str,
    pub(crate) ring_timeout_secs: u32,
}

#[derive(Deserialize)]
struct CreatedResource {
    sid: Option<String>,
}

#[derive(Deserialize)]
struct ErrorBody {
    message: Option<String>,
}

impl TwilioClient {
    pub(crate) fn new(settings: &TwilioSettings) -> Result<Self, Error> {
        let http = reqwest::Client::builder()
            .connect_timeout(CONNECT_TIMEOUT)
            .timeout(REQUEST_TIMEOUT)
            .tcp_nodelay(true)
            .build()
            .map_err(|error| Error::Twilio(format!("HTTP client: {error}")))?;
        Ok(Self {
            http,
            account_url: format!(
                "{}/2010-04-01/Accounts/{}",
                settings.api_base, settings.account_sid
            ),
            account_sid: settings.account_sid.clone(),
            auth_token: settings.auth_token.clone(),
        })
    }

    /// Returns the call sid.
    pub(crate) async fn create_call(&self, call: &OutboundCall<'_>) -> Result<String, Error> {
        let ring_timeout = call.ring_timeout_secs.to_string();
        let form = [
            ("To", call.to),
            ("From", call.from),
            ("Twiml", call.twiml),
            ("Timeout", ring_timeout.as_str()),
        ];
        let created: CreatedResource = self.post("Calls.json", &form).await?;
        created
            .sid
            .ok_or_else(|| Error::Twilio("the created call has no sid".to_owned()))
    }

    pub(crate) async fn hang_up(&self, call_sid: &str) -> Result<(), Error> {
        let path = format!("Calls/{call_sid}.json");
        let _: CreatedResource = self.post(&path, &[("Status", "completed")]).await?;
        Ok(())
    }

    pub(crate) async fn send_whatsapp(
        &self,
        from: &str,
        to: &str,
        body: &str,
    ) -> Result<(), Error> {
        let form = [("From", from), ("To", to), ("Body", body)];
        let _: CreatedResource = self.post("Messages.json", &form).await?;
        Ok(())
    }

    async fn post<T: for<'de> Deserialize<'de>>(
        &self,
        path: &str,
        form: &[(&str, &str)],
    ) -> Result<T, Error> {
        let response = self
            .http
            .post(format!("{}/{path}", self.account_url))
            .basic_auth(&self.account_sid, Some(self.auth_token.expose()))
            .form(form)
            .send()
            .await
            .map_err(|error| Error::Twilio(error.without_url().to_string()))?;
        let status = response.status();
        let body = response
            .bytes()
            .await
            .map_err(|error| Error::Twilio(error.without_url().to_string()))?;
        if !status.is_success() {
            let message = serde_json::from_slice::<ErrorBody>(&body)
                .ok()
                .and_then(|error| error.message)
                .unwrap_or_else(|| format!("HTTP {status}"));
            return Err(Error::Twilio(message));
        }
        serde_json::from_slice(&body)
            .map_err(|error| Error::Twilio(format!("unexpected answer: {error}")))
    }
}
