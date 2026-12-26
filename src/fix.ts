/**
 * Safe autofixes. Only findings whose `fix` is a mechanical replacement
 * for the flagged span are applied: physical CSS properties/values,
 * physical utility classes, and bidi isolation of embedded LTR values.
 * Everything else (direction, punctuation, numerals) is a judgement call
 * and is reported, never rewritten.
 */
import { checkCss, checkUtilityClasses } from "./css.js";
import { checkText } from "./text.js";
import type { CheckOptions, Finding } from "./types.js";

export const SAFE_FIX_RULES = new Set([
  "physical-property",
  "physical-value",
  "physical-utility-class",
  "unisolated-url",
  "unisolated-email",
  "unisolated-code",
  "unisolated-phone",
  "unisolated-mention",
  "unisolated-hashtag",
]);

export interface FixResult {
  output: string;
  applied: Finding[];
  skipped: Finding[];
}

/** Apply safe, non-overlapping fixes from a finding list. */
export function applyFixes(input: string, findings: Finding[]): FixResult {
  const candidates = findings
    .filter((f) => f.fix !== undefined && SAFE_FIX_RULES.has(f.ruleId))
    .sort((a, b) => a.index - b.index);
  const applied: Finding[] = [];
  const skipped: Finding[] = findings.filter(
    (f) => f.fix === undefined || !SAFE_FIX_RULES.has(f.ruleId),
  );
  let output = "";
  let cursor = 0;
  for (const finding of candidates) {
    if (finding.index < cursor) {
      skipped.push(finding); // overlaps an earlier fix; leave for a human
      continue;
    }
    output += input.slice(cursor, finding.index) + (finding.fix ?? "");
    cursor = finding.index + finding.length;
    applied.push(finding);
  }
  output += input.slice(cursor);
  return { output, applied, skipped };
}

/** Fix physical CSS properties/values and utility classes in place. */
export function fixCss(input: string, options: CheckOptions = {}): FixResult {
  return applyFixes(input, [...checkCss(input, options), ...checkUtilityClasses(input)]);
}

/** Isolate embedded URLs/emails/code/phones/mentions/hashtags in text. */
export function fixText(input: string, options: CheckOptions = {}): FixResult {
  return applyFixes(input, checkText(input, options));
}
