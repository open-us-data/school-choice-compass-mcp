import { test } from "node:test";
import assert from "node:assert/strict";
import { parseGrade, parseGradeRanges, servesGrade, sourceLine, latestDate } from "../src/scc/format.js";
import { postalCode } from "../src/scc/api.js";

test("grades as the official lists print them", () => {
  const cases = {
    "PK-8": [[-1, 8]],
    "Prekindergarten-12th Grade": [[-1, 12]],
    "KG-08": [[0, 8]],
    "PK, K, 6-8": [[-1, -1], [0, 0], [6, 8]],
    "PK-6 & 9-12": [[-1, 6], [9, 12]],
    "9th Grade-12th Grade": [[9, 12]],
    Kindergarten: [[0, 0]],
    "Pre-Kindergarten - Age 3-Pre-Kindergarten - Age 4": [[-1, -1]],
  };
  for (const [text, want] of Object.entries(cases)) assert.deepEqual(parseGradeRanges(text), want, text);
  assert.equal(parseGradeRanges(null), null);
  assert.equal(parseGradeRanges("46093.0"), null);
});

test("grade input", () => {
  assert.equal(parseGrade("PK"), -1);
  assert.equal(parseGrade("pre-k"), -1);
  assert.equal(parseGrade("K"), 0);
  assert.equal(parseGrade("kindergarten"), 0);
  assert.equal(parseGrade("3rd"), 3);
  assert.equal(parseGrade("9th grade"), 9);
  assert.equal(parseGrade("13"), null);
  assert.equal(servesGrade("PK-6 & 9-12", 7), false);
  assert.equal(servesGrade("PK-6 & 9-12", 10), true);
  assert.equal(servesGrade(null, 3), null);
});

test("state input", () => {
  assert.equal(postalCode("tx"), "TX");
  assert.equal(postalCode("New Hampshire"), "NH");
  assert.equal(postalCode("new-hampshire"), "NH");
  assert.equal(postalCode("Washington DC"), "DC");
  assert.equal(postalCode("D.C."), "DC");
  assert.equal(postalCode("Puerto Rico"), "PR");
  assert.equal(postalCode("Washington"), "WA");
  assert.equal(postalCode("Atlantis"), null);
});

test("source line", () => {
  assert.equal(
    sourceLine("2026-11-27", ["https://a.gov/x", "https://a.gov/x"]),
    "Source: School Choice Compass (schoolchoicecompass.com), data as of 2026-11-27; official source: https://a.gov/x",
  );
  assert.match(sourceLine(null, []), /data as of unknown; official source: see https:\/\/schoolchoicecompass\.com\/sources\/$/);
  assert.equal(latestDate("2026-11-11", ["2026-11-27", null], "x"), "2026-11-27");
});
