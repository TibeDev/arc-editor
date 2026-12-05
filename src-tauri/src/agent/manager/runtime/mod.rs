use super::*;

mod acp;
mod codex;
mod opencode;

pub(super) use self::{acp::*, codex::*, opencode::*};

static RUNTIME_GENERATION: AtomicU64 = AtomicU64::new(1);

pub(super) fn next_runtime_generation() -> u64 {
    RUNTIME_GENERATION.fetch_add(1, Ordering::Relaxed)
}
