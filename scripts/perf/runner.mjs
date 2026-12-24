import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

export function summarize(samples) {
  const sorted = [...samples].sort((a, b) => a - b);
  const count = sorted.length;
  const median = count % 2 ? sorted[(count - 1) / 2] : (sorted[count / 2 - 1] + sorted[count / 2]) / 2;
  const p95 = sorted[Math.min(count - 1, Math.ceil(count * 0.95) - 1)] ?? 0;
  const min = sorted[0] ?? 0;
  const max = sorted[count - 1] ?? 0;
  return {
    samples: count,
    median,
    p95,
    min,
    max,
    spread: median === 0 ? 0 : (max - min) / median,
  };
}

export async function sample(label, fn, options = {}) {
  const warmups = options.warmups ?? 2;
  const iterations = options.iterations ?? 7;
  for (let index = 0; index < warmups; index += 1) await fn();
  const samples = [];
  for (let index = 0; index < iterations; index += 1) {
    const started = performance.now();
    const value = await fn();
    const duration = performance.now() - started;
    samples.push(options.metric && value && typeof value[options.metric] === "number" ? value[options.metric] : duration);
  }
  return { label, unit: options.unit ?? "ms", ...summarize(samples) };
}

export async function writeReport(file, report) {
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(report, null, 2) + "\n");
  const lines = [
    `# Arc performance report`,
    ``,
    `Generated: ${report.generatedAt}`,
    `Profile: ${JSON.stringify(report.profile ?? {})}`,
    ``,
    `| Suite | Metric | Median | p95 | Spread | Unit | Code path |`,
    `| --- | --- | ---: | ---: | ---: | --- | --- |`,
    ...report.metrics.map((metric) =>
      `| ${metric.suite} | ${metric.label} | ${metric.median.toFixed(2)} | ${metric.p95.toFixed(2)} | ${(metric.spread * 100).toFixed(1)}% | ${metric.unit} | ${metric.path ?? ""} |`,
    ),
    ``,
  ];
  const markdown = file.endsWith(".json") ? file.replace(/\.json$/, ".md") : `${file}.md`;
  await writeFile(markdown, lines.join("\n"));
  return { json: file, markdown };
}

export async function compareReports(baselineFile, currentFile, options = {}) {
  const baseline = JSON.parse(await readFile(baselineFile, "utf8"));
  const current = JSON.parse(await readFile(currentFile, "utf8"));
  const baseByKey = new Map((baseline.metrics ?? []).map((metric) => [`${metric.suite}:${metric.label}`, metric]));
  const rows = [];
  for (const metric of current.metrics ?? []) {
    const base = baseByKey.get(`${metric.suite}:${metric.label}`);
    if (!base) continue;
    const ratio = base.median > 0 ? base.median / metric.median : 0;
    const lowerIsBetter = true;
    rows.push({
      suite: metric.suite,
      label: metric.label,
      baseline: base.median,
      current: metric.median,
      speedup: ratio,
      deltaPercent: base.median > 0 ? ((metric.median - base.median) / base.median) * 100 : 0,
      unit: metric.unit,
      target: options.target ?? 10,
      lowerIsBetter,
    });
  }
  const target = options.target ?? 10;
  const lines = [
    `# Arc performance comparison`,
    ``,
    `Baseline: ${baselineFile}`,
    `Current: ${currentFile}`,
    ``,
    `| Suite | Metric | Base | Current | Speedup | Change |`,
    `| --- | --- | ---: | ---: | ---: | ---: |`,
    ...rows.map((row) =>
      `| ${row.suite} | ${row.label} | ${row.baseline.toFixed(2)} | ${row.current.toFixed(2)} | ${row.speedup.toFixed(2)}x | ${row.deltaPercent.toFixed(1)}% |`,
    ),
    ``,
  ];
  const output = options.out ?? currentFile.replace(/\.json$/, "-compare.json");
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify({ baseline: baselineFile, current: currentFile, target, rows }, null, 2) + "\n");
  await writeFile(output.replace(/\.json$/, ".md"), lines.join("\n"));
  console.log(lines.join("\n"));
  return rows;
}
