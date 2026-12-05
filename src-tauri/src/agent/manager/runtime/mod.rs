use super::*;

mod acp;
mod codex;
mod opencode;

pub(super) use self::{acp::*, codex::*, opencode::*};

static RUNTIME_GENERATION: AtomicU64 = AtomicU64::new(1);

pub(super) fn next_runtime_generation() -> u64 {
    RUNTIME_GENERATION.fetch_add(1, Ordering::Relaxed)
}

/// Takes the runtime only when it is the one the calling reader was started for,
/// so a stale reader cannot tear down a newer runtime.
pub(super) fn take_current<T>(
    slot: &mut Option<T>,
    generation: u64,
    generation_of: impl Fn(&T) -> u64,
) -> Option<T> {
    slot.take_if(|runtime| generation_of(runtime) == generation)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stale_reader_cannot_take_newer_runtime() {
        let mut slot = Some(7_u64);
        assert_eq!(take_current(&mut slot, 6, |generation| *generation), None);
        assert_eq!(slot, Some(7));
        assert_eq!(
            take_current(&mut slot, 7, |generation| *generation),
            Some(7)
        );
        assert_eq!(slot, None);
        assert_eq!(take_current(&mut slot, 7, |generation| *generation), None);
    }
}
