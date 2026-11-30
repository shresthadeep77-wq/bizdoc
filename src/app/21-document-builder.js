// ==================== DOCUMENT BUILDER ====================
// A business's starting terms text: the preset marked as default in Settings,
// falling back to the free-text "Default Terms of Sale".
// A type can have its own terms (Settings → Terms of sale → per type).
const defaultTermsFor = (biz, type) => {
  const own = type && biz.typeTerms && String(biz.typeTerms[type] || "").trim();
  if (own) return biz.typeTerms[type];
  const preset = (biz.termsPresets || []).find(p => p.id === biz.defaultTermsPresetId);
  return (preset ? preset.text : biz.terms) || "";
};
// When a tax invoice is due: its date plus the business's payment days.
const dueDateFor = (biz, type, date) =>
  type === "INV" && Number(biz.invDueDays) > 0 ? addDays(date, Number(biz.invDueDays)) : "";

// Does this business have at least one usable bank account?
const hasUsableBank = (biz) => (biz.banks || []).some(b => b.bankName || b.accountName || b.accountNumber)
  || shownWallets(biz).length > 0;
const shownWallets = (biz) => (biz.wallets || []).filter(w => w.show !== false && (w.number || w.qr));

// Which bank accounts a document prints. One account unless "All accounts" is
// chosen on purpose: the document's own choice, else the business default,
// else the first account. (Older documents saved with no choice follow the
// default too, rather than listing every account.)
const ALL_BANKS = "__all__";
const usableBanks = (biz) => (Array.isArray(biz.banks) ? biz.banks : []).filter(b => b.bankName || b.accountName || b.accountNumber || b.notes || b.merchantQR);
const defaultBankFor = (biz) => {
  const banks = usableBanks(biz);
  if (biz.defaultBankId === ALL_BANKS) return ALL_BANKS;
  return (banks.find(b => b.id === biz.defaultBankId) || banks[0] || {}).id || "";
};
const banksForDoc = (d, biz) => {
  const banks = usableBanks(biz);
  const pick = d.bankId === ALL_BANKS || banks.some(b => b.id === d.bankId) ? d.bankId : defaultBankFor(biz);
  if (pick === ALL_BANKS) return banks;
  const one = banks.find(b => b.id === pick);
  return one ? [one] : banks.slice(0, 1);
};

const startNewDoc = (type) => {
  const biz = activeBiz();
  const cfg = DOC_TYPES[type];
  const seq = nextSeqFor(biz, type);
  const numberFormat = biz[cfg.fmtKey] || cfg.defaultFmt;
  docBuilder = {
    type,
    number: formatDocNumber(numberFormat, seq, today()),
    _seq: seq,
    date: today(),
    expiryDate: cfg.hasExpiry ? addDays(today(), Number(biz[cfg.validityKey] ?? cfg.defaultValidity) || cfg.defaultValidity) : "",
    customerId: null,
    // Defaults from Settings; both are changeable in the builder's Details step.
    bankId: defaultBankFor(biz) || null,
    showBanks: hasUsableBank(biz),
    showTerms: true,
    status: "Draft",
    currency: biz.currency,
    // New documents use category-based VAT (05b-vat-and-totals.js). Documents
    // saved before it keep the calculation they were issued with.
    calcVersion: CALC_VERSION,
    separateVat: true,
    showDiscountedRate: true,
    lineItems: [],
    totals: { subtotal: 0, taxable: 0, taxRate: biz.taxRate || 0, tax: 0, delivery: 0, freight: 0, insurance: 0, legal: 0, inspection: 0, other1: 0, other1Label: "", other2: 0, other2Label: "", total: 0 },
    terms: defaultTermsFor(biz, type),
    dueDate: dueDateFor(biz, type, today()),
    noVat: biz.vatRegistered === false,
    locationId: biz.defaultLocationId || "",
    shipping: { deliveryLocation: "", freightType: "land", shipDate: biz.defaultShipNote || "to be discussed", grossWeight: "", cubicWeight: "", totalPackages: "" },
    showExport: false,
    additional: { origin: "NEPAL", embarkation: "", discharge: "", reason: "" },
    businessId: db.activeBusinessId
  };
  openDocBuilder();
};

// The parts of a document a person sets. Leaves out the builder's own working
// state (keys starting with _) and the totals worked out from the items, which
// are recalculated as steps are drawn and would look like changes.
const DERIVED_TOTALS = ["subtotal", "taxable", "tax", "total"];
const docFingerprint = (d) => JSON.stringify(d, function (k, v) {
  if (k.charAt(0) === "_") return undefined;
  if (this && this === d.totals && DERIVED_TOTALS.includes(k)) return undefined;
  return v;
});

const editDoc = (d, opts = {}) => {
  docBuilder = JSON.parse(JSON.stringify(d));
  docBuilder._editing = true;
  openDocBuilder();
  if (opts.offerSwitch) offerCategoryVatSwitch();
};

// An old document (saved before category VAT) can be moved onto it — but only
// when the user asks, after seeing what its totals become. This works on the
// copy open in the builder: nothing is saved until Save is pressed, so closing
// without saving leaves the document exactly as it was.
const offerCategoryVatSwitch = () => {
  if (!docBuilder || isCalcV2(docBuilder)) return;
  const biz = activeBiz();
  const before = JSON.parse(JSON.stringify(docBuilder.totals || {}));
  const trial = toCategoryVat(JSON.parse(JSON.stringify(docBuilder)), biz);
  const cur = docBuilder.currency || biz.currency || "";
  const same = round2(before.total || 0) === trial.totals.total;
  const wrap = el("div");
  wrap.appendChild(el("p", { style: { fontSize: "13.5px", lineHeight: "1.5", marginBottom: "12px" } },
    "This document was saved before VAT moved to product categories, so it still uses the old calculation and prints a TAX column. " +
    "Switching gives it the new layout — Unit rate, Discounted rate and Total amount — with VAT worked out from each product's category as set today."));
  const cmp = el("div", { class: "vat-compare" });
  const col = (title, rows) => {
    const c = el("div", { class: "vat-compare-col" });
    c.appendChild(el("div", { class: "vat-compare-title" }, title));
    rows.forEach(([k, v, strong]) => {
      const r = el("div", { class: "vat-compare-row" + (strong ? " strong" : "") });
      r.appendChild(el("span", {}, k)); r.appendChild(el("span", {}, `${cur} ${fmt(v)}`));
      c.appendChild(r);
    });
    return c;
  };
  cmp.appendChild(col("Now", [["Subtotal", before.subtotal || 0], ["Tax", before.tax || 0], ["Total", before.total || 0, true]]));
  cmp.appendChild(col("After switching", [["Subtotal (excl. VAT)", trial.totals.subtotal], ["VAT", trial.totals.tax], ["Total", trial.totals.total, true]]));
  wrap.appendChild(cmp);
  wrap.appendChild(el("p", { class: same ? "vat-compare-note" : "vat-compare-note warn" }, same
    ? "The total stays the same."
    : `The total goes ${trial.totals.total > round2(before.total || 0) ? "up" : "down"} by ${cur} ${fmt(Math.abs(trial.totals.total - round2(before.total || 0)))}`
      + (trial.totals.total < round2(before.total || 0) ? " — usually because the old calculation added VAT on top of prices that already included it." : ".")
      + " If this document has already been sent, consider leaving it as it is."));
  wrap.appendChild(el("p", { class: "vat-compare-note" }, "Nothing is saved until you press Save in the document. Close it without saving to keep it as it was."));
  confirmModal(wrap, () => {
    toCategoryVat(docBuilder, biz);
    // Rebuild the builder around the switched copy.
    closeModal();
    openDocBuilder();
    toast("Switched to category VAT — press Save to keep it", "ok", 4500);
  }, { title: "Switch to category VAT?", confirmLabel: "Switch", danger: false });
};

// Convert a source document (e.g. a Quotation) into a NEW linked document of
// another type (PI / Invoice / Delivery Note). The source stays untouched; the
// new doc copies items, customer and totals, gets its own number in the target
// series, and remembers where it came from so the two can link both ways.
const convertDoc = (src, targetType) => {
  const biz = activeBiz();
  const cfg = DOC_TYPES[targetType];
  const seq = nextSeqFor(biz, targetType);
  const numberFormat = biz[cfg.fmtKey] || cfg.defaultFmt;
  const copy = JSON.parse(JSON.stringify(src));
  copy.type = targetType;
  copy.dueDate = dueDateFor(biz, targetType, today());
  // Payments belong to the invoice they were made against, not to copies.
  delete copy.payments; delete copy.lastReminder;
  copy.noVat = biz.vatRegistered === false;
  if (copy.status === "Paid") copy.status = "Draft";
  copy.number = formatDocNumber(numberFormat, seq, today());
  copy._seq = seq;
  copy.id = undefined;              // a brand-new record
  copy._editing = false;
  copy.status = "Draft";
  copy.date = today();
  copy.expiryDate = cfg.hasExpiry ? addDays(today(), Number(biz[cfg.validityKey] ?? cfg.defaultValidity) || cfg.defaultValidity) : "";
  copy.fromDoc = { id: src.id, type: src.type, number: src.number };  // chain link
  if (cfg.hasDelivery && !copy.delivery) {
    copy.delivery = { mode: "own", driverName: "", driverPhone: "", transportCompany: "", vehicleNo: "" };
  }
  // The converted document is new, so it uses category VAT even when its
  // source was saved before that existed. The source itself is not touched.
  const wasOld = !isCalcV2(copy);
  toCategoryVat(copy, biz);
  // Already on category VAT: the new document still takes each category's VAT
  // as it is today (a quotation may be months old). Price, quantity and
  // discount carry across unchanged.
  let retaxed = 0;
  if (!wasOld) {
    copy.lineItems.forEach(li => {
      const product = li.productId != null ? db.products.find(p => p.id === li.productId) : null;
      const tax = product ? productTaxFor(biz, product) : categoryTaxFor(biz, li.catPath || []);
      if (tax.rate !== li.taxRate || tax.includesVat !== li.includesVat) retaxed++;
      li.taxRate = tax.rate; li.includesVat = tax.includesVat; li.taxEdited = false;
    });
    computeDocTotals(copy);
  }
  docBuilder = copy;
  openDocBuilder();
  toast(wasOld || retaxed
    ? `Converting ${docLabel(src)} → ${cfg.shortLabel}, with VAT from each product's category as set today`
    : `Converting ${docLabel(src)} → ${cfg.shortLabel}`, "ok", wasOld || retaxed ? 4500 : 1800);
};

// Re-apply the selected customer's rate card to every line that came from the
// catalogue. Called automatically when the customer changes, so prices never
// reflect the previous party's discounts.
//
// `includeManual` is the difference between the two callers. Switching customer
// must not silently wipe a rate you typed by hand, so that path leaves those
// lines alone. The "Update rates" button is a deliberate press, so it re-prices
// everything and hands those lines back to the rate card.
const repriceLineItems = (includeManual = false) => {
  const rules = customerRules(docBuilder.customerId);
  let changed = 0;
  docBuilder.lineItems.forEach(li => {
    if (li.manualRate && !includeManual) return;
    const list = Number(li.listRate);
    if (!list && list !== 0) return; // ad-hoc line with no list price
    const { pct } = resolveDiscount({ category: li.catPath?.[0], subCategory1: li.catPath?.[1], subCategory2: li.catPath?.[2], subCategory3: li.catPath?.[3] }, rules);
    if (isCalcV2(docBuilder)) {
      // Only the discount changes; the line's VAT snapshot is left as taken.
      const before = li.discountedRate, wasManual = li.manualRate;
      if (includeManual) li.manualRate = false;
      if (!li.manualRate) applyDiscountToLine(li, pct);
      if (li.discountedRate !== before || wasManual !== li.manualRate) changed++;
      return;
    }
    const net = pct ? +(list * (1 - pct / 100)).toFixed(2) : list;
    if (net !== li.rate || pct !== li.discountPct || li.manualRate) changed++;
    li.rate = net; li.discountPct = pct;
    if (includeManual) li.manualRate = false; // rule-priced again from here on
  });
  return changed;
};

const clampPct = (v) => Math.min(100, Math.max(0, Number(v) || 0));

// Re-price one line from its own list rate at the given discount %. Clears the
// "typed by hand" flag, since the rate is derived again from here on.
const applyLineDiscount = (li, pct, rateInp) => {
  const list = Number(li.listRate);
  if (!isFinite(list)) return;
  const p = clampPct(pct);
  if (isCalcV2(docBuilder)) {
    applyDiscountToLine(li, p);
    if (rateInp) rateInp.value = round2(li.discountedRate);
    return;
  }
  li.discountPct = p;
  li.rate = p ? +(list * (1 - p / 100)).toFixed(2) : list;
  li.manualRate = false;
  if (rateInp) rateInp.value = li.rate;
};

// Totals come from the calculation engine (05b-vat-and-totals.js).
const recomputeTotals = () => {
  if (docBuilder.noVat && isCalcV2(docBuilder)) {
    docBuilder.lineItems.forEach(li => { if (Number(li.taxRate) !== 0) { li.taxRate = 0; li.taxEdited = true; } });
  }
  computeDocTotals(docBuilder);
  if (!docBuilder.shipping) docBuilder.shipping = {};
  const gw = docBuilder.lineItems.reduce((s, li) => s + (li.qty * (li.weight || 0)), 0);
  if (gw > 0 && !docBuilder.shipping._userSetWeight) docBuilder.shipping.grossWeight = gw.toFixed(2) + " kg";
};

const openDocBuilder = () => {
  // Older or imported documents can lack a block the builder fills in.
  if (!docBuilder.shipping || typeof docBuilder.shipping !== "object") docBuilder.shipping = { deliveryLocation: "", freightType: "land", shipDate: "", grossWeight: "", cubicWeight: "", totalPackages: "" };
  if (!docBuilder.additional || typeof docBuilder.additional !== "object") docBuilder.additional = { origin: "NEPAL", embarkation: "", discharge: "", reason: "" };
  if (!docBuilder.totals || typeof docBuilder.totals !== "object") docBuilder.totals = {};
  if (!Array.isArray(docBuilder.lineItems)) docBuilder.lineItems = [];
  recomputeTotals();

  // ---- Stepped layout ----
  // Sections below append to `wrap`; we swap what `wrap` points at as we go,
  // so each block lands in its own step without rewriting the section code.
  const isDelivery = !!DOC_TYPES[docBuilder.type].hasDelivery;
  const steps = {
    party:    el("div", { class: "step-pane" }),
    items:    el("div", { class: "step-pane" }),
    charges:  el("div", { class: "step-pane" }),
    delivery: el("div", { class: "step-pane" }),
    details:  el("div", { class: "step-pane" }),
  };
  const STEP_ORDER = isDelivery
    ? ["party", "items", "delivery", "details"]
    : ["party", "items", "charges", "details"];
  const STEP_LABELS = { party: "Party", items: "Items", charges: "Charges", delivery: "Delivery", details: "Details" };
  let wrap = steps.party;

  // Old documents: say why they look different, and offer the switch.
  if (!isCalcV2(docBuilder) && !DOC_TYPES[docBuilder.type].hidePrices && (docBuilder.lineItems || []).length) {
    const note = el("div", { class: "vat-old-note" });
    note.appendChild(el("div", {}, "Saved before VAT moved to categories — this document keeps its old calculation and TAX column."));
    note.appendChild(el("button", { type: "button", class: "btn btn-secondary", onclick: offerCategoryVatSwitch }, ic("receipt", "Switch to category VAT…")));
    wrap.appendChild(note);
  }

  // Header info
  wrap.appendChild(el("div", { class: "row" }, [
    inputField("Document #", "number", docBuilder),
    inputField("Date", "date", docBuilder, { type: "date" }),
  ]));
  if (DOC_TYPES[docBuilder.type].hasExpiry) wrap.appendChild(inputField(DOC_TYPES[docBuilder.type].expiryLabel, "expiryDate", docBuilder, { type: "date" }));
  if (docBuilder.type === "INV") wrap.appendChild(inputField("Payment due", "dueDate", docBuilder, { type: "date", hint: "Blank for no due date. Overdue invoices show on the Dashboard." }));
  // A business with more than one address picks which one this document shows.
  const locs = activeBiz().locations || [];
  if (locs.length) {
    const lf = el("div", { class: "field" });
    lf.appendChild(el("label", { for: "doc-loc" }, "Address on this document"));
    const ls = el("select", { id: "doc-loc", onchange: (e) => docBuilder.locationId = e.target.value });
    ls.appendChild(el("option", { value: "" }, "Main address"));
    locs.forEach(l => ls.appendChild(el("option", { value: l.id, selected: docBuilder.locationId === l.id }, l.label || l.address1 || "Other address")));
    lf.appendChild(ls);
    wrap.appendChild(lf);
  }

  // Customer
  const custField = el("div", { class: "field" });
  custField.appendChild(el("label", { for: "doc-party" }, `${DOC_TYPES[docBuilder.type].partyLabel} *`));
  // Every way a customer becomes selected goes through here, so the lines are
  // always priced with that customer's discounts — including when a search
  // narrows the list to one and it is picked automatically.
  const selectCustomer = (id) => {
    if (docBuilder.customerId === id) return;
    docBuilder.customerId = id;
    const pickedCust = db.customers.find(c => c.id === id);
    if (pickedCust && pickedCust.vatExempt && !docBuilder.noVat && isCalcV2(docBuilder) && activeBiz().vatRegistered !== false) {
      docBuilder.noVat = true;
      if (docBuilder._syncVatSwitch) docBuilder._syncVatSwitch();
      toast(`VAT off: ${pickedCust.companyName} is VAT exempt. Turn it back on under Charges if needed.`, "ok", 4500);
    }
    const n = repriceLineItems();
    renderResults();
    drawNpDisc();
    drawDiscLink();
    if (n) { recomputeTotals(); rerenderLI(); updateTotals(); toast(`${n} line${n === 1 ? "" : "s"} re-priced for this customer`); }
  };

  // One searchable picker: type to narrow the list, tap a name to choose it.
  // "+ New …" at the bottom adds one without leaving the document.
  const partyWord = DOC_TYPES[docBuilder.type].partyLabel.toLowerCase();
  const custLabel = (c) => c ? `${c.companyName}${c.contactName ? " (" + c.contactName + ")" : ""}` : "";
  const custInput = el("input", { id: "doc-party", type: "text", autocomplete: "off",
    role: "combobox", "aria-expanded": "false", "aria-controls": "doc-party-list", "aria-autocomplete": "list",
    placeholder: `Search or pick a ${partyWord}…` });
  const custList = el("div", { id: "doc-party-list", class: "party-list", role: "listbox", hidden: true });
  const custBox = el("div", { class: "party-picker" }, [custInput, custList]);
  const showSelected = () => {
    custInput.value = custLabel(db.customers.find(c => c.id === docBuilder.customerId));
  };
  const closeList = () => { custList.hidden = true; custInput.setAttribute("aria-expanded", "false"); };
  const pick = (c) => {
    selectCustomer(c.id);
    showSelected();
    closeList();
    drawDiscLink();
  };
  const addNew = () => {
    closeList();
    openCustomerModal(null, (newCust) => {
      selectCustomer(newCust.id);
      showSelected();
      drawDiscLink();
      toast(`${newCust.companyName} added and selected`);
    });
  };
  const drawList = (q = "") => {
    custList.innerHTML = "";
    const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matches = bizCustomers().filter(c => {
      if (!terms.length) return true;
      const hay = ("c" + String(c.id).padStart(4, "0") + " " + c.id + " " + c.companyName + " " +
        c.contactName + " " + c.phone + " " + (c.vatNo || "")).toLowerCase();
      return terms.every(t => hay.includes(t));
    });
    matches.slice(0, 50).forEach(c => {
      const row = el("button", { type: "button", role: "option", class: "party-opt" + (c.id === docBuilder.customerId ? " is-on" : ""),
        "aria-selected": c.id === docBuilder.customerId ? "true" : "false",
        onmousedown: (e) => e.preventDefault(), onclick: () => pick(c) });
      row.appendChild(el("span", { class: "party-opt-name" }, c.companyName));
      const sub = [c.contactName, c.phone].filter(Boolean).join(" · ");
      if (sub) row.appendChild(el("span", { class: "party-opt-sub" }, sub));
      custList.appendChild(row);
    });
    if (!matches.length) custList.appendChild(el("div", { class: "party-empty" }, `No ${partyWord} matches "${q.trim()}".`));
    custList.appendChild(el("button", { type: "button", class: "party-opt party-new",
      onmousedown: (e) => e.preventDefault(), onclick: addNew }, ic("plusCircle", `New ${partyWord}`)));
    custList.hidden = false;
    custInput.setAttribute("aria-expanded", "true");
  };
  custInput.addEventListener("focus", () => { custInput.select(); drawList(""); });
  custInput.addEventListener("input", (e) => drawList(e.target.value));
  custInput.addEventListener("keydown", (e) => {
    const opts = [...custList.querySelectorAll(".party-opt")];
    if (e.key === "Escape") { showSelected(); closeList(); }
    else if (e.key === "ArrowDown" && opts.length) { e.preventDefault(); opts[0].focus(); }
    else if (e.key === "Enter") {
      e.preventDefault();
      const first = custList.querySelector(".party-opt:not(.party-new)");
      if (first) first.click();
    }
  });
  custList.addEventListener("keydown", (e) => {
    const opts = [...custList.querySelectorAll(".party-opt")];
    const i = opts.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); (opts[i + 1] || opts[0]).focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); i <= 0 ? custInput.focus() : opts[i - 1].focus(); }
    else if (e.key === "Escape") { showSelected(); closeList(); custInput.focus(); }
  });
  // Leaving the picker without choosing puts back the chosen name.
  custBox.addEventListener("focusout", () => setTimeout(() => {
    if (!custBox.contains(document.activeElement)) { showSelected(); closeList(); }
  }, 0));

  // Shortcut to this customer's rate card, so changing a category's % doesn't
  // mean abandoning the document you're in the middle of. Their editor opens on
  // top; back here, "Update rates" pulls the new figures into the line items.
  const discLinkRow = el("div", { style: { marginTop: "6px" } });
  const drawDiscLink = () => {
    discLinkRow.innerHTML = "";
    const cust = db.customers.find(c => c.id === docBuilder.customerId);
    if (!cust) return;
    const rules = Array.isArray(cust.discountRules) ? cust.discountRules : [];
    discLinkRow.appendChild(el("button", { type: "button", class: "li-note-reset",
      onclick: () => openCustomerModal(cust, null, drawDiscLink) }, ic("edit", "Edit discounts")));
    discLinkRow.appendChild(el("span", { style: { fontSize: "11px", color: "var(--muted)", marginLeft: "8px" } },
      rules.length
        ? `${rules.length} categor${rules.length === 1 ? "y" : "ies"} discounted`
        : "No discounts set — pays list price"));
  };

  showSelected();
  drawDiscLink();
  custField.appendChild(custBox);
  custField.appendChild(discLinkRow);
  wrap.appendChild(custField);

  // Bank account is chosen in the Details step, pre-filled from the business
  // default — it used to be duplicated here, where it had no effect unless
  // "Show banking details" was also ticked further along.

  // Shipping details — available for every document type.
  let grossInp = null;
  {
    // Asked for once the items are in (so the weight can be worked out), in
    // the last step — or the Delivery step on a delivery note.
    const shipCard = el("section", { class: "form-section ship-section" });
    shipCard.appendChild(el("h3", { class: "form-section-title" }, "Shipping"));
    shipCard.appendChild(inputField("Delivery location / site (optional)", "deliveryLocation", docBuilder.shipping, { placeholder: "e.g. Construction site, Sudal-9, Bhaktapur" }));
    shipCard.appendChild(el("div", { class: "row pair" }, [
      selectField("Ship by", "freightType", docBuilder.shipping, ["land", "sea", "air"]),
      inputField("Ship date", "shipDate", docBuilder.shipping, { placeholder: "e.g. 5 Dec, or to be discussed" }),
    ]));
    const grossField = el("div", { class: "field" });
    grossField.appendChild(el("label", { for: "doc-gross" }, "Gross weight"));
    grossInp = el("input", { id: "doc-gross", value: docBuilder.shipping.grossWeight || "", placeholder: "Auto",
      oninput: (e) => { docBuilder.shipping.grossWeight = e.target.value; docBuilder.shipping._userSetWeight = true; }});
    grossField.appendChild(grossInp);
    grossField.appendChild(el("div", { class: "hint" }, "Filled in from the items' weights. Type to change it."));
    shipCard.appendChild(el("div", { class: "row pair" }, [
      grossField,
      inputField("Packages", "totalPackages", docBuilder.shipping),
    ]));
    (isDelivery ? steps.delivery : steps.details).appendChild(shipCard);
  }

  wrap = steps.items;
  // Line items
  const liCard = el("div", { class: "card", style: { padding: "12px" } });
  liCard.appendChild(el("div", { style: { fontWeight: 600, marginBottom: 8 } }, "Line items"));
  const liList = el("div", { id: "li-list" });
  const rateInputs = []; // per-line rate <input>, so the discount control can update it in place
  const rerenderLI = () => {
    if (docBuilder._onTotals) docBuilder._onTotals();
    liList.innerHTML = "";
    rateInputs.length = 0;
    const hdr = el("div", { class: "li-header" });
    const v2 = isCalcV2(docBuilder);
    // In category-VAT documents the editable rate is the discounted rate,
    // excluding VAT — the same figure the document prints in that column.
    ["#", "Description", "Unit", "Qty", v2 ? "Rate (excl. VAT)" : "Rate", ""].forEach(t => hdr.appendChild(el("div", {}, t)));
    liList.appendChild(hdr);
    docBuilder.lineItems.forEach((li, idx) => {
      const row = el("div", { class: "li-row" });
      row.appendChild(el("div", { class: "li-num" }, String(idx + 1)));
      row.appendChild(el("input", { class: "li-desc", placeholder: "Description", "aria-label": "Description", value: li.description, oninput: (e) => { li.description = e.target.value; }}));
      // Each small box carries its own caption. On a wide screen the header row
      // above names the columns, so the captions hide; on a phone the row
      // stacks and the caption is the only thing saying which box is which.
      const cell = (cls, caption, input) => el("label", { class: "li-cell " + cls }, [el("span", { class: "li-cap" }, caption), input]);
      row.appendChild(cell("li-unit", "Unit", el("input", { placeholder: "Unit", "aria-label": "Unit", value: li.unit, oninput: (e) => { li.unit = e.target.value; }})));
      row.appendChild(cell("li-qty", "Qty", el("input", { type: "number", inputmode: "decimal", placeholder: "Qty", "aria-label": "Quantity", min: "0", value: li.qty, oninput: (e) => { li.qty = Math.max(0, parseFloat(e.target.value) || 0); recomputeTotals(); refreshTotals(); if (docBuilder.shipping._userSetWeight === false || !docBuilder.shipping._userSetWeight) updateGross(); }})));
      const rateInp = el("input", { type: "number", inputmode: "decimal", placeholder: "Rate",
        "aria-label": v2 ? "Discounted rate, excluding VAT" : "Rate", value: v2 ? round2(li.discountedRate) : li.rate, oninput: (e) => {
        if (v2) li.discountedRate = parseFloat(e.target.value) || 0;
        else li.rate = parseFloat(e.target.value) || 0;
        li.manualRate = true; // don't overwrite a hand-typed rate on reprice
        recomputeTotals(); refreshTotals(); rerenderNote(idx);
      }});
      rateInputs[idx] = rateInp;
      row.appendChild(cell("li-rate", v2 ? "Rate excl. VAT" : "Rate", rateInp));
      row.appendChild(el("button", { class: "remove-btn", type: "button", title: "Remove line", "aria-label": `Remove line ${idx + 1}`,
        onclick: () => { docBuilder.lineItems.splice(idx, 1); recomputeTotals(); rerenderLI(); updateTotals(); updateGross(); }}, ic("trash")));
      liList.appendChild(row);
      // Builder-only discount note. Never printed — the document stays silent.
      const note = el("div", { class: "li-note", id: `li-note-${idx}` });
      liList.appendChild(note);
      drawNote(note, li, rateInp);
    });
  };
  // The under-row hint: pack conversion and what discount produced this rate.
  // Read-only — discounts are changed on the customer's rate card and pulled in
  // with the "Update rates" button, never typed per line.
  function drawNote(note, li, rateInp) {
    note.innerHTML = "";
    if (Number(li.packQty) > 0) {
      const packs = li.qty / li.packQty;
      note.appendChild(el("span", { class: "pack-chip" },
        `${Number.isInteger(packs) ? packs : packs.toFixed(2)} ${li.packUnit || "box"} × ${li.packQty} ${li.unit}`));
    }
    const list = Number(li.listRate);
    const hasList = isFinite(list);
    if (isCalcV2(docBuilder)) { drawNoteV2(note, li, rateInp); return; }
    if (li.manualRate) {
      note.appendChild(el("span", { class: "li-note-manual" }, "rate set manually"));
      if (hasList) {
        note.appendChild(el("button", { type: "button", class: "li-note-reset", title: "Go back to the list price and its discount",
          onclick: () => {
            applyLineDiscount(li, li.discountPct || 0, rateInp);
            recomputeTotals(); refreshTotals();
            drawNote(note, li, rateInp);
          } }, "back to list price"));
      }
      return;
    }
    if (!hasList) { note.appendChild(el("span", { class: "li-note-none" }, "ad-hoc line — no list price")); return; }
    note.appendChild(el("span", { class: li.discountPct ? "li-note-disc" : "li-note-none" },
      li.discountPct
        ? `list ${fmt(list)} → ${fmt(li.rate)} (−${li.discountPct}%)`
        : `list ${fmt(list)} — no discount`));
  }
  // Category-VAT documents: say where the rate came from in money, not
  // percentages — the price as entered, the VAT-exclusive unit rate, and the
  // discounted rate. Builder only; the document itself prints just the rates.
  function drawNoteV2(note, li, rateInp) {
    const bits = [];
    if (li.includesVat && li.taxRate > 0) bits.push(`price ${money(li.enteredPrice)} incl. ${li.taxRate}% VAT`);
    bits.push(`unit rate ${money(li.unitRate)} excl. VAT`);
    if (li.taxEdited) bits.push(`VAT ${li.taxRate}% set on this document`);
    if (li.manualRate) {
      note.appendChild(el("span", { class: "li-note-none" }, bits.join(" → ")));
      note.appendChild(el("span", { class: "li-note-manual" }, "discounted rate typed by hand"));
      note.appendChild(el("button", { type: "button", class: "li-note-reset", title: "Go back to the unit rate and the customer's discount",
        onclick: () => {
          applyLineDiscount(li, li.discountValue || 0, rateInp);
          recomputeTotals(); refreshTotals();
          drawNote(note, li, rateInp);
        } }, "use rate card"));
      return;
    }
    if (li.discountedRate !== li.unitRate) bits.push(`discounted ${money(li.discountedRate)}`);
    note.appendChild(el("span", { class: li.discountedRate !== li.unitRate ? "li-note-disc" : "li-note-none" }, bits.join(" → ")));
    if (!li.taxRate) note.appendChild(el("span", { class: "li-note-none" }, "· no VAT"));
  }
  function rerenderNote(idx) {
    const note = document.getElementById(`li-note-${idx}`);
    if (note) drawNote(note, docBuilder.lineItems[idx], rateInputs[idx]);
  }
  const updateGross = () => {
    if (!docBuilder.shipping._userSetWeight) {
      const gw = docBuilder.lineItems.reduce((s, li) => s + (li.qty * (li.weight || 0)), 0);
      if (gw > 0) { docBuilder.shipping.grossWeight = gw.toFixed(2) + " kg"; if (grossInp) grossInp.value = docBuilder.shipping.grossWeight; }
    }
  };
  rerenderLI();
  liCard.appendChild(liList);

  // One button, no typing. Change the % on the customer's rate card, come back
  // here, press this — every line is re-cut from its product's list price at
  // whatever the discount now says.
  const liTools = el("div", { style: { display: "flex", gap: "6px", flexWrap: "wrap", marginTop: "10px" } });
  liTools.appendChild(el("button", { class: "btn btn-secondary", type: "button", style: { flex: "none", fontSize: "12px", padding: "7px 12px" },
    onclick: () => {
      const cust = db.customers.find(c => c.id === docBuilder.customerId);
      if (!cust) { toast("Select a customer first", "err"); return; }
      const priced = docBuilder.lineItems.filter(li => isFinite(Number(li.listRate)));
      if (!priced.length) { toast("No catalogue-priced items to update yet", "err"); return; }
      const typed = priced.filter(li => li.manualRate).length;
      const n = priced.length;
      confirmModal(
        `Re-price all ${n} item${n === 1 ? "" : "s"} using ${cust.companyName}'s current discounts?` +
          (typed ? ` ${typed} rate${typed === 1 ? "" : "s"} you typed by hand will be recalculated too — you can type ${typed === 1 ? "it" : "them"} again after.` : ""),
        () => {
          const changed = repriceLineItems(true);
          recomputeTotals(); rerenderLI(); updateTotals();
          toast(changed ? `${changed} line${changed === 1 ? "" : "s"} updated` : "Already matching the current discounts");
        },
        { title: "Update rates?", confirmLabel: "Update rates", danger: false });
    } }, ic("refresh", "Update rates to current discount")));
  liCard.appendChild(liTools);

  // Add line item — segmented: Existing product / New product
  const addWrap = el("div", { style: { marginTop: 10 } });
  const segTabs = el("div", { class: "seg-tabs" });
  const tabExisting = el("button", { type: "button", class: "seg-tab active" }, ic("box", "Existing product"));
  const tabNew = el("button", { type: "button", class: "seg-tab" }, ic("plusCircle", "New product"));
  const tabBulk = el("button", { type: "button", class: "seg-tab" }, ic("clipboard", "Bulk paste"));
  segTabs.appendChild(tabExisting); segTabs.appendChild(tabNew); segTabs.appendChild(tabBulk);
  addWrap.appendChild(segTabs);

  // --- Pane: existing product ---
  const existingPane = el("div", { class: "seg-pane" });
  const prodSearch = el("input", { type: "search", "aria-label": "Search products", placeholder: "Search products by name, part no, category…", style: { marginBottom: "8px" } });
  existingPane.appendChild(prodSearch);

  // Category quick-filter chips. Redrawn whenever the catalogue changes, so a
  // category invented in the "New product" pane shows up immediately.
  let activePickCat = "";
  const catChipRow = el("div", { style: { display: "flex", flexWrap: "wrap", gap: "5px", marginBottom: "8px" } });
  const results = el("div", { class: "prod-results" });
  const existQty = el("input", { type: "number", class: "qty-inline", value: 1, min: "0", title: "Default qty", "aria-label": "Default quantity" });

  const addProductLine = (p, qty, packs) => {
    const rules = customerRules(docBuilder.customerId);
    const { pct } = resolveDiscount(p, rules);
    const listRate = Number(p.rate) || 0;
    if (isCalcV2(docBuilder)) {
      docBuilder.lineItems.push(makeLine({ product: p, qty: parseFloat(qty) || 1, discountPct: pct,
        extra: { partNumber: p.partNumber || String(docBuilder.lineItems.length + 1),
          packQty: Number(p.packQty) || 0, packUnit: p.packUnit || "", packs: Number(packs) || 0 } }));
      recomputeTotals(); rerenderLI(); updateTotals(); updateGross();
      toast(`Added ${p.description}${packs ? ` (${packs} ${p.packUnit || "box"})` : ""}`);
      return;
    }
    const netRate = pct ? +(listRate * (1 - pct / 100)).toFixed(2) : listRate;
    docBuilder.lineItems.push({
      productId: p.id,
      partNumber: p.partNumber || String(docBuilder.lineItems.length + 1),
      description: p.description, unit: p.unit, qty: parseFloat(qty) || 1,
      rate: netRate, listRate: listRate, discountPct: pct,
      catPath: productPath(p),
      packQty: Number(p.packQty) || 0, packUnit: p.packUnit || "", packs: Number(packs) || 0,
      taxable: p.taxable, rateIncludesVat: !!p.rateIncludesVat, weight: p.weight || 0
    });
    recomputeTotals(); rerenderLI(); updateTotals(); updateGross();
    const packNote = packs ? ` (${packs} ${p.packUnit || "box"})` : "";
    toast(pct ? `Added ${p.description}${packNote} — ${pct}% off` : `Added ${p.description}${packNote}`);
  };

  const renderResults = () => {
    const terms = prodSearch.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    results.innerHTML = "";
    let matches = bizProducts().filter(p => {
      if (activePickCat && p.category !== activePickCat) return false;
      if (!terms.length) return true;
      const hay = [p.description, p.partNumber, p.category, p.subCategory1, p.subCategory2,
        p.subCategory3, p.hsn, p.unit, p.packUnit].filter(Boolean).join(" ").toLowerCase();
      return terms.every(t => hay.includes(t));
    });
    if (bizProducts().length === 0) {
      results.appendChild(el("div", { style: { fontSize: "12px", color: "var(--muted)", padding: "8px" } }, "No saved products yet — use \"New product\" to add one on the fly."));
      return;
    }
    if (matches.length === 0) {
      results.appendChild(el("div", { style: { fontSize: "12px", color: "var(--muted)", padding: "8px" } }, "No products match your search."));
      return;
    }
    matches.slice(0, 50).forEach(p => {
      const rules = customerRules(docBuilder.customerId);
      const { pct } = resolveDiscount(p, rules);
      // What the line will print: the VAT-exclusive unit rate and, when this
      // customer has a discount, the discounted rate — as amounts, never as a
      // percentage or a crossed-out "was" price.
      const preview = isCalcV2(docBuilder)
        ? makeLine({ product: p, qty: 1, discountPct: pct })
        : { unitRate: Number(p.rate) || 0, discountedRate: pct ? (Number(p.rate) || 0) * (1 - pct / 100) : Number(p.rate) || 0 };
      const row = el("div", { class: "prod-result-row" });
      const info = el("div", { style: { flex: "1", minWidth: "0" } });
      info.appendChild(el("div", { style: { fontWeight: 600, fontSize: "13px", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }, p.description));
      const metaRow = el("div", { style: { fontSize: "11px", color: "var(--muted)", display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" } });
      if (p.category) metaRow.appendChild(el("span", {}, p.category));
      const cur = activeBiz().currency;
      metaRow.appendChild(el("span", {}, `Rate ${cur} ${money(preview.unitRate)}/${p.unit}`));
      if (preview.discountedRate !== preview.unitRate) {
        metaRow.appendChild(el("span", { style: { color: "var(--accent)", fontWeight: 700 } }, `→ ${cur} ${money(preview.discountedRate)} for this customer`));
      }
      info.appendChild(metaRow);
      row.appendChild(info);
      const packN = Number(p.packQty) || 0;
      const qtyInp = el("input", { type: "number", "aria-label": `Quantity of ${p.description}`, value: existQty.value || 1, min: "0", style: { width: "56px", flex: "none", textAlign: "right" }, title: "Qty" });
      row.appendChild(qtyInp);
      if (packN > 0) {
        // Toggle between entering loose units and whole packs.
        const modeSel = el("select", { "aria-label": `Quantity in ${p.unit} or ${p.packUnit || "box"}`, style: { width: "70px", flex: "none", fontSize: "11px", padding: "5px", minHeight: "32px" } });
        modeSel.appendChild(el("option", { value: "unit" }, p.unit));
        modeSel.appendChild(el("option", { value: "pack" }, p.packUnit || "box"));
        row.appendChild(modeSel);
        const conv = el("div", { style: { fontSize: "10px", color: "var(--muted)", flex: "none", minWidth: "58px" } });
        const drawConv = () => {
          const q = parseFloat(qtyInp.value) || 0;
          conv.textContent = modeSel.value === "pack" ? `= ${q * packN} ${p.unit}` : (q >= packN && packN ? `≈ ${(q / packN).toFixed(2)} ${p.packUnit || "box"}` : "");
        };
        qtyInp.addEventListener("input", drawConv);
        modeSel.addEventListener("change", drawConv);
        drawConv();
        row.appendChild(conv);
        row.appendChild(el("button", { class: "btn btn-primary", style: { flex: "none", padding: "7px 12px" },
          onclick: () => {
            const q = parseFloat(qtyInp.value) || 0;
            addProductLine(p, modeSel.value === "pack" ? q * packN : q, modeSel.value === "pack" ? q : 0);
          } }, "+ Add"));
      } else {
        row.appendChild(el("button", { class: "btn btn-primary", style: { flex: "none", padding: "7px 12px" }, onclick: () => addProductLine(p, qtyInp.value) }, "+ Add"));
      }
      results.appendChild(row);
    });
  };

  const drawCatChips = () => {
    catChipRow.innerHTML = "";
    const cats = Array.from(new Set(bizProducts().map(p => p.category).filter(Boolean))).sort();
    if (!cats.length) return;
    const mkChip = (label, val) => el("button", {
      type: "button", class: "pick-chip" + (activePickCat === val ? " active" : ""),
      onclick: () => { activePickCat = val; drawCatChips(); renderResults(); }
    }, label);
    catChipRow.appendChild(mkChip("All", ""));
    cats.forEach(c => catChipRow.appendChild(mkChip(c, c)));
  };
  drawCatChips();
  existingPane.appendChild(catChipRow);

  const qtyHintRow = el("div", { style: { display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px", fontSize: "12px", color: "var(--muted)" } });
  qtyHintRow.appendChild(el("span", {}, "Default qty:"));
  qtyHintRow.appendChild(existQty);
  existingPane.appendChild(qtyHintRow);

  prodSearch.addEventListener("input", renderResults);
  existingPane.appendChild(results);
  renderResults();

  // Called after the "new product" pane adds to the catalogue — the picker's
  // results and its category chips both need to know about it.
  const fillProdSel = () => { drawCatChips(); renderResults(); };

  addWrap.appendChild(existingPane);

  // --- Pane: new / ad-hoc product ---
  const newPane = el("div", { class: "seg-pane", style: { display: "none" } });
  const np = { description: "", unit: "pcs", qty: 1, rate: 0, weight: 0, taxable: true, saveToCatalog: true,
    category: "", subCategory1: "", subCategory2: "", subCategory3: "" };
  const npDescField = el("div", { class: "field" });
  npDescField.appendChild(el("label", {}, "Description *"));
  const npDesc = el("input", { placeholder: "e.g. 4 inch PVC pipe", value: np.description, oninput: (e) => np.description = e.target.value });
  npDescField.appendChild(npDesc);
  newPane.appendChild(npDescField);

  // Category / sub-categories. Without these a product invented mid-document
  // lands outside the tree, misses its level's units, and is quoted at list
  // price even when the customer's rate card covers that category.
  const npUnit = el("select");
  const npDiscNote = el("div", { class: "li-note", style: { padding: "0 0 8px", marginTop: "0" } });
  const refreshNpUnits = () => {
    const path = productPath(np);
    const opts = unitsForCategoryPath(path);
    const def = defaultUnitForCategoryPath(path);
    if (def && opts.includes(def)) np.unit = def;
    if (!opts.includes(np.unit)) np.unit = opts[0] || "pcs";
    npUnit.innerHTML = "";
    opts.forEach(u => {
      const o = el("option", { value: u }, u);
      if (np.unit === u) o.selected = true;
      npUnit.appendChild(o);
    });
  };
  const drawNpDisc = () => {
    npDiscNote.innerHTML = "";
    if (!docBuilder.customerId) {
      npDiscNote.appendChild(el("span", { class: "li-note-none" }, "Pick the customer first to see their category discount."));
      return;
    }
    const { pct } = resolveDiscount(np, customerRules(docBuilder.customerId));
    if (isCalcV2(docBuilder)) {
      const li = makeLine({ description: np.description, unit: np.unit, qty: 1, enteredPrice: Number(np.rate) || 0, catPath: productPath(np), discountPct: pct });
      const cur = activeBiz().currency;
      const bits = [li.includesVat && li.taxRate
        ? `price includes ${li.taxRate}% VAT → rate ${cur} ${money(li.unitRate)}`
        : `rate ${cur} ${money(li.unitRate)}${li.taxRate ? ` + ${li.taxRate}% VAT` : ", no VAT"}`];
      if (li.discountedRate !== li.unitRate) bits.push(`${cur} ${money(li.discountedRate)} for this customer`);
      npDiscNote.appendChild(el("span", { class: li.discountedRate !== li.unitRate ? "li-note-disc" : "li-note-none" }, bits.join(" · ")));
      return;
    }
    if (!pct) { npDiscNote.appendChild(el("span", { class: "li-note-none" }, "No category discount for this customer.")); return; }
    const net = +((Number(np.rate) || 0) * (1 - pct / 100)).toFixed(2);
    npDiscNote.appendChild(el("span", { class: "li-note-disc" },
      `${pct}% off this category → ${activeBiz().currency} ${fmt(net)}/${np.unit}`));
  };
  const onNpCat = () => { refreshNpUnits(); drawNpDisc(); };
  const npSuggest = (k) => bizProducts().map(p => p[k]).filter(Boolean);
  newPane.appendChild(el("div", { class: "row" }, [
    comboField("Category", "category", np, npSuggest("category"), { placeholder: "e.g. PVC", onChange: onNpCat }),
    comboField("Sub Category 1", "subCategory1", np, npSuggest("subCategory1"), { onChange: onNpCat }),
  ]));
  newPane.appendChild(el("div", { class: "row" }, [
    comboField("Sub Category 2", "subCategory2", np, npSuggest("subCategory2"), { onChange: onNpCat }),
    comboField("Sub Category 3", "subCategory3", np, npSuggest("subCategory3"), { onChange: onNpCat }),
  ]));

  const npRow = el("div", { class: "row" });
  const npUnitField = el("div", { class: "field" });
  npUnitField.appendChild(el("label", {}, "Unit"));
  refreshNpUnits();
  npUnit.addEventListener("change", (e) => { np.unit = e.target.value; drawNpDisc(); });
  npUnitField.appendChild(npUnit);
  npRow.appendChild(npUnitField);
  const npQtyField = el("div", { class: "field" });
  npQtyField.appendChild(el("label", {}, "Qty"));
  const npQty = el("input", { type: "number", inputmode: "decimal", value: np.qty, oninput: (e) => np.qty = parseFloat(e.target.value) || 0 });
  npQtyField.appendChild(npQty);
  npRow.appendChild(npQtyField);
  const npRateField = el("div", { class: "field" });
  npRateField.appendChild(el("label", {}, "Price *"));
  const npRate = el("input", { type: "number", inputmode: "decimal", value: np.rate, oninput: (e) => { np.rate = parseFloat(e.target.value) || 0; drawNpDisc(); } });
  npRateField.appendChild(npRate);
  npRow.appendChild(npRateField);
  newPane.appendChild(npRow);
  drawNpDisc();
  newPane.appendChild(npDiscNote);
  const npSaveChip = el("label", { class: "chip-check" });
  const npSaveCb = el("input", { type: "checkbox", checked: "" });
  npSaveCb.checked = true;
  npSaveCb.addEventListener("change", (e) => np.saveToCatalog = e.target.checked);
  npSaveChip.appendChild(npSaveCb);
  npSaveChip.appendChild(el("span", {}, "Also save this as a product in my catalog"));
  newPane.appendChild(npSaveChip);
  const npAddBtn = el("button", { class: "btn btn-green btn-full", style: { marginTop: 8 }, onclick: () => {
    if (!np.description.trim()) { toast("Description required", "err"); return; }
    const listRate = Number(np.rate) || 0;
    const { pct } = resolveDiscount(np, customerRules(docBuilder.customerId));
    const newProdId = np.saveToCatalog ? uid("prod") : undefined;
    if (isCalcV2(docBuilder)) {
      docBuilder.lineItems.push(makeLine({ description: np.description.trim(), unit: np.unit, qty: np.qty || 1,
        enteredPrice: listRate, catPath: productPath(np), discountPct: pct,
        extra: { productId: newProdId, partNumber: String(docBuilder.lineItems.length + 1) } }));
    } else docBuilder.lineItems.push({
      productId: newProdId,
      partNumber: String(docBuilder.lineItems.length + 1),
      description: np.description.trim(), unit: np.unit, qty: np.qty || 1,
      rate: pct ? +(listRate * (1 - pct / 100)).toFixed(2) : listRate,
      listRate, discountPct: pct, catPath: productPath(np),
      taxable: np.taxable, weight: np.weight || 0
    });
    if (np.saveToCatalog) {
      db.products.push({
        id: newProdId, businessId: db.activeBusinessId, partNumber: "", description: np.description.trim(),
        unit: np.unit, rate: listRate, weight: np.weight || 0, hsn: "", notes: "",
        category: (np.category || "").trim(), subCategory1: (np.subCategory1 || "").trim(),
        subCategory2: (np.subCategory2 || "").trim(), subCategory3: (np.subCategory3 || "").trim(),
        packQty: 0, packUnit: "box"
      });
      saveDB();
      fillProdSel();
    }
    recomputeTotals(); rerenderLI(); updateTotals(); updateGross();
    npDesc.value = ""; np.description = ""; npQty.value = 1; np.qty = 1; npRate.value = 0; np.rate = 0;
    drawNpDisc();
    toast(np.saveToCatalog ? "Added & saved to catalog" : "Line item added");
  }}, "+ Add to document");
  newPane.appendChild(npAddBtn);
  addWrap.appendChild(newPane);

  // --- Pane: bulk paste ---
  const bulkPane = el("div", { class: "seg-pane", style: { display: "none" } });
  bulkPane.appendChild(el("div", { style: { fontSize: "12px", color: "var(--muted)", marginBottom: "6px" } },
    "One item per line: Description, Qty, Price, Unit (unit optional). If the description matches a saved product, its price, unit, category VAT and the customer's discount are applied automatically. Type a price to override it."));
  const bulkTa = el("textarea", { rows: 6, placeholder: "4 inch PVC pipe, 50, 350, m\n1/2 inch CPVC elbow, 100, 45" });
  bulkPane.appendChild(bulkTa);
  const bulkAddBtn = el("button", { class: "btn btn-green btn-full", style: { marginTop: 8 }, onclick: async (e) => {
    const lines = bulkTa.value.split("\n").map(l => l.trim()).filter(Boolean);
    if (!lines.length) { toast("Paste some lines first", "err"); return; }
    const catalogue = bizProducts();
    const rules = customerRules(docBuilder.customerId);
    let added = 0, skipped = 0;
    await runBulk(e.currentTarget, "Adding", lines, (line) => {
      const parts = line.split(",").map(p => p.trim());
      const [description, qtyStr = "1", rateStr, unit] = parts;
      if (!description) { skipped++; return; }
      const match = catalogue.find(p => p.description.toLowerCase() === description.toLowerCase());
      // A pasted rate is the user's own number — keep it as typed. Otherwise
      // price from the catalogue and apply the customer's category discount.
      const typedRate = rateStr !== undefined && rateStr !== "";
      const listRate = match ? Number(match.rate) || 0 : 0;
      const pct = match && !typedRate ? resolveDiscount(match, rules).pct : 0;
      if (isCalcV2(docBuilder)) {
        // A typed price is this item's price, under the same VAT rule as its
        // category; with no price, the catalogue price and the customer's
        // discount apply.
        docBuilder.lineItems.push(makeLine({
          product: match || null, description: match ? match.description : description,
          unit: unit || (match ? match.unit : "pcs"), qty: parseFloat(qtyStr) || 1,
          enteredPrice: typedRate ? (parseFloat(rateStr) || 0) : listRate,
          catPath: match ? productPath(match) : [], discountPct: pct,
          extra: { partNumber: (match && match.partNumber) || String(docBuilder.lineItems.length + 1) } }));
        added++;
        return;
      }
      docBuilder.lineItems.push({
        productId: match ? match.id : undefined,
        partNumber: (match && match.partNumber) || String(docBuilder.lineItems.length + 1),
        description: match ? match.description : description,
        unit: unit || (match ? match.unit : "pcs"),
        qty: parseFloat(qtyStr) || 1,
        rate: typedRate ? (parseFloat(rateStr) || 0) : (pct ? +(listRate * (1 - pct / 100)).toFixed(2) : listRate),
        manualRate: typedRate || undefined,
        ...(match ? { listRate, discountPct: pct, catPath: productPath(match) } : {}),
        taxable: match ? match.taxable : true,
        weight: match ? (match.weight || 0) : 0
      });
      added++;
    });
    recomputeTotals(); rerenderLI(); updateTotals(); updateGross();
    bulkTa.value = "";
    toast(skipped ? `Added ${added}, skipped ${skipped}` : `Added ${added} line item${added === 1 ? "" : "s"}`);
  }}, "+ Add all to document");
  bulkPane.appendChild(bulkAddBtn);
  addWrap.appendChild(bulkPane);

  const setMode = (mode) => {
    tabExisting.classList.toggle("active", mode === "existing");
    tabNew.classList.toggle("active", mode === "new");
    tabBulk.classList.toggle("active", mode === "bulk");
    existingPane.style.display = mode === "existing" ? "" : "none";
    newPane.style.display = mode === "new" ? "" : "none";
    bulkPane.style.display = mode === "bulk" ? "" : "none";
  };
  tabExisting.addEventListener("click", () => setMode("existing"));
  tabNew.addEventListener("click", () => setMode("new"));
  tabBulk.addEventListener("click", () => setMode("bulk"));

  liCard.appendChild(addWrap);
  wrap.appendChild(liCard);

  wrap = steps.charges;
  const bizNoVat = activeBiz().vatRegistered === false;
  // How VAT is laid out; hidden while this document charges none.
  const vatLayout = el("div");
  if (bizNoVat) {
    wrap.appendChild(el("div", { class: "vat-here" }, "No VAT on this document: the business is not VAT-registered (Settings → Business identity)."));
  } else if (isCalcV2(docBuilder)) {
    // VAT on or off for this one document — a sale without VAT, say. Off puts
    // every line at 0%; on again takes each line's VAT from its category.
    const vatSwitch = el("label", { class: "toggle-row vat-switch" });
    const vatCb = el("input", { type: "checkbox" });
    vatCb.checked = !docBuilder.noVat;
    vatSwitch.appendChild(vatCb);
    vatSwitch.appendChild(el("span", {}, "Charge VAT on this document"));
    wrap.appendChild(vatSwitch);
    const vatNote = el("div", { class: "hint", style: { margin: "-4px 0 10px" } });
    const drawVatNote = () => {
      vatNote.textContent = docBuilder.noVat
        ? "No VAT: every item is at 0% on this document only." + (docBuilder.type === "INV" ? " The invoice is titled INVOICE, not TAX INVOICE." : "") + " Prices typed including VAT are charged as they are."
        : "Untick for a sale without VAT. Only this document changes.";
      vatLayout.style.display = docBuilder.noVat ? "none" : "";
    };
    vatCb.addEventListener("change", () => {
      if (!vatCb.checked) {
        docBuilder.noVat = true;
      } else {
        docBuilder.noVat = false;
        const biz = activeBiz();
        docBuilder.lineItems.forEach(li => {
          const product = li.productId != null ? db.products.find(p => p.id === li.productId) : null;
          const tax = product ? productTaxFor(biz, product) : categoryTaxFor(biz, li.catPath || []);
          li.taxRate = tax.rate; li.includesVat = tax.includesVat; li.taxEdited = false;
        });
      }
      recomputeTotals(); rerenderLI(); updateTotals(); drawVatNote();
      toast(docBuilder.noVat ? "VAT off for this document" : "VAT back on, from each item's category");
    });
    wrap.appendChild(vatNote);
    drawVatNote();
    docBuilder._syncVatSwitch = () => { vatCb.checked = !docBuilder.noVat; recomputeTotals(); rerenderLI(); updateTotals(); drawVatNote(); };
  }
  wrap.appendChild(vatLayout);
  if (!bizNoVat) vatLayout.appendChild(checkboxField(isCalcV2(docBuilder) ? "Show VAT as a separate line" : "Separate VAT from prices", "separateVat", docBuilder, () => { recomputeTotals(); updateTotals(); }));
  if (isCalcV2(docBuilder)) {
    if (!bizNoVat) vatLayout.appendChild(el("div", { style: { fontSize: "11.5px", color: "var(--muted)", margin: "-4px 0 10px" } },
      "Ticked: prices before VAT, then a VAT line. Unticked: prices including VAT, with the VAT inside noted under the total. The amount charged is the same either way."));
    if (docBuilder.showDiscountedRate === undefined) docBuilder.showDiscountedRate = true;
    wrap.appendChild(checkboxField("Show the discounted rate column on the document", "showDiscountedRate", docBuilder));
    wrap.appendChild(el("div", { style: { fontSize: "11.5px", color: "var(--muted)", margin: "-4px 0 10px" } },
      "Unticked, the document shows one Unit rate column with the rate actually charged, so quantity × rate = amount."));
  }
  // Extra charges. Only the ones with an amount (or just added) show; the rest
  // wait behind "+ Add charge", so an ordinary document isn't five empty boxes.
  const CHARGES = [["delivery", "Delivery"], ["freight", "Freight charge"], ["insurance", "Insurance"],
    ["legal", "Legal / consular"], ["inspection", "Inspection / certificate"]];
  const shownCharges = new Set(CHARGES.map(([k]) => k).filter(k => Number(docBuilder.totals[k]) > 0));
  const appendCharges = (rowInp) => {
    const avail = docBuilder.type === "QT" ? CHARGES.slice(0, 1) : CHARGES;
    avail.filter(([k]) => shownCharges.has(k)).forEach(([k, l]) => totCt.appendChild(rowInp(l, k)));
    const hidden = avail.filter(([k]) => !shownCharges.has(k));
    if (!hidden.length) return;
    const addBtn = el("button", { type: "button", class: "li-note-reset add-charge", "aria-haspopup": "menu",
      onclick: (e) => {
        e.stopPropagation();
        openRowMenu(addBtn, hidden.map(([k, l]) => ({ label: l, icon: "plusCircle", onclick: () => {
          shownCharges.add(k);
          updateTotals();
          const inp = totCt.querySelector(`input[aria-label="${l}"]`);
          if (inp) inp.focus();
        } })));
      } }, ic("plusCircle", "Add charge"));
    totCt.appendChild(el("div", { class: "totals-row add-charge-row" }, addBtn));
  };
  // Totals
  const totCard = el("div", { class: "card totals" });
  const totCt = el("div", { id: "tot-ct" });
  const totDisplays = {};
  const updateTotals = () => {
    totCt.innerHTML = "";
    const t = docBuilder.totals;
    if (docBuilder._onTotals) docBuilder._onTotals();
    if (isCalcV2(docBuilder)) { drawTotalsV2(); return; }
    const rowT = (l, v, key) => {
      const r = el("div", { class: "totals-row" });
      r.appendChild(el("div", {}, l));
      const ve = el("div", {}, `${docBuilder.currency} ${fmt(v)}`);
      if (key) totDisplays[key] = ve;
      r.appendChild(ve);
      return r;
    };
    const rowInp = (l, k) => {
      const r = el("div", { class: "totals-row" });
      r.appendChild(el("div", {}, l));
      const i = el("input", { type: "number", inputmode: "decimal", min: "0", placeholder: "0", "aria-label": l, value: t[k] ? t[k] : "", style: { width: "100px", textAlign: "right" }, oninput: (e) => { t[k] = Math.max(0, parseFloat(e.target.value) || 0); recomputeTotals(); refreshTotals(); }});
      r.appendChild(i);
      return r;
    };
    totCt.appendChild(rowT("Subtotal", t.subtotal, "subtotal"));
    totCt.appendChild(rowT("Taxable", t.taxable, "taxable"));
    const taxRow = el("div", { class: "totals-row" });
    taxRow.appendChild(el("div", {}, "Tax rate %"));
    taxRow.appendChild(el("input", { type: "number", inputmode: "decimal", "aria-label": "Tax rate %", value: t.taxRate, style: { width: "100px", textAlign: "right" }, oninput: (e) => { t.taxRate = parseFloat(e.target.value) || 0; recomputeTotals(); refreshTotals(); }}));
    totCt.appendChild(taxRow);
    totCt.appendChild(rowT("Tax", t.tax, "tax"));
    appendCharges(rowInp);
    totCt.appendChild(rowT("TOTAL", t.total, "total"));
    const gr = el("div", { class: "totals-row grand" });
    gr.appendChild(el("div", {}, "GRAND TOTAL"));
    const grv = el("div", {}, `${docBuilder.currency} ${fmt(t.total)}`);
    totDisplays.grand = grv;
    gr.appendChild(grv);
    totCt.appendChild(gr);
  };
  // Category-VAT summary: the same rows the printed document shows
  // (docSummaryRows), with the extra charges as inputs. No tax-rate box —
  // rates come from the categories.
  let v2Keys = "";
  // VAT rate on this document, editable per rate group. It starts from each
  // product's category; changing it here changes only this document (the
  // lines' snapshot), never the categories. A price that includes VAT is
  // re-split at the new rate, so its unit rate moves too — the note says so.
  let _vatEditOpen = false;
  const drawVatEditor = () => {
    const box = el("details", { class: "vat-edit" });
    if (docBuilder.noVat) return el("div");
    const groups = new Map();
    docBuilder.lineItems.forEach(li => groups.set(li.taxRate, (groups.get(li.taxRate) || []).concat(li)));
    if (!groups.size) return el("div");
    if (docBuilder.lineItems.some(li => li.taxEdited) || _vatEditOpen) box.open = true;
    box.addEventListener("toggle", () => { _vatEditOpen = box.open; });
    box.appendChild(el("summary", { class: "vat-edit-title" }, "Change the VAT rate for this document"));
    [...groups.entries()].sort((a, b) => b[0] - a[0]).forEach(([rate, lines]) => {
      const row = el("div", { class: "totals-row" });
      const incl = lines.filter(li => li.includesVat).length;
      row.appendChild(el("div", {}, `${lines.length} item${lines.length === 1 ? "" : "s"}${incl ? ` (${incl} priced incl. VAT)` : ""}`));
      const inp = el("input", { type: "number", inputmode: "decimal", min: "0", max: "100", step: "0.01", value: rate,
        "aria-label": `VAT rate % for ${lines.length} item${lines.length === 1 ? "" : "s"} now at ${rate}%`,
        style: { width: "80px", textAlign: "right" } });
      // On change, not on every keystroke: typing "1" on the way to "13" would
      // otherwise regroup the lines mid-edit.
      inp.addEventListener("change", () => {
        const v = validTaxRate(inp.value);
        if (v === null) { toast("Enter a VAT rate from 0 to 100", "err"); inp.value = rate; return; }
        if (v === rate) return;
        lines.forEach(li => { li.taxRate = v; li.taxEdited = true; });
        recomputeTotals(); rerenderLI(); updateTotals();
        toast(`VAT on this document: ${lines.length} item${lines.length === 1 ? "" : "s"} now at ${v}%`);
      });
      const cell = el("div", { style: { display: "flex", alignItems: "center", gap: "4px" } }, [inp, el("span", {}, "%")]);
      row.appendChild(cell);
      box.appendChild(row);
    });
    if (docBuilder.lineItems.some(li => li.taxEdited)) {
      box.appendChild(el("button", { type: "button", class: "li-note-reset", onclick: () => {
        const biz = activeBiz();
        docBuilder.lineItems.forEach(li => {
          if (!li.taxEdited) return;
          const product = li.productId != null ? db.products.find(p => p.id === li.productId) : null;
          const tax = product ? productTaxFor(biz, product) : categoryTaxFor(biz, li.catPath || []);
          li.taxRate = tax.rate; li.includesVat = tax.includesVat; li.taxEdited = false;
        });
        recomputeTotals(); rerenderLI(); updateTotals();
        toast("VAT reset to each product's category");
      } }, "Reset to the categories' VAT"));
    }
    box.appendChild(el("div", { class: "vat-edit-hint" },
      "For this document only — categories are not changed. Items priced including VAT are re-split at the new rate."));
    return box;
  };

  const drawTotalsV2 = () => {
    const t = docBuilder.totals;
    totCt.appendChild(drawVatEditor());
    const s = docSummaryRows(docBuilder);
    v2Keys = s.rows.map(r => r.key).join("|");
    const money = (v) => `${docBuilder.currency} ${fmt(v)}`;
    s.rows.forEach(r => {
      const row = el("div", { class: "totals-row" + (r.sub ? " sub" : "") });
      row.appendChild(el("div", {}, r.label));
      const ve = el("div", {}, money(r.value));
      totDisplays[r.key] = ve;
      row.appendChild(ve);
      totCt.appendChild(row);
    });
    const rowInp = (l, k) => {
      const r = el("div", { class: "totals-row" });
      r.appendChild(el("div", {}, l));
      r.appendChild(el("input", { type: "number", inputmode: "decimal", min: "0", placeholder: "0", "aria-label": l, value: t[k] ? t[k] : "", style: { width: "100px", textAlign: "right" },
        oninput: (e) => { t[k] = Math.max(0, parseFloat(e.target.value) || 0); recomputeTotals(); refreshTotals(); } }));
      return r;
    };
    appendCharges(rowInp);
    const gr = el("div", { class: "totals-row grand" });
    gr.appendChild(el("div", {}, s.grandLabel));
    totDisplays.grand = el("div", {}, money(t.total));
    gr.appendChild(totDisplays.grand);
    totCt.appendChild(gr);
    totDisplays.note = el("div", { class: "totals-note" }, s.note);
    totCt.appendChild(totDisplays.note);
  };
  const refreshTotals = () => {
    const t = docBuilder.totals;
    if (docBuilder._onTotals) docBuilder._onTotals();
    if (isCalcV2(docBuilder)) {
      const s = docSummaryRows(docBuilder);
      // A tax rate appearing or disappearing changes which rows exist.
      if (s.rows.map(r => r.key).join("|") !== v2Keys) { updateTotals(); return; }
      s.rows.forEach(r => { if (totDisplays[r.key]) totDisplays[r.key].textContent = `${docBuilder.currency} ${fmt(r.value)}`; });
      totDisplays.grand.textContent = `${docBuilder.currency} ${fmt(t.total)}`;
      totDisplays.note.textContent = s.note;
      return;
    }
    if (totDisplays.subtotal) totDisplays.subtotal.textContent = `${docBuilder.currency} ${fmt(t.subtotal)}`;
    if (totDisplays.taxable) totDisplays.taxable.textContent = `${docBuilder.currency} ${fmt(t.taxable)}`;
    if (totDisplays.tax) totDisplays.tax.textContent = `${docBuilder.currency} ${fmt(t.tax)}`;
    if (totDisplays.total) totDisplays.total.textContent = `${docBuilder.currency} ${fmt(t.total)}`;
    if (totDisplays.grand) totDisplays.grand.textContent = `${docBuilder.currency} ${fmt(t.total)}`;
  };
  updateTotals();
  totCard.appendChild(totCt);
  wrap.appendChild(totCard);

  // ---- Delivery step (delivery notes only) ----
  if (isDelivery) {
    if (!docBuilder.delivery) docBuilder.delivery = { mode: "own", driverName: "", driverPhone: "", transportCompany: "", vehicleNo: "" };
    wrap = steps.delivery;
    const dl = docBuilder.delivery;
    const dCard = el("div", { class: "card" });
    dCard.appendChild(el("div", { class: "card-title" }, "Delivery details"));

    const modeRow = el("div", { class: "seg-tabs", style: { marginBottom: "12px" } });
    const drawDeliveryFields = () => {
      fieldsBox.innerHTML = "";
      if (dl.mode === "transport") {
        fieldsBox.appendChild(inputField("Transport company", "transportCompany", dl));
        fieldsBox.appendChild(el("div", { class: "row" }, [
          inputField("Driver name (optional)", "driverName", dl),
          inputField("Driver phone (optional)", "driverPhone", dl),
        ]));
      } else {
        fieldsBox.appendChild(el("div", { class: "row" }, [
          inputField("Driver name", "driverName", dl),
          inputField("Driver phone", "driverPhone", dl),
        ]));
      }
      fieldsBox.appendChild(inputField("Vehicle / plate no. (optional)", "vehicleNo", dl));
    };
    const mkMode = (key, label) => {
      const b = el("button", { class: "seg-tab" + (dl.mode === key ? " active" : ""), type: "button", onclick: () => {
        dl.mode = key;
        modeRow.querySelectorAll(".seg-tab").forEach(x => x.classList.remove("active"));
        b.classList.add("active");
        drawDeliveryFields();
      }}, label);
      return b;
    };
    modeRow.appendChild(mkMode("own", "Own delivery"));
    modeRow.appendChild(mkMode("transport", "Transport company"));
    dCard.appendChild(modeRow);
    const fieldsBox = el("div");
    dCard.appendChild(fieldsBox);
    drawDeliveryFields();
    wrap.appendChild(dCard);
  }

  wrap = steps.details;

  // Export block toggle
  const expWrap = el("div", { class: "card", style: { padding: "12px", background: "var(--surface-2)" } });
  expWrap.appendChild(checkboxField("Show Export Details (Country of Origin, Ports, EXIM)", "showExport", docBuilder, () => {
    expWrap.querySelectorAll(".export-fields").forEach(x => x.style.display = docBuilder.showExport ? "" : "none");
  }));
  const expFields = el("div", { class: "export-fields", style: { display: docBuilder.showExport ? "" : "none" } });
  expFields.appendChild(el("div", { class: "row" }, [
    inputField("Country of Origin", "origin", docBuilder.additional),
    inputField("Port of Embarkation", "embarkation", docBuilder.additional),
    inputField("Port of Discharge", "discharge", docBuilder.additional),
  ]));
  expFields.appendChild(inputField("Reason for Export", "reason", docBuilder.additional));
  expWrap.appendChild(expFields);
  wrap.appendChild(expWrap);

  // Terms of Sale — toggle + editable text (defaults to on).
  if (docBuilder.showTerms === undefined) docBuilder.showTerms = true;
  if (!docBuilder.terms) docBuilder.terms = defaultTermsFor(activeBiz());
  const termsWrap = el("div", { class: "card", style: { padding: "12px", background: "var(--surface-2)" } });
  termsWrap.appendChild(checkboxField("Show Terms of Sale & other comments", "showTerms", docBuilder, () => {
    termsBody.style.display = docBuilder.showTerms ? "" : "none";
  }));
  const termsBody = el("div", { style: { display: docBuilder.showTerms ? "" : "none" } });
  const bizPresets = (activeBiz().termsPresets || []);
  if (bizPresets.length) {
    const pickRow = el("div", { style: { display: "flex", gap: "6px", marginBottom: "8px" } });
    const sel = el("select", { style: { flex: "1" } });
    sel.appendChild(el("option", { value: "" }, "Apply a saved preset…"));
    bizPresets.forEach((p, i) => sel.appendChild(el("option", { value: String(i) }, p.name)));
    pickRow.appendChild(sel);
    pickRow.appendChild(el("button", { class: "btn btn-secondary", type: "button", style: { flex: "none" }, onclick: () => {
      if (sel.value === "") return;
      docBuilder.terms = bizPresets[Number(sel.value)].text;
      const ta = termsBody.querySelector("textarea");
      if (ta) ta.value = docBuilder.terms;
      sel.value = "";
    }}, "Apply"));
    termsBody.appendChild(pickRow);
  }
  termsBody.appendChild(inputField("Terms text", "terms", docBuilder, { textarea: true, rows: 4 }));
  termsWrap.appendChild(termsBody);
  wrap.appendChild(termsWrap);

  // Banking details — on by default whenever the business has an account saved,
  // pre-selected to the Settings default. Both are overridable per document.
  const banks = Array.isArray(activeBiz().banks) ? activeBiz().banks.filter(b => b.bankName || b.accountNumber) : [];
  if (docBuilder.showBanks === undefined) docBuilder.showBanks = hasUsableBank(activeBiz());
  if (docBuilder.bankId !== ALL_BANKS && !banks.some(b => b.id === docBuilder.bankId)) docBuilder.bankId = defaultBankFor(activeBiz());
  const bankWrap = el("div", { class: "card", style: { padding: "12px", background: "var(--surface-2)" } });
  bankWrap.appendChild(checkboxField("Show banking details", "showBanks", docBuilder, () => {
    bankBody.style.display = docBuilder.showBanks ? "" : "none";
  }));
  const bankBody = el("div", { style: { display: docBuilder.showBanks ? "" : "none" } });
  if (!banks.length) {
    bankBody.appendChild(el("div", { style: { fontSize: "12px", color: "var(--muted)" } }, "No bank accounts saved. Add one in Settings → Bank accounts."));
  } else {
    const bf = el("div", { class: "field" });
    bf.appendChild(el("label", { for: "doc-bank" }, "Account to show"));
    const bs = el("select", { id: "doc-bank", onchange: (e) => docBuilder.bankId = e.target.value || "" });
    banks.forEach(b => {
      const o = el("option", { value: b.id }, [b.bankName, b.accountNumber].filter(Boolean).join(" — "));
      if (docBuilder.bankId === b.id) o.selected = true;
      bs.appendChild(o);
    });
    if (banks.length > 1) bs.appendChild(el("option", { value: ALL_BANKS, selected: docBuilder.bankId === ALL_BANKS }, "All accounts"));
    bf.appendChild(bs);
    bankBody.appendChild(bf);
  }
  bankWrap.appendChild(bankBody);
  wrap.appendChild(bankWrap);

  // Status
  const stField = el("div", { class: "field" });
  stField.appendChild(el("label", { for: "doc-status" }, "Status"));
  const stSel = el("select", { id: "doc-status", onchange: (e) => docBuilder.status = e.target.value });
  // Tax invoices can be marked Paid; an unpaid one past its due date is overdue.
  const statuses = docBuilder.type === "INV" ? ["Draft", "Sent", "Paid", "Cancelled"] : ["Draft", "Sent", "Confirmed", "Cancelled"];
  if (docBuilder.status && !statuses.includes(docBuilder.status)) statuses.push(docBuilder.status); // keep an older status visible
  statuses.forEach(s => {
    const o = el("option", { value: s }, s);
    if (docBuilder.status === s) o.selected = true;
    stSel.appendChild(o);
  });
  stField.appendChild(stSel);
  wrap.appendChild(stField);

  // ---- Assemble the stepped shell ----
  const saveDoc = () => {
    if (!docBuilder.customerId) { goStep("party"); toast("Select a customer first", "err"); return; }
    if (docBuilder.lineItems.length === 0) { goStep("items"); toast("Add at least one line item", "err"); return; }
    recomputeTotals();
    // Drop transient builder-only keys before persisting.
    delete docBuilder._onTotals;
    const idx = docBuilder._editing ? db.documents.findIndex(d => d.id === docBuilder.id) : -1;
    let saved;
    // `date` is the document's own date and the user can set it to anything, so
    // it cannot answer "how many were created today". These two can. Documents
    // saved before this was added simply do not have them — /admin counts those
    // separately rather than inventing a date for them.
    const stamp = new Date().toISOString();
    if (idx >= 0) {
      docBuilder.updatedAt = stamp;
      saved = db.documents[idx] = { ...docBuilder };
    } else {
      docBuilder.createdAt = docBuilder.createdAt || stamp;
      docBuilder.updatedAt = stamp;
      // Either a brand-new document, or one that was deleted elsewhere while it
      // was open here — save it rather than throwing the work away.
      docBuilder.id = docBuilder.id || uid("doc");
      saved = { ...docBuilder };
      db.documents.push(saved);
      if (!docBuilder._editing) {
        const biz = activeBiz();
        biz[DOC_TYPES[docBuilder.type].seqKey] = docBuilder._seq + 1;
        recordSeqFY(biz, docBuilder.type);
      }
    }
    // Keep every rupee received accounted for (18b-payments.js).
    const cur = saved.currency || "NPR";
    if (saved.type === "INV" && saved.status === "Cancelled") {
      const cns = liveCreditNotesFor(saved);
      cns.forEach(x => { x.status = "Cancelled"; });
      if (cns.length) setTimeout(() => toast(`Credit note${cns.length === 1 ? "" : "s"} ${cns.map(docLabel).join(", ")} cancelled with the invoice`, "ok", 5000), 300);
      const rel = releaseInvoicePayments(saved, "from cancelled " + docLabel(saved));
      if (rel) setTimeout(() => toast(`${cur} ${fmt(rel.moved)} received on ${docLabel(saved)} is now ${rel.c.companyName}'s advance`, "ok", 6000), 400);
    }
    const settleTarget = saved.type === "INV" ? saved : saved.type === "CN" && saved.fromDoc ? db.documents.find(x => x.id === saved.fromDoc.id) : null;
    const extra = settleInvoiceExcess(settleTarget);
    if (extra > 0) setTimeout(() => toast(`${docLabel(settleTarget)} was paid ${cur} ${fmt(extra)} more than it now comes to — kept as the customer's advance`, "ok", 6000), 400);
    saveDB();
    track(docBuilder._editing ? "document.edited" : "document.created",
      { type: saved.type, lines: (saved.lineItems || []).length });
    closeModal();
    openDocPreview(saved);
    toast(`${docLabel(saved)} saved`);
  };

  const shell = el("div", { class: "builder-shell" });
  const tabsBar = el("div", { class: "step-tabs" });
  const body = el("div", { class: "step-body" });
  STEP_ORDER.forEach(k => body.appendChild(steps[k]));

  const footer = el("div", { class: "step-footer" });
  const totalLine = el("div", { class: "step-total" });
  const footBtns = el("div", { class: "step-foot-btns" });

  let current = "party";
  const stepTabEls = {};

  const refreshFooter = () => {
    const t = docBuilder.totals || {};
    totalLine.innerHTML = "";
    const n = docBuilder.lineItems.length;
    totalLine.appendChild(el("div", { class: "step-total-amt" },
      `${docBuilder.currency} ${fmt(t.total || 0)}`));
    const bits = [`${n} item${n === 1 ? "" : "s"}`];
    if (t.discountGiven > 0) bits.push(`${fmt(t.discountGiven)} off`);
    totalLine.appendChild(el("div", { class: "step-total-sub" }, bits.join(" • ")));
  };

  const goStep = (k) => {
    current = k;
    STEP_ORDER.forEach(s => {
      steps[s].style.display = s === k ? "" : "none";
      if (stepTabEls[s]) stepTabEls[s].classList.toggle("active", s === k);
    });
    // footer buttons adapt to position
    footBtns.innerHTML = "";
    const pos = STEP_ORDER.indexOf(k);
    if (pos > 0) footBtns.appendChild(el("button", { class: "btn btn-secondary", onclick: () => goStep(STEP_ORDER[pos - 1]) }, "Previous"));
    if (pos < STEP_ORDER.length - 1) {
      footBtns.appendChild(el("button", { class: "btn btn-primary", onclick: () => goStep(STEP_ORDER[pos + 1]) }, "Next"));
      footBtns.appendChild(el("button", { class: "btn btn-secondary step-save-alt", onclick: saveDoc, title: "Save now" }, "Save"));
    } else {
      footBtns.appendChild(el("button", { class: "btn btn-primary", onclick: saveDoc }, "Save & Preview"));
    }
    refreshFooter();
    body.scrollTop = 0;
  };

  STEP_ORDER.forEach(k => {
    const tab = el("button", { class: "step-tab", onclick: () => goStep(k) });
    tab.appendChild(el("span", { class: "step-tab-label" }, STEP_LABELS[k]));
    stepTabEls[k] = tab;
    tabsBar.appendChild(tab);
  });

  footer.appendChild(totalLine);
  footer.appendChild(footBtns);
  shell.appendChild(tabsBar);
  shell.appendChild(body);
  shell.appendChild(footer);

  // keep the footer total live as items/charges change
  docBuilder._onTotals = refreshFooter;
  goStep("party");

  // Wide screens: the document itself beside the form, redrawn a moment after
  // each change, so there's no going back and forth to Preview.
  const split = el("div", { class: "builder-split" });
  split.appendChild(shell);
  const live = el("aside", { class: "builder-live", "aria-label": "Preview of this document" });
  live.appendChild(el("div", { class: "builder-live-head" }, "Preview"));
  const liveBox = el("div", { class: "builder-live-box" });
  const liveScaler = el("div", { class: "builder-live-scaler" });
  liveBox.appendChild(liveScaler);
  live.appendChild(liveBox);
  split.appendChild(live);
  const wideMQ = window.matchMedia("(min-width: 1200px)");
  let liveTimer = null;
  const drawLive = () => {
    liveTimer = null;
    if (!document.contains(live)) { window.removeEventListener("resize", queueLive); return; }
    if (!wideMQ.matches || !docBuilder) return;
    let pv;
    try {
      pv = renderPreview(docBuilder, activeBiz(), db.customers.find(c => c.id === docBuilder.customerId));
    } catch (e) {
      liveScaler.replaceChildren(el("div", { class: "builder-live-empty" }, "The preview appears once the document has a customer and items."));
      liveScaler.style.transform = ""; liveScaler.style.height = "";
      return;
    }
    liveScaler.replaceChildren(pv);
    const scale = Math.min(1, (liveBox.clientWidth - 4) / 794);
    liveScaler.style.transform = `scale(${scale})`;
    liveScaler.style.height = (pv.offsetHeight * scale) + "px";
  };
  function queueLive() { if (liveTimer) clearTimeout(liveTimer); liveTimer = setTimeout(drawLive, 250); }
  ["input", "change", "click"].forEach(t => shell.addEventListener(t, queueLive));
  window.addEventListener("resize", queueLive);
  const totalsHook = docBuilder._onTotals;
  docBuilder._onTotals = () => { if (totalsHook) totalsHook(); queueLive(); };

  // What the document looked like when the builder opened, so Back can tell
  // whether anything was really changed — by typing or by tapping.
  const startPrint = docFingerprint(docBuilder);
  openModal(`${docBuilder._editing ? "Edit" : "New"} ${DOC_TYPES[docBuilder.type].label}`, split,
    { page: true, wide: true, cls: "builder-page", isDirty: () => !!docBuilder && docFingerprint(docBuilder) !== startPrint });
  queueLive();
};
