import { describe, expect, it } from "vitest";
import { checkText } from "../src/index.js";

const ruleIds = (input: string, options?: Parameters<typeof checkText>[1]) =>
  checkText(input, options).map((f) => f.ruleId);

describe("clean text", () => {
  it("accepts plain Arabic with Arabic punctuation", () => {
    expect(checkText("مرحبا بالعالم، كيف حالك؟")).toEqual([]);
  });

  it("accepts plain English", () => {
    expect(checkText("Hello world, how are you?")).toEqual([]);
  });

  it("accepts an English word inside Arabic when nothing ambiguous touches it", () => {
    expect(checkText("أستخدم React لبناء الواجهات")).toEqual([]);
  });

  it("accepts empty and whitespace input", () => {
    expect(checkText("")).toEqual([]);
    expect(checkText("  \n\n ")).toEqual([]);
  });
});

describe("paragraph direction", () => {
  it("flags an Arabic paragraph starting with an English word", () => {
    const findings = checkText("React مكتبة لبناء واجهات المستخدم الحديثة");
    expect(findings).toHaveLength(1);
    expect(findings[0]?.ruleId).toBe("paragraph-direction");
    expect(findings[0]?.severity).toBe("warning");
    expect(findings[0]?.index).toBe(0);
    expect(findings[0]?.suggestion).toContain('dir="rtl"');
  });

  it("flags an English paragraph starting with an Arabic word", () => {
    expect(ruleIds("مرحبا means hello in Arabic, a greeting used every day")).toContain(
      "paragraph-direction",
    );
  });

  it("does not flag a genuinely bilingual short line", () => {
    expect(ruleIds("React و Vue")).not.toContain("paragraph-direction");
  });

  it("respects an explicit container direction", () => {
    // Mostly Arabic, starts English, container is RTL: warning.
    const findings = checkText("React مكتبة لبناء واجهات المستخدم", { direction: "rtl" });
    expect(findings[0]?.ruleId).toBe("paragraph-direction");
    expect(findings[0]?.severity).toBe("warning");
    // A fully English paragraph in an RTL container is only info.
    const english = checkText("Hello world, this is English", { direction: "rtl" });
    expect(english[0]?.severity).toBe("info");
    // Matching container: clean.
    expect(checkText("مرحبا بالعالم", { direction: "rtl" })).toEqual([]);
  });

  it("notes a weak leading character on an RTL paragraph", () => {
    const findings = checkText("3 أيام متبقية على الإطلاق");
    expect(findings.map((f) => f.ruleId)).toContain("leading-weak-character");
    expect(findings[0]?.severity).toBe("info");
    // Not needed when the container direction is already explicit.
    expect(ruleIds("3 أيام متبقية على الإطلاق", { direction: "rtl" })).not.toContain(
      "leading-weak-character",
    );
  });
});

describe("embedded LTR tokens", () => {
  it("flags a URL inside Arabic text", () => {
    const findings = checkText("راجع الرابط https://example.com/docs للمزيد من التفاصيل");
    const url = findings.find((f) => f.ruleId === "unisolated-url");
    expect(url?.severity).toBe("warning");
    expect(url?.fix).toBe("\u2068https://example.com/docs\u2069");
    expect(url?.line).toBe(1);
    expect(url?.column).toBeGreaterThan(1);
  });

  it("does not swallow sentence punctuation into the URL", () => {
    const findings = checkText("راجع https://example.com/docs. ثم أكمل القراءة هنا");
    const url = findings.find((f) => f.ruleId === "unisolated-url");
    expect(url?.fix).toContain("https://example.com/docs\u2069");
  });

  it("flags an email inside Arabic text", () => {
    expect(ruleIds("راسلنا على support@example.com وسنرد قريبًا")).toContain("unisolated-email");
  });

  it("flags code-like tokens inside Arabic text", () => {
    expect(ruleIds("غيّر قيمة user_name في الإعدادات")).toContain("unisolated-code");
    expect(ruleIds("شغّل الأمر --force-with-lease بحذر")).toContain("unisolated-code");
    expect(ruleIds("عدّل الملف src/index.ts ثم احفظ")).toContain("unisolated-code");
    expect(ruleIds("استدعِ الدالة useState() لإدارة الحالة")).toContain("unisolated-code");
    expect(ruleIds("لغة C++ سريعة جدًا في الأداء")).toContain("unisolated-code");
  });

  it("does not flag and/or or a slash date as code", () => {
    expect(ruleIds("اختر هذا and/or ذاك من القائمة")).not.toContain("unisolated-code");
    expect(ruleIds("التاريخ 12/03/2026 هو الموعد النهائي")).not.toContain("unisolated-code");
  });

  it("flags a mention inside Arabic text", () => {
    const findings = checkText("تابع حساب @example_user لمزيد من التحديثات اليومية");
    const mention = findings.find((f) => f.ruleId === "unisolated-mention");
    expect(mention?.severity).toBe("warning");
    expect(mention?.fix).toBe("\u2068@example_user\u2069");
    // The handle is one token: no separate code finding for the underscore.
    expect(findings.map((f) => f.ruleId)).not.toContain("unisolated-code");
  });

  it("does not treat an email address as a mention", () => {
    const ids = ruleIds("راسلنا على support@example.com وسنرد قريبًا");
    expect(ids).toContain("unisolated-email");
    expect(ids).not.toContain("unisolated-mention");
  });

  it("flags a Latin hashtag inside Arabic text", () => {
    const findings = checkText("شارك في وسم #OpenSource مع المجتمع العربي اليوم");
    const hashtag = findings.find((f) => f.ruleId === "unisolated-hashtag");
    expect(hashtag?.severity).toBe("info");
    expect(hashtag?.fix).toBe("\u2068#OpenSource\u2069");
  });

  it("accepts an Arabic hashtag, a hex colour and a Markdown anchor", () => {
    expect(ruleIds("شارك في وسم #برمجيات_حرة مع المجتمع")).not.toContain("unisolated-hashtag");
    expect(ruleIds("لون الخلفية هو #a1b2c3 في التصميم الحالي")).not.toContain(
      "unisolated-hashtag",
    );
    expect(ruleIds("راجع [القسم](#installation) لمزيد من التفاصيل")).not.toContain(
      "unisolated-hashtag",
    );
  });

  it("accepts mentions and hashtags in plain English text", () => {
    expect(checkText("Follow @example_user and #OpenSource for updates")).toEqual([]);
  });

  it("flags an international phone number inside Arabic text", () => {
    expect(ruleIds("اتصل بنا على +966 55 123 4567 في أي وقت")).toContain("unisolated-phone");
  });

  it("flags a Latin unit after a number in Arabic text as info", () => {
    const findings = checkText("حجم الملف 25 MB فقط لا غير");
    const unit = findings.find((f) => f.ruleId === "unisolated-unit");
    expect(unit?.severity).toBe("info");
  });

  it("accepts tokens already isolated with <bdi> or dir=", () => {
    expect(checkText("راجع <bdi>https://example.com/docs</bdi> للمزيد")).toEqual([]);
    expect(
      checkText('راجع <span dir="ltr">https://example.com/docs</span> للمزيد من التفاصيل'),
    ).toEqual([]);
    expect(checkText("راجع \u2068https://example.com/docs\u2069 للمزيد")).toEqual([]);
  });

  it("accepts a directional mark next to the token", () => {
    expect(ruleIds("راجع https://example.com/docs\u200f للمزيد من التفاصيل هنا")).not.toContain(
      "unisolated-url",
    );
  });

  it("does not flag URLs or code in English text", () => {
    expect(checkText("See https://example.com/docs and run npm_test now")).toEqual([]);
  });

  it("flags an Arabic run next to a number in English text", () => {
    expect(ruleIds("The label مرحبا 123 appears in the list")).toContain("unisolated-rtl-run");
    expect(ruleIds("The word مرحبا means hello")).not.toContain("unisolated-rtl-run");
  });
});

describe("punctuation", () => {
  it("suggests Arabic punctuation inside Arabic text", () => {
    const findings = checkText("مرحبا, كيف حالك?");
    const punct = findings.filter((f) => f.ruleId === "arabic-punctuation");
    expect(punct).toHaveLength(2);
    expect(punct[0]?.fix).toBe("،");
    expect(punct[1]?.fix).toBe("؟");
  });

  it("does not flag Latin punctuation in English text with an Arabic word", () => {
    expect(ruleIds("The greeting مرحبا, used daily, means hello")).not.toContain(
      "arabic-punctuation",
    );
  });

  it("flags a space before punctuation", () => {
    expect(ruleIds("مرحبا بالعالم .")).toContain("space-before-punctuation");
    expect(ruleIds("كيف حالك ؟")).toContain("space-before-punctuation");
  });

  it("flags a missing space after an Arabic comma", () => {
    expect(ruleIds("مرحبا،كيف حالك اليوم")).toContain("missing-space-after-punctuation");
  });

  it("flags leading sentence punctuation", () => {
    const findings = checkText(".مرحبا بالعالم من جديد");
    expect(findings[0]?.ruleId).toBe("leading-punctuation");
    expect(findings[0]?.severity).toBe("warning");
  });

  it("allows a leading ellipsis", () => {
    expect(ruleIds("...ومرحبا بالعالم من جديد هنا")).not.toContain("leading-punctuation");
  });

  it("notes straight quotes in Arabic text", () => {
    expect(ruleIds('قال "مرحبا" ثم غادر المكان')).toContain("straight-quotes");
  });

  it("flags the Western percent sign in Arabic text", () => {
    const findings = checkText("خصم 50% على جميع المنتجات اليوم");
    const percent = findings.find((f) => f.ruleId === "percent-sign");
    expect(percent?.fix).toBe("٪");
    expect(checkText("خصم ٥٠٪ على جميع المنتجات")).toEqual([]);
    expect(checkText("Save 50% today only")).toEqual([]);
  });
});

describe("numerals", () => {
  it("flags mixing Western and Eastern Arabic digits in one paragraph", () => {
    const findings = checkText("لديك ٥ رسائل و 3 إشعارات جديدة");
    const mixed = findings.find((f) => f.ruleId === "mixed-numerals");
    expect(mixed?.severity).toBe("warning");
    expect(mixed?.message).toContain("Eastern Arabic");
  });

  it("notes mixing across paragraphs as info", () => {
    const findings = checkText("لديك ٥ رسائل جديدة\nYou have 3 new messages today");
    const mixed = findings.find((f) => f.ruleId === "mixed-numerals");
    expect(mixed?.severity).toBe("info");
  });

  it("ignores digits inside URLs and emails", () => {
    expect(ruleIds("لديك ٥ رسائل، راجع https://example.com/v2 للمزيد")).not.toContain(
      "mixed-numerals",
    );
  });

  it("enforces a preferred numeral style when asked", () => {
    expect(ruleIds("لديك ٥ رسائل جديدة", { numeralStyle: "western" })).toContain("numeral-style");
    expect(ruleIds("لديك 5 رسائل جديدة", { numeralStyle: "arabic" })).toContain("numeral-style");
    expect(checkText("لديك ٥ رسائل جديدة", { numeralStyle: "arabic" })).toEqual([]);
    expect(checkText("You have 5 messages", { numeralStyle: "western" })).toEqual([]);
  });

  it("flags mismatched decimal/thousands separators", () => {
    expect(ruleIds("السعر ١٬٢٣٤.٥٦ ريال فقط")).toContain("numeral-separator");
    expect(ruleIds("السعر 1,234٫56 ريال فقط")).toContain("numeral-separator");
    expect(checkText("السعر ١٬٢٣٤٫٥٦ ريال فقط")).toEqual([]);
  });
});

describe("brackets, quotes and controls", () => {
  it("flags an unclosed bracket", () => {
    const findings = checkText("مرحبا (بالعالم من جديد");
    expect(findings[0]?.ruleId).toBe("unbalanced-bracket");
    expect(findings[0]?.severity).toBe("error");
  });

  it("flags a closer with no opener and mismatched pairs", () => {
    expect(ruleIds("مرحبا بالعالم) من جديد")).toContain("unbalanced-bracket");
    expect(ruleIds("hello (world] again")).toContain("unbalanced-bracket");
  });

  it("accepts balanced Arabic quotes and brackets", () => {
    expect(checkText("قال «مرحبا» (بصوت عالٍ) ثم غادر")).toEqual([]);
  });

  it("does not treat an apostrophe as an unbalanced quote", () => {
    expect(checkText("the users’ data is safe")).toEqual([]);
  });

  it("flags an odd number of straight quotes", () => {
    expect(ruleIds('she said "hello and left')).toContain("unbalanced-quote");
  });

  it("flags bidi override controls", () => {
    const findings = checkText("file\u202Etxt.exe");
    expect(findings.map((f) => f.ruleId)).toContain("bidi-override");
  });

  it("flags unbalanced isolate controls", () => {
    expect(ruleIds("مرحبا \u2068hello بالعالم")).toContain("unbalanced-bidi-control");
    expect(ruleIds("مرحبا hello\u2069 بالعالم")).toContain("unbalanced-bidi-control");
    expect(ruleIds("مرحبا \u2068hello\u2069 بالعالم")).not.toContain("unbalanced-bidi-control");
  });

  it("notes Arabic presentation forms", () => {
    // ﷲ is a presentation-form ligature.
    expect(ruleIds("بسم \uFDF2 الرحمن")).toContain("presentation-forms");
  });
});

describe("finding shape", () => {
  it("reports line, column and excerpt", () => {
    const findings = checkText("سطر أول نظيف تمامًا\nراجع https://example.com الآن من فضلك");
    const url = findings.find((f) => f.ruleId === "unisolated-url");
    expect(url?.line).toBe(2);
    expect(url?.column).toBe(6);
    expect(url?.excerpt).toContain("https://example.com");
    expect(url?.source).toBe("text");
  });

  it("sorts findings by position", () => {
    const findings = checkText("مرحبا, راجع https://example.com للمزيد من التفاصيل؟");
    const indexes = findings.map((f) => f.index);
    expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
  });
});
