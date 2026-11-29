# Decisions

Settled choices. Change one only with a recorded reason, and record the change here.

- 2026-11-28 — Data comes only from the static open data files `https://schoolchoicecompass.com/data/v1/` (dataset, jurisdictions, jurisdiction files, schools files, federal credit, OpenAPI). No HTML scraping. User-Agent names the open data page; in-memory cache, six hours by default.
- 2026-11-28 — Answers quote the files' own texts and links and add nothing the site does not show: only schools with a public profile, no rows of link-only lists, no links to pages that are not public (`page: null`).
- 2026-11-28 — Every answer ends with the Source line (site, data date, official URLs) and "Not legal, tax or financial advice; confirm with the program."
- 2026-11-28 — Published on GitHub under `open-us-data`; run with `npx -y github:open-us-data/school-choice-compass-mcp`. No npm package yet. `src/lib/` stays generic.
- 2026-11-28 — Code licence MIT. The data terms are the dataset's own terms and are quoted, not relicensed. 2026-11-29: the dataset now states CC BY 4.0 for the compilation (dataset.json `about.use.licence`), so the README quotes that.
- 2026-11-28 — Plain JavaScript (ESM), no build step, exact dependency versions: `@modelcontextprotocol/sdk` 1.32.2, `zod` 4.6.7.
- 2026-11-28 — Tests run offline on recorded copies of every data file; one live smoke test behind `SCC_LIVE=1`.
- 2026-11-29 — Official MCP Registry entry points at a container image on GHCR (`ghcr.io/open-us-data/school-choice-compass-mcp:<version>`, public), built and published by `.github/workflows/publish.yml` on a `v*` tag with GitHub OIDC. No npm account. `server.json`, `package.json` and the image tag carry the same version.
