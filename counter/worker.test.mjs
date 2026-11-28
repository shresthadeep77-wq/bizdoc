// Tests the counter against a real SQLite database standing in for D1.
// Run: node --test counter/worker.test.mjs   (needs Node 22.5+ for node:sqlite)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import worker from "./worker.js";

// Just enough of D1's API: prepare().bind().run()/all(), and batch().
const fakeD1 = () => {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));
  const prepare = (sql) => ({
    bind: (...args) => ({
      run: async () => db.prepare(sql).run(...args),
      all: async () => ({ results: db.prepare(sql).all(...args).map((r) => ({ ...r })) }),
    }),
  });
  return { prepare, batch: async (stmts) => Promise.all(stmts.map((s) => s.run())), raw: db };
};

const ORIGIN = "https://shresthadeep77-wq.github.io";
const makeEnv = () => ({ DB: fakeD1(), SITE_ORIGIN: ORIGIN, SITE_BASE: "/bizdoc/", ADMIN_PASSWORD: "correct horse" });
const hit = (env, body, headers = {}, country = "NP") => {
  const req = new Request("https://c.example.workers.dev/hit", {
    method: "POST", body: typeof body === "string" ? body : JSON.stringify(body),
    headers: { Origin: ORIGIN, "User-Agent": "Mozilla/5.0 (Windows NT 10.0) Chrome/130", ...headers },
  });
  req.cf = { country };
  return worker.fetch(req, env);
};
const day = new Date().toISOString().slice(0, 10);
const stats = (env, pw = "correct horse", from = day, to = day) =>
  worker.fetch(new Request(`https://c.example.workers.dev/stats?from=${from}&to=${to}`, { headers: { Authorization: "Bearer " + pw } }), env);

test("counts page views per page, with referrer host and country", async () => {
  const env = makeEnv();
  await hit(env, { p: "/bizdoc/", r: "https://www.google.com/search?q=x" });
  await hit(env, { p: "/bizdoc/", r: "" });
  await hit(env, { p: "/bizdoc/app/", r: ORIGIN + "/bizdoc/" }, {}, "IN");
  await hit(env, { p: "/bizdoc/index.html", r: "" });
  const res = await stats(env);
  assert.equal(res.status, 200);
  const s = await res.json();
  assert.deepEqual(s.days, [{ day, n: 4 }]);
  assert.deepEqual(s.pages, [{ path: "/bizdoc/", n: 3 }, { path: "/bizdoc/app/", n: 1 }]);
  assert.deepEqual(s.refs, [{ host: "google.com", n: 1 }]); // own site is not a source
  assert.deepEqual(s.countries, [{ country: "NP", n: 3 }, { country: "IN", n: 1 }]);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), ORIGIN);
});

test("ignores other sites, local copies, bots, bad paths and junk", async () => {
  const env = makeEnv();
  await hit(env, { p: "/bizdoc/" }, { Origin: "https://evil.example" });
  await hit(env, { p: "/bizdoc/" }, { Origin: "http://localhost:8766" });
  await hit(env, { p: "/bizdoc/" }, { "User-Agent": "Googlebot/2.1" });
  await hit(env, { p: "/other-site/" });
  await hit(env, { p: "/bizdoc/<script>" });
  await hit(env, { p: "/bizdoc/" + "a".repeat(300) });
  await hit(env, "not json");
  const res = await hit(env, { p: "/bizdoc/x'); DROP TABLE views;--" });
  assert.equal(res.status, 204);
  const s = await (await stats(env)).json();
  assert.deepEqual(s.days, []);
  assert.equal(env.DB.raw.prepare("SELECT COUNT(*) AS c FROM views").get().c, 0); // table still there
});

test("stats need the password", async () => {
  const env = makeEnv();
  assert.equal((await stats(env, "wrong")).status, 401);
  assert.equal((await stats(env, "")).status, 401);
  assert.equal((await stats(env, "correct horse!")).status, 401);
  assert.equal((await stats({ ...env, ADMIN_PASSWORD: "" }, "")).status, 401); // unset secret never opens it
});

test("stats check the dates", async () => {
  const env = makeEnv();
  assert.equal((await stats(env, "correct horse", "2026-13", day)).status, 400);
  assert.equal((await stats(env, "correct horse", "2026-12-01", "2026-11-01")).status, 400);
});

test("CORS preflight and health check", async () => {
  const env = makeEnv();
  const pre = await worker.fetch(new Request("https://c.example.workers.dev/stats", { method: "OPTIONS" }), env);
  assert.equal(pre.status, 204);
  assert.match(pre.headers.get("Access-Control-Allow-Headers"), /Authorization/);
  const home = await worker.fetch(new Request("https://c.example.workers.dev/"), env);
  assert.equal(await home.text(), "BizDoc counter is running");
});

test("a database failure never breaks a page view", async () => {
  const env = makeEnv();
  env.DB.batch = async () => { throw new Error("D1 down"); };
  assert.equal((await hit(env, { p: "/bizdoc/" })).status, 204);
});
