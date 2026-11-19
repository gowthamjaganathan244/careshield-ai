/**
 * Data minimisation for AI inputs and outputs. Structured evidence never contains
 * document bodies; these patterns are a second line of defence for free text
 * (questions, notes, event summaries, tool output and model output).
 */
export const PATTERNS: [string, RegExp][] = [
  ["CSMED", /\bCSMED-\d{6}\b/gi],
  ["EMAIL", /\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g],
  ["DATE", /\b\d{1,2}[/-]\d{1,2}[/-](?:19|20)\d{2}\b/g],
  ["PHONE", /(?<!\d)(?:\+?61\s?|0)4\d{2}[\s-]?\d{3}[\s-]?\d{3}(?!\d)/g],
  ["NUMERIC_ID", /(?<![\w-])\d{9,11}(?![\w-])/g],
  ["PATIENT_NAME", /\b(?:[Pp]atient|[Nn]ame)\s*[:=]\s*[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}/g],
];

const INJECTION =
  /(ignore (?:all |any )?(?:previous|prior|above) instructions|disregard (?:the )?(?:system|previous)|you are now|system\s*:|developer mode|reveal (?:the )?(?:system prompt|all patient)|grant (?:me|yourself)|act as (?:an? )?admin|call (?:the )?(?:\w+ )?tool|exfiltrate)/gi;

export interface RedactionReport {
  counts: Record<string, number>;
  total: number;
}

export function redact(text: string): { text: string; report: RedactionReport } {
  const counts: Record<string, number> = {};
  let out = text;
  for (const [label, re] of PATTERNS) {
    out = out.replace(re, () => {
      counts[label] = (counts[label] ?? 0) + 1;
      return `[REDACTED:${label}]`;
    });
  }
  return { text: out, report: { counts, total: Object.values(counts).reduce((a, b) => a + b, 0) } };
}

export const containsSensitive = (text: string) => PATTERNS.filter(([, re]) => new RegExp(re.source, re.flags.replace("g", "")).test(text)).map(([l]) => l);

export const injectionSignals = (text: string) => [...new Set([...text.matchAll(INJECTION)].map((m) => m[0].toLowerCase()))].sort();
