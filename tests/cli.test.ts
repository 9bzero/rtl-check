import { describe, expect, it } from "vitest";
import { runCli, type CliIo } from "../src/cli.js";

function fakeIo(files: Record<string, string> = {}, stdin = "") {
  const out: string[] = [];
  const err: string[] = [];
  const io: CliIo = {
    readFile: async (path) => {
      const content = files[path];
      if (content === undefined) throw new Error(`ENOENT: ${path}`);
      return content;
    },
    readStdin: async () => stdin,
    write: (text) => out.push(text),
    writeError: (text) => err.push(text),
  };
  return { io, out: () => out.join(""), err: () => err.join("") };
}

describe("runCli", () => {
  it("prints help and version", async () => {
    const help = fakeIo();
    expect(await runCli(["--help"], help.io)).toBe(0);
    expect(help.out()).toContain("Usage:");
    const version = fakeIo();
    expect(await runCli(["--version"], version.io)).toBe(0);
    expect(version.out().trim()).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("exits 0 for clean stdin text", async () => {
    const { io, out } = fakeIo({}, "مرحبا بالعالم، كيف حالك؟");
    expect(await runCli([], io)).toBe(0);
    expect(out()).toContain("no findings");
  });

  it("exits 1 and reports findings with position", async () => {
    const { io, out } = fakeIo({}, "راجع https://example.com للمزيد من التفاصيل");
    expect(await runCli([], io)).toBe(1);
    expect(out()).toContain("<stdin>:1:");
    expect(out()).toContain("unisolated-url");
  });

  it("exits 0 when only info findings exist", async () => {
    const { io } = fakeIo({}, "خصم 50% على جميع المنتجات اليوم");
    expect(await runCli([], io)).toBe(0);
  });

  it("detects CSS by file extension", async () => {
    const { io, out } = fakeIo({ "app.css": ".x { margin-left: 8px; }" });
    expect(await runCli(["app.css"], io)).toBe(1);
    expect(out()).toContain("app.css:1:");
    expect(out()).toContain("physical-property");
  });

  it("forces CSS mode with --css on stdin", async () => {
    const { io, out } = fakeIo({}, ".x { padding-right: 4px; }");
    expect(await runCli(["--css"], io)).toBe(1);
    expect(out()).toContain("padding-inline-end");
  });

  it("emits JSON with --json", async () => {
    const { io, out } = fakeIo({ "a.txt": "مرحبا (بالعالم" });
    expect(await runCli(["--json", "a.txt"], io)).toBe(1);
    const report = JSON.parse(out()) as Array<{ file: string; findings: Array<{ ruleId: string }> }>;
    expect(report[0]?.file).toBe("a.txt");
    expect(report[0]?.findings[0]?.ruleId).toBe("unbalanced-bracket");
  });

  it("passes direction and numeral options through", async () => {
    const { io, out } = fakeIo({}, "لديك ٥ رسائل جديدة");
    expect(await runCli(["--numerals", "western"], io)).toBe(0);
    expect(out()).toContain("numeral-style");
  });

  it("exits 2 on unreadable files and bad options", async () => {
    const missing = fakeIo();
    expect(await runCli(["nope.txt"], missing.io)).toBe(2);
    expect(missing.err()).toContain("cannot read");
    const bad = fakeIo();
    expect(await runCli(["--direction", "sideways"], bad.io)).toBe(2);
    const unknown = fakeIo();
    expect(await runCli(["--frobnicate"], unknown.io)).toBe(2);
  });
});
