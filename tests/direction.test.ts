import { describe, expect, it } from "vitest";
import { analyzeParagraphs, analyzeText, detectDirection, isolate } from "../src/index.js";

describe("detectDirection", () => {
  it("detects Arabic as rtl", () => {
    expect(detectDirection("مرحبا بالعالم")).toBe("rtl");
  });

  it("detects Latin as ltr", () => {
    expect(detectDirection("Hello world")).toBe("ltr");
  });

  it("uses the first strong character, like dir=auto", () => {
    expect(detectDirection("React مكتبة لبناء الواجهات")).toBe("ltr");
    expect(detectDirection("مكتبة React لبناء الواجهات")).toBe("rtl");
  });

  it("skips weak digits and punctuation", () => {
    expect(detectDirection("123 مرحبا")).toBe("rtl");
    expect(detectDirection("+966 مرحبا")).toBe("rtl");
    expect(detectDirection("(123) hello")).toBe("ltr");
    expect(detectDirection("١٢٣ مرحبا")).toBe("rtl");
  });

  it("returns neutral when there is no strong character", () => {
    expect(detectDirection("123 !?")).toBe("neutral");
    expect(detectDirection("")).toBe("neutral");
    expect(detectDirection("٥٠٪")).toBe("neutral");
  });

  it("detects Hebrew as rtl and Greek/Cyrillic/CJK as ltr", () => {
    expect(detectDirection("שלום")).toBe("rtl");
    expect(detectDirection("Γειά σου")).toBe("ltr");
    expect(detectDirection("Привет")).toBe("ltr");
    expect(detectDirection("你好")).toBe("ltr");
  });

  it("ignores HTML tags", () => {
    expect(detectDirection("<p>مرحبا</p>")).toBe("rtl");
    expect(detectDirection('<span class="x">hello</span>')).toBe("ltr");
  });

  it("ignores isolated content", () => {
    expect(detectDirection("<bdi>https://example.com</bdi> مرحبا بالعالم")).toBe("rtl");
    expect(detectDirection("\u2068hello\u2069 مرحبا")).toBe("rtl");
  });
});

describe("analyzeParagraphs", () => {
  it("classifies each line separately", () => {
    const paragraphs = analyzeParagraphs("مرحبا بالعالم\nHello world\n\n123");
    expect(paragraphs).toHaveLength(3);
    expect(paragraphs[0]?.direction).toBe("rtl");
    expect(paragraphs[1]?.direction).toBe("ltr");
    expect(paragraphs[2]?.direction).toBe("neutral");
  });

  it("reports majority vs first-strong direction", () => {
    const [paragraph] = analyzeParagraphs("React مكتبة لبناء واجهات المستخدم");
    expect(paragraph?.direction).toBe("rtl");
    expect(paragraph?.firstStrongDirection).toBe("ltr");
    expect(paragraph?.firstStrongIndex).toBe(0);
    expect(paragraph?.rtlCount).toBeGreaterThan(paragraph?.ltrCount ?? 0);
  });

  it("keeps offsets into the original input", () => {
    const paragraphs = analyzeParagraphs("hello\nمرحبا");
    expect(paragraphs[1]?.index).toBe(6);
    expect(paragraphs[1]?.firstStrongIndex).toBe(6);
  });
});

describe("analyzeText", () => {
  it("summarises direction, scripts and numeral systems", () => {
    const analysis = analyzeText("السعر ١٢٣ ريال و 456 دولار");
    expect(analysis.direction).toBe("rtl");
    expect(analysis.hasArabic).toBe(true);
    expect(analysis.hasLatin).toBe(false);
    expect(analysis.numeralSystems).toContain("eastern-arabic");
    expect(analysis.numeralSystems).toContain("western");
  });

  it("handles empty input", () => {
    const analysis = analyzeText("");
    expect(analysis.direction).toBe("neutral");
    expect(analysis.paragraphs).toEqual([]);
    expect(analysis.numeralSystems).toEqual([]);
  });
});

describe("isolate", () => {
  it("wraps a value in FSI/PDI", () => {
    expect(isolate("https://example.com")).toBe("\u2068https://example.com\u2069");
  });
});
