// ==================== ADMIN: BLOG EDITOR & VISITORS ====================
// The website is static files on GitHub Pages, so there is no server here to
// save to. Publishing goes straight to the GitHub repository instead: the Blog
// page commits the post's files under src/site/blog/, and the "Build and
// publish site" GitHub Action (.github/workflows/pages.yml) rebuilds the site
// from them, so a post is live a minute or two later.
//
// That needs a GitHub token with write access to this one repository. The
// token stays in this browser — for this session only unless "remember" is
// ticked — and is sent to api.github.com and nowhere else.
//
// Visitor numbers come from our own counter (counter/worker.js on Cloudflare),
// which the site reports to once counterUrl is set in src/site/site-config.json.

const GH_TOKEN_KEY = "bizdoc_admin_github_token";
const ghToken = () => sessionStorage.getItem(GH_TOKEN_KEY) || localStorage.getItem(GH_TOKEN_KEY) || "";
const ghSetToken = (t, remember) => {
  ghForget();
  (remember ? localStorage : sessionStorage).setItem(GH_TOKEN_KEY, t);
};
const ghForget = () => { sessionStorage.removeItem(GH_TOKEN_KEY); localStorage.removeItem(GH_TOKEN_KEY); };
const GH_REPO = SITE_CONFIG.repo, GH_BRANCH = SITE_CONFIG.branch || "main";

const ghApi = async (pathname, opts = {}) => {
  const res = await fetch("https://api.github.com" + pathname, {
    method: opts.method || "GET",
    headers: Object.assign({
      Authorization: "Bearer " + ghToken(),
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    }, opts.body ? { "Content-Type": "application/json" } : {}),
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (res.status === 404 && opts.allow404) return null;
  if (!res.ok) {
    let detail = "";
    try { detail = (await res.json()).message || ""; } catch (e) { /* not JSON */ }
    const why = {
      401: "GitHub didn't accept the token. It may have expired or been revoked — connect again with a new one.",
      403: "The token can't write to this repository. Give it \"Contents: Read and write\" for " + GH_REPO + ".",
      404: "GitHub couldn't find " + GH_REPO + " with this token. Check the token has access to that repository.",
      409: "Someone else changed the site at the same moment. Load the posts again and retry.",
      422: "GitHub refused the change: " + detail,
    }[res.status];
    throw new Error(why || `GitHub replied ${res.status}${detail ? ": " + detail : ""}`);
  }
  return res.status === 204 ? null : res.json();
};

const b64ToText = (b64) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, "")), (c) => c.charCodeAt(0)));

const ghReadFile = async (filePath) => {
  const r = await ghApi(`/repos/${GH_REPO}/contents/${filePath}?ref=${encodeURIComponent(GH_BRANCH)}`, { allow404: true });
  return r ? b64ToText(r.content) : null;
};

// One commit for several files, so a post and the list of posts never get out
// of step. A change with content null deletes that file.
const ghCommit = async (message, changes) => {
  const ref = await ghApi(`/repos/${GH_REPO}/git/ref/heads/${GH_BRANCH}`);
  const head = await ghApi(`/repos/${GH_REPO}/git/commits/${ref.object.sha}`);
  const tree = await ghApi(`/repos/${GH_REPO}/git/trees`, { method: "POST", body: {
    base_tree: head.tree.sha,
    tree: changes.map((c) => c.content === null
      ? { path: c.path, mode: "100644", type: "blob", sha: null }
      : { path: c.path, mode: "100644", type: "blob", content: c.content }),
  } });
  const commit = await ghApi(`/repos/${GH_REPO}/git/commits`, { method: "POST", body: {
    message, tree: tree.sha, parents: [ref.object.sha],
  } });
  await ghApi(`/repos/${GH_REPO}/git/refs/heads/${GH_BRANCH}`, { method: "PATCH", body: { sha: commit.sha } });
  return commit;
};

const actionsUrl = () => `https://github.com/${GH_REPO}/actions`;

/* ---- the connect panel (shared by both pages) --------------------------- */

const connectPanel = (onDone) => {
  const body = el("div", { class: "cms-connect" });
  body.appendChild(el("p", {}, "Publishing saves to the website's GitHub repository, so this page needs a GitHub " +
    "token that can write to it. One-time setup:"));
  const steps = el("ol", { class: "cms-steps" });
  steps.appendChild(el("li", {}, [
    "In the repository, open ",
    el("a", { href: `https://github.com/${GH_REPO}/settings/pages`, target: "_blank", rel: "noopener" }, "Settings → Pages"),
    " and set Source to ", el("strong", {}, "GitHub Actions"),
    ". The site then rebuilds itself whenever a post is published.",
  ]));
  steps.appendChild(el("li", {}, [
    el("a", { href: "https://github.com/settings/personal-access-tokens/new", target: "_blank", rel: "noopener" }, "Create a fine-grained token"),
    ": Repository access → Only select repositories → ", el("strong", {}, GH_REPO.split("/")[1]),
    "; Permissions → Contents → ", el("strong", {}, "Read and write"), ". Pick an expiry you're comfortable with.",
  ]));
  steps.appendChild(el("li", {}, "Paste the token below."));
  body.appendChild(steps);

  const row = el("div", { class: "cms-token-row" });
  const input = el("input", { type: "password", class: "cms-input", placeholder: "github_pat_…", autocomplete: "off", "aria-label": "GitHub token" });
  const remember = el("input", { type: "checkbox", id: "cms-remember" });
  const msg = el("p", { class: "cms-msg", role: "status" });
  const btn = el("button", { type: "button", class: "cms-btn primary", onclick: async () => {
    const t = input.value.trim();
    if (!t) { msg.textContent = "Paste the token first."; return; }
    btn.disabled = true; msg.textContent = "Checking the token…";
    ghSetToken(t, remember.checked);
    try {
      const repo = await ghApi(`/repos/${GH_REPO}`);
      if (repo.permissions && repo.permissions.push === false) throw new Error("The token can read the repository but not write to it. Give it \"Contents: Read and write\".");
      onDone();
    } catch (e) {
      ghForget();
      msg.textContent = e.message;
      btn.disabled = false;
    }
  } }, "Connect");
  row.appendChild(input);
  row.appendChild(btn);
  body.appendChild(row);
  body.appendChild(el("label", { class: "cms-check", for: "cms-remember" }, [remember, " Remember on this device (otherwise it's forgotten when you close the tab)"]));
  body.appendChild(msg);
  body.appendChild(el("p", { class: "panel-note" }, "The token is kept in this browser only and sent only to api.github.com. " +
    "Anyone who can use this browser while it's remembered can publish, so don't tick \"remember\" on a shared computer."));
  return panel("Connect to GitHub", body);
};

const connectedBar = (onForget) => {
  const bar = el("div", { class: "cms-connected" });
  bar.appendChild(el("span", {}, ["Connected to ", el("strong", {}, GH_REPO), " (", GH_BRANCH, ")"]));
  bar.appendChild(el("button", { type: "button", class: "cms-btn", onclick: () => { ghForget(); onForget(); } }, "Disconnect"));
  return bar;
};

/* ---- post HTML: a small, safe subset ------------------------------------ */
// Whatever is pasted or typed is cleaned to the tags the blog's stylesheet
// knows, so a post can't carry scripts, styles or odd markup onto the site.
const POST_TAGS = {
  P: ["class"], H2: [], H3: [], UL: [], OL: [], LI: [], STRONG: [], EM: [], A: ["href", "rel"], CODE: [],
  BLOCKQUOTE: [], BR: [], TABLE: [], CAPTION: ["class"], THEAD: [], TBODY: [], TR: [], TH: ["scope"], TD: [], DIV: ["class"],
};
const POST_CLASSES = ["formula", "table-wrap", "sr-only", "note"];
const RENAME = { B: "STRONG", I: "EM", H1: "H2", H4: "H3", H5: "H3", H6: "H3" };
const DROP = ["SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "LINK", "META", "FORM", "INPUT", "BUTTON", "SVG", "IMG", "VIDEO", "AUDIO"];

const cleanPostHtml = (html) => {
  const doc = new DOMParser().parseFromString(`<body>${html}</body>`, "text/html");
  const walk = (node) => {
    [...node.childNodes].forEach((n) => {
      if (n.nodeType === 8) { n.remove(); return; }           // comments
      if (n.nodeType !== 1) return;                            // text stays
      let tag = n.tagName;
      if (DROP.includes(tag)) { n.remove(); return; }
      if (RENAME[tag]) {
        const r = doc.createElement(RENAME[tag]);
        while (n.firstChild) r.appendChild(n.firstChild);
        n.replaceWith(r); n = r; tag = r.tagName;
      }
      // A plain <div> from the editor is a paragraph; only the table wrapper keeps being a div.
      if (tag === "DIV" && !n.classList.contains("table-wrap")) {
        const r = doc.createElement("P");
        while (n.firstChild) r.appendChild(n.firstChild);
        n.replaceWith(r); n = r; tag = "P";
      }
      // Anything else (span, font, section…) goes, but its text stays.
      if (!POST_TAGS[tag]) { walk(n); n.replaceWith(...n.childNodes); return; }
      [...n.attributes].forEach((a) => {
        const name = a.name.toLowerCase();
        if (!POST_TAGS[tag].includes(name)) { n.removeAttribute(a.name); return; }
        if (name === "class") {
          const keep = a.value.split(/\s+/).filter((c) => POST_CLASSES.includes(c));
          keep.length ? n.setAttribute("class", keep.join(" ")) : n.removeAttribute("class");
        }
        if (name === "href" && !/^(https?:\/\/|mailto:|#|\{\{root\}\}|\.{0,2}\/)/i.test(a.value.trim())) n.removeAttribute("href");
        if (name === "scope" && !["row", "col"].includes(a.value)) n.removeAttribute("scope");
      });
      if (tag === "A" && /^https?:\/\//i.test(n.getAttribute("href") || "") && !(n.getAttribute("href") || "").includes(SITE_CONFIG.origin)) {
        // Links out of the site: no referrer passed on, and search engines told not to follow.
        n.setAttribute("rel", "noopener nofollow");
      }
      walk(n);
    });
  };
  walk(doc.body);
  // Drop empty paragraphs the editor leaves behind.
  doc.body.querySelectorAll("p").forEach((p) => { if (!p.textContent.trim() && !p.querySelector("br, a")) p.remove(); });
  return doc.body.innerHTML
    .replace(/<br>\s*<\/p>/g, "</p>")
    .replace(/\s*(<\/(p|h2|h3|ul|ol|blockquote|div|table)>)\s*/g, "$1\n\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim() + "\n";
};

const slugify = (s) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "")
  .replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 70).replace(/-+$/, "");

const POST_ICONS = ["document", "proforma", "quotation", "invoice", "purchase", "delivery", "people", "box", "reports", "offline", "chat", "lock", "home", "settings", "search"];

/* ---- the Blog page ------------------------------------------------------ */

const cms = { posts: null, error: "", editing: null };

const pageBlog = () => {
  const root = el("div", { class: "cms" });
  const redraw = () => { const fresh = pageBlog(); root.replaceWith(fresh); };

  if (!ghToken()) {
    root.appendChild(connectPanel(() => { cms.posts = null; redraw(); }));
    return root;
  }
  root.appendChild(connectedBar(redraw));

  if (cms.editing) { root.appendChild(postEditor(redraw)); return root; }

  if (!cms.posts && !cms.error) {
    root.appendChild(loadingPanel());
    ghReadFile("src/site/blog/posts.json")
      .then((t) => { cms.posts = t ? JSON.parse(t) : []; cms.error = ""; })
      .catch((e) => { cms.error = e.message; })
      .then(redraw);
    return root;
  }
  if (cms.error) {
    root.appendChild(errorPanel(cms.error));
    root.appendChild(el("button", { type: "button", class: "cms-btn", onclick: () => { cms.error = ""; cms.posts = null; redraw(); } }, "Try again"));
    return root;
  }

  const actions = el("div", { class: "cms-actions" }, [
    el("button", { type: "button", class: "cms-btn", onclick: () => { cms.posts = null; redraw(); } }, "Reload"),
    el("button", { type: "button", class: "cms-btn primary", onclick: () => {
      cms.editing = { isNew: true, post: { slug: "", title: "", description: "", date: isoDay(Date.now()), icon3d: "document" }, body: "<p></p>" };
      redraw();
    } }, "New post"),
  ]);
  const list = el("div");
  const sorted = [...cms.posts].sort((a, b) => (b.date || "").localeCompare(a.date || ""));
  if (!sorted.length) list.appendChild(emptyPanel("No posts yet", "Write the first one with New post."));
  else {
    const t = el("table", { class: "cms-table" });
    t.appendChild(el("thead", {}, el("tr", {}, [el("th", {}, "Post"), el("th", {}, "Date"), el("th", {}, "")])));
    const tb = el("tbody");
    sorted.forEach((p) => {
      const open = async () => {
        list.querySelectorAll("button").forEach((b) => (b.disabled = true));
        try {
          const body = await ghReadFile(`src/site/blog/${p.slug}.html`);
          cms.editing = { isNew: false, post: { ...p }, body: body || "<p></p>" };
        } catch (e) { cms.error = e.message; }
        redraw();
      };
      tb.appendChild(el("tr", {}, [
        el("td", {}, [el("strong", {}, p.title), el("div", { class: "cms-sub" }, [
          el("a", { href: `${SITE_CONFIG.origin}${SITE_CONFIG.base}blog/${p.slug}/`, target: "_blank", rel: "noopener" }, "/blog/" + p.slug + "/")])]),
        el("td", { class: "cms-nowrap" }, p.date || "—"),
        el("td", { class: "cms-row-actions" }, [
          el("button", { type: "button", class: "cms-btn", onclick: open }, "Edit"),
          el("button", { type: "button", class: "cms-btn danger", onclick: async (e) => {
            if (!confirm(`Delete "${p.title}" from the website? It can be brought back from the repository's history, but not from here.`)) return;
            e.currentTarget.disabled = true;
            try {
              const next = cms.posts.filter((x) => x.slug !== p.slug);
              await ghCommit(`Blog: delete "${p.title}"`, [
                { path: "src/site/blog/posts.json", content: JSON.stringify(next, null, 2) + "\n" },
                { path: `src/site/blog/${p.slug}.html`, content: null },
              ]);
              cms.posts = next;
              cms.flash = `Deleted. The site updates in a minute or two.`;
            } catch (err) { cms.error = err.message; }
            redraw();
          } }, "Delete"),
        ]),
      ]));
    });
    t.appendChild(tb);
    list.appendChild(el("div", { class: "cms-table-wrap" }, t));
  }
  if (cms.flash) {
    root.appendChild(el("div", { class: "notice cms-flash", role: "status" }, [el("strong", {}, cms.flash),
      el("p", {}, ["Progress: ", el("a", { href: actionsUrl(), target: "_blank", rel: "noopener" }, "GitHub Actions")])]));
    cms.flash = "";
  }
  root.appendChild(panel(`Posts (${sorted.length})`, list, actions));
  return root;
};

const postEditor = (redraw) => {
  const { isNew, post } = cms.editing;
  const wrap = el("div", { class: "cms-editor" });
  const field = (label, input, hint) => el("label", { class: "cms-field" }, [el("span", { class: "cms-label" }, label), input, hint ? el("span", { class: "cms-hint" }, hint) : null]);

  const title = el("input", { class: "cms-input", value: post.title, maxlength: "110" });
  const slug = el("input", { class: "cms-input", value: post.slug, pattern: "[a-z0-9-]+", disabled: !isNew ? "disabled" : undefined });
  const desc = el("textarea", { class: "cms-input", rows: "2", maxlength: "200" });
  desc.value = post.description;
  const descCount = el("span", { class: "cms-hint" });
  const countDesc = () => { descCount.textContent = `${desc.value.length}/160 — shown under the title in Google results. Aim for 120–160.`; };
  desc.addEventListener("input", countDesc); countDesc();
  const date = el("input", { class: "cms-input", type: "date", value: post.date });
  const icon = el("select", { class: "cms-input" }, POST_ICONS.map((n) => el("option", { value: n, selected: n === post.icon3d ? "selected" : undefined }, n)));
  if (isNew) title.addEventListener("input", () => { if (!slug.dataset.touched) slug.value = slugify(title.value); });
  slug.addEventListener("input", () => { slug.dataset.touched = "1"; });

  // The body: a simple rich-text box, with the HTML one click away.
  const toolbar = el("div", { class: "cms-toolbar", role: "toolbar", "aria-label": "Formatting" });
  const editor = el("div", { class: "cms-body post-body", contenteditable: "true", role: "textbox", "aria-multiline": "true", "aria-label": "Post text" });
  editor.innerHTML = cms.editing.body;
  const htmlBox = el("textarea", { class: "cms-input cms-html", rows: "18", spellcheck: "false", hidden: "hidden", "aria-label": "Post HTML" });
  let htmlMode = false;
  const cmd = (name, arg) => { editor.focus(); document.execCommand(name, false, arg); };
  const tools = [
    ["Heading", () => cmd("formatBlock", "H2")],
    ["Subheading", () => cmd("formatBlock", "H3")],
    ["Paragraph", () => cmd("formatBlock", "P")],
    ["Bold", () => cmd("bold")],
    ["Italic", () => cmd("italic")],
    ["• List", () => cmd("insertUnorderedList")],
    ["1. List", () => cmd("insertOrderedList")],
    ["Link", () => {
      const url = prompt("Link address. For a page on this site use {{root}}, e.g. {{root}}app/ or {{root}}blog/", "https://");
      if (url) cmd("createLink", url.trim());
    }],
    ["Remove link", () => cmd("unlink")],
  ];
  tools.forEach(([label, fn]) => toolbar.appendChild(el("button", { type: "button", class: "cms-tool", onmousedown: (e) => e.preventDefault(), onclick: fn }, label)));
  const htmlToggle = el("button", { type: "button", class: "cms-tool cms-tool-html", onclick: () => {
    htmlMode = !htmlMode;
    if (htmlMode) { htmlBox.value = cleanPostHtml(editor.innerHTML); htmlBox.hidden = false; editor.hidden = true; htmlToggle.textContent = "Back to editor"; }
    else { editor.innerHTML = cleanPostHtml(htmlBox.value); htmlBox.hidden = true; editor.hidden = false; htmlToggle.textContent = "Edit HTML"; }
    toolbar.querySelectorAll(".cms-tool:not(.cms-tool-html)").forEach((b) => (b.disabled = htmlMode));
  } }, "Edit HTML");
  toolbar.appendChild(htmlToggle);
  document.execCommand("defaultParagraphSeparator", false, "p");

  const msg = el("p", { class: "cms-msg", role: "status" });
  const publish = el("button", { type: "button", class: "cms-btn primary", onclick: async () => {
    const p = {
      slug: slug.value.trim(), title: title.value.trim(), description: desc.value.trim(),
      date: date.value, icon3d: icon.value,
    };
    const bodyHtml = cleanPostHtml(htmlMode ? htmlBox.value : editor.innerHTML);
    const problems = [];
    if (!p.title) problems.push("a title");
    if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(p.slug)) problems.push("an address made of lowercase letters, numbers and dashes");
    if (isNew && cms.posts.some((x) => x.slug === p.slug)) problems.push("an address no other post uses");
    if (!p.description) problems.push("a short description");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date)) problems.push("a date");
    if (new DOMParser().parseFromString(bodyHtml, "text/html").body.textContent.trim().length < 40) problems.push("some text in the post");
    if (problems.length) { msg.textContent = "Still needs " + problems.join(", ") + "."; return; }
    publish.disabled = true; msg.textContent = "Publishing…";
    try {
      const next = isNew ? [p, ...cms.posts] : cms.posts.map((x) => (x.slug === p.slug ? p : x));
      await ghCommit(`Blog: ${isNew ? "add" : "update"} "${p.title}"`, [
        { path: "src/site/blog/posts.json", content: JSON.stringify(next, null, 2) + "\n" },
        { path: `src/site/blog/${p.slug}.html`, content: bodyHtml },
      ]);
      cms.posts = next;
      cms.editing = null;
      cms.flash = `${isNew ? "Published" : "Updated"} "${p.title}". The site updates in a minute or two.`;
      redraw();
    } catch (e) { msg.textContent = e.message; publish.disabled = false; }
  } }, isNew ? "Publish post" : "Publish changes");

  const meta = el("div", { class: "cms-grid" }, [
    field("Title", title),
    field("Address", slug, isNew ? `${SITE_CONFIG.base}blog/<this>/ — set from the title; can't be changed after publishing.` : "Can't be changed after publishing."),
    field("Date", date),
    field("Picture", icon, "The 3D icon shown beside the post in lists."),
  ]);
  wrap.appendChild(panel(isNew ? "New post" : "Edit post", el("div", {}, [
    meta,
    field("Description", desc), descCount,
    el("div", { class: "cms-label", style: { marginTop: "14px" } }, "Text"),
    toolbar, editor, htmlBox,
    el("div", { class: "cms-actions cms-foot" }, [
      el("button", { type: "button", class: "cms-btn", onclick: () => {
        if (confirm("Leave without publishing? Your changes here will be lost.")) { cms.editing = null; redraw(); }
      } }, "Cancel"),
      publish,
    ]),
    msg,
  ])));
  return wrap;
};

/* ---- the Visitors page -------------------------------------------------- */
const COUNTER_PW_KEY = "bizdoc_admin_counter_password";
const counterPw = () => sessionStorage.getItem(COUNTER_PW_KEY) || localStorage.getItem(COUNTER_PW_KEY) || "";
const counterSetPw = (p, remember) => { counterForgetPw(); (remember ? localStorage : sessionStorage).setItem(COUNTER_PW_KEY, p); };
const counterForgetPw = () => { sessionStorage.removeItem(COUNTER_PW_KEY); localStorage.removeItem(COUNTER_PW_KEY); };
const COUNTER_URL = String(SITE_CONFIG.counterUrl || "").replace(/\/+$/, "");

// The date picked in the admin panel, as YYYY-MM-DD in local time. (The counter
// files each view under its UTC date, so a view just after midnight in Nepal
// lands on the day before — a few minutes either side of midnight, not a day.)
const isoDay = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

const fetchCounter = async (from, to) => {
  let res;
  try {
    res = await fetch(`${COUNTER_URL}/stats?from=${isoDay(from)}&to=${isoDay(to)}`, { headers: { Authorization: "Bearer " + counterPw() } });
  } catch (e) {
    throw new Error("Couldn't reach the counter at " + COUNTER_URL + ". Check the internet connection, and that the counter is deployed.");
  }
  if (res.status === 401) { counterForgetPw(); throw Object.assign(new Error("That password isn't right."), { auth: true }); }
  if (!res.ok) { let m = ""; try { m = (await res.json()).error; } catch (e) {} throw new Error(m || `The counter replied ${res.status}.`); }
  return res.json();
};

// Friendly names for the site's own pages; anything else shows its address.
const pageName = (p) => {
  const b = SITE_CONFIG.base;
  const known = { "": "Home page", "app/": "The app", "blog/": "Blog", "documents/": "Documents guide", "customers/": "Customers guide",
    "products/": "Products guide", "offline/": "Offline & install guide", "privacy/": "Privacy", "404.html": "Page not found" };
  const rest = p.startsWith(b) ? p.slice(b.length) : p;
  if (rest in known) return known[rest];
  const post = rest.match(/^blog\/([a-z0-9-]+)\/$/);
  return post ? "Blog: " + post[1].replace(/-/g, " ") : p;
};
const countryNames = (() => { try { return new Intl.DisplayNames([navigator.language || "en"], { type: "region" }); } catch (e) { return null; } })();
const countryName = (c) => { try { return (countryNames && countryNames.of(c)) || c; } catch (e) { return c; } };

const vis = { key: "", data: null, prev: null, error: "" };

const pageVisitors = (w) => {
  const root = el("div", { class: "cms" });
  const redraw = () => root.replaceWith(pageVisitors(w));

  if (!COUNTER_URL) { root.appendChild(counterSetup()); return root; }
  if (!counterPw()) { root.appendChild(counterLogin(redraw)); return root; }

  const key = w.from + ":" + w.to;
  if (vis.key !== key) { vis.key = key; vis.data = null; vis.error = ""; }
  if (!vis.data && !vis.error) {
    root.appendChild(loadingPanel());
    const p = previousWindow(w.from, w.to);
    Promise.all([fetchCounter(w.from, w.to), fetchCounter(p.from, p.to)])
      .then(([d, prev]) => { vis.data = d; vis.prev = prev; })
      .catch((e) => { vis.error = e.message; vis.authFailed = !!e.auth; })
      .then(() => { if (vis.authFailed) { vis.authFailed = false; vis.key = ""; root.replaceWith(pageVisitors(w)); } else redraw(); });
    return root;
  }
  if (vis.error) {
    root.appendChild(errorPanel(vis.error));
    root.appendChild(el("button", { type: "button", class: "cms-btn", onclick: () => { vis.key = ""; redraw(); } }, "Try again"));
    return root;
  }

  const d = vis.data, prev = vis.prev;
  const sum = (rows) => rows.reduce((s, r) => s + r.n, 0);
  const appPath = SITE_CONFIG.base + "app/";
  const appViews = (s) => sum(s.pages.filter((r) => r.path === appPath));
  const total = sum(d.days), prevTotal = sum(prev.days);
  root.appendChild(el("div", { class: "cms-connected" }, [
    el("span", {}, ["Our counter at ", el("strong", {}, COUNTER_URL.replace(/^https:\/\//, "")), " · days are counted in UTC"]),
    el("button", { type: "button", class: "cms-btn", onclick: () => { counterForgetPw(); vis.key = ""; redraw(); } }, "Lock"),
  ]));
  root.appendChild(el("div", { class: "tiles" }, [
    statTile("Page views", { value: total, delta: delta(total, prevTotal), prevValue: prevTotal }),
    statTile("App opens", { value: appViews(d), delta: delta(appViews(d), appViews(prev)), prevValue: appViews(prev) }),
    statTile("Pages visited", { value: d.pages.length }),
    statTile("Countries", { value: d.countries.length }),
  ]));

  // One point per day, zeros included, so quiet days show as quiet.
  const byDay = new Map(d.days.map((r) => [r.day, r.n]));
  const buckets = [];
  // Step by calendar day (not by 24 hours, which drifts across clock changes).
  for (const d = new Date(w.from); isoDay(d) <= isoDay(w.to); d.setDate(d.getDate() + 1)) {
    buckets.push({ t: d.getTime(), n: byDay.get(isoDay(d)) || 0 });
  }
  root.appendChild(panel("Page views by day", lineChart(buckets, { label: "Page views" })));
  const grid = el("div", { class: "cols-2" });
  grid.appendChild(panel("Pages", barChart(d.pages.map((r) => [pageName(r.path), r.n]), { limit: 12, emptyTitle: "No page views in this period" })));
  grid.appendChild(panel("Where visitors came from", barChart(d.refs.map((r) => [r.host, r.n]), { limit: 10,
    emptyTitle: "No outside sites yet", emptyHint: "Visits from search engines and links on other sites show here. Typed or bookmarked visits have no source." })));
  grid.appendChild(panel("Countries", barChart(d.countries.map((r) => [countryName(r.country), r.n]), { limit: 10, emptyTitle: "No countries yet" })));
  root.appendChild(grid);
  root.appendChild(el("p", { class: "panel-note" }, "Counted by our own counter: page views only. No cookies, no IP addresses kept, " +
    "nothing typed into the app, and nothing from browsers set to Do Not Track. Each view is counted, so one person opening three pages is three views."));
  return root;
};

const counterLogin = (redraw) => {
  const body = el("div", { class: "cms-connect" });
  body.appendChild(el("p", {}, "Enter the counter password — the one you chose when setting the counter up."));
  const input = el("input", { type: "password", class: "cms-input", autocomplete: "current-password", "aria-label": "Counter password" });
  const remember = el("input", { type: "checkbox", id: "vis-remember" });
  const msg = el("p", { class: "cms-msg", role: "status" }, vis.error || "");
  vis.error = "";
  const go = () => {
    if (!input.value) { msg.textContent = "Enter the password."; return; }
    counterSetPw(input.value, remember.checked);
    vis.key = "";
    redraw();
  };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
  body.appendChild(el("div", { class: "cms-token-row" }, [input, el("button", { type: "button", class: "cms-btn primary", onclick: go }, "Open")]));
  body.appendChild(el("label", { class: "cms-check", for: "vis-remember" }, [remember, " Remember on this device"]));
  body.appendChild(msg);
  return panel("Visitor numbers are locked", body);
};

const counterSetup = () => {
  const body = el("div", { class: "cms-connect" });
  body.appendChild(el("p", {}, "The website doesn't count visitors yet. Our own counter runs free on Cloudflare — no domain " +
    "needed — and keeps only daily totals: no cookies, no IP addresses, nothing typed into the app. To set it up:"));
  body.appendChild(el("ol", { class: "cms-steps" }, [
    el("li", {}, [el("a", { href: "https://dash.cloudflare.com/sign-up", target: "_blank", rel: "noopener" }, "Make a free Cloudflare account"), " (email and password; no card)."]),
    el("li", {}, ["On your computer, in the project folder, run ", el("code", {}, "powershell -ExecutionPolicy Bypass -File counter\\setup.ps1"),
      ". It signs in to Cloudflare in your browser, creates the database, asks you to choose a password for this page, and prints the counter's address."]),
    el("li", {}, "Paste that address below and save. The site rebuilds with the counter in a minute or two."),
  ]));
  const input = el("input", { class: "cms-input", placeholder: "https://bizdoc-counter.your-name.workers.dev", "aria-label": "Counter address" });
  const msg = el("p", { class: "cms-msg", role: "status" });
  const save = el("button", { type: "button", class: "cms-btn primary", onclick: async () => {
    const v = input.value.trim().replace(/\/+$/, "");
    if (!/^https:\/\/[a-z0-9.-]+\.[a-z]{2,}$/i.test(v)) { msg.textContent = "Paste the address the setup printed — it starts with https:// and ends in .workers.dev."; return; }
    if (!ghToken()) { msg.textContent = "Connect to GitHub on the Blog page first — saving changes the website's settings."; return; }
    save.disabled = true; msg.textContent = "Checking the counter…";
    try {
      const ping = await fetch(v + "/").then((r) => r.text()).catch(() => "");
      if (!/BizDoc counter is running/.test(ping)) throw new Error("Nothing answered at that address. Check it's the one the setup printed.");
      msg.textContent = "Saving…";
      const cfg = JSON.parse(await ghReadFile("src/site/site-config.json") || "{}");
      cfg.counterUrl = v;
      delete cfg.goatcounter;
      await ghCommit("Visitors: count with our own counter", [{ path: "src/site/site-config.json", content: JSON.stringify(cfg, null, 2) + "\n" }]);
      msg.textContent = "Saved. Counting starts once the site has rebuilt (a minute or two); reload this page after that.";
    } catch (e) { msg.textContent = e.message; save.disabled = false; }
  } }, "Save and start counting");
  body.appendChild(el("div", { class: "cms-token-row" }, [input, save]));
  body.appendChild(msg);
  return panel("Count visitors", body);
};
