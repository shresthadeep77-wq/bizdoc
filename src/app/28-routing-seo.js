// ==================== ROUTING & PAGE METADATA ====================
// Each tab is a real address (#/customers, #/products, #/documents) rather than
// a variable nobody outside the page can see. That buys three things: the back
// button moves between tabs instead of leaving the app, a tab can be linked to
// or bookmarked, and the browser tab, the heading and the breadcrumb can say
// which section you are actually in.
//
// The canonical link deliberately does NOT change per route. A fragment is not
// a separate URL — this is one document — so pointing the canonical at
// /bizdoc/customers/ (the written guide, a genuinely different page) would tell
// search engines the app and the guide are the same thing. The guides carry
// their own canonicals; this page keeps one.

const ROUTES = {
  dashboard: {
    hash: "#/",
    h1: "Dashboard",
    lede: null, // the dashboard header already says which business this is
    title: null, // home keeps the document's own title — see applyRouteMeta
    description: null,
    crumb: null, // home is the breadcrumb root, not a step inside it
  },
  customers: {
    hash: "#/customers",
    h1: "Customers",
    title: "Customers — PI & PO Maker",
    description: "Your customer list: companies, contacts, tax numbers and the discount rules applied to their documents.",
    crumb: "Customers",
    guide: "customers/",
  },
  products: {
    hash: "#/products",
    h1: "Products",
    title: "Products — PI & PO Maker",
    description: "Your product catalogue: part numbers, descriptions, units, rates, weights and HSN codes, grouped into categories.",
    crumb: "Products",
    guide: "products/",
  },
  documents: {
    hash: "#/documents",
    h1: "Documents",
    title: "Documents — PI & PO Maker",
    description: "Every proforma invoice, purchase order, quotation, tax invoice and delivery note you have raised.",
    crumb: "Documents",
    guide: "documents/",
  },
  reports: {
    hash: "#/reports",
    h1: "Reports",
    lede: "Sales, VAT, customers and products, counted from your tax invoices.",
    title: "Reports — PI & PO Maker",
    description: "Sales, VAT collected, top customers, best-selling products and open quotations for your business.",
    crumb: "Reports",
  },
};

// The title and description the page was served with. Restored whenever the
// user is back on the home route, so the indexed metadata is what a crawler
// landing on the bare URL sees.
const BASE_TITLE = document.title;
const BASE_DESCRIPTION = (document.querySelector('meta[name="description"]') || {}).content || "";

// An address is #/<tab>/<more…>. The extra parts say where inside the tab you
// are — for products, the view or the category you have opened:
//   #/products                        all categories
//   #/products/Electrical/Switches    inside a sub-category
//   #/products/all, #/products/units  the other two views
// #/settings is the Settings page, which opens over whatever tab you were on.
const parseHash = (hash = location.hash) => {
  const segs = (hash || "").replace(/^#\/?/, "").split("/").filter(Boolean).map((s) => {
    try { return decodeURIComponent(s); } catch (e) { return s; }
  });
  const tab = (segs[0] || "").toLowerCase();
  if (tab === "settings") return { tab: "settings", sub: [] };
  if (!ROUTES[tab]) return { tab: "dashboard", sub: [] };
  return { tab, sub: segs.slice(1) };
};
const tabFromHash = () => { const r = parseHash(); return r.tab === "settings" ? "dashboard" : r.tab; };
const routeHash = (tab, sub = []) => {
  if (tab === "dashboard" || !ROUTES[tab]) return "#/";
  return "#/" + [tab, ...sub].map(encodeURIComponent).join("/");
};

// Swap in the metadata for a route. Called on every render, so it stays correct
// no matter which way the tab changed — a click, the back button, or a link
// someone was sent.
let _lastTrackedTab = null;
const applyRouteMeta = (tab) => {
  const r = ROUTES[tab] || ROUTES.dashboard;
  // renderApp() runs on every change, not just navigation, so only a genuine
  // section change counts as a page view.
  if (tab !== _lastTrackedTab) { _lastTrackedTab = tab; track("page.viewed", { section: tab }); }
  document.title = r.title || BASE_TITLE;
  const meta = document.querySelector('meta[name="description"]');
  if (meta) meta.content = r.description || BASE_DESCRIPTION;
  applyBreadcrumbSchema(tab);
};

// ---- structured data ------------------------------------------------------

const setJSONLD = (id, data) => {
  let tag = document.getElementById(id);
  if (!data) { if (tag) tag.remove(); return; }
  if (!tag) {
    tag = document.createElement("script");
    tag.type = "application/ld+json";
    tag.id = id;
    document.head.appendChild(tag);
  }
  tag.textContent = JSON.stringify(data);
};

const siteOrigin = () => {
  // Resolve against the page itself so the same code is right on GitHub Pages,
  // on a custom domain, and on localhost. From file:// there is no meaningful
  // URL to publish, so structured data is skipped entirely.
  if (!location.protocol.startsWith("http")) return null;
  return location.origin + location.pathname.replace(/[^/]*$/, "");
};

const applyBreadcrumbSchema = (tab) => {
  const base = siteOrigin();
  const r = ROUTES[tab] || ROUTES.dashboard;
  if (!base || !r.crumb) { setJSONLD("ld-breadcrumb", null); return; }
  setJSONLD("ld-breadcrumb", {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "PI & PO Maker", item: base },
      { "@type": "ListItem", position: 2, name: r.crumb, item: base + r.hash },
    ],
  });
};

// The one piece of LocalBusiness data on this site that is real: the business
// the user has actually set up in Settings. Nothing is invented — a field that
// has not been filled in is left out rather than guessed at, and if there is no
// business configured the block is not emitted at all.
const applyBusinessSchema = () => {
  const base = siteOrigin();
  const biz = (typeof activeBiz === "function") ? activeBiz() : null;
  if (!base || !biz || !biz.name) { setJSONLD("ld-business", null); return; }

  // Only the fields the business form actually collects, and only the ones that
  // have been filled in. The address is one free-text block in this app, so it
  // goes out as streetAddress rather than being split into guesses about which
  // line is the city.
  const data = { "@context": "https://schema.org", "@type": "LocalBusiness", name: biz.name };
  const street = [biz.address1, biz.address2].map(v => (v || "").trim()).filter(Boolean).join(", ");
  if (street) data.address = { "@type": "PostalAddress", streetAddress: street };
  if (biz.phone) data.telephone = biz.phone;
  if (biz.email) data.email = biz.email;
  if (biz.website) data.url = biz.website;
  if (biz.pan) data.taxID = biz.pan;
  if (biz.currency) data.currenciesAccepted = biz.currency;

  setJSONLD("ld-business", data);
};

// ---- navigation -----------------------------------------------------------

// How Back moves, like a phone app:
//   inside a tab, Back goes up one level (sub-category → category → tab);
//   from any tab, Back goes to the Dashboard;
//   from the Dashboard, Back leaves the app.
// So history is a single line from the Dashboard: Dashboard (depth 0), the tab
// (depth 1), then one entry per level opened inside it. Each entry records its
// depth, which lets a jump to another tab or home rewind to the right place.
const navDepth = () => (history.state && history.state.ppmNav) || 0;

// Every step this app adds to history carries the id of the visit that made
// it. The tab's history can still hold steps from an earlier visit (before a
// refresh, or from an older version of the app). Those sit *behind* this
// visit's Dashboard, so Back from the Dashboard would walk into old category
// pages instead of leaving — so they are recognised and stepped over.
let navSid = Math.random().toString(36).slice(2, 10);
const navState = (depth, extra = {}) => ({ ...extra, ppmNav: depth, ppmSid: navSid });
const isOwnNavState = (st) => !!st && st.ppmSid === navSid && typeof st.ppmNav === "number";

// Inside a category the steps are: tab (depth 1), then one per level. Opening
// a category straight from a link fills in the levels above it, so Back walks
// up through them exactly as if they had been tapped.
const pushProductsChain = (from, to) => {
  for (let i = from.length + 1; i <= to.length; i++) {
    history.pushState(navState(navDepth() + 1), "", routeHash("products", to.slice(0, i)));
  }
};

// Where the screen is now, as an address.
const productsSub = () => prodView.mode === "all" ? ["all"] : prodView.mode === "units" ? ["units"] : prodView.path.slice();
const subFor = (tab) => tab === "products" ? productsSub() : [];
const currentRouteHash = () => routeHash(currentTab, subFor(currentTab));

// Put the products view where an address says. "all" and "units" are the two
// other views, unless a top-level category happens to have that exact name.
const applyProductsSub = (sub) => {
  const first = sub[0];
  const isCategory = !!first && bizProducts().some((p) => productPath(p)[0] === first);
  if ((first === "all" || first === "units") && !isCategory) { prodView.mode = first; prodView.path = []; }
  else { prodView.mode = "categories"; prodView.path = sub.slice(); }
};

// Draw a route. A new tab starts at the top with its entrance animation; a
// level inside the same tab just redraws.
const showRoute = (tab, sub) => {
  const tabChanged = tab !== currentTab;
  currentTab = tab;
  if (tab === "products") applyProductsSub(sub);
  if (tabChanged) {
    bulkSel.kind = null;
    bulkSel.ids.clear();
    enterSection();
  }
  _scrollToTop = true;
  render();
};
const pushRoute = (tab, sub = []) => {
  history.pushState(navState(navDepth() + 1), "", routeHash(tab, sub));
  showRoute(tab, sub);
};
const replaceRoute = (tab, sub = []) => {
  history.replaceState(navState(navDepth()), "", routeHash(tab, sub));
  showRoute(tab, sub);
};

// A switch that has to rewind history first finishes once the browser has
// landed on the entry it rewound to.
let _pendingRoute = null;
const rewindThen = (steps, tab, sub) => { _pendingRoute = { tab, sub }; history.go(-steps); };

// From the category tree: go to any category, with one Back step per level
// above it (as if each level had been tapped in turn).
const goToCategory = (path) => {
  if (prodView.mode === "categories" && pathKey(path) === pathKey(prodView.path)) return;
  const finish = () => {
    history.replaceState(navState(navDepth()), "", routeHash("products", []));
    pushProductsChain([], path);
    showRoute("products", path);
  };
  const depth = navDepth();
  if (depth > 1) { _pendingRoute = { fn: finish }; history.go(-(depth - 1)); }
  else finish();
};

// The single way the app changes section.
const navigateTo = (tab, sub = []) => {
  if (!ROUTES[tab]) return;
  const depth = navDepth();
  if (tab === "dashboard") {
    if (depth > 0) rewindThen(depth, "dashboard", []);
    else replaceRoute("dashboard");
    return;
  }
  if (depth === 0) { pushRoute(tab, sub); return; }
  if (depth === 1) { replaceRoute(tab, sub); return; }
  // Deep inside another tab: rewind to its tab entry, then swap it for this
  // tab, so Back from here still goes straight to the Dashboard.
  rewindThen(depth - 1, tab, sub);
};

// Open a level inside the products tab as its own Back step.
const openProductsLevel = (mode, path = []) => {
  const sub = mode === "all" ? ["all"] : mode === "units" ? ["units"] : path;
  if (routeHash("products", sub) === currentRouteHash()) { render(); return; }
  // Going up the trail ("All categories", or a parent's name) is the same as
  // pressing Back that many times, so history doesn't grow a loop.
  const up = prodView.path.length - path.length;
  const goingUp = mode === "categories" && prodView.mode === "categories" && up > 0
    && path.every((s, i) => prodView.path[i] === s);
  if (goingUp) {
    if (navDepth() === 1 + prodView.path.length) history.go(-up);
    else replaceRoute("products", sub);
    return;
  }
  pushRoute("products", sub);
};
// Switching between Categories / All products / Units swaps the view rather
// than stacking it, like the tabs themselves.
const switchProductsView = (mode) => {
  const sub = mode === "all" ? ["all"] : mode === "units" ? ["units"] : [];
  const depth = navDepth();
  if (depth > 1) { rewindThen(depth - 1, "products", sub); return; }
  if (depth === 0) { pushRoute("products", sub); return; }
  replaceRoute("products", sub);
};

// Back, forward, a pasted link, or a rewind of our own. Draws whatever the
// address says, unless it already matches the screen.
const syncFromAddress = (e) => {
  // A step from an earlier visit: keep going back, out of the app.
  if (!isOwnNavState(history.state)) {
    if (e && e.type === "popstate") history.back();
    return;
  }
  if (_pendingRoute) {
    // Both popstate and hashchange can report the same landing; act once.
    if (e && e.type === "hashchange") return;
    const p = _pendingRoute;
    _pendingRoute = null;
    if (p.fn) p.fn(); else replaceRoute(p.tab, p.sub);
    return;
  }
  // A popup or page just closed and gave back its history entry. The screen
  // may have moved on while it was open (a new category was created and
  // opened, say): the address follows the screen, not the other way round.
  if (e && e.type === "popstate" && modalJustUnwound) {
    modalJustUnwound = false;
    if (location.hash === currentRouteHash()) return;
    // A new category was created and opened from the popup: it becomes a
    // step of its own, so Back returns to the level it was made in.
    const was = parseHash();
    if (was.tab === "products" && currentTab === "products" && prodView.mode === "categories"
        && was.sub.length < prodView.path.length && was.sub.every((s, i) => prodView.path[i] === s)
        && navDepth() === 1 + was.sub.length) {
      pushProductsChain(was.sub, prodView.path);
    } else {
      history.replaceState(navState(navDepth()), "", currentRouteHash());
    }
    return;
  }
  const r = parseHash();
  if (r.tab === "settings") {
    if (!modalStack.length) openSettingsModal();
    return;
  }
  if (modalStack.length) return; // the popup handler owns Back while one is open
  if (routeHash(r.tab, r.sub) === currentRouteHash()) return;
  showRoute(r.tab, r.sub);
};
window.addEventListener("popstate", syncFromAddress);
window.addEventListener("hashchange", syncFromAddress);

// First load. History must start at the Dashboard, so Back from a tab someone
// opened by link still lands there instead of leaving the app. A reload keeps
// the history it had, so it is left alone. Returns true when the address asks
// for Settings, which boot opens once the first screen is drawn.
const initRoute = () => {
  const r = parseHash();
  const st = history.state;
  const target = r.tab === "settings" ? { tab: "dashboard", sub: [] } : r;
  currentTab = target.tab;
  if (target.tab === "products") applyProductsSub(target.sub);
  // A refresh on a step of the current visit: carry on with the same steps.
  if (st && typeof st.ppmNav === "number" && st.ppmSid && !st.ppmModal) {
    navSid = st.ppmSid;
    return r.tab === "settings";
  }
  // A fresh visit (or a refresh while a page was open): this visit's steps
  // start here, from the Dashboard, and anything older is stepped over.
  history.replaceState(navState(0), "", "#/");
  if (target.tab === "products" && prodView.mode === "categories") {
    history.pushState(navState(1), "", routeHash("products", []));
    pushProductsChain([], prodView.path);
  } else if (target.tab !== "dashboard") {
    history.pushState(navState(1), "", routeHash(target.tab, target.sub));
  }
  return r.tab === "settings";
};

// A visible breadcrumb, matching the BreadcrumbList above it. Home is a real
// link back to the dashboard; the current section is marked, not linked.
const renderBreadcrumb = (tab) => {
  const r = ROUTES[tab] || ROUTES.dashboard;
  if (!r.crumb) return null;
  const nav = el("nav", { class: "crumbs", "aria-label": "Breadcrumb" });
  const ol = el("ol");
  const home = el("li");
  home.appendChild(el("a", { href: ROUTES.dashboard.hash,
    onclick: (e) => { e.preventDefault(); navigateTo("dashboard"); } }, "Home"));
  ol.appendChild(home);
  const here = el("li");
  here.appendChild(el("span", { "aria-current": "page" }, r.crumb));
  ol.appendChild(here);
  nav.appendChild(ol);
  return nav;
};

// Quiet links out to the written guides. They are the pages a search engine can
// actually read, and this is the only thing linking to them from inside the app.
const renderAppFooter = (tab) => {
  const r = ROUTES[tab] || ROUTES.dashboard;
  const foot = el("footer", { class: "app-foot" });
  const links = el("div", { class: "app-foot-links" });
  const seen = new Set();
  const add = (href, label) => {
    if (seen.has(href)) return; // the documents tab's own guide is also the general one
    seen.add(href);
    // The app lives in /app/; the guides sit one level up beside it.
    links.appendChild(el("a", { href: "../" + href }, label));
  };
  if (r.guide) add(r.guide, `How ${r.crumb.toLowerCase()} work`);
  add("documents/", "Document types");
  add("offline/", "Offline & install");
  add("privacy/", "Privacy");
  add("", "About PI & PO Maker");
  foot.appendChild(links);
  return foot;
};
