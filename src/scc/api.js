// The School Choice Compass open data files (static JSON under /data/v1/).
// File layout and field names follow https://schoolchoicecompass.com/data/v1/openapi.json.

import { JsonClient, NotFoundError } from "../lib/http.js";
import { fold } from "../lib/text.js";
import { JURISDICTIONS } from "./jurisdictions.js";

export const SITE = "https://schoolchoicecompass.com";
export const DATA_BASE = `${SITE}/data/v1/`;
export const OPEN_DATA_PAGE = `${SITE}/open-data/`;
export const SOURCES_PAGE = `${SITE}/sources/`;

export class UnknownStateError extends Error {
  constructor(input) {
    super(
      `Unknown state: "${input}". Use a two-letter postal code (TX, DC, PR) or a name (Texas, New Hampshire); list_jurisdictions shows the covered ones.`,
    );
    this.name = "UnknownStateError";
  }
}

/** A real state or territory that has no program card on the site. */
export class NotCoveredError extends Error {
  constructor(entry, coveredCount) {
    super(
      `${entry.name} has no private school choice program card on School Choice Compass (${coveredCount} jurisdictions have one; see list_jurisdictions). ` +
        "Its federal scholarship tax credit status is in federal_tax_credit.",
    );
    this.name = "NotCoveredError";
    this.entry = entry;
  }
}

export function userAgent(version) {
  return `school-choice-compass-mcp/${version} (+${OPEN_DATA_PAGE})`;
}

/** Postal code for "tx", "TX", "Texas", "new-hampshire", "Washington DC"; null when unknown. */
export function postalCode(input) {
  const q = fold(input);
  if (!q) return null;
  const hit = JURISDICTIONS.find(
    (j) => fold(j.code) === q || fold(j.name) === q || (j.aliases ?? []).some((a) => fold(a) === q),
  );
  return hit ? hit.code : null;
}

export function jurisdictionName(code) {
  return JURISDICTIONS.find((j) => j.code === code)?.name ?? code;
}

export class SchoolChoiceApi {
  /** @param {JsonClient} client */
  constructor(client) {
    this.client = client;
  }

  static create({ version, baseUrl = DATA_BASE, fetch, ttlMs } = {}) {
    return new SchoolChoiceApi(
      new JsonClient({ baseUrl, userAgent: userAgent(version), fetch, ttlMs, maxEntries: 128 }),
    );
  }

  dataset() {
    return this.client.get("dataset.json");
  }
  jurisdictions() {
    return this.client.get("jurisdictions.json");
  }
  federalCredit() {
    return this.client.get("federal-credit.json");
  }
  openapi() {
    return this.client.get("openapi.json");
  }
  urlOf(path) {
    return this.client.url(path);
  }

  /**
   * Resolve user input to the jurisdictions.json entry.
   * Throws UnknownStateError for nonsense, NotCoveredError for a real state without a program card.
   */
  async resolve(input) {
    const code = postalCode(input);
    if (!code) throw new UnknownStateError(input);
    const { jurisdictions } = await this.jurisdictions();
    const hit = jurisdictions.find((j) => j.code === code);
    if (!hit) throw new NotCoveredError({ code, name: jurisdictionName(code) }, jurisdictions.length);
    return hit;
  }

  async #file(entry, path) {
    try {
      return await this.client.get(path);
    } catch (e) {
      if (e instanceof NotFoundError) throw new UnknownStateError(entry.name);
      throw e;
    }
  }

  /** One jurisdiction file (programs, list, organizations, tuition, federal status). */
  async jurisdiction(input) {
    const entry = await this.resolve(input);
    return this.#file(entry, `jurisdictions/${entry.code.toLowerCase()}.json`);
  }

  /** The schools file of a shown list, or null when the jurisdiction has none. */
  async schools(entry) {
    if (!entry.schools_file) return null;
    return this.#file(entry, `jurisdictions/${entry.code.toLowerCase()}/schools.json`);
  }

  /** Every jurisdiction file, a few at a time (cached afterwards). */
  async allJurisdictions() {
    const { jurisdictions } = await this.jurisdictions();
    return mapLimit(jurisdictions, 4, (j) => this.client.get(`jurisdictions/${j.code.toLowerCase()}.json`));
  }
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}
