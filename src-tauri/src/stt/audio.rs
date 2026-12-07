use super::capture::{downmix, Resampler, TARGET_RATE};
use std::io::Cursor;
use symphonia::core::codecs::audio::AudioDecoderOptions;
use symphonia::core::errors::Error as DecodeError;
use symphonia::core::formats::probe::Hint;
use symphonia::core::formats::{FormatOptions, TrackType};
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;

pub(crate) const MAX_AUDIO_BYTES: usize = 8 * 1024 * 1024;
pub(crate) const MAX_LIVE_CHUNK_SECONDS: usize = 2;
const MAX_DECODED_SECONDS: usize = 15 * 60;
const MIN_SAMPLE_RATE: u32 = 8_000;
const MAX_SAMPLE_RATE: u32 = 96_000;

pub(crate) fn check_rate(rate: u32) -> Result<u32, String> {
    if (MIN_SAMPLE_RATE..=MAX_SAMPLE_RATE).contains(&rate) {
        Ok(rate)
    } else {
        Err(format!("Unsupported audio sample rate: {rate} Hz."))
    }
}

pub(crate) fn check_size(bytes: &[u8]) -> Result<(), String> {
    if bytes.is_empty() {
        return Err("No audio was recorded.".to_string());
    }
    if bytes.len() > MAX_AUDIO_BYTES {
        return Err("The recording is too long. Keep clips under about 4 minutes.".to_string());
    }
    Ok(())
}

pub(crate) fn decode_pcm16(bytes: &[u8]) -> Result<Vec<f32>, String> {
    check_size(bytes)?;
    let (pairs, rest) = bytes.as_chunks::<2>();
    if !rest.is_empty() {
        return Err("The audio data is malformed.".to_string());
    }
    Ok(pairs
        .iter()
        .map(|pair| f32::from(i16::from_le_bytes(*pair)) / 32768.0)
        .collect())
}

fn unreadable() -> String {
    "Arc could not read this recording. Use an AAC (m4a) clip.".to_string()
}

pub(crate) fn decode_m4a(bytes: Vec<u8>) -> Result<(Vec<f32>, u32), String> {
    check_size(&bytes)?;
    let source = MediaSourceStream::new(Box::new(Cursor::new(bytes)), Default::default());
    let mut hint = Hint::new();
    hint.with_extension("m4a");
    let mut format = symphonia::default::get_probe()
        .probe(
            &hint,
            source,
            FormatOptions::default(),
            MetadataOptions::default(),
        )
        .map_err(|_| unreadable())?;
    let track = format
        .default_track(TrackType::Audio)
        .ok_or_else(unreadable)?;
    let track_id = track.id;
    let params = track
        .codec_params
        .as_ref()
        .and_then(|params| params.audio())
        .ok_or_else(unreadable)?;
    let mut decoder = symphonia::default::get_codecs()
        .make_audio_decoder(params, &AudioDecoderOptions::default())
        .map_err(|_| unreadable())?;
    let mut rate = 0;
    let mut mono = Vec::new();
    let mut frame = Vec::<f32>::new();
    loop {
        let packet = match format.next_packet() {
            Ok(Some(packet)) => packet,
            Ok(None) => break,
            Err(DecodeError::IoError(error))
                if error.kind() == std::io::ErrorKind::UnexpectedEof =>
            {
                break
            }
            Err(_) => return Err(unreadable()),
        };
        if packet.track_id != track_id {
            continue;
        }
        let buffer = match decoder.decode(&packet) {
            Ok(buffer) => buffer,
            Err(DecodeError::DecodeError(_)) => continue,
            Err(_) => return Err(unreadable()),
        };
        let spec = buffer.spec();
        let packet_rate = check_rate(spec.rate())?;
        if rate == 0 {
            rate = packet_rate;
        } else if rate != packet_rate {
            return Err(unreadable());
        }
        let channels = spec.channels().count().max(1);
        buffer.copy_to_vec_interleaved(&mut frame);
        mono.extend(downmix(&frame, channels));
        if mono.len() > MAX_DECODED_SECONDS * rate as usize {
            return Err("The recording is too long.".to_string());
        }
    }
    if mono.is_empty() || rate == 0 {
        return Err("No audio was recorded.".to_string());
    }
    Ok((mono, rate))
}

pub(crate) fn prepare(samples: &[f32], rate: u32, channels: usize) -> Vec<f32> {
    let mono = downmix(samples, channels);
    if rate == TARGET_RATE {
        return mono;
    }
    Resampler::new(rate).process(&mono)
}

pub(crate) fn check_live_chunk(samples: usize, rate: u32) -> Result<(), String> {
    if samples == 0 {
        return Err("No audio was recorded.".to_string());
    }
    if samples > MAX_LIVE_CHUNK_SECONDS * rate as usize {
        return Err("Audio chunks must be 2 seconds or shorter.".to_string());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decodes_pcm16_little_endian() {
        let bytes = [0x00, 0x00, 0xff, 0x7f, 0x00, 0x80, 0x00, 0x40];
        assert_eq!(
            decode_pcm16(&bytes).unwrap(),
            vec![0.0, 32767.0 / 32768.0, -1.0, 0.5]
        );
    }

    #[test]
    fn rejects_empty_odd_and_oversized_pcm() {
        assert_eq!(decode_pcm16(&[]).unwrap_err(), "No audio was recorded.");
        assert_eq!(
            decode_pcm16(&[1, 2, 3]).unwrap_err(),
            "The audio data is malformed."
        );
        let oversized = vec![0; MAX_AUDIO_BYTES + 2];
        assert!(decode_pcm16(&oversized).unwrap_err().contains("too long"));
    }

    #[test]
    fn rejects_garbage_m4a() {
        assert!(decode_m4a(vec![1, 2, 3, 4, 5, 6, 7, 8])
            .unwrap_err()
            .contains("could not read"));
        assert_eq!(
            decode_m4a(Vec::new()).unwrap_err(),
            "No audio was recorded."
        );
    }

    #[test]
    fn prepares_stereo_48k_as_mono_16k() {
        let stereo: Vec<f32> = (0..9600).flat_map(|_| [0.5, -0.5]).collect();
        let output = prepare(&stereo, 48_000, 2);
        assert!((output.len() as i64 - 3200).abs() <= 1, "{}", output.len());
        assert!(output.iter().all(|sample| sample.abs() < 1e-6));
        assert_eq!(prepare(&[0.25, 0.5], TARGET_RATE, 1), vec![0.25, 0.5]);
    }

    #[test]
    fn validates_rates_and_live_chunks() {
        assert!(check_rate(48_000).is_ok());
        assert!(check_rate(4_000).is_err());
        assert!(check_rate(384_000).is_err());
        assert!(check_live_chunk(32_000, 16_000).is_ok());
        assert!(check_live_chunk(32_001, 16_000).is_err());
        assert!(check_live_chunk(0, 16_000).is_err());
    }
}
