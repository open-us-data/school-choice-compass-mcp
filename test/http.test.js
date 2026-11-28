import { test } from "node:test";
import assert from "node:assert/strict";
import { JsonClient, NotFoundError, UpstreamError } from "../src/lib/http.js";
import { fixtureFetch } from "./support/harness.js";

const base = "https://schoolchoicecompass.com/data/v1/";

test("sends the User-Agent and caches within the TTL", async () => {
  const f = fixtureFetch();
  let t = 0;
  const c = new JsonClient({ baseUrl: base, userAgent: "school-choice-compass-mcp/9.9.9 (+https://schoolchoicecompass.com/open-data/)", fetch: f, ttlMs: 1000, now: () => t });
  const a = await c.get("dataset.json");
  const b = await c.get("/dataset.json");
  assert.equal(a, b);
  assert.equal(f.calls.length, 1);
  assert.equal(f.calls[0].headers["User-Agent"], "school-choice-compass-mcp/9.9.9 (+https://schoolchoicecompass.com/open-data/)");
  t = 1001;
  await c.get("dataset.json");
  assert.equal(f.calls.length, 2);
});

test("concurrent gets share one request", async () => {
  const f = fixtureFetch();
  const c = new JsonClient({ baseUrl: base, userAgent: "x", fetch: f });
  await Promise.all([c.get("jurisdictions.json"), c.get("jurisdictions.json"), c.get("jurisdictions.json")]);
  assert.equal(f.calls.length, 1);
});

test("404 is NotFoundError, other failures are UpstreamError", async () => {
  const c = new JsonClient({ baseUrl: base, userAgent: "x", fetch: fixtureFetch() });
  await assert.rejects(c.get("jurisdictions/zz.json"), NotFoundError);
  const broken = new JsonClient({
    baseUrl: base,
    userAgent: "x",
    fetch: async () => new Response("oops", { status: 503 }),
  });
  await assert.rejects(broken.get("dataset.json"), UpstreamError);
  const offline = new JsonClient({
    baseUrl: base,
    userAgent: "x",
    fetch: async () => {
      throw new TypeError("fetch failed");
    },
  });
  await assert.rejects(offline.get("dataset.json"), UpstreamError);
});

test("cache keeps at most maxEntries files", async () => {
  const f = fixtureFetch();
  const c = new JsonClient({ baseUrl: base, userAgent: "x", fetch: f, maxEntries: 2 });
  await c.get("dataset.json");
  await c.get("jurisdictions.json");
  await c.get("federal-credit.json");
  assert.equal(c.cache.size, 2);
  await c.get("dataset.json"); // was dropped, fetched again
  assert.equal(f.calls.length, 4);
});
