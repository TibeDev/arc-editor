# Agent benchmark harness

Dev-only benchmark for Arc's protocol agent backends. It is gated behind the Cargo feature `agent-bench` and `debug_assertions`, is not built by CI or release builds, and is not invoked by `npm run verify`.

## Commands

```sh
node scripts/agent-bench/agent-bench.mjs validate
npm run bench:test
```

`validate` is free and deterministic: it checks task schemas, fixture reset, hidden checks, and that verify/CI/npm scripts never start the live runner.

Live commands require explicit approval and fail closed without `--allow-live` and a positive `--cap-usd`:

```sh
# Step 2: one tiny live task, 1 run, capped at $1. Requires user approval first.
node scripts/agent-bench/agent-bench.mjs pilot --allow-live --cap-usd 1 --billing api \
  --provider opencode-default --model provider/model \
  --price-input <usd-per-mtok> --price-output <usd-per-mtok>

# Step 4: full baseline, 3 runs per task. Requires approval of the projected cap.
node scripts/agent-bench/agent-bench.mjs baseline --allow-live --cap-usd <approved-cap> \
  --billing api --provider opencode-default --model provider/model \
  --price-input <usd-per-mtok> --price-output <usd-per-mtok> \
  --judge-url <url> --judge-model <model> --judge-api-key-env ARC_BENCH_JUDGE_API_KEY \
  --judge-price-input <usd-per-mtok> --judge-price-output <usd-per-mtok> \
  --report scripts/agent-bench/reports/baseline.json

# Step 5: after-change comparison against the saved baseline. Requires approval.
node scripts/agent-bench/agent-bench.mjs compare --allow-live --cap-usd <approved-cap> \
  --baseline scripts/agent-bench/reports/baseline.json ...same provider/model/judge flags
```

Use `--billing subscription` when the model runs on a subscription; subscription tokens and reported USD are tracked separately and the token cap still applies. For `api` billing the pre-call USD estimate needs `--price-input`/`--price-output` (per million tokens) and fails closed without them. Use `--prior-spent-usd` on the after-change run to account earlier baseline and judge estimates against the same total USD cap. `--judge-url` accepts a base URL and appends `/chat/completions`; OpenCode Go requests need the `x-opencode-session` header, which the harness sends automatically. Each run clears its own fixture and Arc app-data directory before starting. The driver checks a conservative pre-call estimate before every send and judge call, polls usage during a run, and interrupts the provider when a cap is crossed. The Judge endpoint is an OpenAI-compatible `/chat/completions` URL and its calls count against the same token/USD caps.

Secrets come from the environment (`ARC_BENCH_JUDGE_API_KEY` by default, or `--judge-api-key-env NAME`) and are never written to reports. Raw prompts, final answers, diffs, fixture copies, and runner logs stay in `test-results/agent-bench/raw/` (gitignored). Reports are sanitized: metrics, check booleans, judge scores, and findings only.

## Tasks

- `fix-slugify` and `fix-parse-range`: small coding tasks with hidden deterministic Node checks under `tasks/<id>/checks/` (never copied into the fixture).
- `review-search`: search/review task scored by the blind rubric judge.
- `long-chat`: scripted history with a fact in the middle, adaptive filler until the 50% fresh-session threshold is crossed, then a probe question. A hidden check requires the middle fact in the final answer. In `compare`, `long-chat` also runs an `all-on` variant with auto fresh settings when the runner supports `efficiency_prefs_set` and `thread_policy_set`; until those commands exist the run records `false` in its settings that are used for the report.

## Scoring gate

Scores are predeclared before any baseline run:

- Deterministic checks are pass/fail. Any deterministic check that passed in every baseline run and fails in a candidate run fails the gate. Missing results are unproven.
- Judge scores are 1-5 with written anchors per task. The judge is blind to version labels and receives results in seeded random order. Paired candidate-baseline mean differences are compared with a 95% percentile bootstrap confidence interval; non-inferiority passes only when the lower bound is at least `-0.5` judge points. Missing judge scores are unproven.
- Token and cost wins count only when the 95% interval of the paired saving excludes zero.
- Unclear results are unproven, not passes. The margin is never changed after seeing results.

## Projected cost

Pilot prints actual tokens/cost and a projection for the full baseline (3 runs per task) plus after-change runs (default 3 runs per task and long-chat all-on 3 runs), scaled by task weights and `--project-long-chat-multiplier` (default 4). The projection is an approval aid only; pass the approved `--cap-usd` explicitly.
