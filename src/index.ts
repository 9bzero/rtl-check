/**
 * rtl-check — zero-dependency checks for Arabic/BiDi issues in text
 * and CSS.
 *
 * Everything runs locally on the string you pass in: no network calls,
 * no data collection. Findings are heuristics for human review, not a
 * substitute for rendering the page in both directions — bidirectional
 * layout depends on markup, `dir` attributes and fonts that a string
 * alone cannot show.
 */

import { checkCss, checkUtilityClasses } from "./css.js";
import { checkText } from "./text.js";
import { sortFindings, type CheckOptions, type Finding } from "./types.js";

export { analyzeParagraphs, analyzeText, detectDirection, isolate } from "./direction.js";
export { checkCss, checkUtilityClasses } from "./css.js";
export { checkText } from "./text.js";
export { checkAiOutput, type AiOutputOptions } from "./ai-output.js";
export { applyFixes, fixCss, fixText, SAFE_FIX_RULES, type FixResult } from "./fix.js";
export { toSarif, type FileReport } from "./sarif.js";
export {
  summarize,
  type CheckOptions,
  type DetectedDirection,
  type Direction,
  type Finding,
  type FindingSummary,
  type NumeralSystem,
  type ParagraphInfo,
  type Severity,
  type TextAnalysis,
} from "./types.js";

/**
 * Run every checker over one input — handy for HTML snippets that mix
 * text, a <style> block and utility classes. For pure prose prefer
 * checkText, and for a stylesheet prefer checkCss, to avoid findings
 * from the wrong lens.
 */
export function check(input: string, options: CheckOptions = {}): Finding[] {
  return sortFindings([
    ...checkText(input, options),
    ...checkCss(input, options),
    ...checkUtilityClasses(input),
  ]);
}
