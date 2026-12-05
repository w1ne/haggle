//! End-of-speech detector over 8 kHz PCM. Time is counted in samples, so the result
//! does not depend on when the frames arrive.

const SAMPLE_RATE_HZ: u32 = 8_000;
const FRAME_MS: u32 = 10;
const FRAME_SAMPLES: u32 = SAMPLE_RATE_HZ / 1_000 * FRAME_MS;
const SPEECH_START_MS: u32 = 60;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EndpointEvent {
    /// About 60 ms of frames above the threshold.
    SpeechStart,
    /// `early_end_ms` of silence after speech.
    EarlyEnd,
    /// `commit_ms` of silence after speech.
    Commit,
}

#[derive(Debug, Clone, Copy)]
pub struct EndpointSettings {
    /// Energy threshold on the 16-bit scale.
    pub speech_rms: u16,
    pub early_end_ms: u32,
    pub commit_ms: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum State {
    Quiet {
        loud_frames: u32,
    },
    Speaking {
        quiet_frames: u32,
        /// Loud frames after `EarlyEnd`: speech must last `SPEECH_START_MS` again to count.
        loud_frames: u32,
        early_end_sent: bool,
    },
}

pub struct EndpointDetector {
    /// Sum of squares that a frame must exceed: `speech_rms² × FRAME_SAMPLES`.
    loud_energy: u64,
    start_frames: u32,
    early_end_frames: u32,
    commit_frames: u32,
    frame_energy: u64,
    frame_filled: u32,
    state: State,
}

impl EndpointDetector {
    #[must_use]
    pub fn new(settings: EndpointSettings) -> Self {
        let rms = u64::from(settings.speech_rms);
        Self {
            loud_energy: rms * rms * u64::from(FRAME_SAMPLES),
            start_frames: frames_for(SPEECH_START_MS),
            early_end_frames: frames_for(settings.early_end_ms),
            commit_frames: frames_for(settings.commit_ms),
            frame_energy: 0,
            frame_filled: 0,
            state: State::Quiet { loud_frames: 0 },
        }
    }

    /// Appends the events that `samples` cause to `events`, in order.
    pub fn push(&mut self, samples: &[i16], events: &mut Vec<EndpointEvent>) {
        for &sample in samples {
            let value = i64::from(sample);
            self.frame_energy += value.unsigned_abs() * value.unsigned_abs();
            self.frame_filled += 1;
            if self.frame_filled == FRAME_SAMPLES {
                let loud = self.frame_energy > self.loud_energy;
                self.frame_energy = 0;
                self.frame_filled = 0;
                if let Some(event) = self.on_frame(loud) {
                    events.push(event);
                }
            }
        }
    }

    fn on_frame(&mut self, loud: bool) -> Option<EndpointEvent> {
        match self.state {
            State::Quiet { loud_frames } => self.on_quiet_state_frame(loud, loud_frames),
            State::Speaking {
                quiet_frames,
                loud_frames,
                early_end_sent: false,
            } => self.on_speaking_frame(loud, quiet_frames, loud_frames),
            State::Speaking {
                quiet_frames,
                loud_frames,
                early_end_sent: true,
            } => self.on_trailing_silence_frame(loud, quiet_frames, loud_frames),
        }
    }

    fn on_quiet_state_frame(&mut self, loud: bool, loud_frames: u32) -> Option<EndpointEvent> {
        let loud_frames = if loud { loud_frames + 1 } else { 0 };
        if loud_frames >= self.start_frames {
            self.state = speaking();
            return Some(EndpointEvent::SpeechStart);
        }
        self.state = State::Quiet { loud_frames };
        None
    }

    fn on_speaking_frame(
        &mut self,
        loud: bool,
        quiet_frames: u32,
        loud_frames: u32,
    ) -> Option<EndpointEvent> {
        let quiet_frames = if loud { 0 } else { quiet_frames + 1 };
        let early_end_sent = quiet_frames >= self.early_end_frames;
        self.state = State::Speaking {
            quiet_frames,
            loud_frames,
            early_end_sent,
        };
        early_end_sent.then_some(EndpointEvent::EarlyEnd)
    }

    fn on_trailing_silence_frame(
        &mut self,
        loud: bool,
        quiet_frames: u32,
        loud_frames: u32,
    ) -> Option<EndpointEvent> {
        if loud {
            let loud_frames = loud_frames + 1;
            if loud_frames >= self.start_frames {
                self.state = speaking();
                return Some(EndpointEvent::SpeechStart);
            }
            self.state = State::Speaking {
                quiet_frames,
                loud_frames,
                early_end_sent: true,
            };
            return None;
        }
        let quiet_frames = quiet_frames + 1;
        if quiet_frames >= self.commit_frames {
            self.state = State::Quiet { loud_frames: 0 };
            return Some(EndpointEvent::Commit);
        }
        self.state = State::Speaking {
            quiet_frames,
            loud_frames: 0,
            early_end_sent: true,
        };
        None
    }
}

fn speaking() -> State {
    State::Speaking {
        quiet_frames: 0,
        loud_frames: 0,
        early_end_sent: false,
    }
}

fn frames_for(milliseconds: u32) -> u32 {
    milliseconds.div_ceil(FRAME_MS).max(1)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SETTINGS: EndpointSettings = EndpointSettings {
        speech_rms: 700,
        early_end_ms: 150,
        commit_ms: 280,
    };

    /// Samples for `milliseconds` of a square wave at `level`, or silence for 0.
    fn burst(level: i16, milliseconds: usize) -> Vec<i16> {
        (0..milliseconds * 8)
            .map(|index| if index % 2 == 0 { level } else { -level })
            .collect()
    }

    /// Events with the time (ms) of the frame that caused them.
    fn timed_events(
        detector: &mut EndpointDetector,
        samples: &[i16],
    ) -> Vec<(usize, EndpointEvent)> {
        let mut timed = Vec::new();
        let mut events = Vec::new();
        for (index, frame) in samples.chunks(80).enumerate() {
            detector.push(frame, &mut events);
            timed.extend(events.drain(..).map(|event| ((index + 1) * 10, event)));
        }
        timed
    }

    #[test]
    fn a_burst_then_silence_gives_start_early_end_and_commit() {
        let mut signal = burst(0, 100);
        signal.extend(burst(3_000, 300));
        signal.extend(burst(0, 400));
        let mut detector = EndpointDetector::new(SETTINGS);
        let events = timed_events(&mut detector, &signal);
        assert_eq!(
            events,
            vec![
                (160, EndpointEvent::SpeechStart),
                (550, EndpointEvent::EarlyEnd),
                (680, EndpointEvent::Commit),
            ]
        );
    }

    #[test]
    fn a_short_click_is_not_speech() {
        let mut signal = burst(0, 50);
        signal.extend(burst(20_000, 30));
        signal.extend(burst(0, 500));
        let mut detector = EndpointDetector::new(SETTINGS);
        assert_eq!(timed_events(&mut detector, &signal), Vec::new());
    }

    #[test]
    fn quiet_noise_below_the_threshold_is_not_speech() {
        let signal = burst(500, 1_000);
        let mut detector = EndpointDetector::new(SETTINGS);
        assert_eq!(timed_events(&mut detector, &signal), Vec::new());
    }

    #[test]
    fn speech_that_resumes_before_the_commit_starts_again() {
        let mut signal = burst(3_000, 200);
        signal.extend(burst(0, 200));
        signal.extend(burst(3_000, 100));
        signal.extend(burst(0, 300));
        let mut detector = EndpointDetector::new(SETTINGS);
        let kinds: Vec<EndpointEvent> = timed_events(&mut detector, &signal)
            .into_iter()
            .map(|(_, event)| event)
            .collect();
        assert_eq!(
            kinds,
            vec![
                EndpointEvent::SpeechStart,
                EndpointEvent::EarlyEnd,
                EndpointEvent::SpeechStart,
                EndpointEvent::EarlyEnd,
                EndpointEvent::Commit,
            ]
        );
    }

    #[test]
    fn a_short_pause_inside_speech_is_ignored() {
        let mut signal = burst(3_000, 200);
        signal.extend(burst(0, 100));
        signal.extend(burst(3_000, 200));
        let mut detector = EndpointDetector::new(SETTINGS);
        let kinds: Vec<EndpointEvent> = timed_events(&mut detector, &signal)
            .into_iter()
            .map(|(_, event)| event)
            .collect();
        assert_eq!(kinds, vec![EndpointEvent::SpeechStart]);
    }

    #[test]
    fn results_do_not_depend_on_chunk_size() {
        let mut signal = burst(0, 80);
        signal.extend(burst(4_000, 250));
        signal.extend(burst(0, 350));
        let mut whole = Vec::new();
        EndpointDetector::new(SETTINGS).push(&signal, &mut whole);
        let mut chunked = Vec::new();
        let mut detector = EndpointDetector::new(SETTINGS);
        for chunk in signal.chunks(37) {
            detector.push(chunk, &mut chunked);
        }
        assert_eq!(whole, chunked);
        assert_eq!(whole.len(), 3);
    }
}
