use std::process::ExitCode;

use pariti_bridge::{Config, serve};
use tokio::net::TcpListener;
use tracing::{error, info};
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> ExitCode {
    tracing_subscriber::fmt()
        .with_env_filter(
            EnvFilter::try_from_default_env().unwrap_or_else(|_| EnvFilter::new("info")),
        )
        .init();
    let config = match Config::from_env() {
        Ok(config) => config,
        Err(problem) => {
            error!("cannot start: {problem}");
            return ExitCode::FAILURE;
        }
    };
    let listener = match TcpListener::bind(config.listen_addr()).await {
        Ok(listener) => listener,
        Err(problem) => {
            error!("cannot listen on {}: {problem}", config.listen_addr());
            return ExitCode::FAILURE;
        }
    };
    tokio::select! {
        result = serve(config, listener) => {
            if let Err(problem) = result {
                error!("server stopped: {problem}");
                return ExitCode::FAILURE;
            }
        }
        _ = tokio::signal::ctrl_c() => info!("interrupted; stopping"),
    }
    ExitCode::SUCCESS
}
