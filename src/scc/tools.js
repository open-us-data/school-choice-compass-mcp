// MCP tools backed by the School Choice Compass open data files.

import { z } from "zod";
import { UnknownStateError, NotCoveredError, postalCode, jurisdictionName } from "./api.js";
import {
  footer,
  latestDate,
  plural,
  num,
  programSources,
  programDates,
  parseGrade,
  servesGrade,
  gradeLabel,
} from "./format.js";
import { fold, usd, suggest, unique, joinParts, textResult, errorResult } from "../lib/text.js";
import { NotFoundError, UpstreamError } from "../lib/http.js";

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true };

const stateArg = z
  .string()
  .min(2)
  .max(40)
  .describe("Two-letter postal code (TX, DC, PR) or a name (Texas, New Hampshire).");
const limitArg = z.number().int().min(1).max(100).default(20).describe("Most results to return (1-100).");

/** Run a handler and turn known failures into readable tool errors. */
function guarded(fn) {
  return async (args) => {
    try {
      return await fn(args);
    } catch (e) {
      if (e instanceof UnknownStateError || e instanceof NotCoveredError) return errorResult(e.message);
      if (e instanceof NotFoundError || e instanceof UpstreamError) {
        return errorResult(`The School Choice Compass data files could not be read right now (${e.message}). Try again later.`);
      }
      throw e;
    }
  };
}

const finish = (lines, asOf, official) => textResult([...lines, "", ...footer(asOf, official)].join("\n"));

function coverageLine(list) {
  const codes = list.map((j) => j.code);
  const extra = ["DC", "PR", "GU", "VI", "AS", "MP"].filter((c) => codes.includes(c));
  const states = codes.length - extra.length;
  const names = extra.map((c) => (c === "DC" ? "DC" : jurisdictionName(c)));
  return names.length
    ? `${plural(states, "state", "states")}${names.length > 1 ? ", " + names.slice(0, -1).join(", ") + " and " : " and "}${names.at(-1)}`
    : plural(states, "state", "states");
}

function programLabel(p) {
  return p.short_name && fold(p.short_name) !== fold(p.name) ? `${p.name} (${p.short_name})` : p.name;
}

function factText(label, f, extra) {
  if (!f) return null;
  const meta = joinParts([extra, f.checked ? `checked ${f.checked}` : null, ...(f.sources ?? [])], "; ");
  return `${label}: ${f.text}${meta ? ` [${meta}]` : ""}`;
}

function federalLine(fc) {
  if (!fc) return null;
  const status = fc.participant
    ? `on the IRS list of participating jurisdictions as of ${fc.as_of}`
    : `not on the IRS list of participating jurisdictions as of ${fc.as_of}`;
  return `Federal scholarship tax credit (from 2027): ${status}${fc.page ? ` - ${fc.page}` : ""}. Details: federal_tax_credit.`;
}

function tuitionSummary(t) {
  if (!t) return null;
  const median = t.median_usd != null ? `, median ${usd(t.median_usd)}` : "";
  return (
    `Published tuition: ${plural(t.schools_with_yearly_price, "school publishes", "schools publish")} a yearly price, ` +
    `lowest ${usd(t.lowest_usd)}${median}, highest ${usd(t.highest_usd)} (checked ${t.checked})` +
    `${t.page ? ` - ${t.page}` : ""}. ${t.basis}`
  );
}

function listSummary(j) {
  const l = j.school_list;
  if (!l) return null;
  const src = l.source;
  const from = src ? ` (${joinParts([src.publisher, src.school_year, src.retrieved ? `retrieved ${src.retrieved}` : null])})` : "";
  if (!l.shown) {
    return `Official school list: ${plural(l.schools_on_list, "school", "schools")}${from}; the state limits reuse, so the site links it only: ${src?.original ?? "see the program's official site"}.`;
  }
  return (
    `Official school list: ${plural(l.schools_on_list, "school", "schools")}${from}${l.page ? ` - ${l.page}` : ""}; ` +
    (l.school_profiles_indexed
      ? `${plural(l.school_profiles_indexed, "school has", "schools have")} a profile (find_private_schools).`
      : "no school has a profile yet; the list page names every school.")
  );
}

function orgSummary(j) {
  const o = j.scholarship_organizations;
  if (!o) return null;
  const src = o.source;
  return (
    `Scholarship organizations: ${plural(o.organizations?.length ?? 0, "organization", "organizations")} on the state's list` +
    `${src ? ` (${joinParts([src.publisher, src.retrieved ? `retrieved ${src.retrieved}` : null])})` : ""}` +
    `${o.page ? ` - ${o.page}` : ""}.`
  );
}

function findProgram(programs, query) {
  const q = fold(query);
  const slug = (p) => (p.page ? fold(p.page.replace(/\/$/, "").split("/").pop()) : "");
  const exact = programs.find((p) => fold(p.name) === q || fold(p.short_name) === q || slug(p) === q);
  if (exact) return { hit: exact };
  const near = suggest(programs, query, (p) => p.name, 5);
  const nearShort = suggest(programs, query, (p) => p.short_name ?? "", 5);
  const all = unique([...nearShort, ...near]);
  if (all.length === 1) return { hit: all[0] };
  // every query word in name, short name or type
  const words = q.split(" ").filter(Boolean);
  const byWords = programs.filter((p) => {
    const hay = fold(`${p.name} ${p.short_name ?? ""} ${p.type} ${p.type_label} ${slug(p)}`);
    return words.every((w) => hay.split(" ").includes(w) || hay.includes(w));
  });
  if (byWords.length === 1) return { hit: byWords[0] };
  return { candidates: unique([...all, ...byWords]) };
}

// ---------------------------------------------------------------- schools

function tuitionRows(s, max = 3) {
  const rows = (s.tuition ?? []).filter((t) => t.item === "Tuition");
  if (!rows.length) return null;
  const shown = rows.slice(0, max).map((t) => (t.grade_band ? `${t.grade_band} ${t.value}` : t.value));
  const first = rows[0];
  const more = rows.length > max ? `; ${rows.length - max} more on the profile` : "";
  return `published tuition${first.school_year ? ` ${first.school_year}` : ""} (school website, checked ${first.checked}): ${shown.join("; ")}${more}`;
}

function schoolLine(s, shortNames) {
  const progs = (s.programs ?? []).map((n) => shortNames.get(n) ?? n);
  return `- ${joinParts(
    [
      s.name,
      joinParts([s.city, s.zip], " "),
      s.grades ? `grades ${s.grades}` : null,
      progs.length ? progs.join(", ") : null,
      tuitionRows(s),
      s.profile,
    ],
    " | ",
  )}`;
}

function schoolsAsOf(file) {
  const checks = (file.schools ?? []).flatMap((s) => (s.tuition ?? []).map((t) => t.checked));
  return latestDate(file.source?.retrieved, checks);
}

function matchProgramNames(programs, query) {
  const q = fold(query);
  const words = q.split(" ").filter(Boolean);
  return programs
    .filter((p) => {
      const hay = fold(`${p.name} ${p.short_name ?? ""} ${p.type_label}`);
      return fold(p.short_name) === q || fold(p.name) === q || words.every((w) => hay.includes(w));
    })
    .map((p) => p.name);
}

// ---------------------------------------------------------------- search

function words(q) {
  return fold(q).split(" ").filter(Boolean);
}

function hasAll(hay, ws) {
  const h = ` ${fold(hay)} `;
  return ws.every((w) => h.includes(` ${w}`));
}

/**
 * @param {import("@modelcontextprotocol/sdk/server/mcp.js").McpServer} server
 * @param {import("./api.js").SchoolChoiceApi} api
 */
export function registerTools(server, api) {
  // ---------------------------------------------------------------- list_jurisdictions
  server.registerTool(
    "list_jurisdictions",
    {
      title: "List jurisdictions",
      description:
        "Every U.S. state or territory that School Choice Compass covers with a private school choice program card: number of programs, kinds of help (ESA, voucher, tax-credit scholarship, family tax credit), official school list size, scholarship organizations and federal tax credit participation.",
      inputSchema: {},
      annotations: READ_ONLY,
    },
    guarded(async () => {
      const [ds, list] = await Promise.all([api.dataset(), api.jurisdictions()]);
      const t = ds.totals;
      const kindLabel = (k) => list.kinds?.[k] ?? k;
      const lines = list.jurisdictions.map((j) => {
        const c = j.counts;
        const parts = [
          `${plural(c.programs, "program", "programs")}${j.kinds.length ? ` (${j.kinds.map(kindLabel).join(", ")})` : ""}`,
          c.schools_on_list != null ? `official school list: ${num(c.schools_on_list)} schools` : null,
          c.scholarship_organizations ? plural(c.scholarship_organizations, "scholarship organization", "scholarship organizations") : null,
          `federal credit: ${j.federal_credit_participant ? "participating" : "not participating"}`,
          j.page_indexed ? j.page : null,
        ];
        return `${j.code}  ${j.name}: ${joinParts(parts, " | ")}`;
      });
      return finish(
        [
          `${plural(list.jurisdictions.length, "jurisdiction", "jurisdictions")} with a program card (${coverageLine(list.jurisdictions)}): ` +
            `${num(t.programs)} programs (${num(t.programs_with_page)} confirmed on an official page), ` +
            `${num(t.schools_on_lists)} schools on ${num(t.school_lists_shown)} official lists, ` +
            `${num(t.federal_credit_jurisdictions)} jurisdictions on the IRS list for the federal scholarship tax credit.`,
          ...lines,
          "",
          "Next: get_state_programs(state) for amounts and windows, find_private_schools(state) for listed schools.",
        ],
        ds.about?.updated,
        [],
      );
    }),
  );

  // ---------------------------------------------------------------- get_state_programs
  server.registerTool(
    "get_state_programs",
    {
      title: "State programs",
      description:
        "All private school choice programs of one state or territory: type, who runs it, amount and application window as the official page states them, plus the official school list, scholarship organizations, published tuition and federal tax credit status.",
      inputSchema: { state: stateArg },
      annotations: READ_ONLY,
    },
    guarded(async ({ state }) => {
      const j = await api.jurisdiction(state);
      const lines = [
        `${j.name} (${j.code}): ${plural(j.programs.length, "program", "programs")}${j.page_indexed ? ` - ${j.page}` : ""}`,
      ];
      j.programs.forEach((p, i) => {
        lines.push("");
        lines.push(
          `${i + 1}. ${programLabel(p)} - ${p.type_label}, ${p.run_by_government ? "run by the state" : "run by private scholarship organizations"}.`,
        );
        const amount = factText("Amount", p.amount, p.amount?.school_years_named?.length ? p.amount.school_years_named.join(", ") : null);
        if (amount) lines.push(`   ${amount}`);
        const win = factText("Application window", p.application_window, p.application_window?.school_year);
        if (win) lines.push(`   ${win}`);
        if (!p.confirmed) {
          lines.push(
            `   Not all details are confirmed on an official page yet${p.official_site ? `; check the official site: ${p.official_site}` : "; ask the state education agency"}.`,
          );
        }
        const links = joinParts([p.page ? `Page: ${p.page}` : null, p.official_site ? `Official site: ${p.official_site}` : null], " | ");
        if (links) lines.push(`   ${links}`);
        if (p.schools_on_list != null) lines.push(`   Schools on the official list: ${num(p.schools_on_list)}`);
      });
      lines.push("");
      for (const l of [listSummary(j), orgSummary(j), tuitionSummary(j.tuition), federalLine(j.federal_credit)]) {
        if (l) lines.push(l);
      }
      lines.push("Eligibility and every source of one program: get_program(state, program).");
      const official = unique(j.programs.map((p) => p.official_site));
      const asOf = latestDate(j.checked, j.programs.flatMap(programDates));
      return finish(lines, asOf, official);
    }),
  );

  // ---------------------------------------------------------------- get_program
  server.registerTool(
    "get_program",
    {
      title: "One program",
      description:
        "One program in full: amount, eligibility and application window exactly as the official page states them, each with its official sources and check date. `program` is the name or short name (e.g. TEFA, Students First ESA, Step Up For Students) or a word of it.",
      inputSchema: {
        state: stateArg,
        program: z.string().min(2).max(120).describe("Program name or short name, e.g. TEFA, ESA, town tuitioning."),
      },
      annotations: READ_ONLY,
    },
    guarded(async ({ state, program }) => {
      const j = await api.jurisdiction(state);
      const { hit, candidates } = findProgram(j.programs, program);
      if (!hit) {
        const pool = candidates?.length ? candidates : j.programs;
        return errorResult(
          `${candidates?.length ? `"${program}" matches several programs` : `No program "${program}"`} in ${j.name}. ` +
            `Programs: ${pool.map(programLabel).join("; ")}.`,
        );
      }
      const p = hit;
      const lines = [
        `${programLabel(p)} - ${j.name}`,
        `Type: ${p.type_label}; ${p.run_by_government ? "run by the state" : "scholarships are given by private scholarship organizations"}.`,
      ];
      const amount = factText("Amount", p.amount, p.amount?.school_years_named?.length ? p.amount.school_years_named.join(", ") : null);
      const elig = factText("Eligibility", p.eligibility);
      const win = factText("Application window", p.application_window, p.application_window?.school_year);
      lines.push(amount ?? "Amount: not confirmed on an official page yet.");
      lines.push(elig ?? "Eligibility: not confirmed on an official page yet.");
      lines.push(win ?? "Application window: no dates confirmed on an official page; check the official site.");
      if (!p.confirmed) {
        lines.push(
          `Not all details are confirmed on an official page yet${p.official_site ? `; check ${p.official_site}` : "; ask the state education agency"}.`,
        );
      }
      if (p.official_site) lines.push(`Official site: ${p.official_site}`);
      if (p.page) lines.push(`Page: ${p.page}`);
      if (p.schools_on_list != null) {
        lines.push(`Schools on the official list: ${num(p.schools_on_list)} (find_private_schools with program "${p.short_name ?? p.name}").`);
      }
      if (p.kind === "tcs") {
        const o = orgSummary(j);
        if (o) lines.push(o);
      }
      lines.push("Being on a list or meeting a rule is not a promise of an award; the program decides.");
      return finish(lines, latestDate(programDates(p)), programSources(p));
    }),
  );

  // ---------------------------------------------------------------- find_private_schools
  server.registerTool(
    "find_private_schools",
    {
      title: "Find private schools",
      description:
        "Private schools on a state's official participation list that have a profile on School Choice Compass: town, ZIP, grades, programs and the tuition the school publishes. Filter by city or ZIP, grade and program.",
      inputSchema: {
        state: stateArg,
        city: z.string().min(1).max(80).optional().describe("Town or city (e.g. Austin), or a 5-digit ZIP. Leave out for the whole state."),
        grade: z
          .string()
          .min(1)
          .max(30)
          .optional()
          .describe("Grade the school must serve: PK (Pre-K), K, or 1-12."),
        program: z.string().min(2).max(120).optional().describe("Only schools on the list of this program (name or short name)."),
        name: z.string().min(2).max(120).optional().describe("Words of the school name."),
        limit: limitArg,
      },
      annotations: READ_ONLY,
    },
    guarded(async ({ state, city, grade, program, name, limit = 20 }) => {
      const entry = await api.resolve(state);
      const j = await api.jurisdiction(entry.code);
      const l = j.school_list;
      if (!l) {
        return finish(
          [`${j.name} has no official school list on School Choice Compass. Its programs and official sites: get_state_programs("${j.code}").`],
          j.checked,
          unique(j.programs.map((p) => p.official_site)),
        );
      }
      if (!l.shown || !entry.schools_file) {
        return finish(
          [
            `${j.name}'s official list has ${plural(l.schools_on_list, "school", "schools")}, but the state limits reuse, so the site does not copy it.`,
            `Official list: ${l.source?.original ?? "see the program's official site"}${l.source?.retrieved ? ` (retrieved ${l.source.retrieved})` : ""}.`,
          ],
          l.source?.retrieved ?? j.checked,
          l.source?.original ?? [],
        );
      }
      const file = await api.schools(entry);
      const shortNames = new Map(j.programs.filter((p) => p.short_name).map((p) => [p.name, p.short_name]));
      let rows = file.schools ?? [];
      const filters = [];
      const notes = [];
      let place = j.name;

      if (city) {
        const zip = /^\d{5}$/.test(city.trim()) ? city.trim() : null;
        const q = fold(city);
        const inCity = rows.filter((s) => (zip ? s.zip === zip : fold(s.city) === q));
        if (!inCity.length && rows.length) {
          const counts = new Map();
          for (const s of rows) if (s.city) counts.set(s.city, (counts.get(s.city) ?? 0) + 1);
          const cities = [...counts].map(([n, c]) => ({ n, c }));
          const near = zip ? [] : suggest(cities, city, (x) => x.n, 6);
          const top = cities.sort((a, b) => b.c - a.c).slice(0, 10);
          return errorResult(
            `No school with a profile in "${city}" (${j.name}). ${near.length ? "Closest town names" : "Towns with the most profiles"}: ` +
              `${(near.length ? near : top).map((x) => `${x.n} (${x.c})`).join(", ")}.` +
              (l.page ? ` The list page names every school on the list: ${l.page}` : ""),
          );
        }
        rows = inCity;
        place = zip ? `ZIP ${zip}, ${j.name}` : `${inCity[0]?.city ?? city}, ${j.name}`;
      }
      if (grade) {
        const g = parseGrade(grade);
        if (g == null) return errorResult(`Grade "${grade}" not understood. Use PK, K or a number from 1 to 12.`);
        let unread = 0;
        rows = rows.filter((s) => {
          const v = servesGrade(s.grades, g);
          if (v == null) unread += 1;
          return v === true;
        });
        filters.push(`serving ${gradeLabel(g)}`);
        if (unread) notes.push(`${plural(unread, "school", "schools")} without readable grades left out.`);
      }
      if (program) {
        const names = matchProgramNames(j.programs, program);
        if (!names.length) {
          return errorResult(`No program "${program}" in ${j.name}. Programs: ${j.programs.map(programLabel).join("; ")}.`);
        }
        rows = rows.filter((s) => (s.programs ?? []).some((n) => names.includes(n)));
        filters.push(`on the list of ${names.map((n) => shortNames.get(n) ?? n).join(" or ")}`);
      }
      if (name) {
        const ws = words(name);
        rows = rows.filter((s) => hasAll(s.name, ws));
        filters.push(`name with "${name}"`);
      }

      if (!file.count) {
        return finish(
          [
            `None of the ${plural(file.schools_on_list, "school", "schools")} on ${j.name}'s official list has a profile page yet.` +
              (l.page ? ` The list page names every school: ${l.page}` : ""),
            file.note,
          ],
          schoolsAsOf(file),
          file.source?.original ?? [],
        );
      }
      const lines = [
        `${plural(rows.length, "school", "schools")}${filters.length ? " " + filters.join(", ") : ""} in ${place}` +
          ` (of ${num(file.count)} with a profile; the official list has ${num(file.schools_on_list)}).`,
      ];
      lines.push(...rows.slice(0, limit).map((s) => schoolLine(s, shortNames)));
      if (rows.length > limit) lines.push(`... ${rows.length - limit} more; narrow by city, grade or program, or raise limit.`);
      lines.push(...notes);
      if (l.page) lines.push(`Full list page: ${l.page}`);
      lines.push(file.note);
      return finish(lines, schoolsAsOf(file), file.source?.original ?? []);
    }),
  );

  // ---------------------------------------------------------------- federal_tax_credit
  server.registerTool(
    "federal_tax_credit",
    {
      title: "Federal scholarship tax credit",
      description:
        "The federal scholarship tax credit (26 U.S.C. 25F, from 2027): the rules with their official sources, the IRS list of participating states, and the timeline. With `state`, whether that state or territory is on the IRS list.",
      inputSchema: {
        state: stateArg.optional().describe("Optional: two-letter code or name; leave out for the whole list."),
      },
      annotations: READ_ONLY,
    },
    guarded(async ({ state }) => {
      const f = await api.federalCredit();
      const part = f.participating;
      const lines = [];
      let official = [part.source];
      if (state) {
        const code = postalCode(state);
        if (!code) throw new UnknownStateError(state);
        const hit = part.jurisdictions.find((x) => x.code === code);
        const name = hit?.name ?? jurisdictionName(code);
        lines.push(
          hit
            ? `${name} is on the IRS list of jurisdictions participating in the federal scholarship tax credit (list as of ${part.as_of}, page updated ${part.source_updated}).`
            : `${name} is not on the IRS list of participating jurisdictions (list as of ${part.as_of}, page updated ${part.source_updated}).`,
        );
        if (hit?.page) lines.push(`Page: ${hit.page}`);
        const covered = (await api.jurisdictions()).jurisdictions.some((j) => j.code === code);
        if (covered) lines.push(`${name}'s own programs: get_state_programs("${code}").`);
      } else {
        lines.push(
          `${part.count} jurisdictions are on the IRS list (as of ${part.as_of}, page updated ${part.source_updated}): ` +
            part.jurisdictions.map((x) => x.code).join(", ") +
            ".",
        );
      }
      lines.push("", `Law: ${f.law}.`, "Federal rules:");
      for (const r of f.rules) lines.push(`- ${r.text} [${r.source}]`);
      official = official.concat(f.rules.map((r) => r.source));
      if (!state && f.timeline?.length) {
        lines.push("", "Timeline:");
        for (const t of f.timeline) lines.push(`- ${t.date}: ${t.text}`);
      }
      lines.push("", "Tax questions: general information only; ask a tax professional about your own return.");
      return finish(lines, latestDate(f.checked, part.as_of, f.about?.updated), official);
    }),
  );

  // ---------------------------------------------------------------- search
  server.registerTool(
    "search",
    {
      title: "Search programs and schools",
      description:
        "Search program names and types and the schools with a profile (name, town, ZIP) across all covered jurisdictions, or one state. Every word must match. Example queries: \"Austin\", \"tax-credit scholarship\", \"Iowa ESA\", \"Montessori Austin\".",
      inputSchema: {
        query: z.string().min(2).max(120).describe("Words to look for, e.g. Austin, voucher, Montessori, 50511."),
        state: stateArg.optional().describe("Optional: limit to one state or territory."),
        limit: z.number().int().min(1).max(50).default(15).describe("Most results per group (1-50)."),
      },
      annotations: READ_ONLY,
    },
    guarded(async ({ query, state, limit = 15 }) => {
      const ws = words(query);
      if (!ws.length) return errorResult("Give at least one word or number to search for.");
      const list = await api.jurisdictions();
      let entries = list.jurisdictions;
      if (state) entries = [await api.resolve(state)];
      const files = state ? [await api.jurisdiction(entries[0].code)] : await api.allJurisdictions();

      const programs = [];
      for (const j of files) {
        for (const p of j.programs) {
          const hay = `${j.name} ${j.code} ${p.name} ${p.short_name ?? ""} ${p.type} ${p.type_label}`;
          if (hasAll(hay, ws)) programs.push({ j, p });
        }
      }

      // schools: only words that are not the state's own name or code are needed to match the school
      const schools = [];
      for (const e of entries) {
        if (!e.schools_file || !e.counts.school_profiles_indexed) continue;
        const stateWords = new Set(words(e.name).concat(fold(e.code)));
        const rest = ws.filter((w) => !stateWords.has(w));
        if (!rest.length) continue; // the query only names the state: its programs answer it
        const file = await api.schools(e);
        for (const s of file.schools ?? []) {
          if (hasAll(`${s.name} ${s.city ?? ""} ${s.zip ?? ""}`, rest)) schools.push({ e, s, src: file.source?.original });
        }
      }

      const lines = [`Search "${query}"${state ? ` in ${entries[0].name}` : ""}: ${plural(programs.length, "program", "programs")}, ${plural(schools.length, "school", "schools")} with a profile.`];
      if (programs.length) {
        lines.push("", "Programs:");
        for (const { j, p } of programs.slice(0, limit)) {
          lines.push(`- ${j.code} ${programLabel(p)} - ${p.type_label}${p.page ? ` - ${p.page}` : p.official_site ? ` - official site ${p.official_site}` : ""}`);
        }
        if (programs.length > limit) lines.push(`... ${programs.length - limit} more.`);
      }
      if (schools.length) {
        lines.push("", "Schools:");
        for (const { e, s } of schools.slice(0, limit)) {
          lines.push(`- ${s.name} | ${joinParts([s.city, e.code, s.zip], " ")}${s.grades ? ` | grades ${s.grades}` : ""} | ${s.profile}`);
        }
        if (schools.length > limit) lines.push(`... ${schools.length - limit} more; use find_private_schools with state and city.`);
      }
      if (!programs.length && !schools.length) {
        lines.push("Nothing matched. Try fewer words, a town name, or list_jurisdictions.");
      }
      const asOf = latestDate(files.map((j) => j.checked).concat(files.flatMap((j) => j.programs.flatMap(programDates))));
      const official = unique([
        ...programs.slice(0, limit).map(({ p }) => p.official_site),
        ...schools.slice(0, limit).map(({ src }) => src),
      ]);
      return finish(lines, asOf, official);
    }),
  );
}
