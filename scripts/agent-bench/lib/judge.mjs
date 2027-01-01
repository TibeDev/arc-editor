import { randomUUID } from "node:crypto";
import { BudgetError, estimateCall, estimateTokens, hasUsablePrices } from "./budget.mjs";
import { shuffleDeterministic } from "./stats.mjs";

function label(index) {
  let value = index;
  let output = "";
  for (;;) {
    output = String.fromCharCode(65 + (value % 26)) + output;
    value = Math.floor(value / 26) - 1;
    if (value < 0) break;
  }
  return output;
}

function clampText(text, maxChars) {
  const value = String(text ?? "");
  if (value.length <= maxChars) return value;
  return `${value.slice(0, maxChars)}\n[truncated]`;
}

export function buildJudgePrompt({ task, results, seed = "arc-agent-bench", maxResultChars = 4000 }) {
  const ordered = shuffleDeterministic(results, seed);
  const entries = ordered.map((result, index) => ({
    label: label(index),
    runIndex: result.runIndex,
    finalAnswer: clampText(result.finalAnswer, maxResultChars),
    diff: clampText(result.diff, maxResultChars),
  }));
  const anchors = Object.entries(task.rubric.anchors)
    .map(([score, text]) => `${score}: ${text}`)
    .join("\n");
  const resultBlocks = entries
    .map((entry) => `Result ${entry.label}:\nFinal answer:\n${entry.finalAnswer}\n\nWorkspace diff:\n${entry.diff || "(no diff)"}`)
    .join("\n\n---\n\n");
  const system = "You are a blind benchmark judge. You do not know which system or version produced each result. Score every result independently from 1 to 5 using the rubric anchors. Do not reward verbosity. Return only a JSON object like {\"scores\":{\"A\":3,\"B\":5}} with one integer score for every result label.";
  const user = [
    `Task: ${task.title}`,
    typeof task.prompts?.[0] === "string" ? `Prompt: ${task.prompts[0]}` : task.probe ? `Probe question: ${task.probe}` : "",
    `Rubric: ${task.rubric.criteria}`,
    `Anchor scores:\n${anchors}`,
    "Results:",
    resultBlocks,
  ]
    .filter(Boolean)
    .join("\n\n");
  return {
    system,
    user,
    entries,
  };
}

function extractContent(response) {
  const message = response?.choices?.[0]?.message;
  if (!message) return "";
  if (typeof message.content === "string") return message.content;
  if (Array.isArray(message.content)) {
    return message.content.map((part) => (typeof part === "string" ? part : part?.text ?? "")).join("");
  }
  return "";
}

function parseScores(text, labels) {
  const trimmed = String(text ?? "").trim();
  const candidates = [trimmed];
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) candidates.push(fenced[1].trim());
  const object = trimmed.match(/\{[\s\S]*\}/);
  if (object) candidates.push(object[0]);
  for (const candidate of candidates) {
    try {
      const parsed = JSON.parse(candidate);
      const scores = parsed?.scores ?? parsed;
      if (!scores || typeof scores !== "object") continue;
      const output = {};
      let valid = true;
      for (const entryLabel of labels) {
        const raw = scores[entryLabel];
        const score = Number(raw);
        if (!Number.isInteger(score) || score < 1 || score > 5) {
          valid = false;
          break;
        }
        output[entryLabel] = score;
      }
      if (valid) return output;
    } catch {
      // try next candidate
    }
  }
  throw new Error("Judge response did not contain valid scores.");
}

export async function judgeTask({
  task,
  results,
  judge,
  budget,
  seed = "arc-agent-bench",
  maxResultChars = 4000,
  fetchImpl = fetch,
}) {
  if (results.length === 0) return { scoresByRun: {}, usage: null };
  const prompt = buildJudgePrompt({ task, results, seed, maxResultChars });
  const prices = judge.prices ?? budget.prices;
  const maxOutputTokens = judge.maxOutputTokens ?? 4096;
  const preflight = budget.preflight({
    inputTokens: estimateTokens(prompt.system) + estimateTokens(prompt.user),
    maxOutputTokens,
    billing: budget.billing,
    prices,
    checkTurns: false,
    checkWall: false,
  });
  if (!preflight.ok) throw new BudgetError(preflight.reason, { estimate: preflight.estimate });
  const headers = {
    "Content-Type": "application/json",
    "User-Agent": judge.userAgent ?? "arc-agent-bench/1.0",
    "x-opencode-session": judge.sessionId ?? randomUUID(),
  };
  if (judge.apiKey) headers.Authorization = `Bearer ${judge.apiKey}`;
  const body = {
    model: judge.model,
    messages: [
      { role: "system", content: prompt.system },
      { role: "user", content: prompt.user },
    ],
    max_tokens: maxOutputTokens,
    temperature: 0,
  };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), judge.timeoutMs ?? 120_000);
  timeout.unref?.();
  let response;
  try {
    response = await fetchImpl(judge.url, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
  if (!response.ok) throw new Error(`Judge request failed with status ${response.status}.`);
  const payload = await response.json();
  const content = extractContent(payload);
  const labels = prompt.entries.map((entry) => entry.label);
  const scoreByLabel = parseScores(content, labels);
  const scoresByRun = {};
  for (const entry of prompt.entries) scoresByRun[entry.runIndex] = scoreByLabel[entry.label];
  const usage = payload.usage ?? {};
  const promptTokens = Number(usage.prompt_tokens ?? usage.input_tokens ?? 0) || 0;
  const completionTokens = Number(usage.completion_tokens ?? usage.output_tokens ?? 0) || 0;
  const reportedCost = typeof usage.cost === "number" && Number.isFinite(usage.cost) ? usage.cost : null;
  const tokens = promptTokens + completionTokens || preflight.estimate.tokens;
  const estimatedUsd = hasUsablePrices(prices)
    ? estimateCall({ inputTokens: promptTokens || estimateTokens(prompt.system) + estimateTokens(prompt.user), maxOutputTokens: completionTokens || estimateTokens(content), prices }).usd
    : null;
  const usd =
    reportedCost === null && estimatedUsd === null
      ? null
      : Math.max(reportedCost ?? 0, estimatedUsd ?? 0);
  budget.record({
    tokens,
    outputTokens: completionTokens || estimateTokens(content),
    usd,
    billing: budget.billing,
    checkWall: false,
  });
  return {
    scoresByRun,
    usage: {
      tokens,
      promptTokens: promptTokens || null,
      completionTokens: completionTokens || null,
      reportedCostUsd: reportedCost,
      estimatedCostUsd: estimatedUsd,
      orderedRuns: prompt.entries.map((entry) => entry.runIndex),
    },
  };
}
