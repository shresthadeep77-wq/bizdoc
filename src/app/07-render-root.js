// ==================== RENDER ROOT ====================
// Draws the whole screen. Called after every change — there is no virtual DOM,
// the view is simply rebuilt from `db`.
const renderApp = () => {
  const root = $("#app");
  root.innerHTML = "";
  document.body.classList.toggle("modal-open", modalStack.length > 0);

  if (db.businesses.length === 0) {
    // Onboarding, before there is anything to show. The metadata still needs
    // resetting — someone who deletes their last business should not be left
    // with a browser tab and a LocalBusiness block from the screen before.
    applyRouteMeta("dashboard");
    applyBusinessSchema();
    root.appendChild(renderOnboard());
    modalStack.forEach(bg => root.appendChild(bg));
    return;
  }
  if (!db.activeBusinessId) {
    db.activeBusinessId = db.businesses[0].id;
    saveDB();
  }

  // Keep the address bar, the browser tab and the structured data in step with
  // whatever is about to be drawn — every route change funnels through here.
  applyRouteMeta(currentTab);
  applyBusinessSchema();

  const route = ROUTES[currentTab] || ROUTES.dashboard;
  const app = el("div", { class: "app" });
  // On a phone these are the top bar and the tab row; on a wide screen the
  // same two become one sidebar down the left (styles.css, "Desktop shell").
  const side = el("div", { class: "app-side" });
  side.appendChild(renderTopbar());
  side.appendChild(renderTabs());
  app.appendChild(side);
  const content = el("main", { class: "content", id: "main" });

  // Exactly one <h1> per view, naming the section you are in. The topbar carries
  // the product name as branding, not as a heading, so this is the only one.
  const header = el("div", { class: "page-head" });
  const crumbs = renderBreadcrumb(currentTab);
  if (crumbs) header.appendChild(crumbs);
  header.appendChild(el("h1", {}, route.h1));
  if (route.lede) header.appendChild(el("p", { class: "page-lede" }, route.lede));
  const mainAction = {
    documents: ["New document", () => openNewDocChooser()],
    customers: ["Add customer", () => openCustomerModal(null)],
    products: ["Add product", () => openProductModal(null)],
  }[currentTab];
  if (mainAction) {
    header.classList.add("has-action");
    header.appendChild(el("button", { type: "button", class: "btn btn-primary page-head-action", onclick: mainAction[1] }, ic("plusCircle", mainAction[0])));
  }
  content.appendChild(header);

  if (currentTab === "customers") content.appendChild(renderCustomers());
  else if (currentTab === "products") content.appendChild(renderProducts());
  else if (currentTab === "documents") content.appendChild(renderDocuments());
  else if (currentTab === "reports") content.appendChild(renderReportsPage());
  else content.appendChild(renderDashboard());
  content.appendChild(renderAppFooter(currentTab));
  app.appendChild(content);
  root.appendChild(app);

  // Re-append every modal still open, in order — later ones paint on top,
  // so closing the topmost one reveals the one underneath intact.
  modalStack.forEach(bg => root.appendChild(bg));
};

// Anything that throws while drawing used to leave a permanently blank white
// screen with no way out — and the bad data is already saved, so reloading
// doesn't help either. Show what went wrong plus the ways back instead.
// The whole screen is rebuilt on every change — after saving, ticking a box,
// or coming back from a page. Two things make that invisible:
// - the entrance animations (cards and rows sliding in) only play when you
//   arrive at a section (enterSection), not on every rebuild, so going back
//   no longer looks like the list reloading;
// - the scroll position is put back, so you return to the row you left.
let _enteringTimer = null;
const enterSection = () => {
  const root = document.documentElement;
  root.classList.add("entering");
  clearTimeout(_enteringTimer);
  _enteringTimer = setTimeout(() => root.classList.remove("entering"), 700);
};
let _scrollToTop = false;
const render = () => {
  const y = window.scrollY;
  try {
    renderApp();
    const top = _scrollToTop ? 0 : y;
    _scrollToTop = false;
    if (window.scrollY !== top) window.scrollTo({ top, behavior: "instant" });
  } catch (e) {
    console.error("Render failed:", e);
    renderRecovery(e);
  }
};

const renderRecovery = (err) => {
  const root = $("#app");
  root.innerHTML = "";
  modalStack = [];
  document.body.classList.remove("modal-open");
  const box = el("div", { class: "onboard" });
  box.appendChild(el("h1", {}, "Something went wrong"));
  box.appendChild(el("p", {}, "The app couldn't draw this screen — usually because some saved data is damaged. Your data is still stored on this device. Try one of these."));
  box.appendChild(el("button", { class: "btn btn-primary btn-full", style: { marginBottom: "8px" },
    onclick: () => location.reload() }, "Reload the app"));
  box.appendChild(el("button", { class: "btn btn-secondary btn-full", style: { marginBottom: "8px" },
    onclick: exportBackup }, ic("download", "Download a backup of my data")));
  box.appendChild(el("button", { class: "btn btn-secondary btn-full", style: { marginBottom: "8px" },
    onclick: importBackup }, ic("upload", "Restore from a backup file")));
  box.appendChild(el("div", { style: { fontSize: "11px", color: "var(--muted)", marginTop: "12px", wordBreak: "break-word" } },
    "Technical detail: " + (err && err.message ? err.message : String(err))));
  root.appendChild(box);
};
