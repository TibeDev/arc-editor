export const DEFAULT_CAPS = Object.freeze({
  maxUsd: 0,
  maxTokens: 2_000_000,
  maxTurnsPerTask: 50,
  maxOutputTokensPerTurn: 8192,
  maxWallMsPerRun: 10 * 60 * 1000,
});

export class BudgetError extends Error {
  constructor(reason, details = {}) {
    super(reason);
    this.name = "BudgetError";
    this.reason = reason;
    this.details = details;
  }
}

export function normalizeCaps(input = {}) {
  const caps = { ...DEFAULT_CAPS, ...input };
  for (const key of ["maxUsd", "maxTokens", "maxTurnsPerTask", "maxOutputTokensPerTurn", "maxWallMsPerRun"]) {
    const value = Number(caps[key]);
    if (!Number.isFinite(value) || value < 0) throw new Error(`Invalid cap ${key}: ${caps[key]}`);
    caps[key] = value;
  }
  if (caps.maxTokens === 0 || caps.maxTurnsPerTask === 0 || caps.maxOutputTokensPerTurn === 0 || caps.maxWallMsPerRun === 0) {
    throw new Error("Token, turn, output-token, and wall-time caps must be greater than zero.");
  }
  if (caps.maxUsd === 0) throw new Error("A positive USD cap is required for live runs.");
  return caps;
}

export function estimateTokens(text) {
  if (!text) return 0;
  return Math.ceil(String(text).length / 3);
}

export function normalizePrices(input = {}) {
  const prices = {
    inputPerMtok: input.inputPerMtok,
    outputPerMtok: input.outputPerMtok,
    cacheReadPerMtok: input.cacheReadPerMtok ?? input.inputPerMtok,
    cacheWritePerMtok: input.cacheWritePerMtok ?? input.inputPerMtok,
  };
  for (const [key, value] of Object.entries(prices)) {
    if (value === undefined || value === null) continue;
    const number = Number(value);
    if (!Number.isFinite(number) || number < 0) throw new Error(`Invalid price ${key}: ${value}`);
    prices[key] = number;
  }
  return prices;
}

export function hasUsablePrices(prices) {
  return Boolean(prices && Number.isFinite(prices.inputPerMtok) && Number.isFinite(prices.outputPerMtok));
}

export function estimateCall({ inputTokens = 0, maxOutputTokens = 0, prices = null }) {
  const tokens = Math.max(0, Math.ceil(inputTokens)) + Math.max(0, Math.ceil(maxOutputTokens));
  let usd = null;
  if (hasUsablePrices(prices)) {
    const cacheRead = Number(prices.cacheReadPerMtok ?? prices.inputPerMtok);
    const cacheWrite = Number(prices.cacheWritePerMtok ?? prices.inputPerMtok);
    const worstInput = Math.max(prices.inputPerMtok, cacheRead, cacheWrite);
    usd = (Math.max(0, inputTokens) * worstInput + Math.max(0, maxOutputTokens) * prices.outputPerMtok) / 1_000_000;
  }
  return { tokens, usd };
}

export function estimateUsageCost(usage, prices) {
  if (!hasUsablePrices(prices)) return null;
  const input = Number(usage?.inputTokens) || 0;
  const output = Number(usage?.outputTokens) || 0;
  const reasoning = Number(usage?.reasoningTokens) || 0;
  const cacheRead = Number(usage?.cacheReadTokens) || 0;
  const cacheWrite = Number(usage?.cacheWriteTokens) || 0;
  const cacheReadPrice = Number(prices.cacheReadPerMtok ?? prices.inputPerMtok);
  const cacheWritePrice = Number(prices.cacheWritePerMtok ?? prices.inputPerMtok);
  return (
    (input * prices.inputPerMtok +
      (output + reasoning) * prices.outputPerMtok +
      cacheRead * cacheReadPrice +
      cacheWrite * cacheWritePrice) /
    1_000_000
  );
}

export class BudgetGuard {
  constructor(caps, { billing = "api", prices = null, now = 0, priorSpentUsd = 0 } = {}) {
    this.caps = normalizeCaps(caps);
    this.billing = billing === "subscription" ? "subscription" : "api";
    this.prices = prices;
    this.startedAt = now;
    this.priorSpentUsd = Math.max(0, Number(priorSpentUsd) || 0);
    this.spentUsd = this.priorSpentUsd;
    this.reportedUsd = 0;
    this.tokens = 0;
    this.subscriptionTokens = 0;
    this.turns = 0;
    this.outputByTurn = 0;
    this.stopped = null;
  }

  beginTask() {
    this.turns = 0;
  }

  beginRun(now = 0) {
    this.startedAt = now;
    this.turns = 0;
    this.outputByTurn = 0;
  }

  preflight({
    inputTokens = 0,
    maxOutputTokens = this.caps.maxOutputTokensPerTurn,
    billing = this.billing,
    prices = this.prices,
    now = 0,
    checkTurns = true,
    checkWall = true,
  } = {}) {
    if (this.stopped) return { ok: false, reason: this.stopped, estimate: null };
    const estimate = estimateCall({ inputTokens, maxOutputTokens, prices });
    if (this.tokens + estimate.tokens > this.caps.maxTokens) {
      return { ok: false, reason: "token_cap_preflight", estimate };
    }
    if (checkTurns && this.turns >= this.caps.maxTurnsPerTask) {
      return { ok: false, reason: "turn_cap_preflight", estimate };
    }
    if (checkWall && this.startedAt !== null && now - this.startedAt > this.caps.maxWallMsPerRun) {
      return { ok: false, reason: "wall_time_cap_preflight", estimate };
    }
    if (billing === "api") {
      if (!hasUsablePrices(prices)) {
        return { ok: false, reason: "missing_price_table_for_usd_cap", estimate };
      }
      if (this.spentUsd + estimate.usd > this.caps.maxUsd) {
        return { ok: false, reason: "usd_cap_preflight", estimate };
      }
    }
    return { ok: true, reason: null, estimate };
  }

  startTurn() {
    this.turns += 1;
    this.outputByTurn = 0;
  }

  record({ tokens = 0, outputTokens = 0, usd = null, billing = this.billing, now = 0, checkWall = true } = {}) {
    const safeTokens = Math.max(0, Number(tokens) || 0);
    this.tokens += safeTokens;
    if (billing === "subscription") this.subscriptionTokens += safeTokens;
    if (typeof usd === "number" && Number.isFinite(usd)) {
      this.reportedUsd += usd;
      if (billing === "api") this.spentUsd += usd;
    }
    this.outputByTurn += Math.max(0, Number(outputTokens) || 0);
    this.check({ now, checkWall });
    return this.stopped;
  }

  check({ now = 0, checkWall = true } = {}) {
    if (this.tokens > this.caps.maxTokens) this.stopped ??= "token_cap_reached";
    if (this.outputByTurn > this.caps.maxOutputTokensPerTurn) this.stopped ??= "output_token_cap_reached";
    if (this.spentUsd > this.caps.maxUsd) this.stopped ??= "usd_cap_reached";
    if (checkWall && this.startedAt !== null && now - this.startedAt > this.caps.maxWallMsPerRun) this.stopped ??= "wall_time_cap_reached";
    return this.stopped;
  }

  remaining() {
    return {
      usd: Math.max(0, this.caps.maxUsd - this.spentUsd),
      tokens: Math.max(0, this.caps.maxTokens - this.tokens),
      turns: Math.max(0, this.caps.maxTurnsPerTask - this.turns),
    };
  }

  snapshot() {
    return {
      caps: this.caps,
      billing: this.billing,
      priorSpentUsd: this.priorSpentUsd,
      spentUsd: this.spentUsd,
      reportedUsd: this.reportedUsd,
      tokens: this.tokens,
      subscriptionTokens: this.subscriptionTokens,
      turns: this.turns,
      stopped: this.stopped,
    };
  }
}
