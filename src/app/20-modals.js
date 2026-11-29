// ==================== MODALS AND PAGES ====================
// Two ways to show something on top of the current screen:
// - a page ({ page: true }): fills the screen, with a Back button. Used for
//   anything you work in — editing a customer or product, building or viewing
//   a document, settings, reports, imports.
// - a popup (the default): a small box over the screen. Kept for quick
//   questions and short choices — confirm, pick a category, rename, move.
// Both share one stack, so a popup can open over a page and closing it shows
// the page exactly as it was; Back (on screen, Escape, or the phone's back
// button) closes one level at a time.
const openModal = (title, contentEl, opts = {}) => {
  const page = !!opts.page;
  const bg = el("div", { class: "modal-bg" + (page ? " as-page" : ""), onclick: (e) => { if (!page && e.target === bg) attemptClose(); } });
  const m = el("div", {
    class: "modal" + (page ? " page-view" : "") + (opts.wide ? " modal-wide" : "") + (opts.settings ? " modal-settings" : "") + (opts.flush ? " modal-flush" : "") + (opts.cls ? " " + opts.cls : ""),
    role: "dialog", "aria-modal": "true", "aria-label": title,
  });
  const h = el("div", { class: "modal-header" });
  if (page) {
    h.appendChild(el("button", { class: "page-back", type: "button", "aria-label": "Back", onclick: () => attemptClose() }, ic("back", "Back")));
    h.appendChild(el("h2", {}, title));
  } else {
    h.appendChild(el("h2", {}, title));
    h.appendChild(el("button", { class: "modal-close", type: "button", "aria-label": "Close", onclick: () => attemptClose() }, "×"));
  }
  const body = el("div", { class: "modal-body" });
  body.appendChild(contentEl);
  m.appendChild(h);
  m.appendChild(body);
  if (opts.footer) m.appendChild(opts.footer);
  bg.appendChild(m);
  // Track edits so closing doesn't silently throw away typed work.
  bg._guard = opts.guard !== false;
  bg._dirty = false;
  // Pages whose changes come from taps, not typing (adding a line item, picking
  // a customer), pass isDirty so Back still asks before throwing them away.
  bg._isDirty = opts.isDirty || null;
  m.addEventListener("input", (e) => {
    const t = (e.target.tagName || "").toLowerCase();
    if (t === "input" || t === "textarea" || t === "select") bg._dirty = true;
  });
  // Reserve exactly one history entry for the whole chain of modals (not one
  // per modal) — nested modals (e.g. "add customer" opened from inside the
  // doc builder) share it. The phone's back button then closes the chain
  // instead of leaving the app.
  //
  // Not while our own history.back() is still in flight (closing one modal
  // and opening the next in the same tick — Save & Preview does exactly
  // that). Pushing now would let that pending back eat the new entry, and the
  // next close would then step the browser out of the app. The popstate
  // handler re-reserves the entry once the back has landed.
  if (modalStack.length === 0 && !modalHistoryPushed && !unwindingModalHistory) {
    // Same depth as the screen underneath; opts.hash gives the page its own
    // address (Settings is #/settings), which Back then returns from.
    history.pushState(navState(navDepth(), { ppmModal: true }), "", opts.hash || undefined);
    modalHistoryPushed = true;
  }
  modalStack.push(bg);
  document.getElementById("app").appendChild(bg);
  document.body.classList.add("modal-open");
  // Move focus into the dialog so Escape and Tab act on it, and so a screen
  // reader announces it. Deliberately the panel and not the first field —
  // auto-focusing an input pops the on-screen keyboard open on every phone.
  m.setAttribute("tabindex", "-1");
  m.focus({ preventScroll: true });
};

// Keep Tab inside the topmost modal — without this, tabbing walks off into the
// page behind it, which is invisible and impossible to get back from.
const trapModalTab = (e) => {
  if (e.key !== "Tab" || !modalStack.length) return;
  const m = modalStack[modalStack.length - 1].querySelector(".modal");
  if (!m) return;
  const items = [...m.querySelectorAll('a[href], button, input, textarea, select, [tabindex]:not([tabindex="-1"])')]
    .filter(x => !x.disabled && x.offsetParent !== null);
  if (!items.length) return;
  const firstEl = items[0], lastEl = items[items.length - 1];
  if (e.shiftKey && (document.activeElement === firstEl || !m.contains(document.activeElement))) {
    e.preventDefault(); lastEl.focus();
  } else if (!e.shiftKey && document.activeElement === lastEl) {
    e.preventDefault(); firstEl.focus();
  }
};
document.addEventListener("keydown", trapModalTab);

// Close the top modal, asking first if the user typed something they'd lose.
const attemptClose = () => {
  const top = modalStack[modalStack.length - 1];
  if (top && top._guard && (top._dirty || (top._isDirty && top._isDirty()))) {
    confirmModal("Discard your changes?", () => { closeModal(); },
      { confirmLabel: "Discard", cancelLabel: "Keep editing" });
    return;
  }
  closeModal();
};
// Set while we rewind our own reserved history entry, so the popstate handler
// knows the back button wasn't actually pressed.
let unwindingModalHistory = false;
// Set when that rewind has landed, for the router (28-routing-seo.js), which
// hears the same popstate right after this file's handler.
let modalJustUnwound = false;

// Closes only the topmost modal — any modal underneath (e.g. a document you were
// mid-way through building) reappears exactly as you left it.
const closeModal = () => {
  const bg = modalStack.pop();
  if (bg && bg.parentNode) bg.parentNode.removeChild(bg);
  if (!modalStack.length) {
    document.body.classList.remove("modal-open");
    // Give back the history entry we reserved when the chain opened. Without
    // this it stays on the stack, and the next back press does nothing at all
    // before a second press finally leaves the app.
    if (modalHistoryPushed) {
      modalHistoryPushed = false;
      unwindingModalHistory = true;
      history.back();
    }
    // Nothing left open — refresh the underlying view so edits made in the
    // modal show immediately (no page reload needed).
    render();
    // render() rebuilds the page, so whatever had focus before the modal is
    // gone. Park focus on the content area instead of letting it fall back to
    // the top of the document, so Tab carries on roughly where it left off.
    const main = document.getElementById("main");
    if (main) { main.setAttribute("tabindex", "-1"); main.focus({ preventScroll: true }); }
  }
};

// Physical/gesture back button: close whatever modal chain is open instead of
// navigating the browser away from the app. If nothing is open, this is just
// the reserved entry being consumed by a real "leave the app" navigation.
window.addEventListener("popstate", () => {
  modalJustUnwound = false;
  if (unwindingModalHistory) {
    unwindingModalHistory = false;
    modalJustUnwound = true;
    // A modal opened while we were rewinding: reserve its entry now.
    if (modalStack.length && !modalHistoryPushed) {
      history.pushState(navState(navDepth(), { ppmModal: true }), "");
      modalHistoryPushed = true;
    }
    return;
  }
  modalHistoryPushed = false;
  if (!modalStack.length || !isOwnNavState(history.state)) return;
  // The phone's back button goes back one level, like the on-screen Back:
  // keep an entry reserved while anything stays open, and ask before
  // throwing away typed work.
  history.pushState(navState(navDepth(), { ppmModal: true }), "");
  modalHistoryPushed = true;
  attemptClose();
});

// Styled confirmation modal — replaces native confirm() so destructive actions
// match the app's look instead of a browser popup. Cancel just closes; Confirm
// closes then runs onConfirm.
const confirmModal = (message, onConfirm, opts = {}) => {
  const wrap = el("div");
  wrap.appendChild(el("div", { style: { fontSize: "14px", lineHeight: "1.5", color: "var(--text)", marginBottom: "18px" } }, message));
  const actions = el("div", { class: "action-bar" });
  actions.appendChild(el("button", { class: "btn btn-secondary", onclick: closeModal }, opts.cancelLabel || "Cancel"));
  const confirmBtn = el("button", { class: opts.danger === false ? "btn btn-primary" : "btn btn-danger", onclick: () => {
    closeModal();
    onConfirm();
  }}, opts.confirmLabel || "Confirm");
  if (opts.typeToConfirm) {
    confirmBtn.disabled = true;
    const tf = el("div", { class: "field" });
    tf.appendChild(el("label", {}, `Type "${opts.typeToConfirm}" to confirm`));
    tf.appendChild(el("input", { oninput: (e) => { confirmBtn.disabled = e.target.value !== opts.typeToConfirm; } }));
    wrap.appendChild(tf);
  }
  actions.appendChild(confirmBtn);
  wrap.appendChild(actions);
  openModal(opts.title || "Are you sure?", wrap, { guard: false });
};

const openBusinessModal = () => {
  const form = renderBusinessForm(null, (biz) => {
    biz.id = uid("biz"); biz.nextPi = biz.nextPi || 1; biz.nextPo = biz.nextPo || 1; biz.nextQt = biz.nextQt || 1; biz.nextInv = biz.nextInv || 1; biz.nextDn = biz.nextDn || 1;
    db.businesses.push(biz); db.activeBusinessId = biz.id; saveDB();
    closeModal();
    toast(`"${biz.name}" added`);
  });
  openModal("New business", form, { page: true });
};

// `onCreated` fires only for a brand-new customer (the caller usually wants to
// select it). `onSaved` fires after any successful save, so a caller showing
// live details — e.g. the builder's rate-card summary — can refresh itself.
const openCustomerModal = (existing, onCreated, onSaved) => {
  const data = existing ? { ...existing } : {
    contactName: "", companyName: "", phone: "", vatNo: "", addr1: "", addr2: "",
    regNo: "", shipAddr1: "", shipAddr2: "", email: "", eximCode: "", country: "NEPAL",
    sameAsBill: true, businessId: db.activeBusinessId, discountRules: []
  };
  if (!Array.isArray(data.discountRules)) data.discountRules = [];
  else data.discountRules = data.discountRules.map(r => ({ ...r }));
  const wrap = el("div");
  wrap.appendChild(el("div", { style: { fontWeight: 600, marginBottom: 8, color: "var(--primary)" } }, "Bill-to (Customer)"));
  wrap.appendChild(el("div", { class: "row" }, [
    inputField("Contact Name *", "contactName", data),
    inputField("Company Name *", "companyName", data),
  ]));
  wrap.appendChild(el("div", { class: "row" }, [
    inputField("Phone (for WhatsApp) *", "phone", data, { hint: "Include country code, e.g., 9779851158034" }),
    inputField("VAT / PAN No.", "vatNo", data, { hint: "Party's VAT or PAN number" }),
  ]));
  wrap.appendChild(checkboxField("VAT exempt (export, diplomatic mission…)", "vatExempt", data));
  wrap.appendChild(el("div", { class: "hint", style: { margin: "-4px 0 10px" } }, "New documents for this customer start with VAT off. You can still turn it on per document."));
  // Money this customer already owed before their invoices were in the app.
  data.opening = data.opening ? { ...data.opening, payments: (data.opening.payments || []).slice() } : { amount: 0, date: today(), payments: [] };
  const opPaid = round2((data.opening.payments || []).reduce((s, p) => s + (Number(p.amount) || 0), 0));
  const openingBox = el("section", { class: "form-section" });
  openingBox.appendChild(el("h3", { class: "form-section-title" }, "Opening balance"));
  openingBox.appendChild(el("div", { class: "row pair" }, [
    inputField(`Owed before using this app (${activeBiz().currency || "NPR"})`, "amount", data.opening, { type: "number" }),
    inputField("As of", "date", data.opening, { type: "date" }),
  ]));
  openingBox.appendChild(el("div", { class: "hint", style: { margin: "-4px 0 4px" } }, opPaid > 0
    ? `${fmt(opPaid)} of it has been paid since. It starts their statement and is paid off first when you receive a payment.`
    : "Leave 0 if they owed nothing. It starts their statement and is paid off first when you receive a payment."));
  wrap.appendChild(el("div", { class: "row" }, [
    inputField("Address Line 1", "addr1", data),
    inputField("Address Line 2", "addr2", data),
  ]));

  const shipWrap = el("div");
  const rerenderShip = () => {
    shipWrap.innerHTML = "";
    shipWrap.appendChild(el("div", { style: { fontWeight: 600, marginBottom: 8, marginTop: 12, color: "var(--primary)" } }, "Ship-to"));
    shipWrap.appendChild(checkboxField("Same as Bill-to", "sameAsBill", data, rerenderShip));
    if (!data.sameAsBill) {
      shipWrap.appendChild(inputField("Registration No.", "regNo", data));
      shipWrap.appendChild(el("div", { class: "row" }, [
        inputField("Ship Address 1", "shipAddr1", data),
        inputField("Ship Address 2", "shipAddr2", data),
      ]));
    }
    shipWrap.appendChild(el("div", { class: "row" }, [
      inputField("Email", "email", data),
      inputField("Country", "country", data),
    ]));
    shipWrap.appendChild(inputField("EXIM Code (export only)", "eximCode", data));
  };
  rerenderShip();
  wrap.appendChild(shipWrap);

  // ---- Discount rate card ----
  wrap.appendChild(openingBox);
  const discBox = el("div", { class: "card", style: { marginTop: "12px" } });
  discBox.appendChild(el("div", { class: "card-title" }, "Discount rate card"));
  discBox.appendChild(el("div", { style: { fontSize: "11px", color: "var(--muted)", marginBottom: "8px" } },
    "Set a % on any category level. Everything inside that level inherits it; a deeper rule overrides."));
  const rulesList = el("div");
  const drawRules = () => {
    rulesList.innerHTML = "";
    if (!data.discountRules.length) {
      rulesList.appendChild(el("div", { style: { fontSize: "12px", color: "var(--muted)", padding: "8px 0" } },
        "No discounts — this customer pays list price."));
    }
    data.discountRules.forEach((r, i) => {
      const row = el("div", { class: "rule-row" });
      row.appendChild(el("div", { style: { fontWeight: 600, fontSize: "12.5px" } }, pathKey(r.path)));
      const subRow = el("div", { class: "rule-subrow" });
      const depthNote = (r.path || []).length > 1 ? "applies to this level and below" : "applies to whole category";
      subRow.appendChild(el("div", { style: { fontSize: "10.5px", color: "var(--muted)", flex: "1", minWidth: "0" } }, depthNote));
      const pctInp = el("input", { type: "number", value: r.pct, min: "0", max: "100", step: "0.5",
        style: { width: "52px", flex: "none", textAlign: "right", border: "none", padding: "0", background: "transparent" },
        oninput: (e) => { r.pct = parseFloat(e.target.value) || 0; } });
      const pctGroup = el("div", { class: "pct-group" }, [pctInp, el("span", {}, "%")]);
      subRow.appendChild(pctGroup);
      subRow.appendChild(el("button", { class: "btn-icon danger", title: "Remove",
        onclick: () => { data.discountRules.splice(i, 1); drawRules(); } }, ic("trash")));
      row.appendChild(subRow);
      rulesList.appendChild(row);
    });
  };
  drawRules();
  discBox.appendChild(rulesList);
  discBox.appendChild(el("button", { class: "btn btn-secondary btn-full", style: { marginTop: "8px" }, onclick: () => {
    if (!bizProducts().length) { toast("Add products with categories first", "err"); return; }
    const existingPaths = data.discountRules.map(r => r.path || []);
    openCategoryPicker((paths) => {
      let added = 0, skipped = 0;
      paths.forEach(path => {
        const key = pathKey(path);
        if (data.discountRules.some(r => pathKey(r.path) === key)) { skipped++; return; }
        data.discountRules.push({ path, pct: 0 });
        added++;
      });
      drawRules();
      if (added && skipped) toast(`Added ${added} — ${skipped} already existed`);
      else if (added) toast(`Added ${added} categor${added === 1 ? "y" : "ies"} — set the %`);
      else if (skipped) toast("All already in the list", "err");
    }, { multi: true, excludePaths: existingPaths });
  }}, "+ Add category discount"));
  wrap.appendChild(discBox);

  wrap.appendChild(el("button", { class: "btn btn-primary btn-full", style: { marginTop: "12px" }, onclick: () => {
    if (!data.companyName.trim() || !data.phone.trim()) { toast("Company name and phone required", "err"); return; }
    let isNew = false;
    if (existing) { Object.assign(existing, data); }
    else { data.id = uid("cust"); db.customers.push(data); isNew = true; }
    saveDB(); closeModal();
    track(isNew ? "customer.created" : "customer.edited");
    if (onSaved) onSaved(existing || data);
    if (isNew && onCreated) onCreated(data);
    else toast(isNew ? "Customer added" : "Customer saved");
  }}, existing ? "Save" : "Add customer"));
  openModal(existing ? "Edit customer" : "New customer", wrap, { page: true });
};

// Recompute totals for an already-saved document (used when bulk-updating a
// product's rate across past documents). Mirrors recomputeTotals(), which
// only works on the in-progress docBuilder.
const recomputeDocTotalsFor = (d) => computeDocTotals(d);

// After a product's rate is edited, offer to push the new rate into every
// past document that still uses this product — instead of leaving old PI/PO
// documents quoting the stale rate.
const offerRateUpdate = (product, oldRate, newRate) => {
  const affected = bizDocs().filter(d => (d.lineItems || []).some(li => lineUsesProduct(li, product)));
  if (!affected.length) return;
  const cur = activeBiz()?.currency || "NPR";
  const wrap = el("div");
  wrap.appendChild(el("div", { style: { marginBottom: "12px", fontSize: "13px" } },
    `Rate for "${product.description}" changed from ${cur} ${fmt(oldRate)} to ${cur} ${fmt(newRate)}. Update it in these existing documents too?`));
  const list = el("div", { style: { maxHeight: "280px", overflowY: "auto", marginBottom: "12px", border: "1px solid var(--border)", borderRadius: "8px" } });
  const rows = [];
  affected.forEach(d => {
    const lineCount = d.lineItems.filter(li => lineUsesProduct(li, product)).length;
    const row = el("label", { style: { display: "flex", alignItems: "center", gap: "10px", padding: "8px 10px", borderBottom: "1px solid var(--border)", cursor: "pointer" } });
    const cb = el("input", { type: "checkbox", checked: d.status !== "Cancelled" });
    rows.push({ cb, doc: d });
    row.appendChild(cb);
    row.appendChild(el("div", { style: { flex: "1" } }, [
      el("div", { style: { fontWeight: 600 } }, `${d.type} #${d.number} — ${d.status || "Draft"}`),
      el("div", { style: { fontSize: "11px", color: "var(--muted)" } }, `${lineCount} line item(s) using this product`),
    ]));
    list.appendChild(row);
  });
  wrap.appendChild(list);
  wrap.appendChild(el("button", { class: "btn btn-primary btn-full", onclick: async (e) => {
    const picked = rows.filter(({ cb }) => cb.checked);
    await runBulk(e.currentTarget, "Updating", picked, ({ doc }) => {
      doc.lineItems.forEach(li => {
        if (!lineUsesProduct(li, product)) return;
        // New list price, re-cut at the discount this line already carries —
        // the customer's rate-card discount must survive a list-price change.
        li.productId = product.id;
        if (isCalcV2(doc)) {
          // New price, same VAT snapshot and same discount — the engine
          // re-derives the unit rate and the discounted rate from it.
          li.enteredPrice = newRate;
          li.manualRate = false;
          return;
        }
        li.listRate = newRate;
        const pct = clampPct(li.discountPct);
        li.rate = pct ? +(newRate * (1 - pct / 100)).toFixed(2) : newRate;
        li.manualRate = false;
      });
      recomputeDocTotalsFor(doc);
    });
    const updated = picked.length;
    if (updated) saveDB();
    closeModal();
    toast(updated ? `Rate updated in ${updated} document${updated === 1 ? "" : "s"}` : "No documents updated");
    render();
  }}, "Update selected documents"));
  wrap.appendChild(el("button", { class: "btn btn-secondary btn-full", style: { marginTop: "8px" }, onclick: closeModal }, "Skip — leave documents as they are"));
  openModal("Update rate in existing documents?", wrap);
};

const openProductModal = (existing) => {
  const data = existing ? { ...existing } : {
    partNumber: "", description: "", unit: "pcs", rate: 0, weight: 0,
    hsn: "", notes: "", businessId: db.activeBusinessId,
    category: "", subCategory1: "", subCategory2: "", subCategory3: "",
    packQty: 0, packUnit: "box", rateBasis: "pcs", kgRate: 0
  };
  if (!data.rateBasis) data.rateBasis = "pcs";
  if (!existing && currentTab === "products" && prodView.mode === "categories" && prodView.path.length) {
    ["category", "subCategory1", "subCategory2", "subCategory3"].forEach((k, i) => { data[k] = prodView.path[i] || ""; });
  }
  const wrap = el("div");

  // Unit — options depend on the category level chosen below (level-wise units).
  const unitFieldWrap = el("div", { class: "field", "data-size": "s" });
  unitFieldWrap.appendChild(el("label", {}, "Unit"));
  const unitSelect = el("select", { onchange: (e) => { data.unit = e.target.value; } });
  const refreshUnitOptions = (forceDefault) => {
    const path = productPath(data);
    const opts = unitsForCategoryPath(path);
    if (forceDefault) {
      const def = defaultUnitForCategoryPath(path);
      if (def && opts.includes(def)) data.unit = def;
    }
    const cur = data.unit;
    unitSelect.innerHTML = "";
    opts.forEach(o => {
      const opt = el("option", { value: o }, o);
      if (cur === o) opt.selected = true;
      unitSelect.appendChild(opt);
    });
    if (!opts.includes(cur)) { data.unit = opts[0] || ""; if (unitSelect.firstChild) unitSelect.firstChild.selected = true; }
  };
  refreshUnitOptions(!data.unit);
  unitFieldWrap.appendChild(unitSelect);

  // The one field every product needs comes first.
  wrap.appendChild(inputField("Description *", "description", data));

  // Category as one path: the next level appears only once the one before it
  // is filled in, and each level suggests what already sits under its parent.
  const CAT_KEYS = ["category", "subCategory1", "subCategory2", "subCategory3"];
  const CAT_LABELS = ["Category", "Sub-category", "Sub-category (level 3)", "Sub-category (level 4)"];
  const catTree = buildCategoryTree(bizProducts());
  const childrenAt = (depth) => {
    let node = catTree;
    for (let i = 0; i < depth; i++) {
      node = node && node.children.find(c => c.name === (data[CAT_KEYS[i]] || "").trim());
      if (!node) return [];
    }
    return node.children.map(c => c.name);
  };
  const catGroup = el("div", { class: "cat-path-fields" });
  const catFields = CAT_KEYS.map((k, i) => {
    const f = comboField(CAT_LABELS[i], k, data, i === 0 ? ["PVC", "CPVC", "HDPE", "Borewell", ...childrenAt(0)] : childrenAt(i),
      { placeholder: i === 0 ? "e.g. PVC" : "Optional", onChange: () => { refreshUnitOptions(true); drawCatLevels(); } });
    catGroup.appendChild(f);
    return f;
  });
  const drawCatLevels = () => {
    catFields.forEach((f, i) => {
      const show = i === 0 || !!(data[CAT_KEYS[i - 1]] || "").trim() || !!(data[CAT_KEYS[i]] || "").trim();
      f.hidden = !show;
      // Fresh suggestions for the levels under whatever the parent now says.
      if (i > 0) {
        const dl = f.querySelector("datalist");
        dl.innerHTML = "";
        childrenAt(i).forEach(n => dl.appendChild(el("option", { value: n })));
      }
    });
  };
  drawCatLevels();
  const catField = catFields[0];
  wrap.appendChild(catGroup);

  wrap.appendChild(el("div", { class: "row pair" }, [
    inputField("Part number", "partNumber", data),
    unitFieldWrap,
  ]));

  // ---- Pricing basis: per piece (e.g. fittings) vs per kg (e.g. HDPE pipe) ----
  const getCatDefault = (cat) => (activeBiz()?.categoryDefaults || {})[cat];
  const pricingBox = el("section", { class: "form-section" });
  pricingBox.appendChild(el("h3", { class: "form-section-title" }, "Pricing"));
  let basisTouched = !!existing; // only auto-apply category default for brand-new products
  const basisRow = el("div", { class: "row" });
  const basisSel = selectField("Rate Basis", "rateBasis", data, ["pcs", "kg"], {
    onChange: () => { basisTouched = true; drawPricingFields(); }
  });
  basisRow.appendChild(basisSel);
  pricingBox.appendChild(basisRow);
  const pricingFields = el("div");
  pricingBox.appendChild(pricingFields);
  const rememberRow = el("div", { class: "toggle-row" });
  const rememberCb = el("input", { type: "checkbox" });
  rememberRow.appendChild(rememberCb);
  rememberRow.appendChild(el("label", { style: { marginBottom: 0 } }, "Set as default pricing basis for this category"));
  pricingBox.appendChild(rememberRow);
  const drawPricingFields = () => {
    pricingFields.innerHTML = "";
    if (data.rateBasis === "kg") {
      const computedLine = el("div", { style: { fontSize: "12px", color: "var(--muted)", marginTop: "-6px", marginBottom: "8px" } });
      const refreshComputed = () => {
        data.rate = +((Number(data.kgRate) || 0) * (Number(data.weight) || 0)).toFixed(2);
        const c = (Number(data.kgRate) || 0) * (Number(data.weight) || 0);
        computedLine.textContent = c > 0 ? `= ${activeBiz()?.currency || ""} ${fmt(c)} per pcs (used on documents)` : "Enter both kg rate and weight per pcs.";
      };
      const kgRow = el("div", { class: "row pair" });
      kgRow.appendChild(inputField("Rate (per kg) *", "kgRate", data, { type: "number", onInput: refreshComputed }));
      kgRow.appendChild(inputField("Weight (kg per pcs) *", "weight", data, { type: "number", hint: "Also used for gross weight on docs", onInput: refreshComputed }));
      pricingFields.appendChild(kgRow);
      refreshComputed();
      pricingFields.appendChild(computedLine);
      pricingFields.appendChild(inputField("HSN Code", "hsn", data));
    } else {
      const row = el("div", { class: "row pair" });
      row.appendChild(inputField("Selling price (per pcs) *", "rate", data, { type: "number" }));
      row.appendChild(inputField("Weight (kg per unit)", "weight", data, { type: "number", hint: "For the gross weight on documents" }));
      pricingFields.appendChild(row);
      pricingFields.appendChild(inputField("HSN code", "hsn", data));
    }
  };
  drawPricingFields();
  // Pricing and Packing sit side by side on a wide screen.
  const formCols = el("div", { class: "form-cols" });
  formCols.appendChild(pricingBox);
  wrap.appendChild(formCols);
  // VAT is no longer set per product: it comes from the category, and this
  // line says what that is as the category fields change.
  if (data.priceIncludesVat === undefined) data.priceIncludesVat = false;
  const inclRow = checkboxField("This price includes VAT", "priceIncludesVat", data, () => drawVatLine());
  // Right under the price it describes, before the pricing-basis tick.
  if (activeBiz().vatRegistered !== false) pricingBox.insertBefore(inclRow, rememberRow);
  const vatLine = el("div", { class: "vat-here", style: { marginTop: "10px" } });
  const drawVatLine = () => {
    const biz = activeBiz();
    const t = productTaxFor(biz, data);
    vatLine.innerHTML = "";
    if (t.source === "novat") { vatLine.textContent = "No VAT: the business is not VAT-registered."; return; }
    const from = t.source === "product" ? "this product's own rate, set before VAT moved to categories"
      : t.source === "business" ? "the standard rate (Settings)" : "the category " + t.key;
    const price = Number(data.rate) || 0;
    const ex = t.rate && price
      ? (t.includesVat ? ` A price of ${fmt(price)} prints as ${fmt(price / (1 + t.rate / 100))} + VAT.` : ` A price of ${fmt(price)} gets ${fmt(price * t.rate / 100)} VAT added.`)
      : "";
    vatLine.appendChild(document.createTextNode(`VAT ${t.rate}%, from ${from}.${ex}`));
    if (t.source === "product") {
      vatLine.appendChild(el("button", { type: "button", class: "li-note-reset", style: { marginLeft: "8px" },
        onclick: () => { delete data.taxOverride; drawVatLine(); toast("Uses its category's VAT once saved"); } }, "Use the category's VAT"));
    }
  };
  drawVatLine();
  wrap.addEventListener("input", drawVatLine);
  pricingBox.appendChild(vatLine);

  // Auto-apply the category's saved default rate basis for brand-new products
  // once a category is chosen (never overrides a value the user already touched).
  const catInput = catField.querySelector("input");
  if (catInput) {
    catInput.addEventListener("change", () => {
      if (basisTouched) return;
      const def = getCatDefault(data.category);
      if (def && def.rateBasis) {
        data.rateBasis = def.rateBasis;
        basisSel.querySelector("select").value = def.rateBasis;
        drawPricingFields();
      }
    });
  }

  // ---- Packing ----
  const packBox = el("section", { class: "form-section" });
  packBox.appendChild(el("h3", { class: "form-section-title" }, "Packing"));
  packBox.appendChild(el("div", { style: { fontSize: "11px", color: "var(--muted)", marginBottom: "8px" } },
    `How many ${data.unit || "pcs"} come in one box/bag/bundle. Leave 0 if sold loose.`));
  const packNote = el("div", { class: "pack-note" });
  const drawPackNote = () => {
    const q = Number(data.packQty) || 0;
    packNote.innerHTML = "";
    if (q > 0) {
      packNote.appendChild(el("span", { class: "pack-chip" },
        `1 ${data.packUnit || "box"} = ${q} ${data.unit || "pcs"}`));
      const perPack = (Number(data.rate) || 0) * q;
      if (perPack > 0) packNote.appendChild(el("span", { style: { fontSize: "11px", color: "var(--muted)", marginLeft: "8px" } },
        `${activeBiz().currency} ${fmt(perPack)} per ${data.packUnit || "box"}`));
    } else {
      packNote.appendChild(el("span", { style: { fontSize: "11px", color: "var(--muted)" } }, "Sold loose — no packing set."));
    }
  };
  packBox.appendChild(el("div", { class: "row pair" }, [
    inputField("Qty per pack", "packQty", data, { type: "number", hint: "e.g. 32", onInput: drawPackNote }),
    selectField("Pack unit", "packUnit", data, ["box", "bag", "bundle", "carton", "roll", "coil", "set", "pallet"], { onChange: drawPackNote }),
  ]));
  drawPackNote();
  packBox.appendChild(packNote);
  formCols.appendChild(packBox);

  wrap.appendChild(inputField("Notes (internal)", "notes", data, { textarea: true, rows: 2 }));
  const saveBar = el("div", { class: "modal-footer-bar" });
  saveBar.appendChild(el("button", { class: "btn btn-primary", onclick: () => {
    if (!data.description.trim()) {
      toast("Add a description first", "err");
      const d = wrap.querySelector("input");
      if (d) d.focus();
      return;
    }
    if (rememberCb.checked && data.category) {
      const biz = activeBiz();
      biz.categoryDefaults = biz.categoryDefaults || {};
      biz.categoryDefaults[data.category] = { rateBasis: data.rateBasis };
    }
    const isNew = !existing;
    const oldRate = existing ? Number(existing.rate) || 0 : null;
    const newRate = Number(data.rate) || 0;
    if (existing) { Object.assign(existing, data); }
    else { data.id = uid("prod"); db.products.push(data); }
    saveDB(); closeModal();
    track(isNew ? "product.created" : "product.edited");
    toast(isNew ? "Product added" : "Product saved");
    if (existing && oldRate !== newRate) offerRateUpdate(existing, oldRate, newRate);
  }}, existing ? "Save product" : "Add product"));
  openModal(existing ? "Edit product" : "New product", wrap, { page: true, footer: saveBar });
};

const openBulkProductModal = () => {
  const wrap = el("div");
  wrap.appendChild(el("div", { style: { fontSize: "13px", color: "var(--muted)", marginBottom: "10px" } },
    "One product per line, comma-separated: Description, Unit, Price, Category, Part No, HSN, Weight, (VAT — ignored, set on the category), Notes. Only Description is required; the rest are optional."));
  const ta = el("textarea", { rows: 10, placeholder: "4 inch PVC pipe, m, 350, PVC, P-01, 3917, 1.2, yes, Class B\n1/2 inch CPVC elbow, pcs, 45, CPVC" });
  wrap.appendChild(ta);
  wrap.appendChild(el("button", { class: "btn btn-primary btn-full", style: { marginTop: "12px" }, onclick: async (e) => {
    const lines = ta.value.split("\n").map(l => l.trim()).filter(Boolean);
    if (!lines.length) { toast("Paste some lines first", "err"); return; }
    let added = 0, skipped = 0;
    await runBulk(e.currentTarget, "Adding", lines, (line) => {
      const parts = line.split(",").map(p => p.trim());
      const [description, unit = "pcs", rate = "0", category = "", partNumber = "", hsn = "", weight = "", taxable = "yes", notes = ""] = parts;
      if (!description) { skipped++; return; }
      db.products.push({
        id: uid("prod"), businessId: db.activeBusinessId,
        partNumber, description, unit: unit || "pcs", rate: parseFloat(rate) || 0, weight: parseFloat(weight) || 0,
        hsn, notes, category, subCategory1: "", subCategory2: "", subCategory3: ""
      });
      added++;
    });
    if (added) saveDB();
    closeModal(); render();
    toast(skipped ? `Added ${added}, skipped ${skipped} (missing description)` : `Added ${added} product${added === 1 ? "" : "s"}`);
  }}, "Add all"));
  openModal("Bulk add products", wrap, { page: true });
};
