/** SARIF 2.1.0 report builder for GitHub code scanning and other tools. */
import type { Finding, Severity } from "./types.js";

const LEVEL: Record<Severity, string> = { error: "error", warning: "warning", info: "note" };

export interface FileReport {
  file: string;
  findings: Finding[];
}

export function toSarif(report: FileReport[], version = "0.2.0"): Record<string, unknown> {
  const rules = new Map<string, Finding>();
  for (const { findings } of report)
    for (const f of findings) if (!rules.has(f.ruleId)) rules.set(f.ruleId, f);
  return {
    $schema: "https://json.schemastore.org/sarif-2.1.0.json",
    version: "2.1.0",
    runs: [
      {
        tool: {
          driver: {
            name: "rtl-check",
            version,
            informationUri: "https://github.com/9bzero/rtl-check",
            rules: [...rules.values()].map((f) => ({
              id: f.ruleId,
              name: f.ruleId,
              shortDescription: { text: f.message },
              help: { text: f.suggestion },
              defaultConfiguration: { level: LEVEL[f.severity] },
            })),
          },
        },
        results: report.flatMap(({ file, findings }) =>
          findings.map((f) => ({
            ruleId: f.ruleId,
            level: LEVEL[f.severity],
            message: { text: `${f.message} ${f.suggestion}` },
            locations: [
              {
                physicalLocation: {
                  artifactLocation: { uri: file },
                  region: {
                    startLine: f.line,
                    startColumn: f.column,
                    charOffset: f.index,
                    charLength: f.length,
                    snippet: { text: f.excerpt },
                  },
                },
              },
            ],
            ...(f.fix !== undefined
              ? {
                  fixes: [
                    {
                      description: { text: `Replace with ${f.fix}` },
                      artifactChanges: [
                        {
                          artifactLocation: { uri: file },
                          replacements: [
                            {
                              deletedRegion: {
                                startLine: f.line,
                                startColumn: f.column,
                                charOffset: f.index,
                                charLength: f.length,
                              },
                              insertedContent: { text: f.fix },
                            },
                          ],
                        },
                      ],
                    },
                  ],
                }
              : {}),
          })),
        ),
      },
    ],
  };
}
