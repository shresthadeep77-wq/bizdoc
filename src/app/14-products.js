// ==================== PRODUCTS ====================
// Categories aren't standalone records — they're fields on products. So
// "adding" one means naming it and assigning products into it.
const openAddCategoryModal = (parentPath) => {
  const depth = parentPath.length; // which subCategory slot the new name fills
  if (depth >= 4) { toast("Maximum category depth reached", "err"); return; }
  const keyFor = (d) => d === 0 ? "category" : `subCategory${d}`;
  const wrap = el("div");
  const state = { name: "", picked: new Set() };

  if (parentPath.length) {
    wrap.appendChild(el("div", { style: { fontSize: "12px", color: "var(--muted)", marginBottom: "8px" } },
      `Inside: ${pathKey(parentPath)}`));
  }
  wrap.appendChild(inputField("Category name *", "name", state, { placeholder: "e.g. Fittings" }));

  // VAT for the new category, starting from what it would inherit.
  const inheritedTax = categoryTaxFor(activeBiz(), parentPath);
  const taxState = { rate: inheritedTax.rate, includesVat: inheritedTax.includesVat };
  wrap.appendChild(el("div", { style: { fontWeight: 600, fontSize: "12.5px", margin: "12px 0 4px" } }, "VAT"));
  const taxFields = categoryTaxFields(taxState);
  wrap.appendChild(taxFields.el);

  // Candidates: products already at the parent level (so nesting makes sense).
  const candidates = bizProducts().filter(p => {
    const pp = productPath(p);
    return parentPath.every((s, i) => pp[i] === s) && pp.length === parentPath.length;
  });
  wrap.appendChild(el("div", { style: { fontWeight: 600, fontSize: "12.5px", margin: "12px 0 4px" } },
    `Move products into it (optional)`));
  if (candidates.length === 0) {
    wrap.appendChild(el("div", { style: { fontSize: "11.5px", color: "var(--muted)", paddingBottom: "6px" } },
      parentPath.length ? "No products sit directly at this level yet. You can create the category now and assign products when you edit them."
                        : "No uncategorized products. Create the category now and assign products when you edit them."));
  } else {
    const box = el("div", { class: "picker-list", style: { maxHeight: "220px" } });
    candidates.forEach(p => {
      const rowEl = el("label", { class: "picker-row", style: { cursor: "pointer", alignItems: "center", padding: "8px 10px" } });
      const cb = el("input", { type: "checkbox", style: { flex: "none", width: "auto", marginRight: "8px" } });
      cb.addEventListener("change", (e) => { e.target.checked ? state.picked.add(p.id) : state.picked.delete(p.id); });
      rowEl.appendChild(cb);
      rowEl.appendChild(el("div", { style: { flex: "1", fontSize: "12.5px" } }, p.description));
      box.appendChild(rowEl);
    });
    wrap.appendChild(box);
  }

  const bar = el("div", { class: "action-bar" });
  bar.appendChild(el("button", { class: "btn btn-secondary", onclick: closeModal }, "Cancel"));
  bar.appendChild(el("button", { class: "btn btn-primary", onclick: async (e) => {
    const name = (state.name || "").trim();
    if (!name) { toast("Category name required", "err"); return; }
    const siblings = buildCategoryTree(bizProducts());
    let n = siblings;
    for (const seg of parentPath) { n = n.children.find(c => c.name === seg) || { children: [] }; }
    if ((n.children || []).some(c => c.name.toLowerCase() === name.toLowerCase())) {
      toast("That category already exists here", "err"); return;
    }
    const tax = taxFields.validate();
    if (!tax) return;
    if (state.picked.size === 0) {
      // Nothing to assign — the category can't exist on its own, so say so.
      toast("Select at least one product, or add the category from a product's form", "err");
      return;
    }
    const targets = db.products.filter(p => state.picked.has(p.id));
    await runBulk(e.currentTarget, "Creating", targets, (p) => {
      parentPath.forEach((seg, i) => { p[keyFor(i)] = seg; });
      p[keyFor(depth)] = name;
    });
    const moved = targets.length;
    // Only stored when it differs from what the level would inherit, so a
    // later change higher up still flows down to it.
    if (tax.rate !== inheritedTax.rate) {
      const biz = activeBiz();
      if (!biz.categoryTax || typeof biz.categoryTax !== "object") biz.categoryTax = {};
      biz.categoryTax[pathKey([...parentPath, name])] = tax;
    }
    saveDB(); closeModal();
    prodView.path = [...parentPath, name];
    render();
    toast(`${name} created with ${moved} product${moved === 1 ? "" : "s"}`);
  }}, "Create category"));
  wrap.appendChild(bar);
  openModal(parentPath.length ? "New sub-category" : "New category", wrap);
};

// Rename a category everywhere it appears (fixes typos / merges duplicates).
const openRenameCategoryModal = (path) => {
  const depth = path.length - 1;
  const keyFor = (d) => d === 0 ? "category" : `subCategory${d}`;
  const state = { name: path[depth] };
  const affected = bizProducts().filter(p => {
    const pp = productPath(p);
    return path.every((s, i) => pp[i] === s);
  });
  const wrap = el("div");
  wrap.appendChild(el("div", { style: { fontSize: "12px", color: "var(--muted)", marginBottom: "8px" } },
    `Renaming ${pathKey(path)} — affects ${affected.length} product${affected.length === 1 ? "" : "s"}.`));
  wrap.appendChild(inputField("New name *", "name", state));
  wrap.appendChild(el("div", { style: { fontSize: "11px", color: "var(--muted)", marginTop: "6px" } },
    "Tip: renaming to an existing category name merges them."));
  const bar = el("div", { class: "action-bar" });
  bar.appendChild(el("button", { class: "btn btn-secondary", onclick: closeModal }, "Cancel"));
  bar.appendChild(el("button", { class: "btn btn-primary", onclick: () => {
    const name = (state.name || "").trim();
    if (!name) { toast("Name required", "err"); return; }
    let n = 0;
    db.products.forEach(p => {
      const pp = productPath(p);
      if (!path.every((s, i) => pp[i] === s)) return;
      p[keyFor(depth)] = name; n++;
    });
    rekeyCategorySettings(activeBiz(), path, [...path.slice(0, depth), name]);
    saveDB(); closeModal();
    prodView.path = [...path.slice(0, depth), name];
    render();
    toast(`Renamed — ${n} product${n === 1 ? "" : "s"} updated`);
  }}, "Rename"));
  wrap.appendChild(bar);
  openModal("Rename category", wrap);
};

// Write a category path onto a product, clearing any deeper levels it had.
const assignProductPath = (p, path) => {
  ["category", "subCategory1", "subCategory2", "subCategory3"].forEach(k => p[k] = "");
  path.forEach((seg, i) => { p[i === 0 ? "category" : `subCategory${i}`] = seg; });
};

// Delete handler for the products bulk bar — routed through deleteWithUndo so
// a mis-tap on a multi-selection is recoverable.
const productBulkDelete = (ids) => {
  const snapshot = db.products.filter(p => ids.includes(p.id));
  deleteWithUndo(`${ids.length} product${ids.length === 1 ? "" : "s"}`,
    () => { db.products = db.products.filter(p => !ids.includes(p.id)); bulkSel.ids.clear(); },
    () => { db.products.push(...snapshot); });
};

// Extra buttons for the products bulk bar. Shared by the Categories browser and
// the All-products list so multi-select behaves identically in both.
const productBulkActions = () => [
  el("button", { class: "btn btn-secondary bulk-mini", onclick: (e) => {
    const btn = e.currentTarget;
    const ids = [...bulkSel.ids];
    if (!ids.length) { toast("Nothing selected", "err"); return; }
    openCategoryPicker(async (path) => {
      const targets = db.products.filter(p => ids.includes(p.id));
      await runBulk(btn, "Moving", targets, (p) => assignProductPath(p, path));
      saveDB(); bulkSel.ids.clear(); render();
      toast(`Moved ${targets.length} to ${pathKey(path)}`);
    });
  }}, ic("box", "Move to…")),
  el("button", { class: "btn btn-secondary bulk-mini", onclick: () => {
    const ids = [...bulkSel.ids];
    if (!ids.length) { toast("Nothing selected", "err"); return; }
    shareText(db.products.filter(p => ids.includes(p.id)).map(productToLine).join("\n"), "Products");
  }}, ic("share", "Share")),
];

// Move existing products into the category you're viewing.
const openMoveProductsModal = (targetPath) => {
  const state = { picked: new Set(), q: "" };
  const wrap = el("div");
  wrap.appendChild(el("div", { style: { fontSize: "12px", color: "var(--muted)", marginBottom: "8px" } },
    `Products you tick will be moved into: ${pathKey(targetPath) || "Uncategorized"}`));
  const search = el("input", { type: "search", "aria-label": "Filter products", placeholder: "Filter products…", style: { marginBottom: "8px" } });
  wrap.appendChild(search);
  const selectAllRow = el("div", { style: { marginBottom: "8px" } });
  wrap.appendChild(selectAllRow);
  const box = el("div", { class: "picker-list", style: { maxHeight: "300px" } });
  const countLbl = el("div", { style: { fontSize: "11.5px", color: "var(--muted)", margin: "6px 0" } });
  let visibleIds = [];

  const draw = () => {
    box.innerHTML = "";
    const term = state.q.trim().toLowerCase();
    // Everything not already sitting exactly at the target path.
    const candidates = bizProducts().filter(p => {
      const pp = productPath(p);
      const already = pp.length === targetPath.length && targetPath.every((s, i) => pp[i] === s);
      if (already) return false;
      return !term || (p.description + " " + (p.partNumber || "") + " " + pathKey(pp)).toLowerCase().includes(term);
    });
    visibleIds = candidates.map(p => p.id);
    if (!candidates.length) {
      box.appendChild(el("div", { class: "picker-empty" }, term ? "No products match." : "Every product is already here."));
    }
    candidates.forEach(p => {
      const rowEl = el("label", { class: "picker-row", style: { cursor: "pointer", alignItems: "center", padding: "8px 10px" } });
      const cb = el("input", { type: "checkbox", style: { flex: "none", width: "auto", marginRight: "8px" } });
      cb.checked = state.picked.has(p.id);
      cb.addEventListener("change", (e) => {
        e.target.checked ? state.picked.add(p.id) : state.picked.delete(p.id);
        countLbl.textContent = `${state.picked.size} selected`;
      });
      rowEl.appendChild(cb);
      const txt = el("div", { style: { flex: "1", minWidth: "0" } });
      txt.appendChild(el("div", { style: { fontSize: "12.5px", fontWeight: 600 } }, p.description));
      txt.appendChild(el("div", { style: { fontSize: "10.5px", color: "var(--muted)" } }, pathKey(productPath(p)) || "Uncategorized"));
      rowEl.appendChild(txt);
      box.appendChild(rowEl);
    });
    selectAllRow.innerHTML = "";
    if (visibleIds.length) {
      const allOn = visibleIds.every(id => state.picked.has(id));
      selectAllRow.appendChild(el("button", { class: "btn btn-secondary bulk-mini", onclick: () => {
        visibleIds.forEach(id => allOn ? state.picked.delete(id) : state.picked.add(id));
        countLbl.textContent = `${state.picked.size} selected`;
        draw();
      }}, allOn ? "Deselect all" : `Select all (${visibleIds.length})`));
    }
  };
  search.addEventListener("input", (e) => { state.q = e.target.value; draw(); });
  draw();
  wrap.appendChild(box);
  countLbl.textContent = "0 selected";
  wrap.appendChild(countLbl);

  const bar = el("div", { class: "action-bar" });
  bar.appendChild(el("button", { class: "btn btn-secondary", onclick: closeModal }, "Cancel"));
  bar.appendChild(el("button", { class: "btn btn-primary", onclick: async (e) => {
    if (!state.picked.size) { toast("Nothing selected", "err"); return; }
    const targets = db.products.filter(p => state.picked.has(p.id));
    await runBulk(e.currentTarget, "Moving", targets, (p) => assignProductPath(p, targetPath));
    saveDB(); closeModal(); render();
    toast(`Moved ${targets.length} product${targets.length === 1 ? "" : "s"}`);
  }}, "Move here"));
  wrap.appendChild(bar);
  openModal("Move products", wrap);
};

// ---- Category VAT settings ----
// Every product takes its VAT from its category: a tax rate, and whether the
// prices entered under it already include VAT. A level inherits from the one
// above it unless it sets its own; the top level ("All categories") sets the
// default for everything, starting from the business tax rate in Settings.
// Changing these affects new lines only — a saved document keeps the VAT
// snapshot it was created with.

// The two fields, reused by the category VAT editor and "New category".
// `state` holds { rate, includesVat }; returns the element and a validator.
const categoryTaxFields = (state) => {
  const box = el("div");
  const rateField = el("div", { class: "field" });
  const rateId = nextFieldId("taxrate");
  rateField.appendChild(el("label", { for: rateId }, "Taxable rate %"));
  const rateInp = el("input", { id: rateId, type: "number", inputmode: "decimal", min: "0", max: "100", step: "0.01",
    value: state.rate, oninput: (e) => { state.rate = e.target.value; err.textContent = ""; } });
  rateField.appendChild(rateInp);
  const err = el("div", { class: "field-error", role: "alert" });
  rateField.appendChild(err);
  box.appendChild(rateField);
  box.appendChild(el("div", { class: "hint", style: { margin: "4px 0 6px" } },
    "0 for VAT-exempt goods. Whether a price already includes VAT is set on each product."));
  const validate = () => {
    const n = validTaxRate(state.rate);
    if (n === null) { err.textContent = "Enter a rate from 0 to 100."; rateInp.focus(); return null; }
    return { rate: n };
  };
  return { el: box, validate };
};

// Move per-category settings when a category is renamed, so its VAT and units
// travel with it instead of silently falling back to the parent's.
const rekeyCategorySettings = (biz, oldPath, newPath) => {
  const oldKey = pathKey(oldPath), newKey = pathKey(newPath);
  if (oldKey === newKey) return;
  ["categoryTax", "categoryUnits"].forEach(field => {
    const map = biz[field];
    if (!map || typeof map !== "object") return;
    Object.keys(map).forEach(k => {
      if (k !== oldKey && !k.startsWith(oldKey + " › ")) return;
      const moved = newKey + k.slice(oldKey.length);
      // Renaming onto an existing category merges; that category's own
      // settings win over the ones being merged in.
      if (!(moved in map)) map[moved] = map[k];
      delete map[k];
    });
  });
};

const openCategoryTaxModal = (path) => {
  const biz = activeBiz();
  if (!path.length) { openStandardVatModal(); return; }
  if (biz.vatRegistered === false) {
    const w = el("div");
    w.appendChild(el("p", {}, "This business is not VAT-registered, so no document carries VAT and category rates don't apply. Change that in Settings → Business identity."));
    openModal("VAT", w, { guard: false });
    return;
  }
  if (!biz.categoryTax || typeof biz.categoryTax !== "object") biz.categoryTax = {};
  const key = pathKey(path);
  const own = biz.categoryTax[key];
  const parent = path.length ? categoryTaxFor(biz, path.slice(0, -1)) : businessTaxDefault(biz);
  const current = categoryTaxFor(biz, path);
  const state = { rate: current.rate, includesVat: current.includesVat };
  const wrap = el("div");
  const where = path.length ? pathKey(path) : "All categories";
  wrap.appendChild(el("div", { style: { fontSize: "12.5px", color: "var(--muted)", marginBottom: "10px", lineHeight: "1.45" } },
    path.length
      ? `Applies to every product in ${where} and its sub-categories, unless a sub-category sets its own.`
      : "The default for every category that doesn't set its own, and for products with no category."));
  wrap.appendChild(el("div", { class: "vat-inherit-line" }, own
    ? "✓ Set at this level"
    : `Currently ${parent.rate}% — ${parent.source === "business" ? "the standard rate" : "inherited from " + parent.key}`));
  const fields = categoryTaxFields(state);
  wrap.appendChild(fields.el);

  // Products whose own old settings disagreed with the rest of their category
  // when VAT moved to categories. They keep their earlier treatment until
  // resolved here.
  const inScope = bizProducts().filter(p => p.taxOverride && productPath(p).length >= path.length
    && path.every((s, i) => productPath(p)[i] === s));
  if (inScope.length) {
    const warn = el("div", { class: "vat-conflict" });
    warn.appendChild(el("div", { style: { fontWeight: 700, marginBottom: "4px" } },
      `${inScope.length} product${inScope.length === 1 ? "" : "s"} here still use their own earlier VAT setting`));
    warn.appendChild(el("div", { style: { marginBottom: "6px" } },
      "When VAT moved to categories, products in the same category had different settings, so none were overwritten. " +
      "Check them, then make them follow their category:"));
    const ul = el("ul", { style: { margin: "0 0 8px 18px" } });
    inScope.slice(0, 8).forEach(p => ul.appendChild(el("li", {},
      `${p.description} — ${p.taxOverride.rate}%${p.taxOverride.includesVat ? ", price includes VAT" : ""} (${pathKey(productPath(p)) || "no category"})`)));
    if (inScope.length > 8) ul.appendChild(el("li", {}, `…and ${inScope.length - 8} more`));
    warn.appendChild(ul);
    warn.appendChild(el("button", { class: "btn btn-secondary", type: "button", onclick: (e) => {
      inScope.forEach(p => { delete p.taxOverride; });
      saveDB();
      e.currentTarget.textContent = "✓ They now follow their category";
      e.currentTarget.disabled = true;
      toast(`${inScope.length} product${inScope.length === 1 ? "" : "s"} now use their category's VAT`);
    } }, "Make them follow their category"));
    wrap.appendChild(warn);
  }

  const bar = el("div", { class: "action-bar" });
  bar.appendChild(el("button", { class: "btn btn-secondary", onclick: closeModal }, "Cancel"));
  if (own) {
    bar.appendChild(el("button", { class: "btn btn-secondary", onclick: () => {
      delete biz.categoryTax[key];
      saveDB(); closeModal(); render();
      toast(`${where} now inherits ${parent.rate}%`);
    } }, "Inherit instead"));
  }
  bar.appendChild(el("button", { class: "btn btn-primary", onclick: () => {
    const v = fields.validate();
    if (!v) return;
    biz.categoryTax[key] = v;
    saveDB(); closeModal(); render();
    toast(`VAT for ${where}: ${v.rate}%. Existing documents are unchanged.`, "ok", 4500);
  } }, "Save"));
  wrap.appendChild(bar);
  openModal(path.length ? `VAT — ${path[path.length - 1]}` : "Default VAT", wrap);
};

// The business's one standard VAT rate — the same value as Settings →
// Numbering & tax. Categories only set exceptions to it.
const openStandardVatModal = () => {
  const biz = activeBiz();
  const w = el("div");
  if (biz.vatRegistered === false) {
    w.appendChild(el("p", {}, "This business is not VAT-registered, so no document carries VAT. Change that in Settings → Business identity."));
    openModal("Standard VAT", w, { guard: false });
    return;
  }
  const state = { rate: validTaxRate(biz.taxRate) ?? 13 };
  w.appendChild(el("div", { class: "hint", style: { marginBottom: "10px" } },
    "Every product uses this rate unless its category sets a different one. It's the same setting as Settings → Numbering & tax."));
  const fields = categoryTaxFields(state);
  w.appendChild(fields.el);
  const exceptions = Object.keys(biz.categoryTax || {}).filter(k => k);
  if (exceptions.length) w.appendChild(el("div", { class: "hint" }, `Categories with their own rate: ${exceptions.map(k => `${k} (${biz.categoryTax[k].rate}%)`).join(", ")}.`));
  const bar = el("div", { class: "action-bar" });
  bar.appendChild(el("button", { class: "btn btn-secondary", onclick: closeModal }, "Cancel"));
  bar.appendChild(el("button", { class: "btn btn-primary", onclick: () => {
    const v = fields.validate();
    if (!v) return;
    biz.taxRate = v.rate;
    saveDB(); closeModal(); render();
    toast(`Standard VAT: ${v.rate}%. Existing documents are unchanged.`, "ok", 4000);
  } }, "Save"));
  w.appendChild(bar);
  openModal("Standard VAT rate", w);
};

// One-line summary for a category card / product form.
const describeTax = (t) => t.source === "novat" ? "No VAT (not VAT-registered)"
  : `${t.rate}% VAT${t.source === "business" ? " (standard)" : ""}`;
