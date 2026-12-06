use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{FromSample, SampleFormat, SizedSample, StreamConfig};
use std::sync::mpsc::{channel, sync_channel, Sender};
use std::thread::{self, JoinHandle};

pub(crate) const TARGET_RATE: u32 = 16_000;

pub(crate) fn downmix(interleaved: &[f32], channels: usize) -> Vec<f32> {
    if channels <= 1 {
        return interleaved.to_vec();
    }
    interleaved
        .chunks(channels)
        .map(|frame| frame.iter().sum::<f32>() / frame.len() as f32)
        .collect()
}

pub(crate) struct Resampler {
    step: f64,
    position: f64,
    previous: Option<f32>,
}

impl Resampler {
    pub(crate) fn new(source_rate: u32) -> Self {
        Self {
            step: f64::from(source_rate) / f64::from(TARGET_RATE),
            position: 0.0,
            previous: None,
        }
    }

    pub(crate) fn process(&mut self, input: &[f32]) -> Vec<f32> {
        if (self.step - 1.0).abs() < f64::EPSILON || input.is_empty() {
            return input.to_vec();
        }
        let mut frame = Vec::with_capacity(input.len() + 1);
        frame.extend(self.previous);
        frame.extend_from_slice(input);
        let last = (frame.len() - 1) as f64;
        let mut output = Vec::with_capacity((input.len() as f64 / self.step) as usize + 1);
        while self.position <= last {
            let base = self.position.floor() as usize;
            let fraction = (self.position - base as f64) as f32;
            let left = frame[base];
            let right = frame.get(base + 1).copied().unwrap_or(left);
            output.push(left + (right - left) * fraction);
            self.position += self.step;
        }
        self.position -= last;
        self.previous = frame.last().copied();
        output
    }
}

pub(crate) struct Capture {
    stop: Sender<()>,
    thread: Option<JoinHandle<()>>,
}

impl Capture {
    pub(crate) fn stop(mut self) {
        self.shutdown();
    }

    fn shutdown(&mut self) {
        let _ = self.stop.send(());
        if let Some(thread) = self.thread.take() {
            let _ = thread.join();
        }
    }
}

impl Drop for Capture {
    fn drop(&mut self) {
        self.shutdown();
    }
}

fn device_error(error: cpal::Error) -> String {
    match error.kind() {
        cpal::ErrorKind::PermissionDenied => {
            "Microphone access was denied. Allow Arc to use the microphone in system settings."
                .to_string()
        }
        cpal::ErrorKind::DeviceNotAvailable | cpal::ErrorKind::DeviceChanged => {
            "The microphone was disconnected.".to_string()
        }
        cpal::ErrorKind::DeviceBusy => "The microphone is in use by another app.".to_string(),
        _ => format!("Microphone error: {error}"),
    }
}

fn build_stream<T>(
    device: &cpal::Device,
    config: StreamConfig,
    on_samples: impl Fn(Vec<f32>) + Send + 'static,
    on_error: impl Fn(String) + Send + 'static,
) -> Result<cpal::Stream, cpal::Error>
where
    T: SizedSample,
    f32: FromSample<T>,
{
    let channels = usize::from(config.channels);
    let mut resampler = Resampler::new(config.sample_rate);
    device.build_input_stream::<T, _, _>(
        config,
        move |data: &[T], _| {
            let floats: Vec<f32> = data.iter().map(|s| s.to_sample::<f32>()).collect();
            let samples = resampler.process(&downmix(&floats, channels));
            if !samples.is_empty() {
                on_samples(samples);
            }
        },
        move |error| on_error(device_error(error)),
        None,
    )
}

fn open_stream(
    on_samples: impl Fn(Vec<f32>) + Send + 'static,
    on_error: impl Fn(String) + Send + 'static,
) -> Result<cpal::Stream, String> {
    let device = cpal::default_host()
        .default_input_device()
        .ok_or_else(|| "No microphone found. Connect one and try again.".to_string())?;
    let supported = device.default_input_config().map_err(device_error)?;
    let format = supported.sample_format();
    let config = supported.config();
    let stream = match format {
        SampleFormat::F32 => build_stream::<f32>(&device, config, on_samples, on_error),
        SampleFormat::F64 => build_stream::<f64>(&device, config, on_samples, on_error),
        SampleFormat::I8 => build_stream::<i8>(&device, config, on_samples, on_error),
        SampleFormat::I16 => build_stream::<i16>(&device, config, on_samples, on_error),
        SampleFormat::I32 => build_stream::<i32>(&device, config, on_samples, on_error),
        SampleFormat::U8 => build_stream::<u8>(&device, config, on_samples, on_error),
        SampleFormat::U16 => build_stream::<u16>(&device, config, on_samples, on_error),
        other => return Err(format!("Unsupported microphone sample format: {other}")),
    }
    .map_err(device_error)?;
    stream.play().map_err(device_error)?;
    Ok(stream)
}

pub(crate) fn start(
    on_samples: impl Fn(Vec<f32>) + Send + 'static,
    on_error: impl Fn(String) + Send + 'static,
) -> Result<Capture, String> {
    let (ready_tx, ready_rx) = sync_channel::<Result<(), String>>(1);
    let (stop_tx, stop_rx) = channel::<()>();
    let thread = thread::Builder::new()
        .name("arc-stt-capture".to_string())
        .spawn(move || match open_stream(on_samples, on_error) {
            Ok(stream) => {
                let _ = ready_tx.send(Ok(()));
                let _ = stop_rx.recv();
                drop(stream);
            }
            Err(error) => {
                let _ = ready_tx.send(Err(error));
            }
        })
        .map_err(|error| format!("Could not start the microphone: {error}"))?;
    let capture = Capture {
        stop: stop_tx,
        thread: Some(thread),
    };
    match ready_rx.recv() {
        Ok(Ok(())) => Ok(capture),
        Ok(Err(error)) => Err(error),
        Err(_) => Err("The microphone stopped unexpectedly.".to_string()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn downmixes_interleaved_frames() {
        assert_eq!(downmix(&[1.0, 3.0, -1.0, 1.0], 2), vec![2.0, 0.0]);
        assert_eq!(downmix(&[0.5, 0.25], 1), vec![0.5, 0.25]);
    }

    #[test]
    fn keeps_16k_input_unchanged() {
        let mut resampler = Resampler::new(16_000);
        assert_eq!(resampler.process(&[0.1, 0.2, 0.3]), vec![0.1, 0.2, 0.3]);
    }

    #[test]
    fn downsamples_48k_across_chunks() {
        let mut resampler = Resampler::new(48_000);
        let input: Vec<f32> = (0..4800).map(|i| i as f32).collect();
        let mut output = Vec::new();
        for chunk in input.chunks(441) {
            output.extend(resampler.process(chunk));
        }
        assert!((output.len() as i64 - 1600).abs() <= 1, "{}", output.len());
        for (index, value) in output.iter().enumerate() {
            assert!(
                (value - (index * 3) as f32).abs() < 1e-3,
                "{index}: {value}"
            );
        }
    }

    #[test]
    fn upsamples_8k_with_interpolation() {
        let mut resampler = Resampler::new(8_000);
        let mut output = resampler.process(&[0.0, 1.0]);
        output.extend(resampler.process(&[2.0, 3.0]));
        assert_eq!(output, vec![0.0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0]);
    }
}
