// Builds the School Choice Compass MCP server. Transport is chosen in bin/.

import { readFileSync } from "node:fs";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { SchoolChoiceApi, DATA_BASE } from "./scc/api.js";
import { registerTools } from "./scc/tools.js";
import { registerResources } from "./scc/resources.js";
import { INDEPENDENT } from "./scc/format.js";

export const VERSION = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;

const INSTRUCTIONS = [
  "Read-only open data from School Choice Compass (https://schoolchoicecompass.com): U.S. private school choice programs by state",
  "(education savings accounts, vouchers, tax-credit scholarships, family tax credits, town tuitioning), the private schools on official",
  "participation lists that have a profile, and the federal scholarship tax credit. Start with list_jurisdictions when the state is unclear.",
  "When you pass facts on, quote the Source line with its check date. Never tell a family that a child qualifies or how much they will get:",
  "quote the rule and send them to the program. A school on a list was accepted by the state; that says nothing about quality or admission.",
  "Tuition is what the school published, not a quote. Tax questions go to a tax professional. Do not use the school data for bulk messages.",
  INDEPENDENT,
].join(" ");

/**
 * @param {{ api?: SchoolChoiceApi, fetch?: typeof fetch, baseUrl?: string, ttlMs?: number }} [opts]
 */
export function createServer(opts = {}) {
  const api =
    opts.api ??
    SchoolChoiceApi.create({ version: VERSION, baseUrl: opts.baseUrl ?? DATA_BASE, fetch: opts.fetch, ttlMs: opts.ttlMs });
  const server = new McpServer({ name: "school-choice-compass-mcp", version: VERSION }, { instructions: INSTRUCTIONS });
  registerTools(server, api);
  registerResources(server, api);
  return server;
}

export { SchoolChoiceApi };
