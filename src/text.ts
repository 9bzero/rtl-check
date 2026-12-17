/**
 * Text checks for Arabic/BiDi problems.
 *
 * These are heuristics over plain text (HTML snippets are tolerated: tags
 * are ignored for direction counts, and content already wrapped in
 * <bdi> or an element with `dir=` is treated as isolated). They do not
 * implement the full Unicode Bidirectional Algorithm — they flag the
 * patterns that most often render in the wrong order so a human can
 * look at them in context.
 */

import {
  analyzeParagraphs,
  htmlTagRanges,
  inRanges,
  isArabicLetter,
  isLtrLetter,
  isRtlLetter,
  isolate,
  isolatedRanges,
  numeralSystemOf,
} from "./direction.js";
import {
  makeFinding,
  sortFindings,
  type CheckOptions,
  type Direction,
  type Finding,
  type NumeralSystem,
  type ParagraphInfo,
  type Severity,
} from "./types.js";

type Range = readonly [number, number];

interface Token {
  kind: "url" | "email" | "code" | "phone" | "unit" | "mention" | "hashtag";
  index: number;
  length: number;
  text: string;
}

const TOKEN_SEVERITY: Record<Token["kind"], Severity> = {
  url: "warning",
  email: "warning",
  code: "warning",
  phone: "warning",
  unit: "info",
  mention: "warning",
  hashtag: "info",
};

const TOKEN_LABEL: Record<Token["kind"], string> = {
  url: "URL",
  email: "email address",
  code: "code-like token",
  phone: "phone number",
  unit: "number with a Latin unit",
  mention: "mention",
  hashtag: "hashtag",
};

function overlaps(index: number, length: number, ranges: ReadonlyArray<Range>): boolean {
  return ranges.some(([start, end]) => index < end && index + length > start);
}

function collectTokens(input: string, tags: Range[]): Token[] {
  const found: Token[] = [];
  const push = (kind: Token["kind"], index: number, text: string) => {
    if (text.length === 0 || inRanges(index, tags)) return;
    found.push({ kind, index, length: text.length, text });
  };

  for (const match of input.matchAll(
    /\b(?:https?:\/\/|www\.)[^\s<>"'`،؛؟«»\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]+/gi,
  )) {
    // Sentence punctuation after a URL is not part of the URL.
    const text = match[0].replace(/[.,;:!?)\]}]+$/u, "");
    push("url", match.index, text);
  }
  for (const match of input.matchAll(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)) {
    push("email", match.index, match[0]);
  }
  // Mentions and Latin hashtags: the leading @/# is direction-neutral, so
  // in RTL text it can render on the far side of the handle, detached
  // from the word it belongs to. Arabic hashtags (#وسم) are RTL already
  // and are not flagged; hex colours (#1a2b3c) are not hashtags.
  for (const match of input.matchAll(/(?<![\w@.])@[A-Za-z][A-Za-z0-9_]{1,29}(?:\.[A-Za-z0-9_]+)*/g)) {
    push("mention", match.index, match[0]);
  }
  for (const match of input.matchAll(/(?<![\w#([\[])#[A-Za-z][A-Za-z0-9_]{1,}/g)) {
    const body = match[0].slice(1);
    if (/^[0-9a-fA-F]+$/.test(body) && /\d/.test(body) && [3, 4, 6, 8].includes(body.length)) {
      continue;
    }
    push("hashtag", match.index, match[0]);
  }
  const codePatterns: RegExp[] = [
    /\b[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\([^)\n]*\)/g, // foo(), obj.method(x)
    /\b[A-Za-z_$][\w$]*(?:[._][A-Za-z0-9_$]+)+\b/g, // snake_case, file.tar.gz, a.b
    /\b[A-Za-z][A-Za-z0-9]*\+\+/g, // C++
    /\b[A-Za-z]#(?![A-Za-z0-9])/g, // C#
    /--[a-z][a-z0-9]*(?:-[a-z0-9]+)*/g, // --force-with-lease
    /\$[A-Z_][A-Z0-9_]*/g, // $HOME
  ];
  for (const pattern of codePatterns) {
    for (const match of input.matchAll(pattern)) push("code", match.index, match[0]);
  }
  // Paths: src/index.ts, ./config.json, /usr/local/bin — but not "and/or"
  // or a date like 12/03/2026.
  for (const match of input.matchAll(/(?:\.{1,2}\/|\/)?(?:[\w.-]+\/)+[\w.-]+/g)) {
    const text = match[0];
    const slashes = (text.match(/\//g) ?? []).length;
    if (/^[\d/]+$/.test(text)) continue;
    if (!/[._]/.test(text) && slashes < 2 && !text.startsWith("/")) continue;
    push("code", match.index, text);
  }
  for (const match of input.matchAll(/\+\d(?:[\d\s().-]*\d)?/g)) {
    const digits = match[0].replace(/\D/g, "");
    if (digits.length >= 7 && digits.length <= 15) push("phone", match.index, match[0]);
  }
  for (const match of input.matchAll(
    /\d+(?:[.,]\d+)?\s?(?:GB|MB|KB|TB|PB|kg|mg|cm|mm|km|GHz|MHz|mAh|SAR|USD|EUR|GBP)\b/g,
  )) {
    push("unit", match.index, match[0]);
  }

  // Keep the longest token where matches overlap (URL beats the dotted
  // host inside it, a call beats the identifier inside it, …).
  const priority: Record<Token["kind"], number> = {
    url: 0,
    email: 1,
    phone: 2,
    mention: 3,
    hashtag: 4,
    code: 5,
    unit: 6,
  };
  found.sort(
    (a, b) => a.index - b.index || priority[a.kind] - priority[b.kind] || b.length - a.length,
  );
  const tokens: Token[] = [];
  for (const token of found) {
    if (!overlaps(token.index, token.length, tokens.map((t) => [t.index, t.index + t.length] as Range))) {
      tokens.push(token);
    }
  }
  return tokens.sort((a, b) => a.index - b.index);
}

const BRACKET_PAIRS: Record<string, string> = {
  "(": ")",
  "[": "]",
  "{": "}",
  "«": "»",
  "“": "”",
  "‘": "’",
  "‹": "›",
  "〈": "〉",
  "《": "》",
  "「": "」",
  "『": "』",
};
const BRACKET_CLOSERS = new Set(Object.values(BRACKET_PAIRS));

const SYSTEM_LABEL: Record<NumeralSystem, string> = {
  western: "Western (0-9)",
  "eastern-arabic": "Eastern Arabic (٠-٩)",
  "extended-arabic-indic": "Extended Arabic-Indic (۰-۹)",
};

export function checkText(input: string, options: CheckOptions = {}): Finding[] {
  const findings: Finding[] = [];
  const tags = htmlTagRanges(input);
  const isolated = isolatedRanges(input);
  const paragraphs = analyzeParagraphs(input);
  const tokens = collectTokens(input, tags);
  const hardTokenRanges: Range[] = tokens
    .filter(
      (t) =>
        t.kind === "url" ||
        t.kind === "email" ||
        t.kind === "code" ||
        t.kind === "mention" ||
        t.kind === "hashtag",
    )
    .map((t) => [t.index, t.index + t.length]);

  const add = (
    ruleId: string,
    severity: Severity,
    index: number,
    length: number,
    message: string,
    suggestion: string,
    fix?: string,
  ) => {
    findings.push(
      makeFinding(input, {
        ruleId,
        severity,
        index,
        length,
        message,
        suggestion,
        source: "text",
        ...(fix !== undefined ? { fix } : {}),
      }),
    );
  };

  const paragraphAt = (index: number): ParagraphInfo | undefined =>
    paragraphs.find((p) => index >= p.index && index <= p.index + p.text.length);

  // Majority direction with URLs/emails/code excluded: a long URL has
  // more Latin letters than the Arabic sentence around it, but it does
  // not make the paragraph English.
  const adjusted = new Map<number, { ltr: number; rtl: number; direction: Direction | "neutral" }>();
  for (const paragraph of paragraphs) {
    let ltr = 0;
    let rtl = 0;
    for (let i = 0; i < paragraph.text.length; i += 1) {
      const index = paragraph.index + i;
      const ch = paragraph.text[i] ?? "";
      if (inRanges(index, tags) || inRanges(index, isolated) || overlaps(index, 1, hardTokenRanges)) {
        continue;
      }
      if (isRtlLetter(ch)) rtl += 1;
      else if (isLtrLetter(ch)) ltr += 1;
    }
    adjusted.set(paragraph.index, {
      ltr,
      rtl,
      direction: rtl === ltr ? paragraph.direction : rtl > ltr ? "rtl" : "ltr",
    });
  }

  const effectiveDirection = (paragraph: ParagraphInfo | undefined): Direction | "neutral" => {
    if (options.direction && options.direction !== "auto") return options.direction;
    if (!paragraph) return "neutral";
    return adjusted.get(paragraph.index)?.direction ?? paragraph.direction;
  };

  const hasArabic = (paragraph: ParagraphInfo): boolean =>
    [...paragraph.text].some((ch) => isArabicLetter(ch));

  // --- Paragraph direction -------------------------------------------------
  for (const paragraph of paragraphs) {
    const trimmed = paragraph.text.trimStart();
    const startIndex = paragraph.index + (paragraph.text.length - trimmed.length);
    const firstChar = trimmed[0] ?? "";

    if (
      firstChar &&
      ".!?؟،؛,:".includes(firstChar) &&
      !trimmed.startsWith("...") &&
      !trimmed.startsWith("…") &&
      hasArabic(paragraph) &&
      !inRanges(startIndex, tags)
    ) {
      add(
        "leading-punctuation",
        "warning",
        startIndex,
        1,
        `Paragraph starts with "${firstChar}", which usually means end-of-sentence punctuation ended up at the wrong end when the text was copied or typed in visual order.`,
        "Move the punctuation to the end of the sentence in logical order and let the renderer place it.",
      );
    }

    if (paragraph.firstStrongDirection === "neutral") continue;
    const counts = adjusted.get(paragraph.index) ?? {
      ltr: paragraph.ltrCount,
      rtl: paragraph.rtlCount,
      direction: paragraph.direction,
    };
    const total = counts.ltr + counts.rtl;
    const majority = Math.max(counts.ltr, counts.rtl);
    const majorityDirection = counts.direction;

    if (options.direction && options.direction !== "auto") {
      if (paragraph.firstStrongDirection !== options.direction) {
        const agreesWithContainer = majorityDirection === options.direction;
        add(
          "paragraph-direction",
          agreesWithContainer ? "warning" : "info",
          paragraph.firstStrongIndex,
          1,
          agreesWithContainer
            ? `Paragraph is mostly ${options.direction.toUpperCase()} content but starts with a ${paragraph.firstStrongDirection.toUpperCase()} character, so it will be laid out against the container direction.`
            : `Paragraph reads ${majorityDirection.toUpperCase()} inside a ${options.direction.toUpperCase()} container.`,
          agreesWithContainer
            ? `Set dir="${options.direction}" explicitly on this element instead of relying on the first character.`
            : `Give this element its own dir="${majorityDirection}" (or dir="auto" for user-generated text).`,
        );
      }
    } else {
      if (
        majorityDirection !== "neutral" &&
        paragraph.firstStrongDirection !== majorityDirection &&
        total >= 4 &&
        majority / total >= 0.6
      ) {
        add(
          "paragraph-direction",
          "warning",
          paragraph.firstStrongIndex,
          1,
          `Paragraph is mostly ${majorityDirection.toUpperCase()} but its first strong character is ${paragraph.firstStrongDirection.toUpperCase()}, so dir="auto" (and plain-text renderers) will lay it out ${paragraph.firstStrongDirection.toUpperCase()}.`,
          `Set dir="${majorityDirection}" explicitly on this element; do not rely on dir="auto" when a paragraph can start with a foreign word, brand, or code.`,
        );
      }
      if (
        majorityDirection === "rtl" &&
        paragraph.firstStrongDirection === "rtl" &&
        firstChar &&
        /[0-9٠-٩۰-۹+#@$%(]/.test(firstChar) &&
        !inRanges(startIndex, tags)
      ) {
        add(
          "leading-weak-character",
          "info",
          startIndex,
          1,
          `RTL paragraph starts with the weak/neutral character "${firstChar}". dir="auto" skips it, but in an LTR container (or when copied as plain text) the number or symbol can jump to the wrong end.`,
          'Set dir="rtl" explicitly on the element, or isolate the leading value with <bdi>.',
        );
      }
    }
  }

  // --- Bidi control characters ---------------------------------------------
  {
    const stack: Array<{ index: number; kind: "embed" | "isolate"; label: string }> = [];
    for (let i = 0; i < input.length; i += 1) {
      const code = input.charCodeAt(i);
      if (code === 0x202d || code === 0x202e) {
        add(
          "bidi-override",
          "warning",
          i,
          1,
          `Bidi override control U+${code.toString(16).toUpperCase()} forces character order and is a classic spoofing vector in filenames, usernames and copied text.`,
          "Remove the override; use dir attributes or isolates (FSI/PDI) for legitimate ordering.",
        );
      } else if (code === 0x202a || code === 0x202b) {
        stack.push({ index: i, kind: "embed", label: code === 0x202a ? "LRE" : "RLE" });
      } else if (code === 0x2066 || code === 0x2067 || code === 0x2068) {
        stack.push({ index: i, kind: "isolate", label: "isolate" });
      } else if (code === 0x202c || code === 0x2069) {
        const expected = code === 0x202c ? "embed" : "isolate";
        const top = stack[stack.length - 1];
        if (!top || top.kind !== expected) {
          add(
            "unbalanced-bidi-control",
            "error",
            i,
            1,
            `Closing bidi control ${code === 0x202c ? "PDF" : "PDI"} has no matching opener.`,
            "Remove the stray control character or add the matching opener.",
          );
        } else {
          stack.pop();
        }
      }
    }
    for (const open of stack) {
      add(
        "unbalanced-bidi-control",
        "error",
        open.index,
        1,
        `Bidi ${open.label} control is never closed, so the rest of the text inherits its ordering.`,
        open.kind === "isolate" ? "Add a PDI (U+2069) after the isolated value." : "Add a PDF (U+202C), or replace the embedding with an isolate.",
      );
    }
  }

  // --- Embedded LTR tokens in RTL text --------------------------------------
  for (const token of tokens) {
    const paragraph = paragraphAt(token.index);
    if (!paragraph || effectiveDirection(paragraph) !== "rtl") continue;
    if (inRanges(token.index, isolated)) continue;
    const before = input[token.index - 1] ?? "";
    const after = input[token.index + token.length] ?? "";
    // An explicit directional mark next to the token is a deliberate fix.
    if (/[\u200e\u200f\u061c]/.test(before) || /[\u200e\u200f\u061c]/.test(after)) continue;
    add(
      `unisolated-${token.kind}`,
      TOKEN_SEVERITY[token.kind],
      token.index,
      token.length,
      `${TOKEN_LABEL[token.kind]} "${token.text}" is embedded in RTL text without bidi isolation; neighbouring punctuation, numbers or Arabic words can render on the wrong side of it.`,
      'Wrap it in <bdi> or an element with dir="ltr" (CSS: unicode-bidi: isolate). In plain text, wrap it in FSI…PDI isolates.',
      isolate(token.text),
    );
  }

  // --- Arabic runs inside LTR text ------------------------------------------
  for (const match of input.matchAll(/\p{Script=Arabic}+(?: \p{Script=Arabic}+)*/gu)) {
    let index = match.index;
    let text = match[0];
    while (text.length > 0 && !isArabicLetter(text[0] ?? "")) {
      text = text.slice(1);
      index += 1;
    }
    while (text.length > 0 && !isArabicLetter(text[text.length - 1] ?? "")) {
      text = text.slice(0, -1);
    }
    if (text.length === 0 || inRanges(index, tags) || inRanges(index, isolated)) continue;
    const paragraph = paragraphAt(index);
    if (!paragraph || effectiveDirection(paragraph) !== "ltr") continue;
    const around = input.slice(Math.max(0, index - 2), index) + input.slice(index + text.length, index + text.length + 2);
    if (!/[\d([{«"']/.test(around)) continue;
    add(
      "unisolated-rtl-run",
      "info",
      index,
      text.length,
      `Arabic run "${text}" sits next to a number, bracket or quote inside LTR text; without isolation the boundary characters can attach to the wrong side.`,
      'Wrap the Arabic value in <bdi> or an element with dir="rtl" (CSS: unicode-bidi: isolate), especially for user-generated names.',
      isolate(text),
    );
  }

  // --- Punctuation -----------------------------------------------------------
  const ARABIC_PUNCT: Record<string, string> = { ",": "،", ";": "؛", "?": "؟" };
  for (const paragraph of paragraphs) {
    if (effectiveDirection(paragraph) !== "rtl" || !hasArabic(paragraph)) continue;
    for (const match of paragraph.text.matchAll(/[,;?]/g)) {
      const index = paragraph.index + match.index;
      if (inRanges(index, tags) || overlaps(index, 1, hardTokenRanges)) continue;
      const before = paragraph.text.slice(0, match.index).trimEnd();
      const after = paragraph.text.slice(match.index + 1).trimStart();
      const adjacentArabic =
        isArabicLetter(before[before.length - 1] ?? "") || isArabicLetter(after[0] ?? "");
      if (!adjacentArabic) continue;
      const replacement = ARABIC_PUNCT[match[0]] ?? match[0];
      add(
        "arabic-punctuation",
        "info",
        index,
        1,
        `Latin "${match[0]}" used inside Arabic text.`,
        `Use the Arabic punctuation "${replacement}" so it mirrors and spaces correctly in RTL layout.`,
        replacement,
      );
    }
    const quotes = [...paragraph.text.matchAll(/"/g)].filter(
      (m) => !inRanges(paragraph.index + m.index, tags),
    );
    if (quotes.length >= 2 && quotes.length % 2 === 0) {
      add(
        "straight-quotes",
        "info",
        paragraph.index + (quotes[0]?.index ?? 0),
        1,
        'Straight ASCII quotes (") inside Arabic text.',
        "Arabic typography normally uses «…» (or “…”); paired quotes also mirror correctly in RTL.",
      );
    }
  }

  for (const match of input.matchAll(/[ \t]+([،؛؟.,!?;:])/g)) {
    const punct = match[1] ?? "";
    const index = match.index + match[0].length - 1;
    const before = input[match.index - 1] ?? "";
    const after = input[index + 1] ?? "";
    if (punct === "." && (before === "." || after === ".")) continue; // ellipsis
    if (inRanges(index, tags) || overlaps(index, 1, hardTokenRanges)) continue;
    const paragraph = paragraphAt(index);
    const relevant =
      isArabicLetter(before) ||
      (paragraph !== undefined && effectiveDirection(paragraph) === "rtl" && /[\p{L}\d]/u.test(before));
    if (!relevant) continue;
    add(
      "space-before-punctuation",
      "info",
      match.index,
      match[0].length,
      `Space before "${punct}". In RTL layout the gap can make the punctuation look attached to the following word.`,
      "Remove the space; Arabic and English punctuation attach to the preceding word.",
      punct,
    );
  }

  for (const match of input.matchAll(/[،؛]/g)) {
    const next = input[match.index + 1] ?? "";
    if (!/\p{L}/u.test(next) || inRanges(match.index, tags)) continue;
    add(
      "missing-space-after-punctuation",
      "info",
      match.index,
      1,
      `No space after "${match[0]}".`,
      `Add a space after "${match[0]}" so the next word does not stick to it.`,
      `${match[0]} `,
    );
  }

  // --- Percent sign and number separators ------------------------------------
  for (const match of input.matchAll(/%/g)) {
    const index = match.index;
    if (inRanges(index, tags) || overlaps(index, 1, hardTokenRanges)) continue;
    const before = input[index - 1] ?? "";
    const after = input[index + 1] ?? "";
    const adjacentDigit = numeralSystemOf(before) !== null || numeralSystemOf(after) !== null;
    const paragraph = paragraphAt(index);
    if (!adjacentDigit || !paragraph || !hasArabic(paragraph)) continue;
    add(
      "percent-sign",
      "info",
      index,
      1,
      'Western percent sign "%" next to a number in Arabic text; its visual side flips with paragraph direction.',
      'Use the Arabic percent sign "٪" (U+066A), or isolate the whole value (e.g. <bdi>50%</bdi>) if the Western form is intentional.',
      "٪",
    );
  }

  const separatorRules: Array<{ pattern: RegExp; message: string; fix: (ch: string) => string }> = [
    {
      pattern: /[٠-٩]([.,])[٠-٩]/g,
      message: "Western decimal/thousands separator inside an Eastern Arabic number.",
      fix: (ch) => (ch === "." ? "٫" : "٬"),
    },
    {
      pattern: /[0-9]([٫٬])[0-9]/g,
      message: "Arabic decimal/thousands separator inside a Western-digit number.",
      fix: (ch) => (ch === "٫" ? "." : ","),
    },
  ];
  for (const rule of separatorRules) {
    for (const match of input.matchAll(rule.pattern)) {
      const separator = match[1] ?? "";
      const index = match.index + 1;
      if (inRanges(index, tags) || overlaps(index, 1, hardTokenRanges)) continue;
      add(
        "numeral-separator",
        "info",
        index,
        1,
        rule.message,
        `Use "${rule.fix(separator)}" to match the digit system, or convert the whole number to one system.`,
        rule.fix(separator),
      );
    }
  }

  // --- Numerals ---------------------------------------------------------------
  const style = options.numeralStyle ?? "any";
  const documentSystems = new Map<NumeralSystem, number>();
  let anyParagraphMixed = false;

  for (const paragraph of paragraphs) {
    const counts = new Map<NumeralSystem, { count: number; firstIndex: number }>();
    for (let i = 0; i < paragraph.text.length; i += 1) {
      const index = paragraph.index + i;
      const system = numeralSystemOf(paragraph.text[i] ?? "");
      if (!system || inRanges(index, tags) || overlaps(index, 1, hardTokenRanges)) continue;
      const entry = counts.get(system) ?? { count: 0, firstIndex: index };
      entry.count += 1;
      counts.set(system, entry);
      if (!documentSystems.has(system)) documentSystems.set(system, index);
    }
    if (style === "any" && counts.size >= 2) {
      anyParagraphMixed = true;
      const entries = [...counts.entries()].sort((a, b) => a[1].count - b[1].count);
      const minority = entries[0];
      if (minority) {
        add(
          "mixed-numerals",
          "warning",
          minority[1].firstIndex,
          1,
          `Paragraph mixes numeral systems: ${[...counts.keys()].map((s) => SYSTEM_LABEL[s]).join(" and ")}.`,
          "Pick one numeral system per interface language and convert the odd values; mixing ٠-٩ with 0-9 reads as a data-entry error.",
        );
      }
    }
  }
  if (style === "any" && !anyParagraphMixed && documentSystems.size >= 2) {
    const second = [...documentSystems.values()][1] ?? 0;
    add(
      "mixed-numerals",
      "info",
      second,
      1,
      `Document mixes numeral systems across paragraphs: ${[...documentSystems.keys()].map((s) => SYSTEM_LABEL[s]).join(" and ")}.`,
      "Pick one numeral system for the whole interface or document.",
    );
  }
  if (style !== "any") {
    for (const match of input.matchAll(/[0-9]+|[٠-٩]+|[۰-۹]+/g)) {
      const system = numeralSystemOf(match[0][0] ?? "");
      if (!system || inRanges(match.index, tags) || overlaps(match.index, match[0].length, hardTokenRanges)) {
        continue;
      }
      const wanted = style === "western" ? system === "western" : system === "eastern-arabic";
      if (wanted) continue;
      add(
        "numeral-style",
        "info",
        match.index,
        match[0].length,
        `${SYSTEM_LABEL[system]} digits "${match[0]}" where ${style === "western" ? "Western (0-9)" : "Eastern Arabic (٠-٩)"} numerals are expected.`,
        style === "western"
          ? "Convert to Western digits, or relax the numeralStyle option if this value is user-generated."
          : "Convert to Eastern Arabic digits (٠-٩), or relax the numeralStyle option if this value is user-generated.",
      );
    }
  }

  // --- Arabic presentation forms ----------------------------------------------
  for (const match of input.matchAll(/[\uFB50-\uFDFF\uFE70-\uFEFE]+/g)) {
    if (inRanges(match.index, tags)) continue;
    add(
      "presentation-forms",
      "info",
      match.index,
      match[0].length,
      "Arabic presentation-form characters (usually pasted from a PDF) instead of standard Arabic letters.",
      "Normalise to standard Arabic code points (e.g. String.prototype.normalize(\"NFKC\") on this value) so search, sorting and shaping work.",
    );
  }

  // --- Brackets and quotes ------------------------------------------------------
  {
    const hasOpenCurly = input.includes("“");
    const hasOpenSingle = input.includes("‘");
    const stack: Array<{ ch: string; index: number }> = [];
    for (let i = 0; i < input.length; i += 1) {
      const ch = input[i] ?? "";
      if (inRanges(i, tags) || overlaps(i, 1, hardTokenRanges)) continue;
      if (ch in BRACKET_PAIRS) {
        stack.push({ ch, index: i });
      } else if (BRACKET_CLOSERS.has(ch)) {
        if (ch === "”" && !hasOpenCurly) continue;
        if (ch === "’" && !hasOpenSingle) continue; // apostrophe, not a quote
        const top = stack[stack.length - 1];
        if (top && BRACKET_PAIRS[top.ch] === ch) {
          stack.pop();
        } else {
          add(
            "unbalanced-bracket",
            "error",
            i,
            1,
            top
              ? `Closing "${ch}" does not match the open "${top.ch}". In RTL text this often means brackets were typed in visual rather than logical order.`
              : `Closing "${ch}" has no matching opener.`,
            "Type brackets in logical order — opener before the enclosed text, closer after it — and let the renderer mirror them.",
          );
          const matchAt = stack.map((entry) => BRACKET_PAIRS[entry.ch]).lastIndexOf(ch);
          if (matchAt !== -1) stack.length = matchAt;
        }
      }
    }
    for (const open of stack) {
      add(
        "unbalanced-bracket",
        "error",
        open.index,
        1,
        `"${open.ch}" is never closed.`,
        `Add the matching "${BRACKET_PAIRS[open.ch]}" after the enclosed text, in logical order.`,
      );
    }
  }

  for (const paragraph of paragraphs) {
    const quotes = [...paragraph.text.matchAll(/"/g)].filter(
      (m) => !inRanges(paragraph.index + m.index, tags),
    );
    if (quotes.length % 2 === 1) {
      const last = quotes[quotes.length - 1];
      add(
        "unbalanced-quote",
        "error",
        paragraph.index + (last?.index ?? 0),
        1,
        "Odd number of straight double quotes in this paragraph; one quote is unclosed.",
        'Close the quote, or switch the pair to «…» / “…” so opener and closer are distinct.',
      );
    }
  }

  return sortFindings(findings);
}
