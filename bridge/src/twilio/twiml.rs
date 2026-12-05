use crate::models::CallId;

/// `<Connect><Stream>` to `media_url`, with the call id as a stream parameter.
pub(crate) fn connect_stream(media_url: &str, id: CallId) -> String {
    format!(
        r#"<Response><Connect><Stream url="{}"><Parameter name="id" value="{}"/></Stream></Connect></Response>"#,
        xml_escape(media_url),
        xml_escape(&id.to_string())
    )
}

pub(crate) fn xml_escape(text: &str) -> String {
    let mut escaped = String::with_capacity(text.len());
    for character in text.chars() {
        match character {
            '&' => escaped.push_str("&amp;"),
            '<' => escaped.push_str("&lt;"),
            '>' => escaped.push_str("&gt;"),
            '"' => escaped.push_str("&quot;"),
            '\'' => escaped.push_str("&apos;"),
            other => escaped.push(other),
        }
    }
    escaped
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn escapes_the_five_xml_characters() {
        assert_eq!(
            xml_escape(r#"a&b<c>d"e'f"#),
            "a&amp;b&lt;c&gt;d&quot;e&apos;f"
        );
    }

    #[test]
    fn stream_twiml_escapes_the_url() {
        let id = CallId::parse("7f1c2c43-5c1a-4b39-9d1e-0c6f4a2b8e10").unwrap();
        let twiml = connect_stream("wss://h.example/media?a=1&b=\"2\"", id);
        assert_eq!(
            twiml,
            "<Response><Connect><Stream url=\"wss://h.example/media?a=1&amp;b=&quot;2&quot;\">\
             <Parameter name=\"id\" value=\"7f1c2c43-5c1a-4b39-9d1e-0c6f4a2b8e10\"/>\
             </Stream></Connect></Response>"
        );
    }
}
