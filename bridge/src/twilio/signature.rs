//! Twilio webhook signature: base64 of HMAC-SHA1 over the URL followed by every form
//! field name and value, sorted by name.

use std::collections::BTreeMap;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use hmac::{Hmac, Mac as _};
use sha1::Sha1;
use subtle::ConstantTimeEq as _;

/// The signature Twilio sends in `X-Twilio-Signature` for this request.
#[must_use]
pub fn signature(auth_token: &str, url: &str, params: &BTreeMap<String, String>) -> String {
    // HMAC accepts a key of any length, so this never fails.
    let Ok(mut mac) = Hmac::<Sha1>::new_from_slice(auth_token.as_bytes()) else {
        return String::new();
    };
    mac.update(url.as_bytes());
    for (name, value) in params {
        mac.update(name.as_bytes());
        mac.update(value.as_bytes());
    }
    STANDARD.encode(mac.finalize().into_bytes())
}

/// Constant-time check of `received` against the expected signature.
pub(crate) fn is_valid(
    auth_token: &str,
    url: &str,
    params: &BTreeMap<String, String>,
    received: &str,
) -> bool {
    let expected = signature(auth_token, url, params);
    !received.is_empty() && bool::from(expected.as_bytes().ct_eq(received.as_bytes()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn params(pairs: &[(&str, &str)]) -> BTreeMap<String, String> {
        pairs
            .iter()
            .map(|(name, value)| ((*name).to_owned(), (*value).to_owned()))
            .collect()
    }

    // Expected values computed with `signed()` from voice/whatsapp.ts (Node crypto).
    #[test]
    fn matches_the_known_vector() {
        let fields = params(&[
            ("To", "+18005551212"),
            ("CallSid", "CA1234567890ABCDE"),
            ("Caller", "+12349013030"),
            ("Digits", "1234"),
            ("From", "+12349013030"),
        ]);
        let url = "https://example.com/myapp.php?foo=1&bar=2";
        assert_eq!(
            signature("12345", url, &fields),
            "vNe7KK2kJwCsxc9K3OLkkKB3qqI="
        );
        assert!(is_valid(
            "12345",
            url,
            &fields,
            "vNe7KK2kJwCsxc9K3OLkkKB3qqI="
        ));
    }

    #[test]
    fn empty_form_uses_the_url_only() {
        let url = "https://bridge.example/voice";
        assert_eq!(
            signature("12345", url, &BTreeMap::new()),
            "BTySufaJ4FIZA7qCwYV7MK9POF0="
        );
    }

    #[test]
    fn rejects_a_wrong_or_missing_signature() {
        let fields = params(&[("From", "+361")]);
        let url = "https://bridge.example/voice";
        let good = signature("token", url, &fields);
        assert!(!is_valid("other", url, &fields, &good));
        assert!(!is_valid("token", url, &fields, ""));
        assert!(!is_valid(
            "token",
            "https://bridge.example/other",
            &fields,
            &good
        ));
    }
}
