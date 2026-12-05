//! Runs the `fake-phone` binary against the bridge and the mock Gemini.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)]

mod common;

use std::f32::consts::PI;
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::Duration;

use common::{MockGemini, SECRET, is_audio, start_bridge};
use serde_json::json;
use tokio::time::timeout;

#[allow(clippy::cast_precision_loss, clippy::cast_possible_truncation)]
fn write_speech_wav(path: &Path) {
    let spec = hound::WavSpec {
        channels: 1,
        sample_rate: 8_000,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::create(path, spec).unwrap();
    for index in 0..4_000 {
        let time = index as f32 / 8_000.0;
        writer
            .write_sample((5_000.0 * (2.0 * PI * 400.0 * time).sin()) as i16)
            .unwrap();
    }
    writer.finalize().unwrap();
}

#[tokio::test]
async fn fake_phone_completes_a_call_and_writes_what_it_heard() {
    let mut mock = MockGemini::start().await;
    let bridge = start_bridge(&mock.url, &[]).await;
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR"));
    let speech = folder.join("fake-phone-speech.wav");
    let heard = folder.join("fake-phone-heard.wav");
    write_speech_wav(&speech);
    let _ = std::fs::remove_file(&heard);

    let child = Command::new(env!("CARGO_BIN_EXE_fake-phone"))
        .args(["--bridge", &bridge.http, "--tail-secs", "4"])
        .arg("--wav")
        .arg(&speech)
        .arg("--out")
        .arg(&heard)
        .env("VOICE_SECRET", SECRET)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .unwrap();

    let mut model = mock.next_connection().await;
    assert!(model.next_message().await.get("setup").is_some());
    assert!(model.next_message().await.get("clientContent").is_some());
    model.send_audio(200);
    while !is_audio(&model.next_message().await) {}
    // The WAV has 500 ms of speech; answer after it ends.
    tokio::time::sleep(Duration::from_millis(800)).await;
    model.send_audio(200);
    model.send(
        &json!({"toolCall": {"functionCalls": [{"id": "c1", "name": "report_outcome",
        "args": {"reached_person": true, "summary": "Test call."}}]}}),
    );

    let output = timeout(
        Duration::from_secs(10),
        tokio::task::spawn_blocking(move || child.wait_with_output()),
    )
    .await
    .expect("fake-phone did not finish")
    .unwrap()
    .unwrap();
    let stdout = String::from_utf8_lossy(&output.stdout);
    println!("{stdout}");
    assert!(
        output.status.success(),
        "stdout: {stdout}\nstderr: {}",
        String::from_utf8_lossy(&output.stderr)
    );
    assert!(stdout.contains("greeting delay: "), "{stdout}");
    assert!(stdout.contains("answer gaps: ["), "{stdout}");
    assert!(stdout.contains("\"status\": \"ended\""), "{stdout}");

    let reader = hound::WavReader::open(&heard).unwrap();
    assert_eq!(reader.spec().sample_rate, 8_000);
    assert_eq!(reader.spec().channels, 1);
    let loud = reader
        .into_samples::<i16>()
        .filter(|sample| sample.as_ref().unwrap().unsigned_abs() > 2_000)
        .count();
    assert!(
        loud > 1_000,
        "the agent's audio was played, {loud} loud samples"
    );
}

#[test]
fn fake_phone_rejects_a_wav_in_the_wrong_format_and_shows_afconvert() {
    let folder = Path::new(env!("CARGO_TARGET_TMPDIR"));
    let wrong = folder.join("fake-phone-wrong.wav");
    let spec = hound::WavSpec {
        channels: 2,
        sample_rate: 44_100,
        bits_per_sample: 16,
        sample_format: hound::SampleFormat::Int,
    };
    let mut writer = hound::WavWriter::create(&wrong, spec).unwrap();
    writer.write_sample(0_i16).unwrap();
    writer.write_sample(0_i16).unwrap();
    writer.finalize().unwrap();

    let output = Command::new(env!("CARGO_BIN_EXE_fake-phone"))
        .args(["--bridge", "http://127.0.0.1:9", "--out", "/dev/null"])
        .arg("--wav")
        .arg(&wrong)
        .env("VOICE_SECRET", SECRET)
        .output()
        .unwrap();
    assert!(!output.status.success());
    let stderr = String::from_utf8_lossy(&output.stderr);
    assert!(
        stderr.contains("afconvert -f WAVE -d LEI16@8000 -c 1"),
        "{stderr}"
    );
}
