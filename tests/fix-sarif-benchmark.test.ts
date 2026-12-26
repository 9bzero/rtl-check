import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { applyFixes, fixCss, fixText, toSarif, checkText, checkCss, checkUtilityClasses, checkAiOutput } from "../src/index.js";
import { runCli, type CliIo } from "../src/cli.js";

describe("safe fixes", () => {
  it("rewrites physical CSS to logical, leaves judgement calls alone", () => {
    const r = fixCss(".card { margin-left: 16px; text-align: left; padding: 0 8px 0 16px; }");
    expect(r.output).toContain("margin-inline-start: 16px");
    expect(r.output).toContain("text-align: start");
    expect(r.output).toContain("padding: 0 8px 0 16px"); // asymmetric shorthand: reported, not rewritten
    expect(r.applied.map((f) => f.ruleId)).toEqual(["physical-property", "physical-value"]);
  });
  it("fixes utility classes and isolates embedded LTR values", () => {
    expect(fixCss('<div class="ml-4 text-left"></div>').output).toContain("ms-4 text-start");
    const t = fixText("راجع https://example.com/docs للمزيد من التفاصيل");
    expect(t.output).toContain("⁨https://example.com/docs⁩");
    expect(checkText(t.output).filter((f) => f.ruleId === "unisolated-url")).toEqual([]);
  });
  it("skips overlapping and non-safe findings", () => {
    const findings = checkCss(".x { margin-left: 1px; }");
    const dup = [...findings, ...findings];
    const r = applyFixes(".x { margin-left: 1px; }", dup);
    expect(r.applied).toHaveLength(1);
    expect(r.output).toBe(".x { margin-inline-start: 1px; }");
  });
});

describe("SARIF", () => {
  it("emits rules, results, locations and fixes", () => {
    const sarif = toSarif([{ file: "app.css", findings: checkCss(".x { margin-left: 1px; }") }]) as any;
    expect(sarif.version).toBe("2.1.0");
    const run = sarif.runs[0];
    expect(run.tool.driver.rules[0].id).toBe("physical-property");
    expect(run.results[0].level).toBe("warning");
    expect(run.results[0].locations[0].physicalLocation.region.startLine).toBe(1);
    expect(run.results[0].fixes[0].artifactChanges[0].replacements[0].insertedContent.text).toBe("margin-inline-start");
  });
});

describe("CLI --fix / --format sarif / --fail-on", () => {
  function fakeIo(files: Record<string, string>) {
    const out: string[] = []; const written: Record<string, string> = {};
    const io: CliIo = {
      readFile: async (p) => { if (!(p in files)) throw new Error("ENOENT"); return files[p] as string; },
      writeFile: async (p, c) => { written[p] = c; files[p] = c; },
      readStdin: async () => "", write: (t) => out.push(t), writeError: () => {},
    };
    return { io, out: () => out.join(""), written };
  }
  it("--fix rewrites the file and re-checks clean", async () => {
    const { io, written } = fakeIo({ "app.css": ".x { margin-left: 8px; }" });
    expect(await runCli(["--fix", "app.css"], io)).toBe(0);
    expect(written["app.css"]).toContain("margin-inline-start");
  });
  it("--fix without files exits 2; sarif and fail-on work", async () => {
    const a = fakeIo({}); expect(await runCli(["--fix"], a.io)).toBe(2);
    const b = fakeIo({ "a.txt": "خصم 50% على جميع المنتجات اليوم" });
    expect(await runCli(["--fail-on", "info", "a.txt"], b.io)).toBe(1);
    const c = fakeIo({ "a.txt": "خصم 50% على جميع المنتجات اليوم" });
    expect(await runCli(["--fail-on", "never", "a.txt"], c.io)).toBe(0);
    const d = fakeIo({ "app.css": ".x { left: 0; }" });
    await runCli(["--format", "sarif", "app.css"], d.io);
    expect(JSON.parse(d.out()).runs[0].results[0].ruleId).toBe("physical-property");
  });
});

describe("published benchmark corpus", () => {
  it("reproduces precision/recall 1.0 on its 26 labeled synthetic cases", () => {
    const { cases } = JSON.parse(readFileSync(new URL("../benchmark/cases.json", import.meta.url), "utf8"));
    let tp = 0, fp = 0, fn = 0;
    for (const c of cases) {
      const findings = c.kind === "css" ? checkCss(c.input)
        : c.kind === "ai" ? checkAiOutput(c.input)
        : [...checkText(c.input), ...checkUtilityClasses(c.input)];
      const got = [...new Set(findings.map((f: any) => f.ruleId))];
      tp += c.expectedRules.filter((r: string) => got.includes(r)).length;
      fn += c.expectedRules.filter((r: string) => !got.includes(r)).length;
      fp += got.filter((r: string) => !c.expectedRules.includes(r)).length;
    }
    expect(cases).toHaveLength(26);
    expect({ tp, fp, fn }).toEqual({ tp: 20, fp: 0, fn: 0 });
  });
});
