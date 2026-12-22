use std::collections::HashMap;
use std::ffi::{c_int, c_long};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

const FALLBACK_REFRESH_MHZ: u32 = 60_000;
static REFRESH_MHZ: AtomicU32 = AtomicU32::new(0);

#[repr(C)]
#[derive(Clone, Copy)]
pub struct DrmWaitVblankRequest {
    pub r#type: c_int,
    pub sequence: u32,
    pub signal: usize,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct DrmWaitVblankReply {
    pub r#type: c_int,
    pub sequence: u32,
    pub tval_sec: c_long,
    pub tval_usec: c_long,
}

#[repr(C)]
pub union DrmWaitVblank {
    pub request: DrmWaitVblankRequest,
    pub reply: DrmWaitVblankReply,
}

type DrmWaitVBlankFn = unsafe extern "C" fn(c_int, *mut DrmWaitVblank) -> c_int;

struct VblankClock {
    period: Duration,
    next: Option<Instant>,
    sequence: u32,
}

fn refresh_mhz() -> u32 {
    let stored = REFRESH_MHZ.load(Ordering::Relaxed);
    if (30_000..=1_000_000).contains(&stored) {
        stored
    } else {
        FALLBACK_REFRESH_MHZ
    }
}

fn period_for_mhz(mhz: u32) -> Duration {
    let mhz = if (30_000..=1_000_000).contains(&mhz) {
        mhz
    } else {
        FALLBACK_REFRESH_MHZ
    };
    Duration::from_secs_f64(1000.0 / f64::from(mhz))
}

fn clocks() -> &'static Mutex<HashMap<c_int, VblankClock>> {
    static CLOCKS: OnceLock<Mutex<HashMap<c_int, VblankClock>>> = OnceLock::new();
    CLOCKS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn real_drm_wait_vblank() -> Option<DrmWaitVBlankFn> {
    static REAL: OnceLock<Option<DrmWaitVBlankFn>> = OnceLock::new();
    *REAL.get_or_init(|| unsafe {
        let pointer = libc::dlsym(libc::RTLD_NEXT, c"drmWaitVBlank".as_ptr());
        if pointer.is_null() {
            None
        } else {
            Some(std::mem::transmute::<*mut libc::c_void, DrmWaitVBlankFn>(
                pointer,
            ))
        }
    })
}

pub(crate) fn capture_refresh_rate() {
    use gdk::prelude::*;

    let Some(display) = gdk::Display::default() else {
        return;
    };
    let Some(monitor) = display.primary_monitor().or_else(|| display.monitor(0)) else {
        return;
    };
    let rate = monitor.refresh_rate();
    if rate > 0 {
        REFRESH_MHZ.store(rate as u32, Ordering::Relaxed);
    }
}

fn emulate_vblank(fd: c_int, vbl: *mut DrmWaitVblank) -> c_int {
    if vbl.is_null() {
        return -libc::EINVAL;
    }
    let request_sequence = unsafe { (*vbl).request.sequence };
    let (delay, response_sequence) = {
        let mut map = clocks().lock().unwrap_or_else(|error| error.into_inner());
        let entry = map.entry(fd).or_insert_with(|| VblankClock {
            period: period_for_mhz(refresh_mhz()),
            next: None,
            sequence: 0,
        });
        if request_sequence == 0 {
            entry.period = period_for_mhz(refresh_mhz());
            entry.sequence = 0;
            (None, 0)
        } else {
            let now = Instant::now();
            let base = match entry.next {
                Some(next) if now <= next + entry.period * 4 => next,
                _ => now,
            };
            let next = base + entry.period;
            entry.next = Some(next);
            entry.sequence = entry.sequence.wrapping_add(1);
            (Some(next.saturating_duration_since(now)), entry.sequence)
        }
    };
    if let Some(delay) = delay {
        std::thread::sleep(delay);
    }
    unsafe {
        (*vbl).reply = DrmWaitVblankReply {
            r#type: 0,
            sequence: response_sequence,
            tval_sec: 0,
            tval_usec: 0,
        };
    }
    0
}

#[no_mangle]
pub extern "C" fn drmWaitVBlank(fd: c_int, vbl: *mut DrmWaitVblank) -> c_int {
    if let Some(real) = real_drm_wait_vblank() {
        let result = unsafe { real(fd, vbl) };
        if result == 0 {
            return 0;
        }
    }
    emulate_vblank(fd, vbl)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn computes_period_from_monitor_refresh_rate() {
        let period = period_for_mhz(143_855);
        assert!((period.as_secs_f64() - 1.0 / 143.855).abs() < 1e-9);
        assert_eq!(period_for_mhz(0), Duration::from_secs_f64(1.0 / 60.0));
    }

    #[test]
    fn drm_wait_vblank_layout_matches_libdrm() {
        assert_eq!(std::mem::size_of::<DrmWaitVblank>(), 24);
        assert_eq!(std::mem::align_of::<DrmWaitVblank>(), 8);
    }
}
