use std::sync::{Mutex, MutexGuard, PoisonError};

/// Poisoning only means another thread panicked while holding the lock; the
/// guarded state is still usable, so every lock in the app recovers it.
pub(crate) trait MutexExt<T> {
    fn lock_or_recover(&self) -> MutexGuard<'_, T>;
}

impl<T> MutexExt<T> for Mutex<T> {
    fn lock_or_recover(&self) -> MutexGuard<'_, T> {
        self.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
