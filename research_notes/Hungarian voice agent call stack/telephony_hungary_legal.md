# Telephony and legal rules for AI outbound calls to Hungarian numbers (+36), state as of 2026-12-04

Not legal advice. Research done 2026-12-04 with a limited tool budget. Several items are unverified and listed under Gaps.

## Providers, rates, numbers, trial limits

### Takeaway
Only Twilio (list prices) and Plivo (SIP trunk page, May 2026) had verified HU rates. Both are about $0.10-0.12/min to HU from non-EU origins. Telnyx, Zadarma, Vonage, Sinch, Bandwidth, Infobip, SignalWire and the Hungarian VoIP providers were not verified. Hungarian local numbers need ID plus local address proof, so they are not available tonight on Twilio or Telnyx. An international foreign number as caller ID is the fast path.

### Cited Findings
- Twilio outbound to Hungary, pay-as-you-go, USD/min: landline $0.1042, mobile $0.1155. The page's summary table also shows $0.0630 mobile, which the detail table labels "From EEA". Which rate applies to a given origin region was not confirmed. — [Twilio pricing HU](https://www.twilio.com/en-us/voice/pricing/hu)
- Twilio page has no HU-specific number monthly price. It gives only "from $1.15/mo" for international numbers. — [Twilio pricing HU](https://www.twilio.com/en-us/voice/pricing/hu)
- Plivo SIP trunking outbound to Hungary, USD/min, "as of May 2026": landline $0.1050; mobile $0.1210; Telenor/T-Mobile mobile $0.1080. "From Europe" rates are far lower: landline $0.0110, mobile $0.0531. Local number rental $20.00/mo; toll-free $11.50/mo. — [Plivo HU SIP pricing](https://www.plivo.com/sip-trunking/pricing/hu/)
- Twilio HU number regulatory rules:
  - Local numbers: ID or passport for individuals, or a commercial register excerpt for businesses.
  - Local numbers also need proof of address in the number's own locality, dated within 3 months. PO boxes are not accepted.
  - Business local numbers also need a registration number and a public website.
  - Mobile (+3670) and toll-free numbers: no ID document, but the address must be in Hungary.
  - Review time is not stated on the page.
  — [Twilio HU regulatory](https://www.twilio.com/guidelines/hu/regulatory)
- On 2025-10-16 all approved Twilio Hungary Local regulatory bundles moved to "Rejected". Existing numbers stayed active, but new purchases need re-approved bundles. — [Twilio Oct 2025 regulatory blog](https://www.twilio.com/en-us/blog/insights/2025-october-regulatory-updates)
- Telnyx HU DIDs need ID (passport/ID copy) or a company registration certificate, plus proof of address dated within 3 months. Local-number addresses must match the area code. Telnyx says validation and activation take about 72 hours. — [Telnyx HU DID requirements](https://support.telnyx.com/en/articles/3739452-hungary-did-requirements)
- Telnyx Hungary number price is inconsistent between its own pages: from $1.00/mo on one, local from $3/mo in the FAQ (per search summary). The Telnyx per-minute HU rate was not found. The Voice API fee is $0.002/min plus a SIP trunk fee that varies by destination. — [Telnyx pricing](https://telnyx.com/pricing/call-control), [Telnyx Hungary numbers](https://telnyx.com/phone-numbers/hungary)
- DIDWW announced local outbound SIP termination in Hungary on 2024-06-04. It must be enabled by contacting the account manager or sales. No rates or CLI rules on the page. — [DIDWW news](https://news.didww.com/2024/06/04/didww-adds-two-way-voice-services-with-local-call-termination-in-hungary-36/)
- Twilio trial accounts can call or message only verified numbers (search summary says a cap of 5 verified recipients and 30-day expiry; sources disagree on number-purchase limits). Upgrading lifts this. Trial-call spoken-message behaviour was not confirmed on a page I read. — [Twilio trials docs](https://www.twilio.com/docs/usage/trials)
- Twilio HU voice permissions: domestic and international inbound and outbound allowed; outbound to HU toll-free is not supported; emergency numbers not allowed; DTMF via RFC 2833 supported both directions. — [Twilio HU voice guidelines](https://www.twilio.com/en-us/guidelines/hu/voice)
- Twilio account "Geo permissions" for Hungary must be enabled in the Console. The guidelines page confirms HU is allowed, but I did not check the Console toggle itself.
- 3CX lists Hungarian SIP trunk providers it has certified (Twilio and Telxi appear in the search snippet). — [3CX HU trunks](https://www.3cx.com/partners/sip-trunks/magyarorszag/)

### Inferences
- A Twilio Programmable Voice account costs roughly $0.10-0.12/min to HU. A 3-minute call is about $0.35. Cost is not a constraint for a hackathon.
- Getting a Hungarian number tonight is unlikely. Local needs a proof-of-address review. Telnyx quotes about 72 hours. Twilio mobile (+3670) needs no ID document but still needs a Hungarian address, and its review time was not stated. A Hungarian number would also be unusable as caller ID on international legs anyway (see next section).

### Gaps
- Not found: Telnyx, Vonage, Sinch, Bandwidth, Infobip, SignalWire, Zadarma, DIDWW HU per-minute rates. Zadarma tariffs URL returned 404.
- Not found: Opennetworks, Neophone, DIGI, Telekom, Yettel, One, Virtual-Call, Callgear. No same-day activation claim was verified for any Hungarian VoIP provider.
- Not found: Twilio number monthly price for HU, and exact trial-call spoken message text.

## Caller ID rules in Hungary (NMHH CLI anti-spoofing)

### Takeaway
Primary and secondary sources confirm Twilio's dates. Hungarian carriers check calls that arrive through international interconnect with a +36 CLI. Landline/geographic CLI checks have applied since 2025-10-15, and mobile CLI checks from 2026-06-01. So a +36 caller ID on a call that originates abroad (including from Twilio cloud) is likely to be blocked. Use a non-Hungarian caller ID, or originate domestically.

### Cited Findings
- NMHH Recommendation V1.0 of 2025-10-17, issued under Eht. 91/B. §(4), describes the technical check. A call arriving directly from an international interconnection point is checked only if its CLI is a +36 (CC=36) number. Other international calls pass unchecked. For a Hungarian mobile CLI, the system looks up the current mobile operator through the number-portability database. It then asks that operator (MAP ATI query) whether the number belongs to it and whether it is roaming. A "GO" result lets the call through. "NO-GO" means the call is not set up. If no answer arrives in time, the call is routed on. The responsible provider is the one required to run the check. — [NMHH recommendation PDF](https://nmhh.hu/dokumentum/255492/nmhh_ajanlas_cli_csalasok_elleni_fellepes.pdf) (I read the text locally with pdftotext; the full document continues with MAP technical detail)
- Legal basis is NMHH Decree 4/2012 (I.24.) (sub-title 5/A, §16/B). The Hungarian page text gives the application dates: geographic and short numbers as CLI from 2025-10-15, mobile numbers as CLI from 2026-06-01 (from a provider document quoted in search results; I did not read the decree text itself). — [NMHH decree 4/2012 on njt](https://njt.jog.gov.hu/jogszabaly/2012-4-20-3H), via search summary
- Twilio status incident: outbound calls to a subset of HU numbers failed from 2025-10-15 14:28 UTC to 2025-10-30. Cause was NMHH enforcing Decree 4/2012. Twilio's workaround was not to use Hungarian CLIs and to use a non-HU number such as a +1 number instead. — [Twilio incident via mirror](https://slok.github.io/stactus-showcase/simple/twilio/ir/2m0wy7gyl7bx)
- Twilio guidelines: Hungarian numbers as CLI for calls into Hungary are "likely to be blocked" since 2025-10-15, with mobile from 2026-06-01. Verified Caller ID and Transit Caller ID with a +36 CLI are delivered "on a best-effort basis". Twilio says to use international numbers bought in the Console. — [Twilio HU voice guidelines](https://www.twilio.com/en-us/guidelines/hu/voice), [Twilio blog](https://www.twilio.com/en-us/blog/insights/2025-october-regulatory-updates)
- NMHH news piece dated 2026-03-11 (via adozona): landline and green numbers are already covered; mobile numbers planned "from this summer". Providers first had to ensure that subscribers who are really abroad can still call Hungary. It does not describe the mobile start as a fixed day. — [adozona mirror of NMHH release](https://adozona.hu/altalanos/NMHH_a_mobilszamokat_is_nehezebb_lesz_hamis_QLTATC), [NMHH English](https://english.nmhh.hu/article/258096/Starting_the_summer_mobile_phone_numbers_will_also_be_harder_to_spoof) (NMHH English page returned empty content)

### Inferences
- A verified own Hungarian mobile number used as Twilio Verified Caller ID would, from Twilio's cloud abroad, enter via international interconnect with a +36 mobile CLI. After 2026-06-01 the owning operator would see the SIM not roaming and return NO-GO, so the call should be blocked. Twilio itself says "best-effort". Treat it as not working.
- A call that enters Hungary through a domestic interconnect (a Hungarian VoIP provider with a local trunk, or a Hungarian SIM) is not covered by the described check, which targets calls arriving at the international interconnection point. This is my reading of the recommendation, not an explicit statement.
- Foreign CLI (+1, or an EU country such as DE/AT) passes without check. I found no data on which foreign country gets the best answer rate. Many Hungarians will not pick up unknown foreign numbers, but a business expecting a quote request is likely to.

### Gaps
- No reliable test data on answer rates by caller-ID country.
- Whether any operator has actually started blocking mobile CLIs since 2026-06-01 was not confirmed from a post-June 2026 source. Not confirmed whether a business-purpose exception exists.
- Did not read the decree text itself.

## Fastest path for tonight and audio integration

### Takeaway
Fastest verified route: Twilio (or Telnyx) account, paid-upgraded, with a bought non-HU number (for example +1) as caller ID, and Media Streams or SIP to the AI model. A true Hungarian number needs documents (about 72 h on Telnyx), so it is not realistic tonight. Only unverified ideas for real-Hungarian-line bridging.

### Cited Findings
- Twilio says a +1 number can be bought quickly in the Console and recommends a non-HU caller ID. — [Twilio blog](https://www.twilio.com/en-us/blog/insights/2025-october-regulatory-updates)
- Twilio supports DTMF (RFC 2833) both ways for Hungary. — [Twilio HU voice guidelines](https://www.twilio.com/en-us/guidelines/hu/voice)
- Telnyx Voice API base fee is $0.002/min plus a SIP termination fee. — [Telnyx pricing](https://telnyx.com/pricing/call-control)

### Inferences
- Twilio Media Streams uses mu-law 8 kHz over a websocket, Telnyx media streaming and SIP-to-LiveKit/OpenAI are standard setups, and the Twilio trial is limited to verified numbers. These came from my background knowledge. I did not verify them against docs this session, so check before relying on them.
- Bridging a Hungarian SIM via a softphone or GSM gateway would give a domestic origin and a real +36 caller ID. I found no source on this. It is feasible in principle but unverified, and legally the calls from your personal number would still carry the same disclosure duties.
- A browser/WebRTC call with a foreign number is the same as the Twilio route and needs an upgraded account.

### Gaps
- No verification of AMD behaviour for Hungary, recording features, or any same-day Hungarian provider.

## Legal (not legal advice)

### Takeaway
The AI Act Article 50 disclosure duty has applied since 2026-08-02 and was not delayed. Disclose at the very start of the call that it is an AI assistant. Recording needs prior GDPR Article 13 notice. The Hungarian rule text on automated calls could not be retrieved, so verify Eht. and Grt. wording with a Hungarian lawyer.

### Cited Findings
- AI Act Art. 50(1): providers must design AI systems that interact directly with natural persons so those persons are informed they are interacting with an AI system, unless that is obvious to a reasonably informed, observant and circumspect person. Art. 50(5): information must be clear and distinguishable and at the latest at the first interaction. — [artificialintelligenceact.eu Art. 50](https://artificialintelligenceact.eu/article/50/) (page excerpt, not EUR-Lex)
- Several law-firm alerts say Article 50 applied from 2026-08-02. The Digital Omnibus, Regulation (EU) 2026/1744 per one source, left 50(1), 50(3) and 50(4) on the original timeline. It gave only 50(2) machine-readable marking a grace period to 2026-12-02 for generative systems already on the market. Fines for breach up to EUR 15m or 3% of turnover. — [Morgan Lewis](https://www.morganlewis.com/ru/blogs/sourcingatmorganlewis/2026/08/eu-ai-acts-transparency-rules-what-went-into-effect-on-2-august), [Ropes & Gray (not fetched, 403)](https://www.ropesgray.com/en/insights/viewpoints/2026/08/102nfqm/you-talkin-to-me-operationalising-the-eu-ai-acts-transparency-obligations)
  Contradicted by Goodwin, whose alert text says Article 50 was pushed to 2027-12-02 although its headline says "Not Delayed". — [Goodwin](https://www.goodwinlaw.com/en/insights/publications/2026/08/alerts-technology-dpc-eu-ai-act-transparency-obligations-now-in-force)
- Call recording: NAIH guidance and decisions say the called person must be informed before recording starts (GDPR Art. 13: purpose, recipients, right to object, access). Consent must be voluntary and specific. NAIH has ordered deletion of recordings made without notice and has fined for recorded calls. — [NAIH voice recordings guidance](https://www.naih.hu/files/2016_05_09_tajekoztato_hangfelvetelekrol.pdf), [EDPB SME guide](https://www.edpb.europa.eu/sme-data-protection-guide/faq-frequently-asked-questions/answer/can-i-record-telephone_hu) (from search summaries, PDFs not read in full)
- NAIH decision 2018/153 (Magyar Telekom), upheld in outline by the Budapest court case 101.K.700.588/2018: a bundled contract consent that also covered automated-calling direct marketing was not voluntary and was invalid. This shows direct marketing by automated call needs specific prior consent. — [NAIH-2018-153-H](https://www.naih.hu/files/NAIH-2018-153-H_hatarozat.pdf)
- Chambers guide: the Advertising Act requires the explicit consent of a natural-person recipient to direct marketing communications. — [Chambers](https://gpg-pdf.chambers.com/view/158325293/173/)

### Inferences
- Art. 50(1) is phrased by reference to natural persons, not consumers. A business employee answering the phone is a natural person, so it very likely covers B2B calls. Not confirmed by an official source.
- Asking a garage for a quote to buy a service for the caller is, on the face of it, not direct marketing or advertising. The caller is not promoting anything. That points away from the advertising consent rules. The ePrivacy rule on automated calling systems (Art. 13) is aimed at direct marketing. I did not find a Hungarian source on a quote request, so treat this as an unverified reading.
- Compliant opening sentence in Hungarian (draft, have it reviewed by a native speaker): "Jó napot kívánok! Mesterséges intelligencia asszisztens vagyok, [Név] nevében telefonálok árajánlatot kérni; a beszélgetést nem rögzítjük." If recording, replace the last clause with "a hívást rögzítjük [cél] érdekében, ha nem szeretné, szóljon." English: "Hello, I'm an AI assistant calling on behalf of [name] to ask for a price quote. This call is not recorded."

### Gaps
- Primary text of Eht. (2003. évi C.) provisions on automated calling and Grt. (2008. évi XLVIII) Section 6 was not retrieved. Search found no source quoting them. Also not retrieved: the e-commerce act (2001. évi CVIII) provision, EUR-Lex text of the AI Act, Commission Art. 50 guidelines or code of practice, and any official statement on voice-call disclosure wording.
- No source on whether a business-to-business call is treated differently under Hungarian law.

## Practicalities (business hours, IVR, reactions)

### Takeaway
No sources found.

### Cited Findings
- None.

### Gaps
- Saturday opening hours of Hungarian garages, dentists and tyre shops, IVR prevalence, and how businesses treat foreign caller IDs were not researched. Recommend that the team check by phone or Google Maps listings, and test one call first.
