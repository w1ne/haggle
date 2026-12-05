# pariti-bridge

## 1. What this is

`pariti-bridge` is a Rust server that connects a phone call to the Gemini Live API. Twilio streams the call audio to the bridge over a WebSocket, the bridge passes it to the model, and the model's spoken answer goes back to the phone. It replaces the call path of `voice/server.ts` and adds a model session that opens while the phone rings, a choice of two turn modes, and latency histograms.

It does not do WhatsApp chats and it has no OpenAI provider. Both stay in `voice/`. After an inbound call, the bridge sends one WhatsApp follow-up message, as `voice/server.ts` does.

The agent asks for prices or contract terms. It never agrees to buy, book, sign or pay.

## 2. Design

Diagram: [`../docs/diagrams/voice-bridge-latency.svg`](../docs/diagrams/voice-bridge-latency.svg). It is a draft. Its numbers come from vendor docs or are targets. None of them is measured.

**Live path.** Phone, Twilio (mu-law, 8 kHz, WebSocket `/media`), bridge, Gemini Live (WebSocket). One task per call owns both sockets and forwards each frame at once. There is no queue between the two sockets, no lock, no disk and no blocking call on this path.

- Phone to model: mu-law is decoded to 16-bit PCM and sent at 8 kHz. Gemini Live takes raw 16-bit PCM at any rate and resamples it on the server.
- Model to phone: Gemini sends 16-bit PCM at 24 kHz. The bridge low-pass filters it, keeps every third sample (8 kHz), encodes mu-law and sends it to Twilio, then sends a `mark`. Twilio echoes each mark when playback reaches it, so the bridge knows if agent audio is still playing.
- Barge-in: when Gemini sends `interrupted`, the bridge sends `clear` to Twilio, which drops the audio that has not played yet.
- Stalled sockets: each write to the phone or the model socket has a 5 s limit. A write that cannot finish ends the call, so a peer that stops reading cannot stall the call task. Each close at the end of a call has a 2 s limit.
- End of the call: after the model reports the outcome with `report_outcome`, the call ends when the model has finished speaking (`turnComplete` after the tool call, or 1.5 s with no `turnComplete`), all agent audio has played and no answer is held. After 5 s the call ends in any case.

**Prewarm.** `POST /call` (outbound) and `POST /voice` (inbound) start the model session at once: connect, send `setup`, wait for `setupComplete`. For an outbound call, Twilio dials at the same time. With `HOLD_GREETING=true` the bridge also asks the model for the greeting now and holds it. When the callee answers and Twilio sends `start`, the held greeting plays with no wait for connect, setup or the model. A session that no phone claims in `PREWARM_TTL_SECS` is closed, and the call status becomes `no_answer`.

In `voice/server.ts` the model session opens only after the callee answers. The callee hears silence during connect, setup and the first generation.

**Turn modes.** `TURN_MODE=server` lets Gemini find the end of the callee's speech, with a shorter silence wait (`SILENCE_MS=350`) than the Gemini default of about 800 ms. `TURN_MODE=early` lets the bridge find it: it ends the turn after 150 ms of silence, holds the answer, and plays it only after 500 ms of silence. Section 8 has the details.

**Where the time goes.** From the moment the callee stops speaking to the first agent audio on the line (the "answer gap"):

1. the silence wait before the turn ends (about 800 ms with the Gemini default, 350 ms in `server` mode here, 150 ms in `early` mode);
2. the model's time to first audio (Google publishes no number);
3. the network between the bridge, Google and Twilio (section 4);
4. the bridge's own processing (measured per direction in `GET /stats`).

The cold side (call records, transcripts, histograms) gets events from the call task through a bounded channel. If the channel is full, the event is dropped and counted; the call task never waits.

## 3. Run it locally with no phone

You need Rust (the toolchain in `rust-toolchain.toml`; [rustup](https://rustup.rs) installs it) and a real `GEMINI_API_KEY`. The fake phone replaces only the phone side; the model is the real Gemini Live service. The tests in `tests/` need no key and no network.

Build and test:

```sh
cd bridge
cargo test
cargo build --release
```

This makes three binaries in `target/release/`: `pariti-bridge` (the server), `fake-phone` and `region-probe`.

Set the variables. Fill in `VOICE_SECRET` and `GEMINI_API_KEY`, and keep the Twilio lines commented out. The binary does not read `.env` itself, so export the file into the shell:

```sh
cp .env.example .env
# edit .env
set -a; source .env; set +a
```

Start the server. With no Twilio variables it starts in "no carrier" mode and says so in its first log line. `POST /call` then opens the model session and places no call.

```sh
./target/release/pariti-bridge
```

Make a Hungarian test file on macOS, in a second terminal. The fake phone needs mono 16-bit PCM at 8 kHz. It starts to stream the file when the call starts, so the `[[slnc 6000]]` command puts 6 seconds of silence first, and the greeting can finish before the "callee" talks.

```sh
cd bridge
say -v Tünde -o hello.aiff "[[slnc 6000]] Jó napot kívánok. A fékbetét csere harmincötezer forint, holnap délután tudjuk vállalni."
afconvert -f WAVE -d LEI16@8000 -c 1 hello.aiff hello.wav
```

The sentence means: "Good day. The brake pad change is 35,000 forints; we can do it tomorrow afternoon."

Run the fake phone. It reads the secret from `VOICE_SECRET`, calls `POST /call`, connects to `/media` like Twilio, streams the file in real time in 20 ms frames, then sends silence for `--tail-secs` seconds (default 15). It writes what the phone "played" to `--out`, and prints the greeting delay and the answer gap in milliseconds.

```sh
set -a; source .env; set +a
./target/release/fake-phone --bridge http://127.0.0.1:8787 --wav hello.wav --out played.wav \
  --customer "Test Customer" --job "Replace the front brake pads of a car"
```

Read the histograms and counters (section 7 has the other endpoints):

```sh
curl -s http://127.0.0.1:8787/stats -H "x-voice-secret: $VOICE_SECRET"
```

## 4. Deploy on a server

### Where

Use an EU host near both far ends:

- Twilio: the IE1 region is in Dublin. AWS `eu-west-1` is also in Dublin.
- Google: the Gemini Live endpoint is one global host. The docs give no region choice, so the distance from a host to Google can only be measured.

Run `region-probe` on each candidate host (for example `eu-west-1` and one other EU region) and pick the host with the lowest numbers. It prints the TCP connect time and the request time, cold and warm, to the Gemini host and to the Twilio API host (min, p50, max over a number of runs). With `GEMINI_API_KEY` set, it also times WebSocket open to `setupComplete`.

```sh
set -a; source .env; set +a
./target/release/region-probe --help
./target/release/region-probe
```

The server needs:

- a DNS name (A or AAAA record) that points at the host;
- port 443 open for Twilio (`wss`, and `https` for `/voice`) and port 80 for the certificate check by Caddy;
- port 8787 closed to the outside.

The server keeps calls in memory only. A restart loses the call records and the histograms. It keeps the records of the last 1000 finished calls; calls in progress are always kept.

### Option A: Docker

Build on the server (or build for its CPU with `docker buildx build --platform linux/amd64`):

```sh
git clone <repository url> pariti
cd pariti
docker build -t pariti-bridge bridge/
```

Put the settings in `/etc/pariti-bridge/env` (owner root, mode 600; option B, step 2). The Docker client reads this file, so run it with `sudo`. In the container, keep `LISTEN_ADDR` at its default `0.0.0.0:8787`, and publish the port on the loopback address only:

```sh
sudo docker run -d --name pariti-bridge --restart unless-stopped \
  --env-file /etc/pariti-bridge/env -p 127.0.0.1:8787:8787 pariti-bridge
sudo docker logs pariti-bridge
```

Then install Caddy on the host as in option B, steps 4 and 5. The image has no shell and no curl, so it has no Docker `HEALTHCHECK`; check `GET /healthz` from the host.

### Option B: binary, systemd and Caddy

On Debian or Ubuntu:

1. Build the binary on the server:

   ```sh
   sudo apt install --yes build-essential git curl
   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
   git clone <repository url> pariti
   cd pariti/bridge
   cargo build --release --locked --bin pariti-bridge
   sudo install -m 755 target/release/pariti-bridge /usr/local/bin/pariti-bridge
   ```

2. Put the settings in place. Fill in the file first (section 5 for Twilio):

   ```sh
   sudo install -d -m 700 /etc/pariti-bridge
   sudo install -m 600 .env.example /etc/pariti-bridge/env
   sudo nano /etc/pariti-bridge/env
   ```

   The unit sets `LISTEN_ADDR=127.0.0.1:8787`. Do not set `LISTEN_ADDR` in this file.

3. Install and start the service:

   ```sh
   sudo install -m 644 deploy/pariti-bridge.service /etc/systemd/system/pariti-bridge.service
   sudo systemctl daemon-reload
   sudo systemctl enable --now pariti-bridge
   journalctl -u pariti-bridge -f
   sudo systemd-analyze security pariti-bridge
   ```

   The unit runs the binary as a new unprivileged user with an empty capability set, a read-only file system, no core dumps and a system call filter. After a change to the settings: `sudo systemctl restart pariti-bridge`. A restart ends the calls in progress.

4. Install Caddy from its official package. The commands are on <https://caddyserver.com/docs/install>. The package runs Caddy as the systemd service `caddy`.

5. Configure Caddy. Replace `bridge.example.com` in `deploy/Caddyfile` with your DNS name, then:

   ```sh
   sudo install -m 644 deploy/Caddyfile /etc/caddy/Caddyfile
   sudo systemctl reload caddy
   curl -i https://bridge.example.com/healthz
   ```

   Caddy gets the TLS certificate itself. A reload closes open WebSockets; `stream_close_delay 10m` in the Caddyfile keeps calls in progress open for up to 10 minutes, which is longer than `MAX_CALL_SECS` (480 s).

Set `PUBLIC_URL=https://bridge.example.com` (your DNS name, no `/` at the end).

## 5. Connect Twilio

Set three variables, plus `PUBLIC_URL`. All three on means Twilio is on; all three off means "no carrier" mode; some of them set stops the server at start.

| Variable | Value |
|---|---|
| `TWILIO_ACCOUNT_SID` | Account SID (starts with `AC`) |
| `TWILIO_AUTH_TOKEN` | Auth token of the same region as `TWILIO_API_BASE` |
| `TWILIO_FROM` | A Twilio number you bought, in E.164 form |

Both values are in the Twilio Console under Builder tools > API Key & creds > API Keys & auth tokens, box "Live Credentials".

**Outbound calls.** `POST /call` with `to` in E.164 form. The bridge asks Twilio to call that number and to connect the answered call to `wss://<PUBLIC_URL host>/media`.

- Do not use a +36 caller id. Hungarian carriers check calls that come from abroad with a +36 caller id and can block them. Use a non-Hungarian Twilio number. Details: `reports/Hungarian voice agent call stack.md`.
- A Twilio trial account can call only verified numbers. Hungary must be on in the Voice geographic permissions of the account (from the same report; not checked in the Console).

**Inbound calls.** In the Console, on the voice configuration of your Twilio number, set the "a call comes in" webhook to `PUBLIC_URL/voice`, method `POST`. Use exactly the same text as `PUBLIC_URL` plus `/voice`: the bridge checks the `X-Twilio-Signature` header against that URL, so a different scheme, host or a trailing `/` gives `403`. After the call, the bridge sends a WhatsApp follow-up to the caller from `TWILIO_WHATSAPP_FROM`.

**Optional: keep the call in Europe (region IE1, Dublin).**

1. Set `TWILIO_API_BASE=https://api.dublin.ie1.twilio.com`. The old host `api.ie1.twilio.com` stopped working on 28 April 2026.
2. Credentials are region-specific. On the Console page above, switch the Region selector to IE1 and put the IE1 auth token in `TWILIO_AUTH_TOKEN`. The Twilio docs use the same Account SID in their IE1 examples; they do not state it directly.
3. For inbound calls, set the number's inbound processing region to IE1. Each region keeps its own configuration of the number, so set the `/voice` webhook again in the IE1 configuration. A routing change can take up to 5 minutes.

Media Streams work in IE1. Not verified: which token signs the webhooks of an IE1 call, and whether the WhatsApp follow-up works through the IE1 API host (the bridge sends it to `TWILIO_API_BASE` too; the Twilio availability page lists Messaging for IE1 but does not mention WhatsApp).

## 6. Environment variables

The server reads these at start and stops with an error if a value is not valid. `.env.example` has the same list with comments.

| Variable | Default | Meaning |
|---|---|---|
| `LISTEN_ADDR` | `0.0.0.0:8787` | Address the server binds |
| `PUBLIC_URL` | none | `https://...` address of this server that Twilio can reach. Required when Twilio is on |
| `VOICE_SECRET` | none, required | Callers of `POST /call`, `GET /calls/{id}` and `GET /stats` send it as `x-voice-secret` |
| `GEMINI_API_KEY` | none, required | Gemini API key |
| `GEMINI_WS_URL` | `wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent` | Live API endpoint. Tests point it at a mock server |
| `GEMINI_MODEL` | `gemini-4-live` | Model id (sent as `models/{id}`) |
| `GEMINI_VOICE` | unset | Prebuilt voice name |
| `CALL_LANGUAGE` | `Hungarian` | Language name in the prompt of outbound calls |
| `CALL_LANGUAGE_CODE` | `hu-HU` | `speechConfig.languageCode` for outbound calls |
| `TWILIO_ACCOUNT_SID` | unset | With the next two: Twilio is on. All three unset: "no carrier" mode. Some set: error at start |
| `TWILIO_AUTH_TOKEN` | unset | REST authentication and webhook signature key |
| `TWILIO_FROM` | unset | Caller id for outbound calls |
| `TWILIO_API_BASE` | `https://api.twilio.com` | `https://api.dublin.ie1.twilio.com` with IE1 credentials keeps the call in Europe |
| `TWILIO_WHATSAPP_FROM` | `whatsapp:+14155238886` | Sender of the WhatsApp follow-up after an inbound call |
| `TURN_MODE` | `server` | `server`: Gemini finds the end of speech. `early`: the bridge finds it |
| `SILENCE_MS` | `350` | `server` mode: silence before Gemini ends the turn (`silenceDurationMs`) |
| `EARLY_END_MS` | `150` | `early` mode: silence before `activityEnd` |
| `COMMIT_MS` | `500` | `early` mode: silence before held audio may play |
| `SPEECH_RMS` | `700` | Energy threshold of the end-of-speech detector (16-bit scale) |
| `HOLD_GREETING` | `true` | Make the greeting while the phone rings and hold it |
| `PREWARM_TTL_SECS` | `90` | Close a prewarmed session that no phone claimed (1 to 600) |
| `RING_TIMEOUT_SECS` | `30` | Twilio `Timeout` for outbound calls |
| `MAX_CALL_SECS` | `480` | Hard limit for one call (10 to 3600) |

Secrets do not appear in logs, errors or command-line arguments. A Gemini Live connection lasts about 10 minutes and the bridge does not resume sessions, so keep `PREWARM_TTL_SECS + MAX_CALL_SECS` below 600.

## 7. HTTP surface

The examples read the secret from the shell (`set -a; source .env; set +a`). Do not type it into a command. Statuses of a call: `dialing`, `ringing` (inbound, before the stream starts), `talking`, `ended`, `failed`, `no_answer`.

```sh
B=http://127.0.0.1:8787
```

`GET /healthz`: returns `200`.

```sh
curl -i $B/healthz
```

`POST /call` (secret): starts a call. Body: `to` (E.164: `+` and 8 to 15 digits; may be empty in "no carrier" mode), `customer`, `job`, and optional `email`, `bestOffer` and `asks` (a list of contract changes to ask for; with `asks` the call is about terms, not a price). Returns `{"id": "..."}`.

```sh
curl -s -X POST $B/call -H "x-voice-secret: $VOICE_SECRET" -H "content-type: application/json" \
  -d '{"to":"'"$TO"'","customer":"Test Customer","job":"Replace the front brake pads of a car"}'
```

`GET /calls/{id}` (secret): returns `{status, transcript, outcome}`. `outcome` is what the model reported with the `report_outcome` tool. In `voice/server.ts` this endpoint needed no secret; here it does.

```sh
curl -s $B/calls/$ID -H "x-voice-secret: $VOICE_SECRET"
```

`GET /stats` (secret): for each stage (`prewarm`, `greeting`, `answer_gap`, and the bridge's processing time per direction) the count, p10, p50, p90, p95, p99 and max in milliseconds (`p10_ms`, `p50_ms`, `p90_ms`, `p95_ms`, `p99_ms`, `max_ms`); and the counters: calls, turns, false starts, dropped recorder events.

```sh
curl -s $B/stats -H "x-voice-secret: $VOICE_SECRET"
```

`POST /voice`: the Twilio webhook for an inbound call. Only Twilio can call it, because the request must carry a valid `X-Twilio-Signature`. A request with no signature gets `403`:

```sh
curl -i -X POST $B/voice -d "CallSid=CA00000000000000000000000000000000"
```

`GET /media`: the WebSocket for Twilio Media Streams. The bridge waits at most 5 s for the `start` message; its `customParameters.id` selects the call. An unknown id, or an id whose stream is already attached, gets the socket closed. This only checks the upgrade (expect `101`, then a close after 5 s):

```sh
curl -i -N --max-time 8 -H "Connection: Upgrade" -H "Upgrade: websocket" -H "Sec-WebSocket-Version: 13" \
  -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==" $B/media
```

### API description

[`openapi.json`](openapi.json) describes the endpoints above in OpenAPI 3.1. It is made from the code: from the request and response types and from the annotations on the handlers. Do not edit it by hand. After you change the HTTP surface, make it again in this folder:

```sh
cargo run --quiet --bin print-openapi > openapi.json
```

`cargo test` includes the test `tests/openapi.rs`. It fails when the file is not the same as what the code makes, and when a route of the router has no description. The server has no Swagger UI. Open the file in any OpenAPI viewer, or import it into Postman.

## 8. Turn modes

The end-of-speech detector runs in both modes. It counts time in samples. Speech starts after about 60 ms above `SPEECH_RMS`. After the callee stops, it reports "early end" after `EARLY_END_MS` of silence and "commit" after `COMMIT_MS` of silence.

**`server` (default).** Gemini decides when the callee has finished, after `SILENCE_MS` of silence. The detector only feeds the `answer_gap` histogram: the time from the callee's last speech sample to the first agent audio sent to the phone.

**`early`.** The bridge decides, and Gemini's own detection is off.

- At speech start, the bridge sends `activityStart`, then the last ~200 ms of audio, then live audio.
- At early end (`EARLY_END_MS`), it sends `activityEnd` and stops sending audio. The model's answer is converted but held, not played.
- At commit (`COMMIT_MS`), the held answer goes to the phone, and the rest of the answer passes straight through.
- If the callee speaks again before the commit, the bridge sends `activityStart` again, drops the held answer and counts a false start. The callee hears nothing. The same applies after the commit when no answer audio has come yet, and to the greeting before its first audio.
- If the callee speaks while agent audio is still playing, the bridge sends `activityStart` and tells Twilio to `clear` its buffer.
- The bridge drops a cancelled answer until the model ends that answer's turn (`interrupted`, `generationComplete` or `turnComplete`), also after the next early end. Then the next answer is held, or plays at once if the commit point has passed. This assumes that each model turn that sent audio ends with one of these three messages. A cancelled answer that sent no audio yet is dropped only until its turn ends or until the next early end, because it may never come.

**The three numbers to tune.**

| Variable | Default | Lower value | Higher value |
|---|---|---|---|
| `SILENCE_MS` (`server`) | 350 | shorter gap, more cut-ins | longer gap |
| `EARLY_END_MS` (`early`) | 150 | the model starts sooner, more false starts | the model starts later |
| `COMMIT_MS` (`early`) | 500 | shorter gap, more cut-ins | longer gap |

**Why `COMMIT_MS` is 500.** A pause inside a turn is about half a second (measured median near 510 ms), so a shorter commit plays the answer while the callee is still speaking. Use 250 to 300 ms for experiments only.

**Rule: measure the answer gap and the false starts together.** Read `answer_gap` (p50 and p95) and the false-start count in `GET /stats` after each change, and change one number at a time. A shorter gap that comes with more false starts or more cut-ins is not better. Listen for two problems in particular: the agent cuts in when the callee pauses in the middle of a price or a date, and words of a dropped answer stay in the model's history.

## 9. What is verified and what is not

**Verified by the tests in `tests/`, against an in-process mock Gemini server, with the test acting as the phone:** the plumbing. In `server` mode the greeting arrives as valid mu-law `media` plus `mark`, the transcript and outcome appear in `GET /calls/{id}`, and the phone socket closes after the marks are echoed. The model session opens before the phone attaches, and a held greeting reaches the phone right after `start`. `interrupted` makes the bridge send `clear`. In `early` mode, the mock gets `activityStart`, audio and `activityEnd`, and the answer is held until the commit; when the callee speaks again before the commit, no answer audio reaches the phone and a false start is counted. An unknown id on `/media` is closed, a wrong secret gets `401`, an unsigned `/voice` gets `403`. With no phone within the TTL, the status is `no_answer` and the model socket closes. A phone that stops reading ends the call after the write limit. When the HTTP client leaves during `POST /call`, the bridge still learns the Twilio call sid and hangs up that call. Audio that the model sends after `report_outcome` still plays. In `early` mode, a cancelled answer that the model continues without `interrupted` does not play. The binary, run with `RUST_LOG=trace`, writes neither the Gemini key nor `VOICE_SECRET`. Unit tests cover mu-law, the filter and decimator, the detector, TwiML escaping, the Twilio signature, the `setup` message, the parsing of server messages, E.164 and the choice of prompt.

**Not verified against the live services:** everything about real Gemini behaviour and real Twilio calls. In particular:

- Not stated in the Gemini docs: whether `activityStart` during a generation cancels it (the default activity handling says that the start of activity interrupts); whether a prewarmed session that waits with no input times out; whether the server sends text or binary WebSocket frames (the bridge accepts both).
- Not stated in the Twilio docs: the length of a media frame (the bridge counts time from the byte count, 8 bytes per ms).
- How well `gemini-4-live` speaks Hungarian on 8 kHz phone audio. Google pages differ on the Hungarian scope (see `reports/Hungarian voice agent call stack.md`).
- The model's time to first audio. Google publishes no number.
- The turn-mode defaults (`SILENCE_MS`, `EARLY_END_MS`, `COMMIT_MS`, `SPEECH_RMS`) are targets, not measured values.
- IE1: which token signs the webhooks of an IE1 call, whether the Account SID is the same in IE1, and whether the WhatsApp follow-up works through the IE1 API host.
- The deployment files: the Docker image was not built and the Caddyfile and the systemd unit were not run on a server.

Costs from the Google pricing page: `gemini-4-live` costs $0.005 per minute of audio in and $0.018 per minute of audio out, with a free tier. The phone leg costs more than the model (see the report).

## 10. Links

Gemini Live API:

- <https://aistudio.google.com/docs/live-api>
- <https://aistudio.google.com/api-reference/live>
- <https://aistudio.google.com/docs/live-api/get-started-websocket>
- <https://aistudio.google.com/docs/live-api/capabilities>
- <https://aistudio.google.com/docs/live-api/thinking>
- <https://aistudio.google.com/docs/live-api/tools>
- <https://aistudio.google.com/docs/live-api/session-management>
- <https://aistudio.google.com/docs/models/gemini-4-live>
- <https://aistudio.google.com/docs/pricing>
- <https://aistudio.google.com/docs/rate-limits>
- API keys: <https://aistudio.google.com/docs/api-key>

Twilio:

- <https://www.twilio.com/docs/voice/media-streams>
- <https://www.twilio.com/docs/voice/media-streams/websocket-messages>
- <https://www.twilio.com/docs/voice/twiml/stream>
- <https://www.twilio.com/docs/voice/api/call-resource>
- <https://www.twilio.com/docs/global-infrastructure>
- <https://www.twilio.com/docs/global-infrastructure/understanding-edge-locations>
- <https://www.twilio.com/docs/global-infrastructure/create-an-outbound-call-via-rest-api-in-a-non-us-twilio-region>
- <https://www.twilio.com/docs/global-infrastructure/regional-product-and-feature-availability>
- <https://www.twilio.com/docs/global-infrastructure/manage-regional-api-credentials>
- <https://www.twilio.com/docs/global-infrastructure/inbound-call-processing>
- Console: <https://console.twilio.com>

Deployment:

- Caddy install: <https://caddyserver.com/docs/install>
- Caddy `reverse_proxy`: <https://caddyserver.com/docs/caddyfile/directives/reverse_proxy>
- Rust toolchain installer: <https://rustup.rs>
- Distroless images: <https://github.com/GoogleContainerTools/distroless>
