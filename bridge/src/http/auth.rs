use axum::http::HeaderMap;
use subtle::ConstantTimeEq as _;

use crate::config::Secret;

pub(crate) const VOICE_SECRET_HEADER: &str = "x-voice-secret";

/// Constant-time check of the `x-voice-secret` header.
pub(crate) fn has_voice_secret(headers: &HeaderMap, secret: &Secret) -> bool {
    let Some(sent) = headers.get(VOICE_SECRET_HEADER) else {
        return false;
    };
    let expected = secret.expose().as_bytes();
    !expected.is_empty() && bool::from(sent.as_bytes().ct_eq(expected))
}

#[cfg(test)]
mod tests {
    use axum::http::HeaderValue;

    use super::*;

    #[test]
    fn only_the_exact_secret_passes() {
        let secret = Secret::new("s3cret".to_owned());
        let mut headers = HeaderMap::new();
        assert!(!has_voice_secret(&headers, &secret));
        headers.insert(VOICE_SECRET_HEADER, HeaderValue::from_static("s3cre"));
        assert!(!has_voice_secret(&headers, &secret));
        headers.insert(VOICE_SECRET_HEADER, HeaderValue::from_static("s3cret"));
        assert!(has_voice_secret(&headers, &secret));
    }
}
