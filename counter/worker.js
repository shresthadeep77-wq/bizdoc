// BizDoc visitor counter — a Cloudflare Worker with a D1 database.
//
// The website (GitHub Pages) can't store anything, so each page sends one small
// "this page was viewed" message here, and the admin panel reads the totals back.
//
// What is kept: per day, how many views each page had, which sites sent the
// visitors, and which countries they were in (Cloudflare works the country out;
// the IP address itself is never stored). No cookies, no visitor IDs, nothing
// anyone types into the app — only counts.
//
//   POST /hit     from the website: {"p": "/bizdoc/app/", "r": "https://google.com/"}
//   GET  /stats   for the admin panel, with "Authorization: Bearer <ADMIN_PASSWORD>"
//                 ?from=YYYY-MM-DD&to=YYYY-MM-DD
//   GET  /        a health check: "BizDoc counter is running"
//
// Settings (wrangler.toml [vars] and secrets):
//   SITE_ORIGIN     e.g. https://shresthadeep77-wq.github.io — only hits from here count
//   SITE_BASE       e.g. /bizdoc/ — only pages under this path count
//   ADMIN_PASSWORD  secret, set with `wrangler secret put ADMIN_PASSWORD`

const BOTS = /bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp|headless|lighthouse|pingdom|uptime|monitor|curl|wget|python|httpclient|java\//i;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const json = (data, status, headers) => new Response(JSON.stringify(data), {
  status: status || 200,
  headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, headers || {}),
});

const cors = (env) => ({
  "Access-Control-Allow-Origin": env.SITE_ORIGIN,
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type",
  "Access-Control-Max-Age": "86400",
  Vary: "Origin",
});

// Same length and every character compared, so the time taken says nothing
// about how much of a guess was right.
const samePassword = (a, b) => {
  if (typeof a !== "string" || typeof b !== "string" || !b) return false;
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
};

const today = () => new Date().toISOString().slice(0, 10);

// Keep only the host of the referring site, and drop our own site (moving
// between pages isn't "where visitors came from").
const refHost = (r, env) => {
  try {
    const u = new URL(r);
    if (u.origin === env.SITE_ORIGIN) return "";
    if (u.protocol !== "http:" && u.protocol !== "https:") return "";
    return u.hostname.replace(/^www\./, "").slice(0, 100);
  } catch (e) { return ""; }
};

const recordHit = async (request, env) => {
  // Only the real site counts — not other sites, and not a copy opened locally.
  if (request.headers.get("Origin") !== env.SITE_ORIGIN) return new Response(null, { status: 204 });
  if (BOTS.test(request.headers.get("User-Agent") || "")) return new Response(null, { status: 204 });
  let body;
  try { body = JSON.parse((await request.text()).slice(0, 2000)); } catch (e) { return new Response(null, { status: 204 }); }
  let path = String(body && body.p || "");
  if (!path.startsWith(env.SITE_BASE) || path.length > 200 || /[^\w\-./~%]/.test(path)) return new Response(null, { status: 204 });
  path = path.replace(/index\.html$/, "");
  const day = today();
  const host = refHost(String(body.r || ""), env);
  const country = String((request.cf && request.cf.country) || "").slice(0, 2).toUpperCase();
  const add = (table, key, value) => env.DB
    .prepare(`INSERT INTO ${table} (day, ${key}, n) VALUES (?1, ?2, 1) ON CONFLICT(day, ${key}) DO UPDATE SET n = n + 1`)
    .bind(day, value);
  const writes = [add("views", "path", path)];
  if (host) writes.push(add("refs", "host", host));
  if (/^[A-Z]{2}$/.test(country) && country !== "XX" && country !== "T1") writes.push(add("countries", "country", country));
  await env.DB.batch(writes);
  return new Response(null, { status: 204 });
};

const readStats = async (request, env) => {
  const auth = (request.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!samePassword(auth, env.ADMIN_PASSWORD)) return json({ error: "Wrong password" }, 401, cors(env));
  const q = new URL(request.url).searchParams;
  const from = q.get("from"), to = q.get("to");
  if (!DAY.test(from || "") || !DAY.test(to || "") || from > to) return json({ error: "from and to must be YYYY-MM-DD dates" }, 400, cors(env));
  const all = (sql) => env.DB.prepare(sql).bind(from, to).all().then((r) => r.results);
  const [days, pages, refs, countries] = await Promise.all([
    all("SELECT day, SUM(n) AS n FROM views WHERE day BETWEEN ?1 AND ?2 GROUP BY day ORDER BY day"),
    all("SELECT path, SUM(n) AS n FROM views WHERE day BETWEEN ?1 AND ?2 GROUP BY path ORDER BY n DESC LIMIT 100"),
    all("SELECT host, SUM(n) AS n FROM refs WHERE day BETWEEN ?1 AND ?2 GROUP BY host ORDER BY n DESC LIMIT 50"),
    all("SELECT country, SUM(n) AS n FROM countries WHERE day BETWEEN ?1 AND ?2 GROUP BY country ORDER BY n DESC LIMIT 50"),
  ]);
  return json({ from, to, days, pages, refs, countries }, 200, cors(env));
};

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(env) });
      if (url.pathname === "/hit" && request.method === "POST") return await recordHit(request, env);
      if (url.pathname === "/stats" && request.method === "GET") return await readStats(request, env);
      if (url.pathname === "/" && request.method === "GET") return new Response("BizDoc counter is running", { headers: { "Content-Type": "text/plain" } });
      return new Response("Not found", { status: 404 });
    } catch (e) {
      // A failed count must never break a page, so hits always get a quiet 204.
      if (url.pathname === "/hit") return new Response(null, { status: 204 });
      return json({ error: "Counter error: " + (e && e.message || e) }, 500, cors(env));
    }
  },
};
