// MCP resources: the OpenAPI description, the dataset summary and the data dates.

import { latestDate } from "./format.js";

const json = (uri, value) => ({
  contents: [{ uri, mimeType: "application/json", text: JSON.stringify(value, null, 2) }],
});

/**
 * @param {import("@modelcontextprotocol/sdk/server/mcp.js").McpServer} server
 * @param {import("./api.js").SchoolChoiceApi} api
 */
export function registerResources(server, api) {
  server.registerResource(
    "openapi",
    "school-choice-compass://openapi.json",
    {
      title: "School Choice Compass open data: OpenAPI 3.1",
      description: "OpenAPI description of the static JSON files at https://schoolchoicecompass.com/data/v1/.",
      mimeType: "application/json",
    },
    async (uri) => json(uri.href, await api.openapi()),
  );

  server.registerResource(
    "dataset",
    "school-choice-compass://dataset.json",
    {
      title: "School Choice Compass dataset summary",
      description: "Totals (jurisdictions, programs, school lists, schools, scholarship organizations, federal credit), the file list and the terms of use.",
      mimeType: "application/json",
    },
    async (uri) => {
      const ds = await api.dataset();
      return json(uri.href, {
        dataset: ds.about?.dataset,
        format_version: ds.about?.format_version,
        updated: ds.about?.updated,
        description: ds.description,
        totals: ds.totals,
        files: ds.files,
        openapi: ds.openapi,
        use: ds.about?.use,
      });
    },
  );

  server.registerResource(
    "data-dates",
    "school-choice-compass://data-dates.json",
    {
      title: "School Choice Compass data dates",
      description:
        "When each jurisdiction's program facts were last checked, when each official school list was retrieved, and the date of the IRS list for the federal credit.",
      mimeType: "application/json",
    },
    async (uri) => {
      const [ds, fed, files] = await Promise.all([api.dataset(), api.federalCredit(), api.allJurisdictions()]);
      return json(uri.href, {
        updated: ds.about?.updated,
        federal_credit: {
          rules_checked: fed.checked,
          irs_list_as_of: fed.participating?.as_of,
          irs_page_updated: fed.participating?.source_updated,
          irs_list: fed.participating?.source,
        },
        jurisdictions: files.map((j) => ({
          code: j.code,
          name: j.name,
          programs_checked: latestDate(j.checked, j.programs.map((p) => p.checked)),
          school_list_retrieved: j.school_list?.source?.retrieved ?? null,
          scholarship_organizations_retrieved: j.scholarship_organizations?.source?.retrieved ?? null,
          tuition_checked: j.tuition?.checked ?? null,
        })),
      });
    },
  );
}
