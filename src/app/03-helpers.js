// ==================== HELPERS ====================
const $ = (sel) => document.querySelector(sel);
// Attributes whose presence alone means "on", so `checked: false` has to
// remove them rather than set the string "false" (which reads as on).
const BOOL_ATTRS = new Set(["checked", "disabled", "selected", "readonly", "required", "multiple", "open", "hidden"]);
const el = (tag, props = {}, ...kids) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === "class") e.className = v;
    else if (k === "style") Object.assign(e.style, v);
    else if (k.startsWith("on")) e.addEventListener(k.slice(2).toLowerCase(), v);
    // A textarea's text lives in its content, not a value attribute — setting
    // the attribute silently leaves the box empty. Assign the property instead.
    else if (k === "value" && tag === "textarea") e.value = v ?? "";
    else if (BOOL_ATTRS.has(k)) e[k] = !!v;
    else if (v !== null && v !== undefined) e.setAttribute(k, v);
  }
  for (const k of kids.flat()) {
    if (k == null || k === false) continue;
    e.appendChild(typeof k === "string" ? document.createTextNode(k) : k);
  }
  return e;
};
// ---- Busy / progress helpers ----
// Let the browser paint before we carry on. Bulk loops are synchronous, so
// without this the spinner never actually appears on screen.
const nextFrame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

// Turn a button into a spinner + live label for the duration of an operation.
// Returns { set, done } — call done() to put the original button back.
const btnBusy = (btn, label) => {
  if (!btn) return { set: () => {}, done: () => {} };
  const orig = btn.innerHTML;
  const wasDisabled = btn.disabled;
  btn.disabled = true;
  btn.innerHTML = "";
  btn.appendChild(el("span", { class: "spin" }));
  const txt = el("span", {}, label || "Working…");
  btn.appendChild(txt);
  return {
    set: (s) => { txt.textContent = s; },
    done: () => { btn.innerHTML = orig; btn.disabled = wasDisabled; },
  };
};

// Run `fn(item, i)` over a list in chunks so the button's spinner and its
// "12/340" counter stay live instead of the whole tab freezing. Small lists
// finish in one pass — the yield only costs a frame when it's worth it.
const runBulk = async (btn, label, items, fn, chunk = 40) => {
  const total = items.length;
  const busy = btnBusy(btn, total > chunk ? `${label} 0/${total}` : label);
  await nextFrame();
  try {
    for (let i = 0; i < total; i++) {
      fn(items[i], i);
      if (total > chunk && (i + 1) % chunk === 0) {
        busy.set(`${label} ${i + 1}/${total}`);
        await nextFrame();
      }
    }
  } finally { busy.done(); }
};

// Soft delete with an undo window. Removes the record immediately (so the UI
// updates) but keeps it in memory; the toast can put it straight back.
let undoTimer = null;
const deleteWithUndo = (label, removeFn, restoreFn, ms = 8000) => {
  removeFn();
  saveDB(); render();
  if (undoTimer) clearTimeout(undoTimer);
  document.querySelectorAll(".toast").forEach(t => t.remove());
  const t = el("div", { class: "toast undo-toast" });
  t.appendChild(el("span", {}, `${label} deleted`));
  t.appendChild(el("button", { class: "undo-btn", onclick: () => {
    restoreFn(); saveDB(); render();
    t.remove(); if (undoTimer) clearTimeout(undoTimer);
    toast("Restored");
  } }, "Undo"));
  document.body.appendChild(t);
  undoTimer = setTimeout(() => {
    t.style.transition = "opacity .25s ease, transform .25s ease";
    t.style.opacity = "0"; t.style.transform = "translate(-50%, 8px)";
    setTimeout(() => t.remove(), 250);
  }, ms);
};

// ---- Row actions ------------------------------------------------------------
// A list row is opened by tapping it. Beside it sit at most one main button
// (usually Edit) and a ⋯ menu with everything else, Delete last and set apart.
// This keeps each row one line tall on a phone, and keeps Delete away from
// the button people tap most.
let _openRowMenu = null;
const closeRowMenu = () => {
  if (!_openRowMenu) return;
  const { menu, btn } = _openRowMenu;
  _openRowMenu = null;
  menu.remove();
  btn.setAttribute("aria-expanded", "false");
  document.removeEventListener("pointerdown", rowMenuOutside, true);
  document.removeEventListener("keydown", rowMenuKey, true);
  window.removeEventListener("scroll", rowMenuScroll, true);
  window.removeEventListener("resize", closeRowMenu);
};
// Scrolling the page closes the menu, except the nudge a tap itself can cause.
const rowMenuScroll = () => { if (_openRowMenu && Date.now() - _openRowMenu.at > 300) closeRowMenu(); };
const rowMenuOutside = (e) => {
  if (_openRowMenu && !_openRowMenu.menu.contains(e.target) && !_openRowMenu.btn.contains(e.target)) closeRowMenu();
};
const rowMenuKey = (e) => {
  if (!_openRowMenu) return;
  const items = [..._openRowMenu.menu.querySelectorAll("button")];
  const i = items.indexOf(document.activeElement);
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); const b = _openRowMenu.btn; closeRowMenu(); b.focus(); }
  else if (e.key === "ArrowDown") { e.preventDefault(); items[(i + 1) % items.length].focus(); }
  else if (e.key === "ArrowUp") { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
  else if (e.key === "Tab") closeRowMenu();
};
// items: [{ label, icon, onclick, danger }]
const openRowMenu = (btn, items) => {
  const wasThis = _openRowMenu && _openRowMenu.btn === btn;
  closeRowMenu();
  if (wasThis) return;
  const menu = el("div", { class: "row-menu", role: "menu" });
  const safe = items.filter((x) => !x.danger), danger = items.filter((x) => x.danger);
  const add = (x) => menu.appendChild(el("button", { type: "button", role: "menuitem",
    class: "row-menu-item" + (x.danger ? " danger" : ""),
    onclick: (e) => { e.stopPropagation(); closeRowMenu(); x.onclick(); } }, ic(x.icon, x.label)));
  safe.forEach(add);
  if (safe.length && danger.length) menu.appendChild(el("div", { class: "row-menu-sep", role: "separator" }));
  danger.forEach(add);
  document.body.appendChild(menu);
  // Under the button, right edges lined up; above it when there's no room below.
  const r = btn.getBoundingClientRect(), mh = menu.offsetHeight, mw = menu.offsetWidth;
  const below = r.bottom + 6 + mh <= window.innerHeight - 8;
  menu.style.top = (below ? r.bottom + 6 : Math.max(8, r.top - 6 - mh)) + "px";
  menu.style.left = Math.max(8, Math.min(window.innerWidth - mw - 8, r.right - mw)) + "px";
  btn.setAttribute("aria-expanded", "true");
  _openRowMenu = { menu, btn, at: Date.now() };
  document.addEventListener("pointerdown", rowMenuOutside, true);
  document.addEventListener("keydown", rowMenuKey, true);
  window.addEventListener("scroll", rowMenuScroll, true);
  window.addEventListener("resize", closeRowMenu);
  const first = menu.querySelector("button");
  if (first) first.focus({ preventScroll: true });
};
// The actions box for a row: an optional main button plus the ⋯ menu.
// name is what the row is ("PVC Pipe 1in"), for screen readers.
const rowActions = (name, main, more) => {
  const actions = el("div", { class: "actions" });
  if (main) actions.appendChild(el("button", { class: "btn-icon", type: "button", title: main.label,
    "aria-label": `${main.label} ${name}`, onclick: (e) => { e.stopPropagation(); main.onclick(); } }, ic(main.icon)));
  if (more && more.length) {
    const btn = el("button", { class: "btn-icon", type: "button", title: "More actions",
      "aria-label": `More actions for ${name}`, "aria-haspopup": "menu", "aria-expanded": "false",
      onclick: (e) => { e.stopPropagation(); openRowMenu(btn, more); } }, ic("more"));
    actions.appendChild(btn);
  }
  return actions;
};

// ---- Desktop list columns -----------------------------------------------------
// On a wide screen a list reads as a table: each row adds .li-col cells and
// listHead() names them. On a phone the cells hide and the row's own second
// line (.li-sub) carries the same details.
const liCol = (text, cls = "") => el("div", { class: "li-col " + cls }, text == null || text === "" ? "—" : String(text));
const listHead = (first, cols, bulkKind) => {
  const h = el("div", { class: "list-head", "aria-hidden": "true" });
  if (bulkKind && bulkActive(bulkKind)) h.appendChild(el("span", { class: "bulk-cb-space" }));
  h.appendChild(el("div", { class: "info" }, first));
  cols.forEach(([t, cls]) => h.appendChild(el("div", { class: "li-col " + (cls || "") }, t)));
  h.appendChild(el("div", { class: "actions-space" }));
  return h;
};

// ---- Number boxes ---------------------------------------------------------------
// Typing into a number box replaces what is there instead of adding to it
// ("05", "130"). One rule for every number box in the app:
// - a box showing just 0 empties when you click into it, and shows 0 again if
//   you leave it empty (its value was 0 all along, so nothing changes);
// - any other number is selected, so typing replaces it.
const isNumBox = (t) => t instanceof HTMLInputElement && t.type === "number" && !t.readOnly && !t.disabled;
// Only in a real page (the calculation tests load this file without one).
if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
  document.addEventListener("focusin", (e) => {
    const t = e.target;
    if (!isNumBox(t)) return;
    if (t.value !== "" && Number(t.value) === 0) { t.value = ""; t.dataset.wasZero = "1"; return; }
    try { t.select(); } catch (err) { /* not selectable: leave it */ }
    t.dataset.keepSel = "1"; // the click that focused it must not undo the selection
  });
  document.addEventListener("mouseup", (e) => {
    const t = e.target;
    if (isNumBox(t) && t.dataset.keepSel) { e.preventDefault(); delete t.dataset.keepSel; }
  }, true);
  document.addEventListener("focusout", (e) => {
    const t = e.target;
    if (!isNumBox(t)) return;
    delete t.dataset.keepSel;
    if (t.dataset.wasZero) { delete t.dataset.wasZero; if (t.value === "") t.value = "0"; }
  });
}

// ---- "Made with PI & PO Maker" -------------------------------------------------
// One quiet line on everything the app produces (documents, receipts,
// statements, roll prints): the app's name and where to find it.
const appCreditText = () => {
  const home = typeof APP_HOME === "string" ? APP_HOME.replace(/^https?:\/\//, "").replace(/\/$/, "") : "";
  return "Made with PI & PO Maker" + (home ? " · " + home : "");
};
const appCredit = (cls) => el("div", { class: "app-credit " + (cls || "") }, appCreditText());
