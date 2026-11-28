// Live smoke test against https://schoolchoicecompass.com/data/v1/ (or SCC_BASE_URL). Off by default.
// Run: SCC_LIVE=1 node --test test/live.test.js   (about 5 requests)

import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "../src/server.js";
import { connect, call } from "./support/harness.js";

const live = process.env.SCC_LIVE === "1";
const SOURCE_RE = /Source: School Choice Compass \(schoolchoicecompass\.com\), data as of \d{4}-\d{2}-\d{2}/;

test("live open data answers through the server", { skip: !live && "set SCC_LIVE=1 to run" }, async () => {
  const client = await connect(createServer({ baseUrl: process.env.SCC_BASE_URL || undefined }));
  const list = await call(client, "list_jurisdictions");
  assert.equal(list.isError, false, list.text);
  assert.match(list.text, /^\d+ jurisdictions with a program card/);
  const ia = await call(client, "get_state_programs", { state: "IA" });
  assert.equal(ia.isError, false, ia.text);
  assert.match(ia.text, SOURCE_RE);
  const schools = await call(client, "find_private_schools", { state: "IA", limit: 3 });
  assert.equal(schools.isError, false, schools.text);
  const fed = await call(client, "federal_tax_credit", { state: "IA" });
  assert.equal(fed.isError, false, fed.text);
});
