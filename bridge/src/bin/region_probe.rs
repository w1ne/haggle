//! Measures network time from this host to Gemini and to Twilio, to choose where to
//! run the bridge.

use std::future::Future;
use std::process::ExitCode;
use std::time::{Duration, Instant};

use clap::Parser;
use pariti_bridge::Secret;
use pariti_bridge::config::{DEFAULT_GEMINI_MODEL, DEFAULT_GEMINI_WS_URL};
use pariti_bridge::gemini::GeminiConnector;
use serde_json::json;
use tokio::net::{TcpStream, lookup_host};

const REQUEST_TIMEOUT: Duration = Duration::from_secs(10);

#[derive(Parser)]
#[command(
    name = "region-probe",
    version,
    about = "Prints TCP connect time and HTTPS request time (cold and warm) to the Gemini and \
             Twilio API hosts: min, p50 and max over N runs.",
    long_about = "Prints TCP connect time and HTTPS request time (cold and warm) to the Gemini and \
                  Twilio API hosts: min, p50 and max over N runs.\n\n\
                  With GEMINI_API_KEY set it also times WebSocket open to setupComplete \
                  (GEMINI_WS_URL and GEMINI_MODEL are read when set)."
)]
struct Arguments {
    /// Number of runs per measurement.
    #[arg(long, default_value_t = 5)]
    runs: usize,
    /// Gemini API host.
    #[arg(long, default_value = "generativelanguage.googleapis.com")]
    gemini_host: String,
    /// Twilio API host; use api.dublin.ie1.twilio.com for the IE1 region.
    #[arg(long, default_value = "api.twilio.com")]
    twilio_host: String,
}

#[tokio::main(flavor = "current_thread")]
async fn main() -> ExitCode {
    let arguments = Arguments::parse();
    if arguments.runs == 0 {
        eprintln!("region-probe: --runs must be at least 1");
        return ExitCode::FAILURE;
    }
    for host in [&arguments.gemini_host, &arguments.twilio_host] {
        probe_host(host, arguments.runs).await;
    }
    if let Some(key) = std::env::var("GEMINI_API_KEY")
        .ok()
        .filter(|key| !key.is_empty())
    {
        probe_gemini_setup(Secret::new(key), arguments.runs).await;
    } else {
        println!("GEMINI_API_KEY not set: skipping the Live session setup timing");
    }
    ExitCode::SUCCESS
}

async fn probe_host(host: &str, runs: usize) {
    println!("{host}");
    print_line("TCP connect", measure(runs, || tcp_connect(host)).await);
    let url = format!("https://{host}/");
    print_line(
        "HTTPS request, cold",
        measure(runs, || cold_request(&url)).await,
    );
    let warm_client = http_client();
    let _ = request(&warm_client, &url).await;
    print_line(
        "HTTPS request, warm",
        measure(runs, || request(&warm_client, &url)).await,
    );
}

async fn probe_gemini_setup(key: Secret, runs: usize) {
    let url = std::env::var("GEMINI_WS_URL").unwrap_or_else(|_| DEFAULT_GEMINI_WS_URL.to_owned());
    let model = std::env::var("GEMINI_MODEL").unwrap_or_else(|_| DEFAULT_GEMINI_MODEL.to_owned());
    let connector = match GeminiConnector::new(&url, key) {
        Ok(connector) => connector,
        Err(error) => {
            println!("Gemini Live: {error}");
            return;
        }
    };
    let setup = json!({"setup": {
        "model": format!("models/{model}"),
        "generationConfig": {"responseModalities": ["AUDIO"]}
    }})
    .to_string();
    println!("Gemini Live ({model})");
    let open = || async {
        let session = connector
            .open(&setup)
            .await
            .map_err(|error| error.to_string())?;
        session.close().await;
        Ok(())
    };
    print_line("WebSocket open to setupComplete", measure(runs, open).await);
}

async fn tcp_connect(host: &str) -> Result<(), String> {
    let address = lookup_host((host, 443))
        .await
        .map_err(|error| format!("DNS: {error}"))?
        .next()
        .ok_or_else(|| "DNS: no address".to_owned())?;
    TcpStream::connect(address)
        .await
        .map(drop)
        .map_err(|error| format!("connect: {error}"))
}

fn http_client() -> reqwest::Client {
    reqwest::Client::builder()
        .timeout(REQUEST_TIMEOUT)
        .build()
        .unwrap_or_default()
}

async fn cold_request(url: &str) -> Result<(), String> {
    request(&http_client(), url).await
}

/// Any HTTP status counts: the time to an answer is what is measured.
async fn request(client: &reqwest::Client, url: &str) -> Result<(), String> {
    client
        .get(url)
        .send()
        .await
        .map(drop)
        .map_err(|error| error.without_url().to_string())
}

async fn measure<F, Fut>(runs: usize, mut step: F) -> Result<Vec<Duration>, String>
where
    F: FnMut() -> Fut,
    Fut: Future<Output = Result<(), String>>,
{
    let mut durations = Vec::with_capacity(runs);
    for _ in 0..runs {
        let started = Instant::now();
        step().await?;
        durations.push(started.elapsed());
    }
    durations.sort();
    Ok(durations)
}

fn print_line(label: &str, result: Result<Vec<Duration>, String>) {
    match result {
        Ok(durations) => {
            let (Some(min), Some(max)) = (durations.first(), durations.last()) else {
                return;
            };
            let p50 = durations.get(durations.len() / 2).unwrap_or(min);
            println!(
                "  {label:<34} min {:>7.1} ms  p50 {:>7.1} ms  max {:>7.1} ms  ({} runs)",
                millis(*min),
                millis(*p50),
                millis(*max),
                durations.len()
            );
        }
        Err(error) => println!("  {label:<34} failed: {error}"),
    }
}

fn millis(duration: Duration) -> f64 {
    duration.as_secs_f64() * 1_000.0
}
