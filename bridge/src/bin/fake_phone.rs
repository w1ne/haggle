//! A phone for tests: speaks the Twilio media stream protocol to the bridge, plays a
//! WAV file as the callee, and records what the agent says.

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::time::Duration;

use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;
use clap::Parser;
use futures_util::{SinkExt as _, StreamExt as _};
use pariti_bridge::audio::mulaw;
use serde_json::{Value, json};
use tokio::net::TcpStream;
use tokio::time::{Instant, MissedTickBehavior, interval};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::{MaybeTlsStream, WebSocketStream, connect_async};

const SAMPLE_RATE: u32 = 8_000;
const FRAME_SAMPLES: usize = 160;
const FRAME: Duration = Duration::from_millis(20);
/// Same default as the bridge's `SPEECH_RMS`.
const SPEECH_RMS: f64 = 700.0;
const STREAM_SID: &str = "MZfakephone0000000000000000000000";
const CALL_SID: &str = "CA00000000000000000000000000fa4e00";

#[derive(Parser)]
#[command(
    name = "fake-phone",
    version,
    about = "Plays a WAV file to the bridge as the callee and writes what the agent said.",
    long_about = "Plays a WAV file to the bridge as the callee and writes what the agent said.\n\n\
                  Speaks the Twilio media stream protocol, models Twilio's playback buffer \
                  (marks, clear) and prints the greeting delay and answer gaps.\n\
                  The VOICE_SECRET environment variable must hold the bridge's secret."
)]
struct Arguments {
    #[arg(
        long,
        help = "Address of the bridge, for example http://127.0.0.1:8787"
    )]
    bridge: String,
    /// The callee's speech: mono, 16-bit, 8 kHz WAV.
    #[arg(long)]
    wav: PathBuf,
    /// Where to write the audio the phone played (mono, 16-bit, 8 kHz WAV).
    #[arg(long)]
    out: PathBuf,
    /// Customer name for the brief.
    #[arg(long, default_value = "Test Customer")]
    customer: String,
    /// The job for the brief.
    #[arg(long, default_value = "Ask the price of repainting one room.")]
    job: String,
    /// Number to put in the brief; empty is accepted in no-carrier mode.
    #[arg(long, default_value = "")]
    to: String,
    /// Seconds of silence after the WAV ends.
    #[arg(long, default_value_t = 15)]
    tail_secs: u64,
}

type Socket = WebSocketStream<MaybeTlsStream<TcpStream>>;

#[tokio::main(flavor = "current_thread")]
async fn main() -> ExitCode {
    match run(Arguments::parse()).await {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("fake-phone: {message}");
            ExitCode::FAILURE
        }
    }
}

async fn run(arguments: Arguments) -> Result<(), String> {
    let secret = std::env::var("VOICE_SECRET")
        .map_err(|_| "set VOICE_SECRET to the bridge's secret".to_owned())?;
    let speech = read_wav(&arguments.wav)?;
    let bridge = arguments.bridge.trim_end_matches('/');
    let http = reqwest::Client::new();
    let id = create_call(&http, bridge, &secret, &arguments).await?;
    println!("call {id}");
    let socket = open_stream(bridge, &id).await?;
    let tail_frames = usize::try_from(arguments.tail_secs * 50).unwrap_or(usize::MAX);
    let report = Conversation::new(socket, speech, tail_frames).run().await?;
    write_wav(&arguments.out, &report.played)?;
    report.print();
    print_call(&http, bridge, &secret, &id).await;
    Ok(())
}

fn read_wav(path: &Path) -> Result<Vec<i16>, String> {
    let reader = hound::WavReader::open(path)
        .map_err(|error| format!("cannot read {}: {error}", path.display()))?;
    let spec = reader.spec();
    let supported = spec.channels == 1
        && spec.sample_rate == SAMPLE_RATE
        && spec.bits_per_sample == 16
        && spec.sample_format == hound::SampleFormat::Int;
    if !supported {
        return Err(format!(
            "{} is {} channel(s), {} Hz, {}-bit; it must be mono, 8000 Hz, 16-bit. Convert it with:\n  afconvert -f WAVE -d LEI16@8000 -c 1 {} speech-8k.wav",
            path.display(),
            spec.channels,
            spec.sample_rate,
            spec.bits_per_sample,
            path.display()
        ));
    }
    reader
        .into_samples::<i16>()
        .collect::<Result<_, _>>()
        .map_err(|error| format!("cannot read samples: {error}"))
}

fn write_wav(path: &Path, samples: &[i16]) -> Result<(), String> {
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: SAMPLE_RATE,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::create(path, spec)
        .map_err(|error| format!("cannot write {}: {error}", path.display()))?;
    for &sample in samples {
        writer
            .write_sample(sample)
            .map_err(|error| format!("cannot write a sample: {error}"))?;
    }
    writer
        .finalize()
        .map_err(|error| format!("cannot finish {}: {error}", path.display()))
}

async fn create_call(
    http: &reqwest::Client,
    bridge: &str,
    secret: &str,
    arguments: &Arguments,
) -> Result<String, String> {
    let body = json!({"to": arguments.to, "customer": arguments.customer, "job": arguments.job});
    let response = http
        .post(format!("{bridge}/call"))
        .header("x-voice-secret", secret)
        .json(&body)
        .send()
        .await
        .map_err(|error| format!("POST /call: {error}"))?;
    let status = response.status();
    let answer: Value = response
        .json()
        .await
        .map_err(|error| format!("POST /call answer: {error}"))?;
    answer["id"]
        .as_str()
        .map(str::to_owned)
        .ok_or_else(|| format!("POST /call answered {status}: {answer}"))
}

async fn open_stream(bridge: &str, id: &str) -> Result<Socket, String> {
    let address = if let Some(rest) = bridge.strip_prefix("https://") {
        format!("wss://{rest}/media")
    } else if let Some(rest) = bridge.strip_prefix("http://") {
        format!("ws://{rest}/media")
    } else {
        return Err("--bridge must start with http:// or https://".to_owned());
    };
    let (mut socket, _) = connect_async(address.as_str())
        .await
        .map_err(|error| format!("connect to {address}: {error}"))?;
    let connected = json!({"event": "connected", "protocol": "Call", "version": "1.0.0"});
    let start = json!({
        "event": "start",
        "sequenceNumber": "1",
        "streamSid": STREAM_SID,
        "start": {
            "streamSid": STREAM_SID,
            "callSid": CALL_SID,
            "tracks": ["inbound"],
            "customParameters": {"id": id},
            "mediaFormat": {"encoding": "audio/x-mulaw", "sampleRate": 8000, "channels": 1}
        }
    });
    for message in [connected, start] {
        send_json(&mut socket, &message).await?;
    }
    Ok(socket)
}

async fn send_json(socket: &mut Socket, message: &Value) -> Result<(), String> {
    socket
        .send(Message::text(message.to_string()))
        .await
        .map_err(|error| format!("send: {error}"))
}

async fn print_call(http: &reqwest::Client, bridge: &str, secret: &str, id: &str) {
    // The bridge records the end of the call just after it closes the stream.
    tokio::time::sleep(Duration::from_millis(300)).await;
    let answer = http
        .get(format!("{bridge}/calls/{id}"))
        .header("x-voice-secret", secret)
        .send()
        .await;
    match answer {
        Ok(response) => match response.json::<Value>().await {
            Ok(call) => println!(
                "call record: {}",
                serde_json::to_string_pretty(&call).unwrap_or_default()
            ),
            Err(error) => println!("call record unreadable: {error}"),
        },
        Err(error) => println!("GET /calls/{id}: {error}"),
    }
}

/// Twilio's playback buffer: audio plays in order in real time, a mark is echoed when
/// playback reaches it, `clear` drops what has not played and echoes pending marks.
#[derive(Default)]
struct Player {
    queue: VecDeque<Queued>,
    played: Vec<i16>,
}

enum Queued {
    Audio(VecDeque<i16>),
    Mark(String),
}

impl Player {
    fn enqueue_audio(&mut self, samples: VecDeque<i16>) {
        self.queue.push_back(Queued::Audio(samples));
    }

    fn enqueue_mark(&mut self, name: String) {
        self.queue.push_back(Queued::Mark(name));
    }

    /// Plays one frame; returns the marks reached.
    fn play_frame(&mut self) -> Vec<String> {
        let mut reached = self.take_leading_marks();
        let mut remaining = FRAME_SAMPLES;
        while remaining > 0 {
            let Some(Queued::Audio(samples)) = self.queue.front_mut() else {
                break;
            };
            let count = remaining.min(samples.len());
            self.played.extend(samples.drain(..count));
            remaining -= count;
            if samples.is_empty() {
                self.queue.pop_front();
                reached.extend(self.take_leading_marks());
            }
        }
        self.played.extend(std::iter::repeat_n(0, remaining));
        reached
    }

    /// Drops unplayed audio; returns the pending marks, which Twilio echoes.
    fn clear(&mut self) -> Vec<String> {
        self.queue
            .drain(..)
            .filter_map(|item| match item {
                Queued::Mark(name) => Some(name),
                Queued::Audio(_) => None,
            })
            .collect()
    }

    fn take_leading_marks(&mut self) -> Vec<String> {
        let mut marks = Vec::new();
        while let Some(Queued::Mark(_)) = self.queue.front() {
            if let Some(Queued::Mark(name)) = self.queue.pop_front() {
                marks.push(name);
            }
        }
        marks
    }
}

struct Report {
    played: Vec<i16>,
    greeting_ms: Option<u128>,
    answer_gaps_ms: Vec<u128>,
    media_messages: usize,
    clears: usize,
    marks_echoed: usize,
}

impl Report {
    fn print(&self) {
        match self.greeting_ms {
            Some(ms) => println!("greeting delay: {ms} ms (start to first agent audio)"),
            None => println!("greeting delay: no agent audio arrived"),
        }
        if self.answer_gaps_ms.is_empty() {
            println!("answer gap: none measured");
        } else {
            println!(
                "answer gaps: {:?} ms (end of callee speech to first agent audio)",
                self.answer_gaps_ms
            );
        }
        println!(
            "media messages: {}, clears: {}, marks echoed: {}",
            self.media_messages, self.clears, self.marks_echoed
        );
    }
}

struct Conversation {
    socket: Socket,
    speech: Vec<i16>,
    frames_total: usize,
    frames_sent: usize,
    player: Player,
    started_at: Instant,
    last_speech_at: Option<Instant>,
    callee_speaking: bool,
    report: Report,
}

impl Conversation {
    fn new(socket: Socket, speech: Vec<i16>, tail_frames: usize) -> Self {
        let frames_total = speech.len().div_ceil(FRAME_SAMPLES) + tail_frames;
        Self {
            socket,
            speech,
            frames_total,
            frames_sent: 0,
            player: Player::default(),
            started_at: Instant::now(),
            last_speech_at: None,
            callee_speaking: false,
            report: Report {
                played: Vec::new(),
                greeting_ms: None,
                answer_gaps_ms: Vec::new(),
                media_messages: 0,
                clears: 0,
                marks_echoed: 0,
            },
        }
    }

    async fn run(mut self) -> Result<Report, String> {
        let mut clock = interval(FRAME);
        clock.set_missed_tick_behavior(MissedTickBehavior::Burst);
        while self.frames_sent < self.frames_total {
            tokio::select! {
                _ = clock.tick() => self.on_tick().await?,
                message = self.socket.next() => {
                    match message {
                        Some(Ok(message)) => self.on_message(&message).await?,
                        Some(Err(_)) | None => break,
                    }
                }
            }
        }
        let _ = send_json(
            &mut self.socket,
            &json!({"event": "stop", "streamSid": STREAM_SID}),
        )
        .await;
        let _ = self.socket.close(None).await;
        self.report.played = std::mem::take(&mut self.player.played);
        Ok(self.report)
    }

    async fn on_tick(&mut self) -> Result<(), String> {
        let frame = self.next_frame();
        self.callee_speaking = rms(&frame) > SPEECH_RMS;
        if self.callee_speaking {
            self.last_speech_at = Some(Instant::now());
        }
        let mut codes = Vec::with_capacity(FRAME_SAMPLES);
        mulaw::encode_into(&frame, &mut codes);
        let media = json!({
            "event": "media",
            "streamSid": STREAM_SID,
            "media": {"track": "inbound", "payload": STANDARD.encode(&codes)}
        });
        send_json(&mut self.socket, &media).await?;
        for name in self.player.play_frame() {
            self.echo_mark(&name).await?;
        }
        Ok(())
    }

    fn next_frame(&mut self) -> Vec<i16> {
        let start = self.frames_sent * FRAME_SAMPLES;
        self.frames_sent += 1;
        let mut frame: Vec<i16> = self
            .speech
            .get(start..)
            .unwrap_or_default()
            .iter()
            .take(FRAME_SAMPLES)
            .copied()
            .collect();
        frame.resize(FRAME_SAMPLES, 0);
        frame
    }

    async fn on_message(&mut self, message: &Message) -> Result<(), String> {
        let Message::Text(text) = message else {
            return Ok(());
        };
        let Ok(event) = serde_json::from_str::<Value>(text.as_str()) else {
            return Ok(());
        };
        match event["event"].as_str() {
            Some("media") => self.on_media(&event),
            Some("mark") => {
                let name = event["mark"]["name"]
                    .as_str()
                    .unwrap_or_default()
                    .to_owned();
                self.player.enqueue_mark(name);
            }
            Some("clear") => {
                self.report.clears += 1;
                for name in self.player.clear() {
                    self.echo_mark(&name).await?;
                }
            }
            _ => {}
        }
        Ok(())
    }

    fn on_media(&mut self, event: &Value) {
        let payload = event["media"]["payload"].as_str().unwrap_or_default();
        let Ok(codes) = STANDARD.decode(payload) else {
            return;
        };
        let now = Instant::now();
        self.report.media_messages += 1;
        if self.report.greeting_ms.is_none() {
            self.report.greeting_ms = Some(now.duration_since(self.started_at).as_millis());
        }
        if !self.callee_speaking
            && let Some(last_speech_at) = self.last_speech_at.take()
        {
            self.report
                .answer_gaps_ms
                .push(now.duration_since(last_speech_at).as_millis());
        }
        self.player
            .enqueue_audio(codes.into_iter().map(mulaw::decode).collect());
    }

    async fn echo_mark(&mut self, name: &str) -> Result<(), String> {
        self.report.marks_echoed += 1;
        let mark = json!({"event": "mark", "streamSid": STREAM_SID, "mark": {"name": name}});
        send_json(&mut self.socket, &mark).await
    }
}

#[allow(clippy::cast_precision_loss)] // frame lengths are tiny
fn rms(samples: &[i16]) -> f64 {
    if samples.is_empty() {
        return 0.0;
    }
    let sum: f64 = samples.iter().map(|&s| f64::from(s) * f64::from(s)).sum();
    (sum / samples.len() as f64).sqrt()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn audio(samples: usize) -> VecDeque<i16> {
        std::iter::repeat_n(1, samples).collect()
    }

    #[test]
    fn a_mark_is_echoed_when_the_audio_before_it_has_played() {
        let mut player = Player::default();
        player.enqueue_audio(audio(FRAME_SAMPLES + 40));
        player.enqueue_mark("m1".to_owned());
        assert_eq!(player.play_frame(), Vec::<String>::new());
        assert_eq!(player.play_frame(), vec!["m1".to_owned()]);
        assert_eq!(player.played.len(), 2 * FRAME_SAMPLES);
        assert_eq!(
            player.played.iter().filter(|&&sample| sample == 1).count(),
            FRAME_SAMPLES + 40
        );
    }

    #[test]
    fn clear_drops_unplayed_audio_and_returns_pending_marks() {
        let mut player = Player::default();
        player.enqueue_audio(audio(1_000));
        player.enqueue_mark("m1".to_owned());
        player.enqueue_audio(audio(1_000));
        player.enqueue_mark("m2".to_owned());
        player.play_frame();
        assert_eq!(player.clear(), vec!["m1".to_owned(), "m2".to_owned()]);
        assert_eq!(player.play_frame(), Vec::<String>::new());
        assert_eq!(player.played.len(), 2 * FRAME_SAMPLES);
    }

    #[test]
    fn rms_of_a_square_wave_is_its_level() {
        let frame: Vec<i16> = (0..FRAME_SAMPLES)
            .map(|i| if i % 2 == 0 { 700 } else { -700 })
            .collect();
        assert!((rms(&frame) - 700.0).abs() < 1e-9);
    }
}
