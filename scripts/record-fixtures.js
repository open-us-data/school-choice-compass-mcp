#!/usr/bin/env node
// Re-record the test fixtures: every open data file (dataset, jurisdictions, each jurisdiction file,
// each schools file, federal credit, OpenAPI).
//
//   node scripts/record-fixtures.js              from the live site, one request per second
//   node scripts/record-fixtures.js --from DIR   from a local build (DIR = the folder that holds dataset.json);
//                                                its own origin is rewritten to https://schoolchoicecompass.com
//
// After recording, run `npm test`: the tests read expected counts from the fixtures,
// so they keep passing when the data changes.

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { DATA_BASE, SITE, userAgent } from "../src/scc/api.js";
import { VERSION } from "../src/server.js";

const { values } = parseArgs({ options: { from: { type: "string" } } });
const root = fileURLToPath(new URL("../test/fixtures/data/v1/", import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let origin = null;
async function load(path) {
  if (values.from) {
    let text = await readFile(join(values.from, path), "utf8");
    if (origin) text = text.split(origin).join(SITE);
    return JSON.parse(text);
  }
  const url = new URL(path, DATA_BASE).toString();
  const res = await fetch(url, { headers: { "User-Agent": userAgent(VERSION), Accept: "application/json" } });
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  await sleep(1000);
  return res.json();
}

if (values.from) {
  const raw = JSON.parse(await readFile(join(values.from, "dataset.json"), "utf8"));
  origin = new URL(raw.about.file).origin;
}

await rm(root, { recursive: true, force: true });
const save = async (path, value) => {
  const body = JSON.stringify(value, null, 2) + "\n";
  const out = join(root, path);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, body);
  console.log(`${path}  ${body.length} bytes`);
};

for (const path of ["dataset.json", "federal-credit.json", "openapi.json"]) await save(path, await load(path));
const list = await load("jurisdictions.json");
await save("jurisdictions.json", list);
for (const j of list.jurisdictions) {
  const code = j.code.toLowerCase();
  await save(`jurisdictions/${code}.json`, await load(`jurisdictions/${code}.json`));
  if (j.schools_file) await save(`jurisdictions/${code}/schools.json`, await load(`jurisdictions/${code}/schools.json`));
}
