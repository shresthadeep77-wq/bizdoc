// ==================== DASHBOARD ====================
// The screen the app opens on. It answers three questions, in this order:
// which business am I in, what can I make right now, and what needs my
// attention. Everything shown is counted from this business's own records —
// nothing is estimated.

// Is a quotation/PI past, or close to, its expiry date? Converted or cancelled
// documents are settled and never need attention.
const docExpiryState = (d) => {
  if (!d.expiryDate || d.status === "Cancelled" || d.type === "PO") return null;
  if (db.documents.some(x => x.fromDoc && x.fromDoc.id === d.id)) return null;
  const days = Math.round((parseLocalDate(d.expiryDate) - parseLocalDate(today())) / 86400000);
  if (days < 0) return { days, label: `expired ${-days} day${days === -1 ? "" : "s"} ago`, tone: "late" };
  if (days <= 7) return { days, label: days === 0 ? "expires today" : `expires in ${days} day${days === 1 ? "" : "s"}`, tone: "soon" };
  return null;
};

// Receive payment from the dashboard: pick who paid (those who owe first,
// largest first), then the usual payment form.
const openReceiveFromDash = (owing) => {
  const cur = activeBiz().currency || "NPR";
  const wrap = el("div", { class: "pick-payer" });
  const owe = owing.slice().sort((a, b) => b[1] - a[1]);
  const others = bizCustomers().filter(c => !owe.some(([o]) => o.id === c.id))
    .sort((a, b) => (a.companyName || "").localeCompare(b.companyName || ""));
  const input = el("input", { type: "search", placeholder: "Search customers…", "aria-label": "Search customers" });
  const list = el("div", { class: "pick-payer-list" });
  const draw = () => {
    list.innerHTML = "";
    const q = input.value.trim().toLowerCase();
    const hit = (c) => !q || [c.companyName, c.contactName, c.phone].join(" ").toLowerCase().includes(q);
    const row = (c, amt) => {
      const b = el("button", { type: "button", class: "pick-payer-row", onclick: () => { closeModal(); setTimeout(() => openReceivePayment(c, () => render()), 0); } });
      b.appendChild(el("span", { class: "pick-payer-name" }, c.companyName || c.contactName || "Customer"));
      b.appendChild(el("span", { class: "pick-payer-amt" }, amt > 0 ? `owes ${cur} ${fmt(amt)}` : ""));
      list.appendChild(b);
    };
    owe.filter(([c]) => hit(c)).forEach(([c, v]) => row(c, v));
    others.filter(hit).forEach(c => row(c, 0));
    if (!list.children.length) list.appendChild(el("p", { class: "hint" }, "No customer matches."));
  };
  input.addEventListener("input", draw);
  wrap.appendChild(input);
  wrap.appendChild(list);
  draw();
  openModal("Who paid?", wrap, { guard: false });
  setTimeout(() => input.focus(), 30);
};

const renderDashboard = () => {
  const wrap = el("div", { class: "dash" });
  const biz = activeBiz();
  const docs = bizDocs();
  const cur = biz.currency || "NPR";

  // ---- Business header ----------------------------------------------------
  const hero = el("section", { class: "dash-hero", "aria-label": "Active business" });
  const heroTop = el("div", { class: "dash-hero-top" });
  const id = el("div", { class: "dash-id" });
  if (biz.logo) id.appendChild(el("img", { class: "dash-logo", src: biz.logo, alt: "" }));
  else id.appendChild(el("div", { class: "dash-logo dash-logo-text", "aria-hidden": "true" }, autoShortCode(biz.name).slice(0, 2)));
  const idText = el("div", { style: { minWidth: "0" } });
  idText.appendChild(el("div", { class: "dash-date" },
    new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })));
  idText.appendChild(el("h2", { class: "dash-biz" }, biz.name));
  const sub = [biz.address1, biz.pan ? "PAN " + biz.pan : ""].filter(Boolean).join(" · ");
  if (sub) idText.appendChild(el("div", { class: "dash-sub" }, sub));
  id.appendChild(idText);
  heroTop.appendChild(id);
  heroTop.appendChild(el("button", { class: "dash-settings", type: "button", onclick: () => { track("settings.opened"); openSettingsModal(); } },
    "Business settings"));
  hero.appendChild(heroTop);

  // The money first: what customers owe and how much of it is late, with the
  // way to record a payment right beside it. Before the first document there
  // is no money to show, so a new business still sees its counts.
  const stats = el("div", { class: "dash-stats" });
  const stat = (label, val, aria, onclick, cls) => {
    const c = el("button", { class: "dash-stat" + (cls ? " " + cls : ""), type: "button", "aria-label": aria, onclick });
    c.appendChild(el("span", { class: "dash-stat-num" }, String(val)));
    c.appendChild(el("span", { class: "dash-stat-label" }, label));
    return c;
  };
  if (docs.length) {
    const rupees = (n) => `${cur} ${fmt(n).replace(/\.00$/, "")}`;
    const owing = bizCustomers().map(c => [c, customerOwes(c)]).filter(([, v]) => v > 0.005);
    const owed = round2(owing.reduce((s, [, v]) => s + v, 0));
    const late = docs.filter(d => invoiceOverdueDays(d) > 0);
    const lateAmt = round2(late.reduce((s, d) => s + balanceDue(d), 0));
    stats.classList.add("money");
    stats.appendChild(stat(owing.length ? `Owed by ${owing.length} customer${owing.length === 1 ? "" : "s"}` : "Nobody owes you",
      rupees(owed), `Customers owe you ${rupees(owed)} — show who`, () => { custFilter = "owe"; navigateTo("customers"); }));
    stats.appendChild(stat(late.length ? `Overdue on ${late.length} invoice${late.length === 1 ? "" : "s"}` : "Nothing overdue",
      rupees(lateAmt), `${rupees(lateAmt)} overdue — show who`, () => { custFilter = "late"; navigateTo("customers"); }, lateAmt > 0 ? "late" : ""));
    const rp = el("button", { class: "dash-receive", type: "button", onclick: () => openReceiveFromDash(owing) }, ic("plusCircle", "Receive payment"));
    stats.appendChild(rp);
  } else {
    stats.appendChild(stat("Customers", bizCustomers().length, `${bizCustomers().length} customers — open customers`, () => navigateTo("customers")));
    stats.appendChild(stat("Products", bizProducts().length, `${bizProducts().length} products — open products`, () => navigateTo("products")));
    stats.appendChild(stat("Documents", docs.length, "Documents — open documents", () => navigateTo("documents")));
  }
  hero.appendChild(stats);
  wrap.appendChild(hero);

  // ---- Create -------------------------------------------------------------
  const create = el("section", { class: "card", "aria-labelledby": "dash-create" });
  create.appendChild(el("h2", { class: "card-title", id: "dash-create" }, "Create a document"));
  const grid = el("div", { class: "dash-create-grid" });
  NEW_DOC_CHOICES.forEach(([type, label, hint], i) => {
    const b = el("button", { class: "dash-create" + (i === 0 ? " primary" : ""), type: "button", onclick: () => startNewDoc(type) });
    b.appendChild(el("span", { class: "dash-create-art" }, icon3d(DOC_TYPE_ICON3D[type], 44)));
    const t = el("span", { class: "dash-create-text" });
    t.appendChild(el("span", { class: "dash-create-label" }, label));
    t.appendChild(el("span", { class: "dash-create-hint" }, hint));
    b.appendChild(t);
    b.appendChild(el("span", { class: "dash-create-plus", "aria-hidden": "true" }, "+"));
    grid.appendChild(b);
  });
  create.appendChild(grid);
  wrap.appendChild(create);

  // ---- Getting started (until the basics are in place) ---------------------
  const steps = [
    { done: !!biz.logo, label: "Add your logo", hint: "Printed at the top of every document", go: () => { settingsActiveKey = "branding"; openSettingsModal(); } },
    { done: hasUsableBank(biz), label: "Add a bank account", hint: "Shows on documents with a payment QR", go: () => { settingsActiveKey = "banks"; openSettingsModal(); } },
    { done: bizCustomers().length > 0, label: "Add your first customer", hint: "Or paste a whole list at once", go: () => openCustomerModal(null) },
    { done: bizProducts().length > 0, label: "Add your first product", hint: "Description, unit and rate", go: () => openProductModal(null) },
    { done: docs.length > 0, label: "Create your first document", hint: "A proforma invoice is a good start", go: () => startNewDoc("PI") },
  ];
  const doneCount = steps.filter(s => s.done).length;
  if (doneCount < steps.length) {
    const setup = el("section", { class: "card dash-setup dash-aside", "aria-labelledby": "dash-setup" });
    const head = el("div", { class: "dash-setup-head" });
    head.appendChild(el("h2", { class: "card-title", id: "dash-setup", style: { margin: 0 } }, "Get set up"));
    head.appendChild(el("span", { class: "dash-setup-count" }, `${doneCount} of ${steps.length} done`));
    setup.appendChild(head);
    const bar = el("div", { class: "dash-progress", role: "progressbar", "aria-valuemin": "0", "aria-valuemax": String(steps.length), "aria-valuenow": String(doneCount), "aria-label": "Setup progress" });
    bar.appendChild(el("span", { style: { width: (doneCount / steps.length * 100) + "%" } }));
    setup.appendChild(bar);
    const list = el("ul", { class: "dash-checklist" });
    steps.forEach(s => {
      const li = el("li", { class: s.done ? "done" : "" });
      const b = el("button", { type: "button", disabled: s.done, onclick: s.go });
      b.appendChild(el("span", { class: "dash-check", "aria-hidden": "true" }, s.done ? "✓" : ""));
      const t = el("span", { class: "dash-check-text" });
      t.appendChild(el("span", { class: "dash-check-label" }, s.label + (s.done ? " — done" : "")));
      if (!s.done) t.appendChild(el("span", { class: "dash-check-hint" }, s.hint));
      b.appendChild(t);
      li.appendChild(b);
      list.appendChild(li);
    });
    setup.appendChild(list);
    wrap.appendChild(setup);
  }

  // ---- Attention + this month (side by side on wide screens) --------------
  const pair = el("div", { class: "dash-pair dash-aside" });

  const attention = el("section", { class: "card", "aria-labelledby": "dash-attn" });
  attention.appendChild(el("h2", { class: "card-title", id: "dash-attn" }, "Needs attention"));
  const expiring = docs.map(d => ({ d, x: docExpiryState(d) })).filter(r => r.x)
    .sort((a, b) => a.x.days - b.x.days).slice(0, 5);
  const drafts = docs.filter(d => d.status === "Draft");
  const overdue = docs.map(d => ({ d, late: invoiceOverdueDays(d) })).filter(r => r.late > 0).sort((a, b) => b.late - a.late);
  // Everything lives on this device until it is backed up, so an overdue
  // backup comes before anything else here.
  const due = backupDue();
  const backupLine = () => {
    const box = el("div", { class: "dash-backup slim" });
    const txt = el("div", { class: "dash-backup-text" });
    txt.appendChild(el("strong", {}, due.reason === "never" ? "Not backed up yet" : "Time to back up"));
    txt.appendChild(el("span", {}, due.reason === "never"
      ? "Your data is only on this device. Save a copy to your Google Drive."
      : due.reason === "days" ? `Last backup was ${due.days} days ago.` : `${due.newDocs} documents made since the last backup.`));
    box.appendChild(txt);
    box.appendChild(el("button", { class: "btn btn-secondary", type: "button", onclick: (e) => gdriveBackup(e.currentTarget) }, ic("cloud", "Back up")));
    return box;
  };
  if (!expiring.length && !drafts.length && !overdue.length) {
    attention.appendChild(el("p", { class: "dash-empty" }, docs.length
      ? "Nothing waiting — no drafts, and no quotations or proformas about to expire."
      : "Documents that are still drafts or about to expire will appear here."));
  } else if (expiring.length || drafts.length || overdue.length) {
    const ul = el("ul", { class: "dash-attn-list" });
    // Money owed comes first.
    overdue.slice(0, 5).forEach(({ d, late }) => {
      const cust = db.customers.find(c => c.id === d.customerId);
      const li = el("li");
      const b = el("button", { type: "button", onclick: () => openDocPreview(d) });
      b.appendChild(el("span", { class: "dash-attn-dot overdue", "aria-hidden": "true" }));
      const t = el("span", { class: "dash-attn-text" });
      t.appendChild(el("span", { class: "dash-attn-title" }, `${docLabel(d)} · ${d.currency} ${fmt(balanceDue(d))} due`));
      t.appendChild(el("span", { class: "dash-attn-sub" }, `${cust ? cust.companyName : "—"} · overdue by ${late} day${late === 1 ? "" : "s"}`));
      b.appendChild(t);
      li.appendChild(b);
      ul.appendChild(li);
    });
    if (overdue.length > 5) ul.appendChild(el("li", { class: "dash-attn-more" }, `and ${overdue.length - 5} more overdue`));
    expiring.forEach(({ d, x }) => {
      const cust = db.customers.find(c => c.id === d.customerId);
      const li = el("li");
      const b = el("button", { type: "button", onclick: () => openDocPreview(d) });
      b.appendChild(el("span", { class: "dash-attn-dot " + x.tone, "aria-hidden": "true" }));
      const t = el("span", { class: "dash-attn-text" });
      t.appendChild(el("span", { class: "dash-attn-title" }, `${docLabel(d)}`));
      t.appendChild(el("span", { class: "dash-attn-sub" }, `${cust ? cust.companyName : "—"} · ${x.label}`));
      b.appendChild(t);
      li.appendChild(b);
      ul.appendChild(li);
    });
    if (drafts.length) {
      const li = el("li");
      const b = el("button", { type: "button", onclick: () => { docTypeFilter = "All"; navigateTo("documents"); } });
      b.appendChild(el("span", { class: "dash-attn-dot draft", "aria-hidden": "true" }));
      const t = el("span", { class: "dash-attn-text" });
      t.appendChild(el("span", { class: "dash-attn-title" }, `${drafts.length} draft${drafts.length === 1 ? "" : "s"}`));
      t.appendChild(el("span", { class: "dash-attn-sub" }, "Not yet marked as sent"));
      b.appendChild(t);
      li.appendChild(b);
      ul.appendChild(li);
    }
    attention.appendChild(ul);
  }
  if (due) attention.appendChild(backupLine());
  pair.appendChild(attention);

  // This month, per document type. Kept per type on purpose: a quotation, the
  // proforma it became and the final invoice are the same sale, so adding them
  // together would count it three times.
  const month = today().slice(0, 7);
  const monthDocs = docs.filter(d => (d.date || "").slice(0, 7) === month && d.status !== "Cancelled");
  const monthCard = el("section", { class: "card", "aria-labelledby": "dash-month" });
  monthCard.appendChild(el("h2", { class: "card-title", id: "dash-month" },
    "This month — " + new Date().toLocaleDateString(undefined, { month: "long" })));
  if (!monthDocs.length) {
    monthCard.appendChild(el("p", { class: "dash-empty" }, "No documents dated this month yet."));
  } else {
    const tbl = el("div", { class: "dash-month" });
    ["INV", "CN", "PI", "QT", "PO", "DN"].forEach(t => {
      const list = monthDocs.filter(d => d.type === t);
      if (!list.length) return;
      const row = el("div", { class: "dash-month-row" });
      row.appendChild(el("span", { class: "dash-month-type" }, DOC_TYPES[t].label + (list.length > 1 ? "s" : "")));
      row.appendChild(el("span", { class: "dash-month-n" }, String(list.length)));
      row.appendChild(el("span", { class: "dash-month-v" }, t === "DN" ? "—" : `${cur} ${fmt(list.reduce((s, d) => s + (d.totals?.total || 0), 0))}`));
      tbl.appendChild(row);
    });
    monthCard.appendChild(tbl);
    monthCard.appendChild(el("p", { class: "dash-note" }, "Cancelled documents are left out. Each type is totalled on its own, so a quotation and the invoice it became are not counted twice."));
  }
  pair.appendChild(monthCard);
  if (docs.length || doneCount === steps.length) wrap.appendChild(pair);

  // ---- Reports (11b-dash-reports.js), once there is something to count ----
  if (docs.length) wrap.appendChild(renderDashReports());

  // ---- Recent -------------------------------------------------------------
  const recent = docs.slice(-6).reverse();
  if (recent.length) {
    const rc = el("section", { class: "card", "aria-labelledby": "dash-recent" });
    const head = el("div", { class: "dash-section-head" });
    head.appendChild(el("h2", { class: "card-title", id: "dash-recent", style: { margin: 0 } }, "Recent documents"));
    head.appendChild(el("button", { class: "dash-link", type: "button", onclick: () => navigateTo("documents") }, "See all →"));
    rc.appendChild(head);
    rc.classList.add("list-table");
    rc.appendChild(listHead("Document", [["Customer", "d-cust"], ["Date", "d-date"], ["Total", "d-total num"]]));
    recent.forEach(d => rc.appendChild(renderDocListItem(d)));
    wrap.appendChild(rc);
  }
  // Wide screens: the day's work in the wide column, setup and reminders
  // beside it. On a phone both columns melt back into one list (styles.css).
  const main = el("div", { class: "dash-main" }), aside = el("div", { class: "dash-side" });
  [...wrap.children].forEach(n => (n.classList.contains("dash-aside") ? aside : main).appendChild(n));
  wrap.appendChild(main);
  if (aside.children.length) { wrap.appendChild(aside); wrap.classList.add("has-side"); }
  return wrap;
};

// Bulk-move selected customers (and their documents) into a different
// business. Mirrors openMoveProductsModal's tick-then-move pattern.
const openMoveCustomersModal = (ids) => {
  const others = db.businesses.filter(b => b.id !== db.activeBusinessId);
  if (!others.length) { toast("No other business to move to", "err"); return; }
  const wrap = el("div");
  wrap.appendChild(el("div", { style: { fontSize: "12px", color: "var(--muted)", marginBottom: "10px" } },
    `Move ${ids.length} customer${ids.length === 1 ? "" : "s"} — and their documents — into:`));
  const sel = el("select", { style: { marginBottom: "14px" } });
  others.forEach(b => sel.appendChild(el("option", { value: b.id }, b.name)));
  wrap.appendChild(sel);
  const bar = el("div", { class: "action-bar" });
  bar.appendChild(el("button", { class: "btn btn-secondary", onclick: closeModal }, "Cancel"));
  bar.appendChild(el("button", { class: "btn btn-primary", onclick: async (e) => {
    const targetId = Number(sel.value);
    const targets = db.customers.filter(c => ids.includes(c.id));
    await runBulk(e.currentTarget, "Moving", targets, (c) => {
      c.businessId = targetId;
      db.documents.forEach(d => { if (d.customerId === c.id) d.businessId = targetId; });
    });
    saveDB(); bulkSel.ids.clear(); closeModal(); render();
    toast(`Moved ${targets.length} customer${targets.length === 1 ? "" : "s"}`);
  }}, "Move"));
  wrap.appendChild(bar);
  openModal("Move customers", wrap);
};
