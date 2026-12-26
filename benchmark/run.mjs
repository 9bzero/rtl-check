#!/usr/bin/env node
// Benchmark over the published labeled corpus. Needs a build first:
//   npm run build && node benchmark/run.mjs [--json]
import { readFileSync, existsSync } from 'node:fs';
if (!existsSync(new URL('../dist/index.js', import.meta.url))) {
  console.error('Run `npm run build` first — the benchmark uses the built library.');
  process.exit(2);
}
const { checkText, checkCss, checkUtilityClasses, checkAiOutput } = await import('../dist/index.js');
const { cases } = JSON.parse(readFileSync(new URL('./cases.json', import.meta.url), 'utf8'));
let tp = 0, fp = 0, fn = 0; const rows = [];
for (const c of cases) {
  const findings = c.kind === 'css' ? checkCss(c.input)
    : c.kind === 'ai' ? checkAiOutput(c.input)
    : [...checkText(c.input), ...checkUtilityClasses(c.input)];
  const got = [...new Set(findings.map(f => f.ruleId))];
  const hit = c.expectedRules.filter(r => got.includes(r));
  const missed = c.expectedRules.filter(r => !got.includes(r));
  const extra = got.filter(r => !c.expectedRules.includes(r));
  tp += hit.length; fn += missed.length; fp += extra.length;
  rows.push({ id: c.id, expected: c.expectedRules, got, missed, extra });
}
const precision = tp + fp ? +(tp / (tp + fp)).toFixed(4) : 1;
const recall = tp + fn ? +(tp / (tp + fn)).toFixed(4) : 1;
const result = { cases: cases.length, tp, fp, fn, precision, recall, rows };
if (process.argv.includes('--json')) console.log(JSON.stringify(result, null, 2));
else {
  console.log(`${cases.length} labeled cases: precision ${precision}, recall ${recall} (tp ${tp}, fp ${fp}, fn ${fn})`);
  for (const r of rows) if (r.missed.length || r.extra.length)
    console.log(`  ${r.id}: missed [${r.missed}] extra [${r.extra}]`);
}
