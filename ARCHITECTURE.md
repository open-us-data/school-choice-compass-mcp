# Architecture

Plain Node.js ESM (no build step), official MCP SDK, `zod` for tool input schemas.

```
bin/school-choice-compass-mcp.js  CLI: stdio by default, --http for Streamable HTTP
src/server.js                     createServer(): McpServer + tools + resources
src/lib/                          generic pieces, no site-specific wording
  http.js                         JsonClient: GET JSON, User-Agent, timeout, TTL cache, request sharing, 404 -> NotFoundError
  text.js                         folding/matching, money formatting, tool result helpers
  http-transport.js               stateless Streamable HTTP server for any McpServer factory
src/scc/                          School Choice Compass specifics
  api.js                          file paths of the open data, state lookup (code, name, alias)
  jurisdictions.js                postal codes and names of the states, DC and territories (input only)
  format.js                       Source and not-advice lines, dates, grade parsing
  tools.js                        the six MCP tools
  resources.js                    openapi.json, dataset.json, data-dates.json resources
test/support/harness.js           generic: fixture-backed fetch, in-memory MCP client
test/fixtures/data/v1/            recorded data files (all of them)
scripts/record-fixtures.js        re-records the fixtures (live, or --from a local build)
scripts/test.sh                   syntax check + node:test (+ --live)
```

## Data flow

Tool call -> `SchoolChoiceApi` -> `JsonClient.get(path)` -> cache hit or one fetch of `https://schoolchoicecompass.com/data/v1/<path>` -> the tool formats a short text answer with source URLs and the check date.

Files: `dataset.json` (totals), `jurisdictions.json` (covered jurisdictions and their counts), `jurisdictions/{code}.json` (programs, list, organizations, tuition, federal status), `jurisdictions/{code}/schools.json` (only where `schools_file` is set), `federal-credit.json`, `openapi.json`.

Which jurisdictions are covered always comes from `jurisdictions.json`; `jurisdictions.js` only turns names into postal codes, so a real state without a program card gets a clear answer instead of "unknown".

Data dates: `about.updated` of each file, `checked` of each program and fact, `source.retrieved` of each official school list, `checked` of each tuition row, `participating.as_of` of the IRS list.

`search` without a state reads every jurisdiction file (four at a time) and the schools files of the jurisdictions with profiles; all stay in the cache.

The HTTP mode creates a fresh `McpServer` per request but shares one `SchoolChoiceApi`, so the cache works across requests.

## Reuse

`src/lib/` and `test/support/` know nothing about this site. A server for another static JSON API can copy them unchanged and add its own folder with `api.js`, `tools.js`, `resources.js` and `format.js`.
