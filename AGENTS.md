# AGENTS.md

Notes for anyone (people or coding assistants) changing this repository.

Read first: `ARCHITECTURE.md` (how it is built) and `DECISIONS.md` (settled choices; record a reason before changing one).

## Commands

| What | Command |
|---|---|
| Install | `npm ci` |
| Tests (offline) | `scripts/test.sh` |
| Tests + live smoke test | `scripts/test.sh --live` |
| Run over stdio | `node bin/school-choice-compass-mcp.js` |
| Run over HTTP | `node bin/school-choice-compass-mcp.js --http --port 3000` |
| Re-record fixtures | `npm run record-fixtures` (every data file, one request per second) |
| Fixtures from a local build | `node scripts/record-fixtures.js --from <folder with dataset.json>` |

## Rules

- The server reads only the JSON files under `https://schoolchoicecompass.com/data/v1/`. Never fetch or parse HTML pages.
- Keep the User-Agent `school-choice-compass-mcp/<version> (+https://schoolchoicecompass.com/open-data/)` and the in-memory cache.
- Every tool answer ends with the `Source: School Choice Compass (schoolchoicecompass.com), data as of ...; official source: ...` line and `Not legal, tax or financial advice; confirm with the program.`
- Program texts are quoted as the files give them. Never write that a child qualifies or how much a family gets.
- No counts typed into code, docs or tests: take them from the data (tests read the fixtures).
- Link only pages the files give (`page` is null for pages that are not public yet).
- Dependencies are pinned to exact versions. Add one only when there is no small way around it.
- Find the cause before changing code; smallest fix; one meaning per commit; tests green before committing.
