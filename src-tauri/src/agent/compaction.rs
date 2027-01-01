#![allow(dead_code)]
use serde::Serialize;

use super::types::Driver;

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CompactionCapability {
    pub driver: String,
    pub supports_compact: bool,
    pub has_cache_expiry_hint: bool,
    pub reason: Option<String>,
}

pub fn capability_for(driver: Driver) -> CompactionCapability {
    let has_cache_expiry_hint = false;
    let supports_compact = false;
    CompactionCapability {
        driver: driver.as_str().to_string(),
        supports_compact,
        has_cache_expiry_hint,
        reason: Some(
            "This provider does not expose a cache expiry hint and safe idle compact method through Arc yet."
                .to_string(),
        ),
    }
}

pub fn all_capabilities() -> Vec<CompactionCapability> {
    [
        Driver::OpenCode,
        Driver::Codex,
        Driver::Claude,
        Driver::Cursor,
        Driver::Grok,
        Driver::Antigravity,
        Driver::MuseCode,
        Driver::Pi,
    ]
    .into_iter()
    .map(capability_for)
    .collect()
}

pub const COMPACT_LEAD_MS: u64 = 60_000;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ScheduleDecision {
    Inert,
    Wait { due_at_ms: u64 },
    Cancel,
}

pub fn schedule_decision(
    now_ms: u64,
    capability: &CompactionCapability,
    expiry_hint_ms: Option<u64>,
    pending_work: bool,
) -> ScheduleDecision {
    if !capability.supports_compact || !capability.has_cache_expiry_hint {
        return ScheduleDecision::Inert;
    }
    let Some(expiry) = expiry_hint_ms else {
        return ScheduleDecision::Inert;
    };
    if pending_work {
        return ScheduleDecision::Cancel;
    }
    if expiry <= now_ms {
        return ScheduleDecision::Wait { due_at_ms: now_ms };
    }
    let due = expiry.saturating_sub(COMPACT_LEAD_MS).max(now_ms);
    ScheduleDecision::Wait { due_at_ms: due }
}

pub struct CompactionScheduler {
    generation: u64,
    scheduled: std::collections::HashMap<String, (u64, u64)>,
}

impl CompactionScheduler {
    pub fn new() -> Self {
        Self {
            generation: 0,
            scheduled: std::collections::HashMap::new(),
        }
    }

    pub fn schedule(
        &mut self,
        now_ms: u64,
        thread_id: &str,
        capability: &CompactionCapability,
        expiry_hint_ms: Option<u64>,
        pending_work: bool,
    ) -> Option<u64> {
        match schedule_decision(now_ms, capability, expiry_hint_ms, pending_work) {
            ScheduleDecision::Wait { due_at_ms } => {
                self.generation = self.generation.saturating_add(1);
                let generation = self.generation;
                self.scheduled
                    .insert(thread_id.to_string(), (due_at_ms, generation));
                Some(generation)
            }
            ScheduleDecision::Cancel | ScheduleDecision::Inert => {
                self.cancel(thread_id);
                None
            }
        }
    }

    pub fn cancel(&mut self, thread_id: &str) {
        self.scheduled.remove(thread_id);
        self.generation = self.generation.saturating_add(1);
    }

    pub fn cancel_all(&mut self) {
        self.scheduled.clear();
        self.generation = self.generation.saturating_add(1);
    }

    pub fn fire(
        &mut self,
        thread_id: &str,
        generation: u64,
        now_ms: u64,
        still_idle: bool,
    ) -> bool {
        let Some((due_at_ms, current_generation)) = self.scheduled.get(thread_id).copied() else {
            return false;
        };
        if current_generation != generation || generation != self.generation {
            return false;
        }
        if now_ms < due_at_ms || !still_idle {
            return false;
        }
        self.scheduled.remove(thread_id);
        true
    }
}

impl Default for CompactionScheduler {
    fn default() -> Self {
        Self::new()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn supported_capability() -> CompactionCapability {
        CompactionCapability {
            driver: "opencode".into(),
            supports_compact: true,
            has_cache_expiry_hint: true,
            reason: None,
        }
    }

    #[test]
    fn current_providers_are_inert_without_expiry_hints() {
        for capability in all_capabilities() {
            assert!(!capability.supports_compact);
            assert!(!capability.has_cache_expiry_hint);
            assert!(capability.reason.is_some());
        }
        assert_eq!(
            schedule_decision(1000, &capability_for(Driver::OpenCode), Some(5000), false),
            ScheduleDecision::Inert
        );
    }

    #[test]
    fn schedules_before_expiry_and_defers_for_pending_work() {
        let capability = supported_capability();
        assert_eq!(
            schedule_decision(1000, &capability, Some(200_000), false),
            ScheduleDecision::Wait { due_at_ms: 140_000 }
        );
        assert_eq!(
            schedule_decision(1000, &capability, Some(200_000), true),
            ScheduleDecision::Cancel
        );
        assert_eq!(
            schedule_decision(1000, &capability, None, false),
            ScheduleDecision::Inert
        );
    }

    #[test]
    fn timers_ignore_stale_generations_and_cancel_on_activity() {
        let capability = supported_capability();
        let mut scheduler = CompactionScheduler::new();
        let first = scheduler
            .schedule(1000, "thread-1", &capability, Some(200_000), false)
            .unwrap();
        assert!(!scheduler.fire("thread-1", first, 140_000, false));
        assert!(scheduler.fire("thread-1", first, 140_000, true));

        let second = scheduler
            .schedule(1000, "thread-1", &capability, Some(200_000), false)
            .unwrap();
        scheduler.cancel("thread-1");
        assert!(!scheduler.fire("thread-1", second, 140_000, true));

        let third = scheduler
            .schedule(1000, "thread-1", &capability, Some(200_000), false)
            .unwrap();
        let fourth = scheduler
            .schedule(1000, "thread-1", &capability, Some(200_000), false)
            .unwrap();
        assert!(fourth > third);
        assert!(!scheduler.fire("thread-1", third, 140_000, true));
        assert!(scheduler.fire("thread-1", fourth, 140_000, true));
    }
}
