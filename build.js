#!/usr/bin/env node
/**
 * The only build step. No dependencies, no install.
 *
 *   node build.js            build the site
 *   node build.js --check    verify the built files match src/ (exit 1 if stale)
 *   node build.js --single [out.html]
 *                            one fully self-contained HTML file, libraries and
 *                            all, for putting on a USB stick
 *
 * What it produces:
 *
 *   index.html               the public landing page
 *   app/index.html           the app — one file, minus the two PDF libraries
 *   lib/*.js                 those libraries, fetched only when someone exports
 *   <section>/index.html     the written guides, one real page each
 *   404.html                 custom not-found page
 *   sitemap.xml robots.txt llms.txt
 *
 * The app ships as a single file so it runs offline, installs as a PWA and
 * works straight off GitHub Pages or a file:// path. src/ is the same code
 * split up purely for editing. The guides are separate pages because they are
 * text, not app: a crawler can read them without running any JavaScript, and
 * they load in a few KB instead of half a megabyte.
 */
const fs = require("fs");
const path = require("path");

const ROOT = __dirname;
const SRC = path.join(ROOT, "src");
const SITE = path.join(SRC, "site");

const read = (rel) => fs.readFileSync(path.join(SRC, rel), "utf8");
const readSite = (name) => fs.readFileSync(path.join(SITE, name), "utf8");

const site = JSON.parse(readSite("pages.json"));

// Settings the admin panel edits (src/site/site-config.json): the address of
// our visitor counter and the repository the admin panel publishes to.
const siteConfig = JSON.parse(readSite("site-config.json"));
// Visitor counting with our own counter (counter/worker.js on Cloudflare): each
// page sends its address and the referring site, nothing else — no cookies, no
// IDs, nothing typed into the app. Off until counterUrl is set; the address is
// checked so only a plain https address can be written into every page.
const counterUrl = () => {
  const u = String(siteConfig.counterUrl || "").trim().replace(/\/+$/, "");
  return /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/i.test(u) ? u : "";
};
const analyticsTag = () => {
  const u = counterUrl();
  if (!u) return "";
  // Only on the real site (not a local copy), and not when the browser asks
  // not to be tracked. sendBeacon never delays the page and needs no reply.
  return `<script>(function(){try{if(location.origin!==${JSON.stringify(origin)}||navigator.doNotTrack==="1"||window.doNotTrack==="1")return;var d=JSON.stringify({p:location.pathname,r:document.referrer});var u=${JSON.stringify(u + "/hit")};if(navigator.sendBeacon)navigator.sendBeacon(u,d);else fetch(u,{method:"POST",body:d,keepalive:true,mode:"no-cors"});}catch(e){}})();</script>`;
};
// Support (donations): the ways to give live in site-config.json under
// "support". Only filled-in ways are shown, and with none the Support page and
// every link to it are left out — the site never shows an empty donate box.
const support = siteConfig.support || {};
const supportQR = (() => {
  const q = String(support.qr || "").trim().replace(/^\/+/, "");
  return /^[\w./-]+\.(png|jpe?g|webp|svg)$/i.test(q) && !q.includes("..") && fs.existsSync(path.join(ROOT, q)) ? q : "";
})();
const supportWallets = (support.wallets || []).filter((w) => w && String(w.provider || "").trim() && String(w.id || "").trim());
const supportLinks = (support.links || []).filter((l) => l && String(l.label || "").trim() && /^https:\/\/[^\s"'<>]+$/.test(String(l.url || "").trim()));
const supportReady = !!(supportQR || supportWallets.length || supportLinks.length);

const { origin, base } = site;
const pages = site.pages.filter((p) => p.slug !== "support/" || supportReady);
const absolute = (slug) => origin + base + slug;

// The blog: src/site/blog/posts.json lists the posts (newest first after
// sorting), and each post's text is src/site/blog/<slug>.html. Adding a post is
// one entry plus one file; the index, the post pages, the home page's "From the
// blog", the sitemap and llms.txt all follow from the list.
const posts = JSON.parse(fs.readFileSync(path.join(SITE, "blog", "posts.json"), "utf8"))
  .slice().sort((a, b) => (b.date || "").localeCompare(a.date || ""));
const postBody = (post) => fs.readFileSync(path.join(SITE, "blog", post.slug + ".html"), "utf8");
const readMinutes = (html) => Math.max(1, Math.round(html.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length / 200));
const longDate = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][m - 1]} ${y}`;
};

/* -- shared bits ---------------------------------------------------------- */

// jsPDF ships with a //# sourceMappingURL comment pointing at a .map file we do
// not publish. Left in, every visitor with devtools open gets a 404 for it.
const stripSourceMaps = (js) =>
  js.replace(/^[ \t]*\/\/[#@] sourceMappingURL=.*$/gm, "")
    .replace(/\/\*[#@] sourceMappingURL=[\s\S]*?\*\//g, "")
    .trimEnd();

const escapeAttr = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;")
  .replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// App files concatenate into one shared scope, so order matters. _order.json is
// the source of truth; it is rewritten whenever files are added or renamed.
const appOrder = () => {
  const order = JSON.parse(read(path.join("app", "_order.json")));
  const onDisk = fs.readdirSync(path.join(SRC, "app"))
    .filter((f) => f.endsWith(".js"))
    .sort();
  const missing = onDisk.filter((f) => !order.includes(f));
  const stale = order.filter((f) => !onDisk.includes(f));
  if (missing.length) throw new Error(`src/app/_order.json is missing: ${missing.join(", ")}`);
  if (stale.length) throw new Error(`src/app/_order.json lists absent files: ${stale.join(", ")}`);
  return order;
};

const appCode = () => appOrder()
  .map((f) => read(path.join("app", f)).trimEnd())
  .join("\n\n");

/* -- structured data ------------------------------------------------------ */

// Everything asserted here is true of the app as built. There is deliberately
// no LocalBusiness block: this is a tool, not a business with an address, and
// inventing one would be structured-data spam. The app emits a real
// LocalBusiness at runtime from whatever business the user set up in Settings
// (see src/app/28-routing-seo.js) — that data is theirs and it is genuine.
const homeSchema = () => JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      "@id": absolute("") + "#website",
      url: absolute(""),
      name: site.siteName,
      description: pages[0].description,
      inLanguage: "en",
    },
    {
      "@type": "SoftwareApplication",
      "@id": absolute("") + "#app",
      name: site.siteName,
      url: absolute("app/"),
      applicationCategory: "BusinessApplication",
      operatingSystem: "Any browser. Installable on Android, iOS, Windows, macOS and Linux.",
      description: pages[0].description,
      image: absolute("assets/social-card.png"),
      browserRequirements: "Requires JavaScript.",
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      featureList: [
        "Proforma invoices",
        "Purchase orders",
        "Quotations",
        "Tax invoices",
        "Delivery notes",
        "Customer database with per-customer discount rules",
        "Product catalogue with categories and bulk rate updates",
        "A4 PDF, PNG, print and WhatsApp export",
        "CSV import and export",
        "Works offline; data stored only in the browser",
      ],
    },
    {
      "@type": "Organization",
      "@id": absolute("") + "#publisher",
      name: site.siteName,
      url: absolute(""),
      logo: absolute("assets/icon-512.png"),
    },
  ],
}, null, 2);

// The app's own page. The SoftwareApplication itself is described once, on the
// home page; this only says where the app sits within the site.
const appSchema = () => JSON.stringify({
  "@context": "https://schema.org",
  "@graph": [{
    "@type": "WebPage",
    "@id": absolute("app/") + "#page",
    url: absolute("app/"),
    name: "PI & PO Maker app",
    inLanguage: "en",
    isPartOf: { "@id": absolute("") + "#website" },
    about: { "@id": absolute("") + "#app" },
  }, {
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: absolute("") },
      { "@type": "ListItem", position: 2, name: "App", item: absolute("app/") },
    ],
  }],
}, null, 2);

const pageSchema = (page) => {
  const graph = [{
    "@type": "WebPage",
    "@id": absolute(page.slug) + "#page",
    url: absolute(page.slug),
    name: page.title,
    description: page.description,
    inLanguage: "en",
    isPartOf: { "@id": absolute("") + "#website" },
    primaryImageOfPage: absolute("assets/social-card.png"),
  }, {
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: absolute("") },
      { "@type": "ListItem", position: 2, name: page.nav, item: absolute(page.slug) },
    ],
  }];
  return JSON.stringify({ "@context": "https://schema.org", "@graph": graph }, null, 2);
};

/* -- the app page --------------------------------------------------------- */

// `inlineLibs` is what --single flips: normally the two big libraries are
// written to lib/ and pulled in on demand, and here they are baked in instead.
const buildApp = ({ inlineLibs = false } = {}) => {
  const parts = {
    "schema": () => appSchema(),
    // icon.svg inlined as the tab icon: no request, and it still shows when the
    // app is opened from a file:// path with nothing beside it.
    "favicon": () => "data:image/svg+xml," + encodeURIComponent(
      fs.readFileSync(path.join(ROOT, "icon.svg"), "utf8").replace(/<title>[\s\S]*?<\/title>/, "").replace(/\s*\n\s*/g, " ").replace(/<!--[\s\S]*?-->/g, "").trim()),
    "styles.css": () => read("styles.css").trimEnd(),
    "vendor/qrcode.js": () => stripSourceMaps(read(path.join("vendor", "qrcode.js"))),
    // The app's own address, for the "Made with PI & PO Maker" line on documents.
    "app/*": () => `const APP_HOME = ${JSON.stringify(origin + base)};\n` + appCode(),
    "pwa.js": () => read("pwa.js").trimEnd(),
    "analytics": () => analyticsTag(),
  };

  let shell = read("index.html");
  if (inlineLibs) {
    // Both globals exist before any code runs, so ensurePdfLibs() short-circuits
    // and nothing is ever fetched from lib/.
    const libs = ["html2canvas.js", "jspdf.js", "jsqr.js"]
      .map((f) => `<script>\n${stripSourceMaps(read(path.join("vendor", f)))}\n</script>`)
      .join("\n");
    shell = shell.replace("<script>\n<!--include:app/*-->", `${libs}\n<script>\n<!--include:app/*-->`);
  }

  const out = shell.replace(/<!--include:(.+?)-->/g, (_, key) => {
    const fn = parts[key];
    if (!fn) throw new Error(`Unknown include in src/index.html: ${key}`);
    return fn();
  });
  const left = out.match(/<!--include:.+?-->/);
  if (left) throw new Error(`Unresolved include: ${left[0]}`);
  return out.trimEnd() + "\n";
};

/* -- the admin panel ------------------------------------------------------ */
// Its own page at /admin/, not part of the app bundle and not linked from it.
// It sits on the same origin as the app, which is what lets it read the app's
// stored data: a browser scopes localStorage per site, not per folder.
const ADMIN_ORDER = ["admin-data.js", "admin-ui.js", "admin-cms.js", "admin-pages.js", "admin-boot.js"];

const buildAdmin = () => {
  const dir = path.join(SRC, "admin");
  const onDisk = fs.readdirSync(dir).filter((f) => f.endsWith(".js")).sort();
  const missing = onDisk.filter((f) => ADMIN_ORDER.indexOf(f) < 0);
  if (missing.length) throw new Error("build.js ADMIN_ORDER is missing: " + missing.join(", "));

  const parts = {
    "admin.css": () => fs.readFileSync(path.join(dir, "admin.css"), "utf8").trimEnd(),
    // What the Blog and Visitors pages need to know about the site.
    "site-config": () => `const SITE_CONFIG = ${JSON.stringify({ ...siteConfig, origin, base })};`,
    "admin/*": () => ADMIN_ORDER
      .map((f) => fs.readFileSync(path.join(dir, f), "utf8").trimEnd())
      .join("\n\n"),
  };
  const shell = fs.readFileSync(path.join(dir, "index.html"), "utf8");
  const out = shell.replace(/<!--include:(.+?)-->/g, (_, key) => {
    const fn = parts[key];
    if (!fn) throw new Error("Unknown include in src/admin/index.html: " + key);
    return fn();
  });
  const left = out.match(/<!--include:.+?-->/);
  if (left) throw new Error("Unresolved include in admin: " + left[0]);
  return out.trimEnd() + "\n";
};

/* -- the written guides --------------------------------------------------- */

const layout = () => readSite("layout.html");
const siteCSS = () => readSite("site.css").trimEnd();

const contentPages = () => pages.filter((p) => !p.app);

// How deep this page sits, and therefore what "back to the root" looks like
// from it. The guides are all one level down, so they can stay relative and
// keep working whatever the site is hosted under. 404.html is the exception:
// it is served for a missing path at any depth, so nothing relative would
// resolve and it has to use the absolute base.
const rootFor = (page) => (page.absoluteRoot ? base : page.home ? "./" : page.depth === 2 ? "../../" : "../");

// The home page is reached through the brand link, so it is not repeated as a
// nav item; the app gets its own button at the end of the nav instead.
const navPages = () => contentPages().filter((p) => !p.home);

const renderNav = (current, root) => navPages().filter((p) => !p.footOnly)
  .map((p) => {
    const href = root + p.slug;
    // A blog post marks "Blog" as the section it belongs to.
    const currentAttr = p.slug === current || (p.slug === "blog/" && current.indexOf("blog/") === 0) ? ' aria-current="page"' : "";
    return `<a href="${href}"${currentAttr}>${p.nav}</a>`;
  })
  .join("\n    ");

const renderCrumbs = (page, root) => {
  if (page.noCrumbs || page.home) return "";
  // Pages deeper than one level (blog posts) pass their middle steps.
  const middle = (page.crumbTrail || []).map(c => `    <li><a href="${root}${c.slug}">${c.name}</a></li>`).join("\n");
  return `<nav class="crumbs" aria-label="Breadcrumb">
  <ol>
    <li><a href="${root}">Home</a></li>
${middle ? middle + "\n" : ""}    <li><span aria-current="page">${escapeAttr(page.crumbName || page.nav)}</span></li>
  </ol>
</nav>`;
};

const renderFootNav = (root) => navPages()
  .map((p) => `<li><a href="${root}${p.slug}">${p.nav}</a></li>`)
  .join("\n        ");

// The 3D icons are drawn once, in the app's own source; the static pages get
// the same markup at build time instead of a second copy of each drawing.
const icons3d = (() => {
  const vm = require("vm");
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(read(path.join("app", "09b-icons-3d.js")) + "\n;this.icon3dSVG = icon3dSVG;", ctx);
  return ctx.icon3dSVG;
})();
const withIcons3d = (html) => html.replace(/\{\{icon3d:(\w+)(?::(\d+))?\}\}/g, (m, name, size) => {
  const svg = icons3d(name, Number(size) || 56);
  if (!svg) throw new Error("Unknown 3D icon in a page: " + m);
  return svg;
});

// "Made by …" in the footer, linking to the maker's site (site-config.json →
// "credit"). Left out unless both a name and an https address are set.
const creditHtml = () => {
  const c = siteConfig.credit || {};
  const name = String(c.name || "").trim(), url = String(c.url || "").trim();
  if (!name || !/^https:\/\/[^\s"'<>]+$/.test(url)) return "";
  return ` <span class="foot-credit">Made by <a href="${escapeAttr(url)}" rel="author">${escapeAttr(name)}</a>.</span>`;
};

const supportMethodsHtml = (root) => {
  const esc = (s) => escapeAttr(String(s || "").trim());
  const parts = [];
  if (supportQR) parts.push(`<section class="give-way give-qr" aria-labelledby="give-qr-h">
  <h2 id="give-qr-h">Scan to pay, in Nepal</h2>
  <img src="${root}${supportQR}" alt="Payment QR code for supporting PI &amp; PO Maker" width="240" loading="lazy">
  <p>${esc(support.qrLabel) || "Scan with any Nepali bank or wallet app, and type the amount you like."}</p>
</section>`);
  if (supportWallets.length) parts.push(`<section class="give-way give-wallets" aria-labelledby="give-w-h">
  <h2 id="give-w-h">${supportWallets.map((w) => esc(w.provider)).join(" and ")}</h2>
  <dl>
${supportWallets.map((w) => `    <div>
      <dt>${esc(w.provider)}</dt>
      <dd><span class="give-id">${esc(w.id)}</span>${w.name ? ` <span class="give-name">${esc(w.name)}</span>` : ""}
        <button type="button" class="give-copy" data-copy="${esc(w.id)}">Copy</button></dd>
    </div>`).join("\n")}
  </dl>
</section>`);
  if (supportLinks.length) parts.push(`<section class="give-way give-links" aria-labelledby="give-l-h">
  <h2 id="give-l-h">From outside Nepal</h2>
  <p>${supportLinks.map((l) => `<a class="btn btn-secondary" href="${esc(l.url)}" rel="noopener" target="_blank">${esc(l.label)}</a>`).join(" ")}</p>
</section>`);
  if (!parts.length) return "";
  // Copy buttons: the wallet ID onto the clipboard, and say so.
  const copyScript = supportWallets.length ? `
<script>
document.addEventListener("click", function (e) {
  var b = e.target.closest && e.target.closest(".give-copy");
  if (!b || !navigator.clipboard) return;
  navigator.clipboard.writeText(b.getAttribute("data-copy")).then(function () {
    var t = b.textContent; b.textContent = "Copied"; setTimeout(function () { b.textContent = t; }, 1600);
  });
});
</script>` : "";
  return `<div class="give-ways">\n${parts.join("\n")}\n</div>${copyScript}`;
};

const buildPage = (page) => {
  const root = rootFor(page);
  let body = withIcons3d((page.bodyHtml != null ? page.bodyHtml : readSite(page.body)).replace(/\{\{root\}\}/g, root));
  if (page.home) body = body.replace("{{blogLatest}}", postCards(posts.slice(0, 3), root, 3));
  body = body
    .replace("{{supportLine}}", supportReady
      ? `<p class="support-line">Free, with no ads. If it saves you time, <a href="${root}support/">you can support it</a>.</p>`
      : "")
    .replace("{{supportMethods}}", supportMethodsHtml(root));
  // The privacy page says exactly what is loaded, so it follows the counter setting.
  const counting = !!analyticsTag();
  body = body
    .replace("{{analyticsNote}}", counting
      ? `  <li>No third-party analytics or telemetry service is loaded. Page views are counted
      by our own small counter, which sets no cookies and never sees anything you type
      into the app — see below.</li>`
      : `  <li>No third-party analytics or telemetry service is loaded. Nothing is sent to
      Google Analytics, Plausible, Sentry or anything like them.</li>`)
    .replace("{{analyticsSection}}", counting
      ? `<h2>Counting visitors</h2>
<p>To know how many people use the site, each page you open sends one message to our
own counter: the page's address and the site you came from. The counter adds one to
that day's total for the page, the referring site and your country, which Cloudflare
works out from your IP address. Only those daily totals are kept — not your IP
address, not your browser, and no cookie or ID, so it can't tell one visit from the
next or follow you around. It never receives anything you type into the app. If your
browser is set to "Do Not Track", nothing is sent.</p>
`
      : "");
  const heading = page.headingHtml != null ? page.headingHtml : page.h1
    ? (page.icon3d ? `<div class="page-icon3d">${icons3d(page.icon3d, 72)}</div>\n` : "")
      + `<h1>${page.h1}</h1>\n<p class="lede">${page.lede}</p>\n\n`
    : "";
  // Old links into the app were /bizdoc/#/customers and the like, and an
  // installed copy may still open at the root. Send both on to /app/ before
  // the landing page draws, so nobody's bookmark or home-screen icon breaks.
  const headExtra = page.home ? `<script>
(function () {
  try {
    var standalone = (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone;
    if (location.hash.indexOf("#/") === 0 || standalone) location.replace("app/" + location.hash);
  } catch (e) {}
})();
</script>` : "";

  const fields = {
    title: escapeAttr(page.title),
    ogTitle: escapeAttr(page.ogTitle || page.title.split(" — ")[0]),
    description: escapeAttr(page.description),
    canonical: absolute(page.slug),
    origin,
    base,
    root,
    robots: page.noindex
      ? '<meta name="robots" content="noindex, follow">'
      : '<meta name="robots" content="index, follow, max-image-preview:large">',
    // The landing page's extra styles ride along only on the landing page.
    css: siteCSS() + (page.home ? "\n" + readSite("home.css").trimEnd() : ""),
    headExtra,
    bodyClass: page.home ? "home" : page.slug.indexOf("blog/") === 0 ? "guide blog" : "guide",
    schema: page.schema || (page.home ? homeSchema() : pageSchema(page)),
    nav: renderNav(page.slug, root),
    crumbs: renderCrumbs(page, root),
    footNav: renderFootNav(root),
    credit: creditHtml(),
    content: heading + body.trimEnd(),
    analytics: analyticsTag(),
  };

  const out = layout().replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in fields)) throw new Error(`Unknown placeholder {{${key}}} in src/site/layout.html`);
    return fields[key];
  });
  return out.trimEnd() + "\n";
};

// 404 is not in pages.json — it is not a destination and must never be indexed
// or listed in the sitemap, but it uses the same layout so it does not look
// like it fell off a different site.
const notFoundPage = () => buildPage({
  slug: "404.html",
  nav: "Page not found",
  title: "Page not found — PI & PO Maker",
  ogTitle: "Page not found",
  description: "That address does not match anything on this site. Everything that does exist is listed here.",
  body: "body-404.html",
  noindex: true,
  noCrumbs: true,
  absoluteRoot: true,
  schema: JSON.stringify({ "@context": "https://schema.org", "@type": "WebPage", name: "Page not found" }, null, 2),
});

/* -- the blog -------------------------------------------------------------- */

// A list of post cards — the blog index and the home page share it.
const postCards = (list, root, headingLevel = 2) => `<ul class="post-list">
${list.map((post) => `  <li>
    <a class="post-entry" href="${root}blog/${post.slug}/">
      <time datetime="${post.date}">${longDate(post.date)}</time>
      <span class="post-entry-icon">${icons3d(post.icon3d || "document", 52)}</span>
      <span>
        <h${headingLevel} class="post-entry-title">${escapeAttr(post.title)}</h${headingLevel}>
        <span class="post-entry-desc">${escapeAttr(post.description)}</span>
        <span class="post-entry-time">${readMinutes(postBody(post))} minute read</span>
      </span>
    </a>
  </li>`).join("\n")}
</ul>`;

const blogPage = () => pages.find((p) => p.slug === "blog/");

const blogIndex = () => {
  const page = blogPage();
  return buildPage(Object.assign({}, page, {
    bodyHtml: posts.length ? postCards(posts, "../", 2) : "<p>No posts yet.</p>",
    schema: JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [{
        "@type": "Blog",
        "@id": absolute("blog/") + "#blog",
        url: absolute("blog/"),
        name: page.h1,
        description: page.description,
        inLanguage: "en",
        isPartOf: { "@id": absolute("") + "#website" },
        publisher: { "@id": absolute("") + "#publisher" },
        blogPost: posts.map((post) => ({ "@type": "BlogPosting", headline: post.title, url: absolute(`blog/${post.slug}/`), datePublished: post.date })),
      }, {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: absolute("") },
          { "@type": "ListItem", position: 2, name: page.nav, item: absolute("blog/") },
        ],
      }],
    }, null, 2),
  }));
};

const blogPost = (post) => {
  const slug = `blog/${post.slug}/`;
  const html = postBody(post);
  const others = posts.filter((p) => p.slug !== post.slug).slice(0, 2);
  const headingHtml = `<article class="post">
<div class="page-icon3d">${icons3d(post.icon3d || "document", 72)}</div>
<p class="post-meta"><time datetime="${post.date}">${longDate(post.date)}</time>${post.updated ? `<span>Updated <time datetime="${post.updated}">${longDate(post.updated)}</time></span>` : ""}<span>${readMinutes(html)} minute read</span></p>
<h1>${escapeAttr(post.title)}</h1>
<p class="lede">${escapeAttr(post.description)}</p>
`;
  const footer = `
<aside class="post-cta">
  <h2>Try it on your own documents</h2>
  <p>PI &amp; PO Maker is free, needs no account and keeps everything on your device.</p>
  <a class="btn btn-primary" href="{{root}}app/">Open the app</a>
</aside>
</article>
${others.length ? `<section class="post-more" aria-labelledby="more-posts"><h2 id="more-posts">More from the blog</h2>\n${postCards(others, "{{root}}", 3)}</section>` : ""}`;
  return buildPage({
    slug,
    file: `blog/${post.slug}/index.html`,
    depth: 2,
    nav: "Blog",
    crumbTrail: [{ slug: "blog/", name: "Blog" }],
    crumbName: post.title,
    title: `${post.title} — PI & PO Maker`,
    ogTitle: post.title,
    description: post.description,
    headingHtml,
    bodyHtml: html.trimEnd() + "\n" + footer,
    schema: JSON.stringify({
      "@context": "https://schema.org",
      "@graph": [{
        "@type": "BlogPosting",
        "@id": absolute(slug) + "#post",
        mainEntityOfPage: absolute(slug),
        url: absolute(slug),
        headline: post.title,
        description: post.description,
        datePublished: post.date,
        dateModified: post.updated || post.date,
        inLanguage: "en",
        image: absolute("assets/social-card.png"),
        author: { "@id": absolute("") + "#publisher" },
        publisher: { "@id": absolute("") + "#publisher" },
        isPartOf: { "@id": absolute("blog/") + "#blog" },
        wordCount: html.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length,
      }, {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: "Home", item: absolute("") },
          { "@type": "ListItem", position: 2, name: "Blog", item: absolute("blog/") },
          { "@type": "ListItem", position: 3, name: post.title, item: absolute(slug) },
        ],
      }],
    }, null, 2),
  });
};

/* -- sitemap, robots, llms.txt -------------------------------------------- */

// One <lastmod> for the whole site: everything is generated from the same
// source tree in the same build, so per-page dates would be invented precision.
const lastmod = () => new Date().toISOString().slice(0, 10);

const sitemap = () => {
  const day = lastmod();
  const urls = pages.map((p) => [
    "  <url>",
    `    <loc>${absolute(p.slug)}</loc>`,
    `    <lastmod>${day}</lastmod>`,
    `    <priority>${p.home ? "1.0" : p.app ? "0.9" : "0.8"}</priority>`,
    "  </url>",
  ].join("\n")).concat(posts.map((post) => [
    "  <url>",
    `    <loc>${absolute(`blog/${post.slug}/`)}</loc>`,
    `    <lastmod>${post.updated || post.date}</lastmod>`,
    "    <priority>0.6</priority>",
    "  </url>",
  ].join("\n"))).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls}
</urlset>
`;
};

const robots = () => `# ${site.siteName}
# Everything here is public and static. There is no user data behind any of it —
# documents live in each visitor's own browser, never on this server.

User-agent: *
Allow: /

# The admin panel is a private usage dashboard, not a page to land on. This
# keeps it out of search results. It is not access control — see /admin/#/settings.
Disallow: ${base}admin/

Sitemap: ${absolute("sitemap.xml")}
`;

const llms = () => `# ${site.siteName}

> A free, offline-first web app for creating business documents — proforma
> invoices, purchase orders, quotations, tax invoices and delivery notes — with
> PDF, PNG, print and WhatsApp output. It runs entirely in the browser: no
> account, no server, no database. Everything a user enters is stored in their
> own browser's localStorage, on their own device.

Built and used mainly for small trading and manufacturing businesses. Currency
and tax defaults lean towards Nepal (NPR, PAN, 13% VAT) but nothing is hardcoded
to one country.

## Pages

- [Home](${absolute("")}): what PI & PO Maker is and what it does.
${navPages().map((p) => `- [${p.nav}](${absolute(p.slug)}): ${p.description}`).join("\n")}
- [The app itself](${absolute("app/")}): the tool, which is what the site is for.

## Blog

${posts.map((post) => `- [${post.title}](${absolute(`blog/${post.slug}/`)}): ${post.description}`).join("\n")}

## What it does

- Five document types (proforma invoice, purchase order, quotation, tax invoice,
  delivery note), each with its own number series, format and validity default.
- Quotations convert into proforma or tax invoices; tax invoices convert into
  delivery notes, carrying line items and discounts across.
- A customer list holding contacts, addresses and tax numbers, plus discount
  rules that attach to whole branches of the product category tree.
- A product catalogue with part numbers, units, rates, weights and HSN codes,
  a nested category tree, multi-select and bulk rate updates.
- A4 paginated preview that is the same layout used for the PDF, the PNG and
  the printer.
- CSV import and export for customers, products and documents, with a preview
  before anything is written.
- Backup and restore as a JSON file, or to a single file in the user's own
  Google Drive (drive.file scope — it can only see the file it created).

## Privacy

There is no backend. No cookies, no tracking, no account, and nothing is sent to
any server. The app keeps a small usage log in the same browser storage (action
names and counts, never document contents) for its own /admin page. The two
things that can leave the device are a Google Drive backup and a WhatsApp share,
both only when the user starts them. See ${absolute("privacy/")}.

## Source

Zero dependencies, no framework, no build tooling beyond one Node script.
Source: https://github.com/shresthadeep77-wq/bizdoc
`;

/* -- run ------------------------------------------------------------------ */

const outputs = () => {
  const files = {
    "app/index.html": buildApp(),
    "404.html": notFoundPage(),
    "sitemap.xml": sitemap(),
    "robots.txt": robots(),
    "llms.txt": llms(),
    "lib/html2canvas.js": stripSourceMaps(read(path.join("vendor", "html2canvas.js"))) + "\n",
    "lib/jspdf.js": stripSourceMaps(read(path.join("vendor", "jspdf.js"))) + "\n",
    // QR reader for scanning a bank's QR in Settings (jsQR 1.4.0, Apache-2.0).
    "lib/jsqr.js": stripSourceMaps(read(path.join("vendor", "jsqr.js"))) + "\n",
    "admin/index.html": buildAdmin(),
  };
  contentPages().filter((p) => p.slug !== "blog/").forEach((p) => { files[p.file] = buildPage(p); });
  files["blog/index.html"] = blogIndex();
  posts.forEach((post) => { files[`blog/${post.slug}/index.html`] = blogPost(post); });
  return files;
};

const args = process.argv.slice(2);

if (args.includes("--single")) {
  const out = args[args.indexOf("--single") + 1] || "bizdoc-offline.html";
  const html = buildApp({ inlineLibs: true });
  fs.writeFileSync(path.join(ROOT, out), html);
  console.log(`built ${out} (${(Buffer.byteLength(html) / 1024).toFixed(0)} KB, fully self-contained)`);
  process.exit(0);
}

const files = outputs();

if (args.includes("--check")) {
  // The sitemap carries today's date, so comparing it byte for byte would fail
  // every day whether or not anything changed. Compare it with the date lines
  // taken out of both sides.
  const undated = (s) => s.replace(/^\s*<lastmod>.*<\/lastmod>\n/gm, "");
  const stale = Object.keys(files).filter((rel) => {
    const abs = path.join(ROOT, rel);
    if (!fs.existsSync(abs)) return true;
    const current = fs.readFileSync(abs, "utf8");
    return rel === "sitemap.xml"
      ? undated(current) !== undated(files[rel])
      : current !== files[rel];
  });
  if (stale.length) {
    console.error("Out of date — run: node build.js\n  " + stale.join("\n  "));
    process.exit(1);
  }
  console.log(`up to date (${Object.keys(files).length} files)`);
  process.exit(0);
}

let total = 0;
Object.keys(files).forEach((rel) => {
  const abs = path.join(ROOT, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, files[rel]);
  total += Buffer.byteLength(files[rel]);
});

const kb = (rel) => (Buffer.byteLength(files[rel]) / 1024).toFixed(0) + " KB";
console.log(`built ${Object.keys(files).length} files (${(total / 1024).toFixed(0)} KB total)`);
console.log(`  ${"app/index.html".padEnd(22)}${kb("app/index.html")}   the app, loaded every visit`);
console.log(`  ${"lib/".padEnd(22)}${((Buffer.byteLength(files["lib/jspdf.js"]) + Buffer.byteLength(files["lib/html2canvas.js"])) / 1024).toFixed(0)} KB   only when exporting`);
console.log(`  ${"lib/jsqr.js".padEnd(22)}${kb("lib/jsqr.js")}   only when scanning a QR`);
contentPages().forEach((p) => console.log(`  ${p.file.padEnd(22)}${kb(p.file)}`));
console.log(`  ${"admin/index.html".padEnd(22)}${kb("admin/index.html")}   private, noindex`);
