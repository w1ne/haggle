//! Audio conversion for both directions. Buffers are made once per call and reused.

use base64::DecodeError;
use base64::Engine as _;
use base64::engine::general_purpose::STANDARD;

use crate::audio::{Decimator, mulaw, samples_from_le_bytes};

/// Phone to model: base64 mu-law 8 kHz to PCM16 8 kHz.
pub(crate) struct PhoneAudioIn {
    mulaw: Vec<u8>,
    samples: Vec<i16>,
}

impl PhoneAudioIn {
    pub(crate) fn new() -> Self {
        Self {
            mulaw: Vec::with_capacity(1_024),
            samples: Vec::with_capacity(1_024),
        }
    }

    pub(crate) fn decode(&mut self, payload_base64: &str) -> Result<(), DecodeError> {
        self.mulaw.clear();
        self.samples.clear();
        STANDARD.decode_vec(payload_base64, &mut self.mulaw)?;
        mulaw::decode_into(&self.mulaw, &mut self.samples);
        Ok(())
    }

    /// The samples of the last decoded payload.
    pub(crate) fn samples(&self) -> &[i16] {
        &self.samples
    }
}

/// Model to phone: base64 PCM16 24 kHz to mu-law 8 kHz.
pub(crate) struct ModelAudioOut {
    bytes: Vec<u8>,
    /// A sample split across two chunks: its first byte.
    carry: Option<u8>,
    samples_24k: Vec<i16>,
    samples_8k: Vec<i16>,
    mulaw: Vec<u8>,
    decimator: Decimator,
}

impl ModelAudioOut {
    pub(crate) fn new() -> Self {
        Self {
            bytes: Vec::with_capacity(16_384),
            carry: None,
            samples_24k: Vec::with_capacity(8_192),
            samples_8k: Vec::with_capacity(4_096),
            mulaw: Vec::with_capacity(4_096),
            decimator: Decimator::new(),
        }
    }

    /// The mu-law bytes for one base64 chunk of model audio.
    pub(crate) fn convert(&mut self, data_base64: &str) -> Result<&[u8], DecodeError> {
        self.bytes.clear();
        self.bytes.extend(self.carry.take());
        STANDARD.decode_vec(data_base64, &mut self.bytes)?;
        if self.bytes.len() % 2 == 1 {
            self.carry = self.bytes.pop();
        }
        self.samples_24k.clear();
        samples_from_le_bytes(&self.bytes, &mut self.samples_24k);
        self.samples_8k.clear();
        self.decimator
            .process(&self.samples_24k, &mut self.samples_8k);
        self.mulaw.clear();
        mulaw::encode_into(&self.samples_8k, &mut self.mulaw);
        Ok(&self.mulaw)
    }

    /// Starts a new stream: the next audio does not continue the previous one.
    pub(crate) fn reset(&mut self) {
        self.carry = None;
        self.decimator.reset();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::audio::samples_to_le_bytes;

    #[test]
    fn phone_payload_decodes_to_pcm() {
        let mut input = PhoneAudioIn::new();
        input.decode(&STANDARD.encode([0xff, 0x80])).unwrap();
        assert_eq!(input.samples(), &[0, 32_124]);
        assert!(input.decode("%%%").is_err());
    }

    #[test]
    #[allow(clippy::cast_possible_truncation)] // values stay within ±1000
    fn odd_byte_chunks_give_the_same_audio_as_one_chunk() {
        let samples: Vec<i16> = (0..2_400)
            .map(|i| ((i * 37) % 2_000 - 1_000) as i16)
            .collect();
        let mut bytes = Vec::new();
        samples_to_le_bytes(&samples, &mut bytes);

        let mut whole = ModelAudioOut::new();
        let expected = whole.convert(&STANDARD.encode(&bytes)).unwrap().to_vec();

        let mut split = ModelAudioOut::new();
        let (first, second) = bytes.split_at(1_001);
        let mut actual = split.convert(&STANDARD.encode(first)).unwrap().to_vec();
        actual.extend_from_slice(split.convert(&STANDARD.encode(second)).unwrap());
        assert_eq!(actual, expected);
        assert_eq!(expected.len(), 800);
    }
}
