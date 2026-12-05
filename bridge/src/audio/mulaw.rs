//! G.711 mu-law, the format of the phone line (8 kHz, one byte per sample).

const BIAS: i32 = 0x84;
const CLIP: i32 = 32_635;

static DECODE_TABLE: [i16; 256] = build_decode_table();

#[allow(clippy::cast_possible_truncation)] // every entry is within ±32124
const fn build_decode_table() -> [i16; 256] {
    let mut table = [0_i16; 256];
    let mut index = 0;
    while index < 256 {
        let code = !(index as u8);
        let magnitude = ((((code & 0x0f) as i32) << 3) + BIAS) << ((code & 0x70) >> 4);
        table[index] = if code & 0x80 == 0 {
            (magnitude - BIAS) as i16
        } else {
            (BIAS - magnitude) as i16
        };
        index += 1;
    }
    table
}

#[must_use]
#[inline]
pub fn decode(code: u8) -> i16 {
    DECODE_TABLE[usize::from(code)]
}

#[must_use]
#[allow(clippy::cast_possible_truncation, clippy::cast_sign_loss)] // the result is masked to 8 bits
pub fn encode(sample: i16) -> u8 {
    let value = i32::from(sample);
    let sign = if value < 0 { 0x80 } else { 0 };
    let magnitude = value.abs().min(CLIP) + BIAS;
    let mut exponent = 7;
    let mut mask = 0x4000;
    while magnitude & mask == 0 && exponent > 0 {
        exponent -= 1;
        mask >>= 1;
    }
    let mantissa = (magnitude >> (exponent + 3)) & 0x0f;
    (!(sign | (exponent << 4) | mantissa) & 0xff) as u8
}

/// Appends the decoded samples of `codes` to `samples`.
pub fn decode_into(codes: &[u8], samples: &mut Vec<i16>) {
    samples.extend(codes.iter().map(|&code| decode(code)));
}

/// Appends the encoded bytes of `samples` to `codes`.
pub fn encode_into(samples: &[i16], codes: &mut Vec<u8>) {
    codes.extend(samples.iter().map(|&sample| encode(sample)));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn known_values() {
        assert_eq!(decode(0xff), 0);
        assert_eq!(decode(0x7f), 0);
        assert_eq!(decode(0x00), -32_124);
        assert_eq!(decode(0x80), 32_124);
        assert_eq!(encode(0), 0xff);
        assert_eq!(encode(i16::MAX), 0x80);
        assert_eq!(encode(i16::MIN), 0x00);
    }

    #[test]
    fn every_code_survives_a_round_trip() {
        for code in 0..=u8::MAX {
            let sample = decode(code);
            assert_eq!(decode(encode(sample)), sample, "code {code:#04x}");
        }
    }

    #[test]
    fn encoding_error_is_small_relative_to_the_sample() {
        for sample in (-32_000_i16..32_000).step_by(97) {
            let error = (i32::from(decode(encode(sample))) - i32::from(sample)).abs();
            let allowed = (i32::from(sample).abs() / 16).max(8);
            assert!(error <= allowed, "sample {sample}: error {error}");
        }
    }
}
