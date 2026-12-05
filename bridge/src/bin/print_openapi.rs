//! Writes the OpenAPI description of the bridge's HTTP surface to stdout.
//! Regenerate the committed file with `cargo run --quiet --bin print-openapi > openapi.json`.

use std::io::Write as _;
use std::process::ExitCode;

fn main() -> ExitCode {
    let text = match haggle_bridge::openapi_json() {
        Ok(text) => text,
        Err(error) => {
            eprintln!("print-openapi: {error}");
            return ExitCode::FAILURE;
        }
    };
    if let Err(error) = std::io::stdout().lock().write_all(text.as_bytes()) {
        eprintln!("print-openapi: cannot write to stdout: {error}");
        return ExitCode::FAILURE;
    }
    ExitCode::SUCCESS
}
