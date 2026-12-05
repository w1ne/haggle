//! 24 kHz to 8 kHz: a low-pass FIR filter, then every third sample.

use std::f32::consts::PI;
use std::sync::LazyLock;

const FACTOR: usize = 3;
const TAPS: usize = 63;
const HISTORY: usize = TAPS - 1;
const INPUT_RATE_HZ: f32 = 24_000.0;
/// Below the 4 kHz limit of the 8 kHz output, so the filter's transition band ends
/// near 4.4 kHz and little energy folds back into the phone band.
const CUTOFF_HZ: f32 = 3_300.0;

static COEFFICIENTS: LazyLock<[f32; TAPS]> = LazyLock::new(design_low_pass);

/// Windowed-sinc low-pass filter (Blackman window), normalised to unity gain at 0 Hz.
#[allow(clippy::cast_precision_loss)] // indices below 64 are exact in f32
fn design_low_pass() -> [f32; TAPS] {
    let mut taps = [0.0_f32; TAPS];
    let middle = (TAPS - 1) as f32 / 2.0;
    let normalised_cutoff = CUTOFF_HZ / INPUT_RATE_HZ;
    let last = (TAPS - 1) as f32;
    for (index, tap) in taps.iter_mut().enumerate() {
        let position = index as f32;
        let offset = position - middle;
        let sinc = if offset == 0.0 {
            2.0 * normalised_cutoff
        } else {
            (2.0 * PI * normalised_cutoff * offset).sin() / (PI * offset)
        };
        let window = 0.42 - 0.5 * (2.0 * PI * position / last).cos()
            + 0.08 * (4.0 * PI * position / last).cos();
        *tap = sinc * window;
    }
    let sum: f32 = taps.iter().sum();
    for tap in &mut taps {
        *tap /= sum;
    }
    taps
}

/// Keeps the filter history between chunks, so the output does not depend on how
/// the input was cut into chunks.
pub struct Decimator {
    /// The last `HISTORY` samples already seen, then the new ones.
    window: Vec<f32>,
    /// Index in `window` of the input sample that produces the next output sample.
    next: usize,
}

impl Default for Decimator {
    fn default() -> Self {
        Self::new()
    }
}

impl Decimator {
    #[must_use]
    pub fn new() -> Self {
        let mut window = Vec::with_capacity(HISTORY + 4_800);
        window.resize(HISTORY, 0.0);
        Self {
            window,
            next: HISTORY,
        }
    }

    /// Forgets the history, as if no audio came before.
    pub fn reset(&mut self) {
        self.window.clear();
        self.window.resize(HISTORY, 0.0);
        self.next = HISTORY;
    }

    /// Appends the 8 kHz samples for `input` (24 kHz) to `output`.
    pub fn process(&mut self, input: &[i16], output: &mut Vec<i16>) {
        self.window
            .extend(input.iter().map(|&sample| f32::from(sample)));
        let coefficients = &*COEFFICIENTS;
        while let Some(segment) = self.window.get(self.next - HISTORY..=self.next) {
            output.push(to_sample(dot(coefficients, segment)));
            self.next += FACTOR;
        }
        let consumed = (self.next - HISTORY).min(self.window.len());
        self.window.drain(..consumed);
        self.next -= consumed;
    }
}

/// The taps are symmetric, so the forward dot product equals the convolution.
fn dot(coefficients: &[f32; TAPS], segment: &[f32]) -> f32 {
    coefficients
        .iter()
        .zip(segment)
        .map(|(coefficient, sample)| coefficient * sample)
        .sum()
}

#[allow(clippy::cast_possible_truncation)] // clamped to the i16 range first
fn to_sample(value: f32) -> i16 {
    value
        .round()
        .clamp(f32::from(i16::MIN), f32::from(i16::MAX)) as i16
}

#[cfg(test)]
mod tests {
    use super::*;

    #[allow(clippy::cast_precision_loss, clippy::cast_possible_truncation)]
    fn tone(frequency_hz: f32, amplitude: f32, samples: usize) -> Vec<i16> {
        (0..samples)
            .map(|index| {
                let time = index as f32 / INPUT_RATE_HZ;
                (amplitude * (2.0 * PI * frequency_hz * time).sin()) as i16
            })
            .collect()
    }

    #[allow(clippy::cast_precision_loss, clippy::cast_possible_truncation)]
    fn rms(samples: &[i16]) -> f32 {
        let sum: f64 = samples.iter().map(|&s| f64::from(s) * f64::from(s)).sum();
        (sum / samples.len() as f64).sqrt() as f32
    }

    fn decimate_once(input: &[i16]) -> Vec<i16> {
        let mut decimator = Decimator::new();
        let mut output = Vec::new();
        decimator.process(input, &mut output);
        output
    }

    #[test]
    fn output_has_one_third_of_the_samples() {
        assert_eq!(decimate_once(&vec![0; 2_400]).len(), 800);
    }

    #[test]
    fn a_1_khz_tone_passes() {
        let input = tone(1_000.0, 10_000.0, 24_000);
        let output = decimate_once(&input);
        // Skip the filter's start-up.
        let ratio = rms(&output[100..]) / rms(&input[300..]);
        assert!((0.97..1.03).contains(&ratio), "gain {ratio}");
    }

    #[test]
    fn a_6_khz_tone_is_attenuated() {
        let input = tone(6_000.0, 10_000.0, 24_000);
        let output = decimate_once(&input);
        let ratio = rms(&output[100..]) / rms(&input[300..]);
        assert!(ratio < 0.01, "gain {ratio}");
    }

    #[test]
    fn chunked_input_gives_the_same_output_as_one_shot_input() {
        let mut input = tone(1_000.0, 8_000.0, 4_801);
        input.extend(tone(2_700.0, 5_000.0, 3_000));
        let one_shot = decimate_once(&input);

        for chunk_sizes in [&[1_usize][..], &[2], &[7, 1, 333], &[480], &[4_000, 5]] {
            let mut decimator = Decimator::new();
            let mut output = Vec::new();
            let mut rest = input.as_slice();
            let mut sizes = chunk_sizes.iter().cycle();
            while !rest.is_empty() {
                let size = (*sizes.next().unwrap()).min(rest.len());
                let (chunk, tail) = rest.split_at(size);
                decimator.process(chunk, &mut output);
                rest = tail;
            }
            assert_eq!(output, one_shot, "chunk sizes {chunk_sizes:?}");
        }
    }

    #[test]
    fn reset_forgets_the_history() {
        let mut decimator = Decimator::new();
        let mut ignored = Vec::new();
        decimator.process(&tone(1_000.0, 9_000.0, 1_000), &mut ignored);
        decimator.reset();
        let mut output = Vec::new();
        let input = tone(500.0, 3_000.0, 600);
        decimator.process(&input, &mut output);
        assert_eq!(output, decimate_once(&input));
    }
}
