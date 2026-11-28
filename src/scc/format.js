// Wording and small parsers shared by every School Choice Compass answer.

import { unique } from "../lib/text.js";
import { SOURCES_PAGE } from "./api.js";

export const NOT_ADVICE = "Not legal, tax or financial advice; confirm with the program.";

export const INDEPENDENT =
  "School Choice Compass is independent: it is not run by a state, a program administrator, a school or a scholarship organization.";

/**
 * "Source: School Choice Compass (schoolchoicecompass.com), data as of <date>; official source: <url>"
 * @param {string|null|undefined} asOf
 * @param {string|string[]} official one or more official URLs
 */
export function sourceLine(asOf, official) {
  const urls = unique((Array.isArray(official) ? official : [official]).filter((u) => typeof u === "string"));
  const label = urls.length > 1 ? "official sources" : "official source";
  return (
    `Source: School Choice Compass (schoolchoicecompass.com), data as of ${asOf || "unknown"}; ` +
    `${label}: ${urls.length ? urls.join(" ; ") : `see ${SOURCES_PAGE}`}`
  );
}

/** The two closing lines of every answer. */
export function footer(asOf, official) {
  return [sourceLine(asOf, official), NOT_ADVICE];
}

/** The latest of several YYYY-MM-DD dates (ISO dates sort as strings). */
export function latestDate(...dates) {
  const ok = dates.flat().filter((d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d));
  return ok.length ? ok.sort().at(-1) : null;
}

/** "1 program", "3 programs" */
export function plural(n, one, many) {
  return `${Number(n).toLocaleString("en-US")} ${n === 1 ? one : many}`;
}

export function num(n) {
  return n == null ? "n/a" : Number(n).toLocaleString("en-US");
}

/** Every official URL a program record cites. */
export function programSources(p) {
  return unique([
    ...(p.amount?.sources ?? []),
    ...(p.eligibility?.sources ?? []),
    ...(p.application_window?.sources ?? []),
    p.official_site,
  ]);
}

export function programDates(p) {
  return [p.checked, p.amount?.checked, p.eligibility?.checked, p.application_window?.checked];
}

// ---------------------------------------------------------------- grades
// The lists print grades in many ways: "PK-8", "Prekindergarten-12th Grade", "KG-08", "PK, K, 6-8", "9-12".
// Pre-K is -1, kindergarten 0, then 1..12.

function gradeToken(t) {
  const s = t.trim();
  if (!s) return undefined;
  if (s === "pk") return -1;
  if (s === "k") return 0;
  if (/^\d{1,2}$/.test(s)) {
    const n = Number(s);
    return n >= 1 && n <= 12 ? n : null;
  }
  return null;
}

function normalizeGrades(text) {
  return String(text)
    .toLowerCase()
    .replace(/[–—]/g, "-")
    .replace(/\bage \d+\b/g, " ")
    .replace(/pre-?\s?kindergarten|pre-?k\b|\bprek\b|\bpk\b/g, " pk ")
    .replace(/kindergarten|\bkg\b/g, " k ")
    .replace(/(\d+)(st|nd|rd|th)\b/g, "$1")
    .replace(/grades?/g, " ")
    .replace(/\b(to|through)\b/g, "-");
}

/** One grade as a number (-1 = Pre-K, 0 = K), or null. */
export function parseGrade(input) {
  if (input == null) return null;
  const v = gradeToken(normalizeGrades(input).replace(/\s+/g, " "));
  return v ?? null;
}

/** "PK-6 & 9-12" -> [[-1, 6], [9, 12]]; null when nothing can be read. */
export function parseGradeRanges(text) {
  if (text == null) return null;
  const parts = normalizeGrades(text).split(/[,&;/]| and /);
  const ranges = [];
  for (const part of parts) {
    const ends = part.split("-").map(gradeToken).filter((v) => v !== undefined);
    if (!ends.length) continue;
    if (ends.some((v) => v === null)) return null;
    ranges.push([Math.min(...ends), Math.max(...ends)]);
  }
  return ranges.length ? ranges : null;
}

export function gradeLabel(n) {
  if (n === -1) return "Pre-K";
  if (n === 0) return "kindergarten";
  return `grade ${n}`;
}

/** true / false, or null when the school's grades cannot be read. */
export function servesGrade(gradesText, grade) {
  const ranges = parseGradeRanges(gradesText);
  if (!ranges) return null;
  return ranges.some(([a, b]) => grade >= a && grade <= b);
}
