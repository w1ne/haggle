//! Raw 16-bit little-endian PCM, the format Gemini sends and receives.

/// Appends the samples of `bytes` to `samples`. A trailing odd byte is ignored; the
/// caller keeps it for the next chunk.
pub(crate) fn samples_from_le_bytes(bytes: &[u8], samples: &mut Vec<i16>) {
    samples.extend(
        bytes
            .as_chunks::<2>()
            .0
            .iter()
            .map(|pair| i16::from_le_bytes(*pair)),
    );
}

/// Appends the little-endian bytes of `samples` to `bytes`.
pub(crate) fn samples_to_le_bytes(samples: &[i16], bytes: &mut Vec<u8>) {
    bytes.reserve(samples.len() * 2);
    for sample in samples {
        bytes.extend_from_slice(&sample.to_le_bytes());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bytes_and_samples_round_trip() {
        let samples = [0_i16, 1, -1, i16::MAX, i16::MIN, 1234];
        let mut bytes = Vec::new();
        samples_to_le_bytes(&samples, &mut bytes);
        assert_eq!(&bytes[..4], &[0, 0, 1, 0]);
        let mut decoded = Vec::new();
        samples_from_le_bytes(&bytes, &mut decoded);
        assert_eq!(decoded, samples);
    }
}
