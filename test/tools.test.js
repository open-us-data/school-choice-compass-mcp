import { test, before } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer, VERSION } from "../src/server.js";
import { fixtureFetch, connect, call, FIXTURES } from "./support/harness.js";

const fx = (p) => JSON.parse(readFileSync(FIXTURES + "data/v1/" + p, "utf8"));
const SOURCE_RE =
  /Source: School Choice Compass \(schoolchoicecompass\.com\), data as of \d{4}-\d{2}-\d{2}; official sources?: (https?:\/\/|see https:\/\/schoolchoicecompass\.com\/sources\/)/;
const ADVICE = "Not legal, tax or financial advice; confirm with the program.";
const n = (v) => v.toLocaleString("en-US");

/** Every successful answer ends with the Source line and the not-advice line. */
function assertFooter(text) {
  const last = text.trimEnd().split("\n").slice(-2);
  assert.match(last[0], SOURCE_RE, text);
  assert.equal(last[1], ADVICE);
}

let client;
let fetchFn;
before(async () => {
  fetchFn = fixtureFetch();
  client = await connect(createServer({ fetch: fetchFn }));
});

test("lists the expected tools and resources", async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    "federal_tax_credit",
    "find_private_schools",
    "get_program",
    "get_state_programs",
    "list_jurisdictions",
    "search",
  ]);
  for (const t of tools) {
    assert.equal(t.inputSchema.type, "object");
    assert.equal(t.annotations.readOnlyHint, true);
    assert.ok(t.description.length > 40, t.name);
    for (const [k, v] of Object.entries(t.inputSchema.properties ?? {})) assert.ok(v.description, `${t.name}.${k}`);
  }
  const { resources } = await client.listResources();
  assert.deepEqual(resources.map((r) => r.uri).sort(), [
    "school-choice-compass://data-dates.json",
    "school-choice-compass://dataset.json",
    "school-choice-compass://openapi.json",
  ]);
});

test("every request carries the User-Agent and stays inside /data/v1/", async () => {
  await call(client, "list_jurisdictions");
  assert.ok(fetchFn.calls.length > 0);
  for (const c of fetchFn.calls) {
    assert.equal(c.headers["User-Agent"], `school-choice-compass-mcp/${VERSION} (+https://schoolchoicecompass.com/open-data/)`);
    assert.ok(c.url.startsWith("https://schoolchoicecompass.com/data/v1/"), c.url);
  }
});

test("list_jurisdictions: one line per jurisdiction, totals from the data", async () => {
  const ds = fx("dataset.json");
  const list = fx("jurisdictions.json");
  const { text, isError } = await call(client, "list_jurisdictions");
  assert.equal(isError, false);
  assert.ok(text.startsWith(`${list.jurisdictions.length} jurisdictions with a program card`));
  assert.equal(list.jurisdictions.length, ds.totals.jurisdictions);
  assert.ok(text.includes(`${n(ds.totals.programs)} programs (${n(ds.totals.programs_with_page)} confirmed`));
  assert.ok(text.includes(`${n(ds.totals.schools_on_lists)} schools on ${n(ds.totals.school_lists_shown)} official lists`));
  assert.ok(text.includes(`${ds.totals.federal_credit_jurisdictions} jurisdictions on the IRS list`));
  for (const j of list.jurisdictions) assert.match(text, new RegExp(`^${j.code}  ${j.name}: ${j.counts.programs} program`, "m"));
  // noindex hub pages are not linked
  for (const j of list.jurisdictions.filter((x) => !x.page_indexed)) assert.ok(!text.includes(j.page), j.code);
  assert.ok(text.includes(`data as of ${ds.about.updated}`));
  assertFooter(text);
});

test("get_state_programs: every program with amount, window and sources", async () => {
  const az = fx("jurisdictions/az.json");
  for (const input of ["az", "AZ", "Arizona"]) {
    const { text, isError } = await call(client, "get_state_programs", { state: input });
    assert.equal(isError, false, input);
    assert.ok(text.startsWith(`Arizona (AZ): ${az.programs.length} programs`));
    for (const p of az.programs) {
      assert.ok(text.includes(p.name), p.name);
      if (p.amount) assert.ok(text.includes(p.amount.text));
      if (p.application_window) assert.ok(text.includes(p.application_window.text));
      if (!p.confirmed) assert.match(text, /Not all details are confirmed on an official page yet/);
    }
    assert.ok(text.includes(az.programs[0].amount.sources[0]));
    assert.match(text, az.federal_credit.participant ? /on the IRS list/ : /not on the IRS list/);
    assertFooter(text);
  }
});

test("get_state_programs: list, organizations and tuition summaries", async () => {
  const tx = fx("jurisdictions/tx.json");
  const { text } = await call(client, "get_state_programs", { state: "Texas" });
  assert.ok(text.includes(`Official school list: ${n(tx.school_list.schools_on_list)} schools`));
  assert.ok(text.includes(`${n(tx.school_list.school_profiles_indexed)} schools have a profile`));
  assert.ok(text.includes(`${tx.tuition.schools_with_yearly_price} schools publish a yearly price`));
  const pa = fx("jurisdictions/pa.json");
  const r = await call(client, "get_state_programs", { state: "Pennsylvania" });
  assert.ok(r.text.includes(`Scholarship organizations: ${n(pa.scholarship_organizations.organizations.length)} organizations`));
});

test("a real state without a program card and nonsense input are readable errors", async () => {
  const list = fx("jurisdictions.json");
  const ca = await call(client, "get_state_programs", { state: "California" });
  assert.equal(ca.isError, true);
  assert.ok(ca.text.includes(`California has no private school choice program card`));
  assert.ok(ca.text.includes(`${list.jurisdictions.length} jurisdictions have one`));
  const bad = await call(client, "get_state_programs", { state: "Atlantis" });
  assert.equal(bad.isError, true);
  assert.match(bad.text, /Unknown state/);
});

test("get_program: amount, eligibility, window and every source", async () => {
  const ia = fx("jurisdictions/ia.json");
  const p = ia.programs.find((x) => x.short_name === "Students First ESA");
  for (const q of ["Students First ESA", "students-first-esa", "ESA"]) {
    const { text, isError } = await call(client, "get_program", { state: "Iowa", program: q });
    assert.equal(isError, false, q);
    assert.ok(text.includes(p.amount.text));
    assert.ok(text.includes(p.eligibility.text));
    assert.ok(text.includes(p.application_window.text));
    assert.ok(text.includes(`checked ${p.amount.checked}`));
    for (const u of p.amount.sources) assert.ok(text.includes(u));
    assert.ok(text.includes(`data as of ${p.checked}`));
    assertFooter(text);
  }
});

test("get_program: ambiguous or unknown names list the programs", async () => {
  const az = fx("jurisdictions/az.json");
  const amb = await call(client, "get_program", { state: "az", program: "tax credit" });
  assert.equal(amb.isError, true);
  assert.match(amb.text, /matches several programs/);
  const miss = await call(client, "get_program", { state: "az", program: "zebra" });
  assert.equal(miss.isError, true);
  for (const p of az.programs) assert.ok(miss.text.includes(p.name));
});

test("get_program: unconfirmed program says so and points to the official site", async () => {
  const az = fx("jurisdictions/az.json");
  const p = az.programs.find((x) => !x.confirmed && x.official_site);
  const { text, isError } = await call(client, "get_program", { state: "az", program: p.short_name });
  assert.equal(isError, false);
  assert.match(text, /Not all details are confirmed on an official page yet/);
  assert.ok(text.includes(p.official_site));
});

test("find_private_schools: city filter, counts and tuition from the file", async () => {
  const tx = fx("jurisdictions/tx/schools.json");
  const austin = tx.schools.filter((s) => s.city === "Austin");
  const { text, isError } = await call(client, "find_private_schools", { state: "TX", city: "austin", limit: 100 });
  assert.equal(isError, false);
  assert.ok(text.startsWith(`${austin.length} schools in Austin, Texas (of ${n(tx.count)} with a profile; the official list has ${n(tx.schools_on_list)})`));
  const withTuition = austin.find((s) => s.tuition.some((t) => t.item === "Tuition"));
  assert.ok(text.includes(withTuition.profile));
  assert.ok(text.includes(withTuition.tuition.find((t) => t.item === "Tuition").value));
  assert.ok(text.includes(tx.note));
  assert.ok(text.includes(`official source: ${tx.source.original}`));
  assertFooter(text);
});

test("find_private_schools: grade, program, ZIP and limit", async () => {
  const ia = fx("jurisdictions/ia/schools.json");
  const k = await call(client, "find_private_schools", { state: "ia", grade: "K", limit: 1 });
  assert.equal(k.isError, false);
  assert.match(k.text, /^\d+ schools serving kindergarten in Iowa/);
  assert.match(k.text, /more; narrow by city, grade or program/);
  const zip = ia.schools[0].zip;
  const z = await call(client, "find_private_schools", { state: "ia", city: zip });
  const atZip = ia.schools.filter((s) => s.zip === zip);
  assert.ok(z.text.startsWith(`${atZip.length} school${atZip.length === 1 ? "" : "s"} in ZIP ${zip}, Iowa`));
  const fl = fx("jurisdictions/fl/schools.json");
  const ftc = fl.schools.filter((s) => s.programs.includes("Florida Tax Credit Scholarship Program"));
  const p = await call(client, "find_private_schools", { state: "fl", program: "FTC", limit: 100 });
  assert.ok(p.text.startsWith(`${ftc.length} schools on the list of FTC in Florida`), p.text);
  const bad = await call(client, "find_private_schools", { state: "fl", grade: "13" });
  assert.equal(bad.isError, true);
});

test("find_private_schools: unknown city suggests the closest town names", async () => {
  const { text, isError } = await call(client, "find_private_schools", { state: "TX", city: "Austn" });
  assert.equal(isError, true);
  assert.match(text, /Austin \(\d+\)/);
});

test("find_private_schools: link-only list, list without profiles, no list", async () => {
  const wi = fx("jurisdictions/wi.json");
  const w = await call(client, "find_private_schools", { state: "WI" });
  assert.equal(w.isError, false);
  assert.match(w.text, /the state limits reuse/);
  assert.ok(w.text.includes(wi.school_list.source.original));
  assertFooter(w.text);
  const vt = fx("jurisdictions/vt.json");
  const v = await call(client, "find_private_schools", { state: "Vermont" });
  assert.ok(v.text.startsWith(`None of the ${vt.school_list.schools_on_list} schools on Vermont's official list has a profile page yet.`));
  assert.ok(v.text.includes(vt.school_list.page));
  const az = await call(client, "find_private_schools", { state: "Arizona" });
  assert.match(az.text, /Arizona has no official school list/);
  assertFooter(az.text);
});

test("federal_tax_credit: whole list, rules with sources and timeline", async () => {
  const f = fx("federal-credit.json");
  const { text, isError } = await call(client, "federal_tax_credit", {});
  assert.equal(isError, false);
  assert.ok(text.startsWith(`${f.participating.count} jurisdictions are on the IRS list (as of ${f.participating.as_of}`));
  assert.equal(f.participating.jurisdictions.length, f.participating.count);
  for (const r of f.rules) assert.ok(text.includes(r.text));
  for (const t of f.timeline) assert.ok(text.includes(t.text));
  assert.ok(text.includes(f.participating.source));
  assertFooter(text);
});

test("federal_tax_credit: participating, not participating, not covered by a program card", async () => {
  const f = fx("federal-credit.json");
  const co = f.participating.jurisdictions.find((x) => x.code === "CO");
  const a = await call(client, "federal_tax_credit", { state: "Colorado" });
  assert.match(a.text, /^Colorado is on the IRS list/);
  if (co.page) assert.ok(a.text.includes(co.page));
  const b = await call(client, "federal_tax_credit", { state: "az" });
  assert.match(b.text, /^Arizona is not on the IRS list/);
  assert.match(b.text, /get_state_programs\("AZ"\)/);
  const c = await call(client, "federal_tax_credit", { state: "CA" });
  assert.match(c.text, /^California is not on the IRS list/);
  assert.ok(!c.text.includes("get_state_programs"));
  const d = await call(client, "federal_tax_credit", { state: "Narnia" });
  assert.equal(d.isError, true);
});

test("search: schools across states, programs by words, state filter", async () => {
  const tx = fx("jurisdictions/tx/schools.json");
  const austinWord = tx.schools.filter((s) => /\baustin/i.test(`${s.name} ${s.city}`));
  const a = await call(client, "search", { query: "Austin", limit: 3 });
  assert.equal(a.isError, false);
  assert.ok(a.text.includes(`${n(austinWord.length)} schools with a profile`), a.text.split("\n")[0]);
  assertFooter(a.text);

  const all = fx("jurisdictions.json").jurisdictions.map((j) => fx(`jurisdictions/${j.code.toLowerCase()}.json`));
  const tcs = all.flatMap((j) => j.programs).filter((p) => /tax-credit scholarship/i.test(p.type_label));
  const t = await call(client, "search", { query: "tax-credit scholarship", limit: 50 });
  const found = Number(/: (\d+) programs/.exec(t.text)[1]);
  assert.ok(found >= tcs.length, t.text.split("\n")[0]);
  for (const p of tcs) assert.ok(t.text.includes(p.name), p.name);

  const i = await call(client, "search", { query: "Iowa ESA" });
  assert.match(i.text, /IA Students First Education Savings Accounts/);

  const s = await call(client, "search", { query: "voucher", state: "Indiana" });
  assert.match(s.text, /in Indiana/);
  assert.ok(!/^- (?!IN )[A-Z]{2} /m.test(s.text.split("Schools:")[0]), "only Indiana programs");

  const none = await call(client, "search", { query: "qqqzzz" });
  assert.match(none.text, /Nothing matched/);
  assertFooter(none.text);
});

test("resources: openapi, dataset summary, data dates", async () => {
  const api = fx("openapi.json");
  const o = await client.readResource({ uri: "school-choice-compass://openapi.json" });
  assert.equal(JSON.parse(o.contents[0].text).openapi, api.openapi);
  const ds = fx("dataset.json");
  const d = JSON.parse((await client.readResource({ uri: "school-choice-compass://dataset.json" })).contents[0].text);
  assert.deepEqual(d.totals, ds.totals);
  assert.equal(d.updated, ds.about.updated);
  assert.equal(d.use.licence.compilation, ds.about.use.licence.compilation);
  const list = fx("jurisdictions.json");
  const dates = JSON.parse((await client.readResource({ uri: "school-choice-compass://data-dates.json" })).contents[0].text);
  assert.equal(dates.jurisdictions.length, list.jurisdictions.length);
  assert.equal(dates.federal_credit.irs_list_as_of, fx("federal-credit.json").participating.as_of);
  const vt = dates.jurisdictions.find((j) => j.code === "VT");
  assert.equal(vt.school_list_retrieved, fx("jurisdictions/vt.json").school_list.source.retrieved);
});

test("base URL is configurable", async () => {
  const f = fixtureFetch();
  const c = await connect(createServer({ fetch: f, baseUrl: "https://mirror.example/data/v1/" }));
  await call(c, "list_jurisdictions");
  assert.ok(f.calls.every((x) => x.url.startsWith("https://mirror.example/data/v1/")));
});
