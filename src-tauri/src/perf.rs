use std::sync::OnceLock;
#[cfg(test)]
use std::time::Instant;

static ENABLED: OnceLock<bool> = OnceLock::new();

pub(crate) fn enabled() -> bool {
    *ENABLED.get_or_init(|| {
        std::env::var_os("ARC_PERF_LOG").is_some_and(|value| !value.is_empty() && value != "0")
    })
}

pub(crate) fn mark(name: &str) {
    if enabled() {
        eprintln!("[perf] mark={name} ms={}", crate::agent::ids::now_millis());
    }
}

#[cfg(test)]
pub(crate) struct PerfSamples {
    samples: Vec<f64>,
}

#[cfg(test)]
impl PerfSamples {
    pub(crate) fn new() -> Self {
        Self {
            samples: Vec::new(),
        }
    }

    pub(crate) fn time<T>(&mut self, task: impl FnOnce() -> T) -> T {
        let started = Instant::now();
        let value = task();
        self.samples.push(started.elapsed().as_secs_f64() * 1000.0);
        value
    }

    pub(crate) fn report(
        self,
        suite: &str,
        label: &str,
        path: &str,
        warmups: usize,
        iterations: usize,
    ) {
        let mut samples = self.samples;
        if samples.len() > warmups {
            samples.drain(0..warmups.min(samples.len()));
        }
        if samples.len() > iterations {
            samples.truncate(iterations);
        }
        if samples.is_empty() {
            return;
        }
        samples.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
        let count = samples.len();
        let median = if count % 2 == 1 {
            samples[count / 2]
        } else {
            (samples[count / 2 - 1] + samples[count / 2]) / 2.0
        };
        let p95 = samples[(count as f64 * 0.95).ceil().max(1.0) as usize - 1];
        let min = samples[0];
        let max = samples[count - 1];
        let spread = if median == 0.0 {
            0.0
        } else {
            (max - min) / median
        };
        let payload = serde_json::json!({
            "suite": suite,
            "label": label,
            "unit": "ms",
            "samples": count,
            "median": median,
            "p95": p95,
            "min": min,
            "max": max,
            "spread": spread,
            "path": path,
        });
        println!("PERF_RESULT {payload}");
    }
}
