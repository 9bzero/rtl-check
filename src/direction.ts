/**
 * Paragraph direction detection.
 *
 * Browsers resolve `dir="auto"` from the first *strong* directional
 * character (Unicode bidi classes L, R and AL), skipping digits and
 * punctuation. That is exactly where Arabic UIs break: a paragraph that
 * starts with an English product name, a number, or a "+" is laid out
 * left-to-right even when everything after it is Arabic.
 *
 * Classification here is deliberately small: letters in RTL script blocks
 * (Hebrew, Arabic and friends) are strong RTL; every other letter is
 * strong LTR. Digits — Western and Arabic-Indic alike — are weak and
 * never decide a paragraph's direction.
 */

import type { DetectedDirection, NumeralSystem, ParagraphInfo, TextAnalysis } from "./types.js";

const LETTER = /\p{L}/u;

/** Code-point ranges whose letters are strong RTL (bidi class R or AL). */
const RTL_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x0590, 0x05ff], // Hebrew
  [0x0600, 0x06ff], // Arabic
  [0x0700, 0x074f], // Syriac
  [0x0750, 0x077f], // Arabic Supplement
  [0x0780, 0x07bf], // Thaana
  [0x07c0, 0x07ff], // NKo
  [0x0800, 0x083f], // Samaritan
  [0x0840, 0x085f], // Mandaic
  [0x08a0, 0x08ff], // Arabic Extended-A
  [0xfb1d, 0xfb4f], // Hebrew presentation forms
  [0xfb50, 0xfdff], // Arabic presentation forms-A
  [0xfe70, 0xfeff], // Arabic presentation forms-B
];

export function isRtlLetter(ch: string): boolean {
  if (!LETTER.test(ch)) return false;
  const code = ch.codePointAt(0) ?? 0;
  return RTL_RANGES.some(([lo, hi]) => code >= lo && code <= hi);
}

export function isLtrLetter(ch: string): boolean {
  return LETTER.test(ch) && !isRtlLetter(ch);
}

/** True for Arabic-script letters (not Hebrew etc.), digits excluded. */
export function isArabicLetter(ch: string): boolean {
  if (!LETTER.test(ch)) return false;
  const code = ch.codePointAt(0) ?? 0;
  return (
    (code >= 0x0600 && code <= 0x06ff) ||
    (code >= 0x0750 && code <= 0x077f) ||
    (code >= 0x08a0 && code <= 0x08ff) ||
    (code >= 0xfb50 && code <= 0xfdff) ||
    (code >= 0xfe70 && code <= 0xfeff)
  );
}

export function numeralSystemOf(ch: string): NumeralSystem | null {
  const code = ch.codePointAt(0) ?? -1;
  if (code >= 0x30 && code <= 0x39) return "western";
  if (code >= 0x0660 && code <= 0x0669) return "eastern-arabic";
  if (code >= 0x06f0 && code <= 0x06f9) return "extended-arabic-indic";
  return null;
}

/**
 * Ranges of HTML tags in the input, so tag names and attributes do not
 * skew direction counts when checking an HTML snippet.
 */
export function htmlTagRanges(input: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  for (const match of input.matchAll(/<!--[\s\S]*?-->|<[^>]+>/g)) {
    ranges.push([match.index, match.index + match[0].length]);
  }
  return ranges;
}

export function inRanges(index: number, ranges: ReadonlyArray<readonly [number, number]>): boolean {
  return ranges.some(([start, end]) => index >= start && index < end);
}

/**
 * Content already isolated from its surroundings: Unicode isolates and
 * embeddings, <bdi> elements, and elements with a dir attribute or
 * unicode-bidi: isolate. Isolated content does not take part in the
 * surrounding paragraph's direction resolution.
 */
export function isolatedRanges(input: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  const stack: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    const code = input.charCodeAt(i);
    if (code === 0x2066 || code === 0x2067 || code === 0x2068 || code === 0x202a || code === 0x202b) {
      stack.push(i);
    } else if (code === 0x2069 || code === 0x202c) {
      const start = stack.pop();
      if (start !== undefined) ranges.push([start, i + 1]);
    }
  }
  for (const match of input.matchAll(/<([a-z][a-z0-9-]*)\b([^>]*)>/gi)) {
    const tag = (match[1] ?? "").toLowerCase();
    const attrs = match[2] ?? "";
    const isolated =
      tag === "bdi" || /\bdir\s*=/i.test(attrs) || /unicode-bidi\s*:\s*(isolate|plaintext)/i.test(attrs);
    if (!isolated) continue;
    const contentStart = match.index + match[0].length;
    const close = input.toLowerCase().indexOf(`</${tag}>`, contentStart);
    if (close !== -1) ranges.push([contentStart, close]);
  }
  return ranges;
}

function classifyParagraph(
  text: string,
  offset: number,
  skip: ReadonlyArray<readonly [number, number]>,
): ParagraphInfo {
  let ltrCount = 0;
  let rtlCount = 0;
  let firstStrongDirection: DetectedDirection = "neutral";
  let firstStrongIndex = -1;
  let index = 0;
  for (const ch of text) {
    const absolute = offset + index;
    if (!inRanges(absolute, skip)) {
      if (isRtlLetter(ch)) {
        rtlCount += 1;
        if (firstStrongIndex === -1) {
          firstStrongDirection = "rtl";
          firstStrongIndex = absolute;
        }
      } else if (isLtrLetter(ch)) {
        ltrCount += 1;
        if (firstStrongIndex === -1) {
          firstStrongDirection = "ltr";
          firstStrongIndex = absolute;
        }
      }
    }
    index += ch.length;
  }
  const direction: DetectedDirection =
    rtlCount === ltrCount ? (rtlCount === 0 ? "neutral" : firstStrongDirection) : rtlCount > ltrCount ? "rtl" : "ltr";
  return { index: offset, text, direction, firstStrongDirection, firstStrongIndex, ltrCount, rtlCount };
}

/**
 * Split input into paragraphs (one per line — UI strings and chat
 * messages are usually one paragraph per line) and classify each.
 */
export function analyzeParagraphs(input: string): ParagraphInfo[] {
  const skip = [...htmlTagRanges(input), ...isolatedRanges(input)];
  const paragraphs: ParagraphInfo[] = [];
  let offset = 0;
  for (const line of input.split("\n")) {
    if (line.trim().length > 0) paragraphs.push(classifyParagraph(line, offset, skip));
    offset += line.length + 1;
  }
  return paragraphs;
}

/**
 * Direction `dir="auto"` would choose for a single paragraph: the first
 * strong character wins; digits and punctuation are skipped.
 *
 * @example
 * detectDirection("مرحبا بالعالم")        // "rtl"
 * detectDirection("Hello مرحبا")          // "ltr"
 * detectDirection("123 مرحبا")            // "rtl" (digits are weak)
 * detectDirection("123 !?")               // "neutral"
 */
export function detectDirection(text: string): DetectedDirection {
  const skip = [...htmlTagRanges(text), ...isolatedRanges(text)];
  let index = 0;
  for (const ch of text) {
    if (!inRanges(index, skip)) {
      if (isRtlLetter(ch)) return "rtl";
      if (isLtrLetter(ch)) return "ltr";
    }
    index += ch.length;
  }
  return "neutral";
}

/** Whole-input summary: direction, paragraph breakdown, numeral systems. */
export function analyzeText(input: string): TextAnalysis {
  const paragraphs = analyzeParagraphs(input);
  const ltrCount = paragraphs.reduce((sum, p) => sum + p.ltrCount, 0);
  const rtlCount = paragraphs.reduce((sum, p) => sum + p.rtlCount, 0);
  const systems = new Set<NumeralSystem>();
  let hasArabic = false;
  let hasLatin = false;
  for (const ch of input) {
    const system = numeralSystemOf(ch);
    if (system) systems.add(system);
    if (isArabicLetter(ch)) hasArabic = true;
    if (/[A-Za-z]/.test(ch)) hasLatin = true;
  }
  const direction: DetectedDirection =
    rtlCount === ltrCount ? (rtlCount === 0 ? "neutral" : detectDirection(input)) : rtlCount > ltrCount ? "rtl" : "ltr";
  return {
    direction,
    paragraphs,
    ltrCount,
    rtlCount,
    hasArabic,
    hasLatin,
    numeralSystems: [...systems],
  };
}

/**
 * Wrap a value in Unicode bidi isolates (FSI … PDI) so it keeps its own
 * internal order inside opposite-direction text. In HTML, prefer a
 * `<bdi>` element or `unicode-bidi: isolate`; this is for plain text.
 */
export function isolate(value: string): string {
  return `\u2068${value}\u2069`;
}
