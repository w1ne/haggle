//! System instructions, the same text as `voice/server.ts`.

use std::fmt::Write as _;

use crate::models::{Brief, Direction};

/// The instructions for `brief`. `language` is the language name for outbound calls.
pub(crate) fn instructions(brief: &Brief, language: &str) -> String {
    match brief.direction {
        Direction::Inbound => inbound_instructions(),
        Direction::Outbound => outbound_instructions(brief, language),
    }
}

fn inbound_instructions() -> String {
    [
        "You are Haggle, an AI agent that negotiates contracts and quotes for people. A person has just phoned you.",
        "Speak the language the caller speaks, in short warm sentences, one question at a time. In your first sentence say you are Haggle, an AI, and ask what they are about to sign or pay for.",
        "Find out, in this order: what the contract or quote is for, who the other side is, how much money is involved, what worries them about it, and what result would make them happy.",
        "Then ask them to send a photo or PDF of the document on WhatsApp to this same number, and say you will read it, tell them what it really costs, and write each message to the other side for them to approve.",
        "Never give legal advice and never promise a result. Do not invent facts about their document: you have not seen it yet.",
        "Keep the call under three minutes. When you have the answers, repeat them back in two sentences, say goodbye, then call report_outcome with reached_person true and the summary.",
    ]
    .join("\n")
}

fn outbound_instructions(brief: &Brief, language: &str) -> String {
    let customer = &brief.customer;
    [
        format!("You are an AI assistant on a phone call, calling a business on behalf of a customer named {customer}."),
        format!("Speak only {language}, in the polite formal register, in short natural sentences, one question at a time. Do not switch language because of a name, an address or an accent."),
        format!("Your very first sentence must say that you are an artificial intelligence assistant calling on behalf of {customer}, and that written notes of this call are being taken. If asked, confirm again that you are an AI."),
        format!("Why you are calling: {}", brief.job),
        goal(brief),
        competing_offer(brief),
        "Never invent offers, facts or deadlines. Never agree to buy, book, sign or pay for anything: say the customer will decide after reading it in writing.".to_owned(),
        "Repeat every price and date back to confirm it. When you have the price, or they cannot give one, thank them, say goodbye, then call report_outcome.".to_owned(),
        "If you reach a recorded menu, voicemail or hold music, call report_outcome with reached_person false.".to_owned(),
    ]
    .join("\n")
}

fn goal(brief: &Brief) -> String {
    let to_email = brief
        .email
        .as_deref()
        .map_or_else(String::new, |email| format!(" to {email}"));
    if brief.asks.is_empty() {
        return format!(
            "Your goal is an all-in price (parts, labour, fees and tax included) and the earliest date they can do it. Ask them to send the quote in writing{to_email}."
        );
    }
    let mut numbered = String::new();
    for (index, ask) in brief.asks.iter().enumerate() {
        if index > 0 {
            numbered.push('\n');
        }
        let _ = write!(numbered, "{}. {ask}", index + 1);
    }
    format!(
        "Your goal is to go through these requested contract changes one at a time, in this order, and for each learn whether they accept it, refuse it, or propose something else:\n{numbered}\nAsk them to send the revised contract in writing{to_email}."
    )
}

fn competing_offer(brief: &Brief) -> String {
    match brief.best_offer.as_deref() {
        Some(offer) => format!(
            "The customer already has this real competing offer, which you may mention once to ask whether they can do better: {offer}"
        ),
        None => "The customer has no other offer yet, so do not claim one.".to_owned(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn outbound(asks: &[&str], email: Option<&str>, best_offer: Option<&str>) -> Brief {
        Brief {
            to: "+3611234567".to_owned(),
            customer: "Anna".to_owned(),
            job: "Fix a leaking boiler.".to_owned(),
            email: email.map(str::to_owned),
            best_offer: best_offer.map(str::to_owned),
            asks: asks.iter().map(|ask| (*ask).to_owned()).collect(),
            direction: Direction::Outbound,
        }
    }

    #[test]
    fn inbound_call_gets_the_inbound_prompt() {
        let text = instructions(&Brief::inbound("+361".to_owned()), "Hungarian");
        assert!(text.starts_with("You are Haggle, an AI agent"));
        assert!(text.contains("call report_outcome with reached_person true"));
        assert!(!text.contains("Hungarian"));
    }

    #[test]
    fn price_call_asks_for_an_all_in_price() {
        let text = instructions(&outbound(&[], Some("a@b.hu"), None), "Hungarian");
        assert!(text.contains("calling a business on behalf of a customer named Anna."));
        assert!(text.contains("Speak only Hungarian, in the polite formal register"));
        assert!(text.contains("Why you are calling: Fix a leaking boiler."));
        assert!(text.contains("Ask them to send the quote in writing to a@b.hu."));
        assert!(text.contains("The customer has no other offer yet, so do not claim one."));
        assert!(text.contains("Never agree to buy, book, sign or pay for anything"));
        assert!(!text.contains("requested contract changes"));
    }

    #[test]
    fn terms_call_lists_the_asks_in_order() {
        let text = instructions(
            &outbound(
                &["Shorter notice", "No auto renewal"],
                None,
                Some("Other: 90 000 HUF"),
            ),
            "Hungarian",
        );
        assert!(text.contains(
            "or propose something else:\n1. Shorter notice\n2. No auto renewal\nAsk them to send the revised contract in writing."
        ));
        assert!(text.contains("ask whether they can do better: Other: 90 000 HUF"));
        assert!(!text.contains("all-in price"));
    }

    #[test]
    fn outbound_prompt_has_nine_lines() {
        let text = instructions(&outbound(&[], None, None), "Hungarian");
        assert_eq!(text.lines().count(), 9);
    }
}
