use std::collections::VecDeque;

/// The most recent `capacity` samples.
pub(crate) struct SampleHistory {
    samples: VecDeque<i16>,
    capacity: usize,
}

impl SampleHistory {
    pub(crate) fn new(capacity: usize) -> Self {
        Self {
            samples: VecDeque::with_capacity(capacity + 1_024),
            capacity,
        }
    }

    pub(crate) fn push(&mut self, samples: &[i16]) {
        self.samples.extend(samples);
        let excess = self.samples.len().saturating_sub(self.capacity);
        self.samples.drain(..excess);
    }

    /// Replaces the content of `output` with the stored samples, oldest first.
    pub(crate) fn copy_to(&self, output: &mut Vec<i16>) {
        output.clear();
        output.extend(self.samples.iter().copied());
    }
}

#[cfg(test)]
mod tests {
    use super::SampleHistory;

    #[test]
    fn keeps_only_the_most_recent_samples() {
        let mut history = SampleHistory::new(4);
        history.push(&[1, 2, 3]);
        history.push(&[4, 5, 6]);
        let mut output = vec![9];
        history.copy_to(&mut output);
        assert_eq!(output, vec![3, 4, 5, 6]);
    }
}
