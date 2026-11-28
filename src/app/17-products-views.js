// ==================== PRODUCTS: BROWSE, UNITS, LIST ====================
const prodView = { mode: "categories", path: [] };

const renderProducts = () => {
  const wrap = el("div");

  // Sub-tabs: browse the category tree, or search the flat catalogue.
  const seg = el("div", { class: "subtabs" });
  const mkSeg = (key, label) => el("button", {
    class: "subtab" + (prodView.mode === key ? " active" : ""),
    onclick: () => switchProductsView(key)
  }, label);
  seg.appendChild(mkSeg("categories", "Categories"));
  seg.appendChild(mkSeg("all", "All products"));
  seg.appendChild(mkSeg("units", "Units"));
  wrap.appendChild(seg);

  if (prodView.mode === "categories") {
    // Wide screens: the whole category tree stays on the left, so moving
    // between categories doesn't mean going in and out level by level.
    const layout = el("div", { class: "prod-layout" });
    layout.appendChild(renderCategorySide());
    const main = el("div", { class: "prod-main" });
    main.appendChild(renderCategoryBrowser());
    layout.appendChild(main);
    wrap.appendChild(layout);
  }
  else if (prodView.mode === "units") wrap.appendChild(renderUnitsManager());
  else wrap.appendChild(renderAllProducts());

  wrap.appendChild(el("button", { class: "fab", type: "button", "aria-label": "Add a product", title: "Add a product", onclick: () => openProductModal(null) }, "+"));
  return wrap;
};

// ---- Units view: master unit list + drill-down level-wise config ----
const unitsViewState = { path: [] };
const renderUnitsManager = () => {
  const biz = activeBiz();
  const wrap = el("div");
  if (!biz) return wrap;
  if (!Array.isArray(biz.units) || !biz.units.length) {
    biz.units = ["pcs", "kg", "set", "box", "m", "ft", "litre", "bundle"];
  }
  if (!biz.categoryUnits || typeof biz.categoryUnits !== "object") biz.categoryUnits = {};

  wrap.appendChild(el("div", { style: { fontSize: "12.5px", color: "var(--muted)", marginBottom: "10px" } },
    "Add your units once below. Then drill into a category to set a default unit or restrict which units apply there — sub-categories inherit unless you set their own."));

  // ---- Master unit list ----
  const listBox = el("div", { class: "field" });
  const labelRow = el("div", { style: { display: "flex", justifyContent: "space-between", alignItems: "center" } });
  labelRow.appendChild(el("label", { style: { marginBottom: 0 } }, "Your units"));
  let reorderMode = false;
  const reorderToggle = el("button", { class: "btn-icon", type: "button", title: "Reorder units", onclick: () => { reorderMode = !reorderMode; drawList(); } }, "\u2195 Reorder");
  labelRow.appendChild(reorderToggle);
  listBox.appendChild(labelRow);
  const list = el("div", { class: "units-chips" });
  const drawList = () => {
    list.innerHTML = "";
    reorderToggle.classList.toggle("active", reorderMode);
    if (biz.units.length === 0) {
      list.appendChild(el("div", { style: { fontSize: "12px", color: "var(--muted)", padding: "8px 4px" } },
        "No units yet. Add one below."));
    }
    biz.units.forEach((u, i) => {
      const chip = el("span", { class: "unit-chip" });
      if (reorderMode) {
        chip.appendChild(el("button", { class: "unit-chip-arrow", type: "button", title: "Move up", onclick: () => {
          if (i === 0) return;
          [biz.units[i-1], biz.units[i]] = [biz.units[i], biz.units[i-1]];
          saveDB(); drawList();
        }}, "\u2039"));
      }
      // Tap the label to rename inline.
      const label = el("span", { class: "unit-chip-label", title: "Tap to rename", role: "button", tabindex: "0", onkeydown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); e.currentTarget.click(); } }, onclick: () => {
        const inp = el("input", { value: u, class: "unit-chip-edit" });
        const commit = () => {
          const v = inp.value.trim();
          if (v && v !== u && biz.units.includes(v)) { toast("Already in the list", "err"); drawList(); return; }
          biz.units[i] = v || u; saveDB(); drawList();
        };
        inp.addEventListener("blur", commit);
        inp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); inp.blur(); } });
        chip.replaceChild(inp, label);
        inp.focus(); inp.select();
      }}, u);
      chip.appendChild(label);
      if (reorderMode) {
        chip.appendChild(el("button", { class: "unit-chip-arrow", type: "button", title: "Move down", onclick: () => {
          if (i === biz.units.length - 1) return;
          [biz.units[i+1], biz.units[i]] = [biz.units[i], biz.units[i+1]];
          saveDB(); drawList();
        }}, "\u203A"));
      }
      chip.appendChild(el("button", { class: "unit-chip-x", type: "button", title: "Delete unit", "aria-label": `Delete unit ${u}`, onclick: () => {
        const used = bizProducts().some(p => p.unit === u || p.packUnit === u);
        const confirmDelete = () => {
          biz.units.splice(i, 1);
          Object.keys(biz.categoryUnits).forEach(k => {
            const entry = normCatUnitEntry(biz.categoryUnits[k]);
            biz.categoryUnits[k] = { allowed: entry.allowed.filter(x => x !== u), default: entry.default === u ? "" : entry.default };
          });
          saveDB(); drawList();
        };
        if (used) {
          confirmModal(`"${u}" is used by one or more products. Delete anyway?`,
            confirmDelete, { title: "Delete unit?", confirmLabel: "Delete", danger: true });
        } else {
          confirmDelete();
        }
      }}, "\u00D7"));
      list.appendChild(chip);
    });
  };
  drawList();
  listBox.appendChild(list);
  const addBox = el("div", { style: { display: "flex", gap: "6px", marginTop: "10px" } });
  const newInp = el("input", { "aria-label": "New unit name", placeholder: "e.g. carton, bag, pallet", style: { flex: "1" } });
  const addBtn = el("button", { class: "btn btn-secondary", onclick: () => {
    const v = newInp.value.trim();
    if (!v) { toast("Type a unit name first", "err"); return; }
    if (biz.units.includes(v)) { toast("Already in the list", "err"); return; }
    biz.units.push(v);
    newInp.value = "";
    saveDB(); drawList();
  }}, "+ Add");
  newInp.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); addBtn.click(); } });
  addBox.appendChild(newInp);
  addBox.appendChild(addBtn);
  listBox.appendChild(addBox);
  wrap.appendChild(listBox);

  // ---- Drill-down: units per category level ----
  const levelBox = el("div", { style: { marginTop: "18px" } });
  levelBox.appendChild(el("label", {}, "Units by category level"));
  const tree = buildCategoryTree(bizProducts());
  let node = tree;
  const valid = [];
  for (const seg of unitsViewState.path) {
    const nxt = node.children.find(c => c.name === seg);
    if (!nxt) break;
    node = nxt; valid.push(seg);
  }
  unitsViewState.path = valid;

  if (!tree.children.length) {
    levelBox.appendChild(el("div", { style: { fontSize: "12px", color: "var(--muted)", padding: "6px 4px" } },
      "No categories yet — add products with categories to set units per level."));
    wrap.appendChild(levelBox);
    return wrap;
  }

  // breadcrumb
  const crumb = el("div", { class: "crumb-bar", style: { margin: "8px 0 10px" } });
  crumb.appendChild(el("button", { type: "button", class: "crumb", onclick: () => { unitsViewState.path = []; render(); } }, "All categories"));
  node.path.forEach((seg, i) => {
    crumb.appendChild(el("span", { class: "crumb-sep" }, "\u203A"));
    crumb.appendChild(el("button", { type: "button", class: "crumb", onclick: () => { unitsViewState.path = node.path.slice(0, i + 1); render(); } }, seg));
  });
  levelBox.appendChild(crumb);

  // Effective (inherited) state — what applies here right now, before any override at this level
  const parentPath = node.path.slice(0, -1);
  const inheritedAllowed = node.path.length ? unitsForCategoryPath(parentPath) : bizUnits();
  const inheritedDefault = node.path.length ? defaultUnitForCategoryPath(parentPath) : "";
  const key = pathKey(node.path);
  const entry = normCatUnitEntry(biz.categoryUnits[key]);
  const hasOverride = entry.allowed.length > 0;
  const setEntry = (patch) => {
    biz.categoryUnits[key] = { ...entry, ...patch };
    saveDB(); render();
  };

  if (node.path.length) {
    const panel = el("div", { class: "card", style: { marginBottom: "12px" } });
    panel.appendChild(el("div", { class: "card-title" }, `Units for "${node.name}"`));

    // Default unit
    const defWrap = el("div", { class: "field" });
    defWrap.appendChild(el("label", {}, "Default unit here"));
    const pool = hasOverride ? entry.allowed : inheritedAllowed;
    const defSel = el("select", { onchange: (e) => setEntry({ default: e.target.value }) });
    defSel.appendChild(el("option", { value: "" }, inheritedDefault ? `Inherit (${inheritedDefault})` : "None"));
    pool.forEach(u => {
      const opt = el("option", { value: u }, u);
      if (entry.default === u) opt.selected = true;
      defSel.appendChild(opt);
    });
    defWrap.appendChild(defSel);
    panel.appendChild(defWrap);

    // Allowed units — chips. Untouched = inherits parent's full set.
    panel.appendChild(el("div", { style: { fontSize: "12.5px", fontWeight: 600, margin: "10px 0 6px" } }, "Allowed units here"));
    const chips = el("div", { style: { display: "flex", flexWrap: "wrap", gap: "6px" } });
    biz.units.forEach(u => {
      const active = hasOverride ? entry.allowed.includes(u) : inheritedAllowed.includes(u);
      const chip = el("button", { type: "button", class: "chip" + (active ? " active" : ""), onclick: () => {
        const base = hasOverride ? entry.allowed : [...inheritedAllowed]; // first click on an inherited set "forks" it
        const next = base.includes(u) ? base.filter(x => x !== u) : [...base, u];
        setEntry({ allowed: next });
      }}, u);
      chips.appendChild(chip);
    });
    panel.appendChild(chips);

    const status = hasOverride
      ? el("div", { style: { fontSize: "10.5px", color: "var(--primary)", marginTop: "6px", fontWeight: 600 } }, "\u2713 Set at this level")
      : el("div", { style: { fontSize: "10.5px", color: "var(--muted)", marginTop: "6px" } },
          node.path.length > 1 ? `Inherited from "${node.path[node.path.length - 2]}"` : "Inherited from all units");
    panel.appendChild(status);

    if (hasOverride) {
      panel.appendChild(el("button", { class: "btn btn-secondary", style: { marginTop: "8px", fontSize: "11.5px", padding: "6px 10px" }, onclick: () => {
        delete biz.categoryUnits[key];
        saveDB(); render();
      }}, "Clear override — go back to inheriting"));
    }
    levelBox.appendChild(panel);
  }

  // sub-category cards, each showing its effective default unit
  if (node.children.length) {
    const grid = el("div", { class: "cat-grid" });
    node.children.forEach(ch => {
      const chDef = defaultUnitForCategoryPath(ch.path);
      const chOverridden = normCatUnitEntry(biz.categoryUnits[pathKey(ch.path)]).allowed.length > 0;
      const card = el("div", { class: "cat-card", onclick: () => { unitsViewState.path = ch.path; render(); } });
      card.appendChild(el("div", { class: "cat-card-name" }, ch.name));
      card.appendChild(el("div", { class: "cat-card-meta" },
        (chDef ? `Default: ${chDef}` : "No default") + (chOverridden ? " \u2022 own units" : "")));
      grid.appendChild(card);
    });
    levelBox.appendChild(grid);
  } else if (!node.path.length) {
    levelBox.appendChild(el("div", { style: { fontSize: "12px", color: "var(--muted)", padding: "6px 4px" } }, "Pick a category above to set its units."));
  }

  wrap.appendChild(levelBox);
  return wrap;
};

// ---- Category tree (wide screens) ----
// Every top-level category, with the branch you are in opened out.
const renderCategorySide = () => {
  const side = el("nav", { class: "cat-side", "aria-label": "Categories" });
  const all = bizProducts();
  if (!all.length) return side;
  const tree = buildCategoryTree(all);
  const here = pathKey(prodView.path);
  const list = el("ul", { class: "cat-tree" });
  const item = (label, path, count, depth) => {
    const on = pathKey(path) === here;
    const li = el("li");
    li.appendChild(el("button", { type: "button", class: "cat-tree-item" + (on ? " is-on" : ""),
      "aria-current": on ? "page" : undefined, style: { paddingLeft: (10 + depth * 14) + "px" },
      onclick: () => goToCategory(path) }, [el("span", { class: "cat-tree-name" }, label), el("span", { class: "cat-tree-count" }, String(count))]));
    return li;
  };
  list.appendChild(item("All categories", [], all.length, 0));
  const walk = (node, depth) => node.children.forEach(ch => {
    list.appendChild(item(ch.name, ch.path, ch.count, depth));
    const open = ch.path.every((s, i) => prodView.path[i] === s);
    if (open && ch.children.length) walk(ch, depth + 1);
  });
  walk(tree, 1);
  side.appendChild(list);
  return side;
};

// ---- Categories view: drill down the real catalogue tree ----
const renderCategoryBrowser = () => {
  const wrap = el("div");
  const all = bizProducts();
  if (all.length === 0) return emptyState("box", "No products yet",
    "Products are the items you put on a document — description, unit and rate.",
    { label: "+ Add a product", onclick: () => openProductModal(null) });

  const tree = buildCategoryTree(all);
  // walk to the current path
  let node = tree;
  const valid = [];
  for (const seg of prodView.path) {
    const nxt = node.children.find(c => c.name === seg);
    if (!nxt) break;
    node = nxt; valid.push(seg);
  }
  prodView.path = valid;

  // breadcrumb
  const crumb = el("div", { class: "crumb-bar", style: { marginBottom: "10px" } });
  crumb.appendChild(el("button", { type: "button", class: "crumb", onclick: () => openProductsLevel("categories", []) }, "All categories"));
  node.path.forEach((seg, i) => {
    crumb.appendChild(el("span", { class: "crumb-sep" }, "\u203A"));
    crumb.appendChild(el("button", { type: "button", class: "crumb", onclick: () => openProductsLevel("categories", node.path.slice(0, i + 1)) }, seg));
  });
  wrap.appendChild(crumb);

  // Add / rename categories at the level you're viewing.
  const catActions = el("div", { style: { display: "flex", gap: "6px", marginBottom: "10px", flexWrap: "wrap" } });
  catActions.appendChild(el("button", { class: "btn btn-secondary", style: { flex: "none", fontSize: "12px", padding: "7px 12px" },
    onclick: () => openAddCategoryModal(node.path) },
    node.path.length ? `+ Sub-category in ${node.name}` : "+ Add category"));
  if (node.path.length) {
    catActions.appendChild(el("button", { class: "btn btn-secondary", style: { flex: "none", fontSize: "12px", padding: "7px 12px" },
      onclick: () => openRenameCategoryModal(node.path) }, ic("edit", "Rename")));
  }
  catActions.appendChild(el("button", { class: "btn btn-secondary", style: { flex: "none", fontSize: "12px", padding: "7px 12px" },
    onclick: () => openMoveProductsModal(node.path) }, ic("box", "Move products here")));
  catActions.appendChild(el("button", { class: "btn btn-secondary", style: { flex: "none", fontSize: "12px", padding: "7px 12px" },
    onclick: () => openCategoryTaxModal(node.path) }, node.path.length ? ic("receipt", "VAT") : ic("receipt", "Standard VAT")));
  wrap.appendChild(catActions);
  wrap.appendChild(el("div", { class: "vat-here" },
    (node.path.length ? `VAT in ${node.name}: ` + describeTax(categoryTaxFor(activeBiz(), node.path)) : activeBiz().vatRegistered === false ? "No VAT: the business is not VAT-registered" : `Standard VAT: ${validTaxRate(activeBiz().taxRate) ?? 0}%`)));

  // sub-category cards
  if (node.children.length) {
    const grid = el("div", { class: "cat-grid" });
    node.children.forEach(ch => {
      const card = el("div", { class: "cat-card", onclick: () => openProductsLevel("categories", ch.path) });
      card.appendChild(el("div", { class: "cat-card-name" }, ch.name));
      card.appendChild(el("div", { class: "cat-card-meta" },
        `${ch.count} product${ch.count === 1 ? "" : "s"}` + (ch.children.length ? ` \u2022 ${ch.children.length} sub` : "")));
      card.appendChild(el("div", { class: "cat-card-meta cat-card-vat" }, describeTax(categoryTaxFor(activeBiz(), ch.path))));
      grid.appendChild(card);
    });
    wrap.appendChild(grid);
  }

  // products sitting exactly at this level
  const here = all.filter(p => {
    const pp = productPath(p);
    return pp.length === node.path.length && node.path.every((s, i) => pp[i] === s);
  });
  if (here.length) {
    wrap.appendChild(el("div", { class: "cat-section-hdr", style: { marginTop: "14px" } }, [
      el("div", { class: "cat-name" }, node.path.length ? `In ${node.name}` : "Uncategorized"),
      el("div", { class: "cat-count" }, String(here.length))
    ]));
    // Multi-select: tick several of these products and move them somewhere else
    // in one go, instead of editing them one at a time.
    if (bulkActive("prod")) {
      wrap.appendChild(bulkBar("prod", () => here.map(p => p.id), productBulkDelete, productBulkActions()));
    } else {
      wrap.appendChild(el("div", { style: { marginBottom: "10px" } },
        el("button", { class: "btn btn-secondary bulk-mini", onclick: () => bulkToggleMode("prod") },
          ic("checkSquare", "Select products to move"))));
    }
    const box = el("div", { id: "prod-list", class: "list-table prod-table" });
    box.appendChild(productListHead());
    here.forEach(p => box.appendChild(renderProductItem(p)));
    wrap.appendChild(box);
  } else if (!node.children.length) {
    wrap.appendChild(el("div", { class: "picker-empty" }, "Nothing here."));
  }
  return wrap;
};

// ---- All products view: flat, searchable ----
const renderAllProducts = () => {
  const wrap = el("div");
  // State for the category filter (persists across renders inside this session)
  if (!prodView.filterCat) prodView.filterCat = "";
  const searchRow = el("div", { style: { display: "flex", gap: "8px", marginBottom: "10px", flexWrap: "wrap" } });
  const search = el("div", { class: "search", style: { flex: "2", minWidth: "180px" } });
  search.appendChild(el("input", { type: "search", "aria-label": "Search all products", placeholder: "Search all products…", oninput: (e) => filterProductList(e.target.value, prodView.filterCat) }));
  searchRow.appendChild(search);
  // Category filter — flat list of every top-level and sub-level category path
  const all = bizProducts();
  const catPaths = Array.from(new Set(all.map(p => pathKey(productPath(p))).filter(Boolean))).sort();
  const catSel = el("select", { "aria-label": "Filter by category", style: { flex: "1", minWidth: "140px" }, onchange: (e) => {
    prodView.filterCat = e.target.value;
    // Re-filter the list in place
    const q = search.querySelector("input").value;
    filterProductList(q, prodView.filterCat);
  }});
  catSel.appendChild(el("option", { value: "" }, "All categories"));
  catPaths.forEach(p => {
    const opt = el("option", { value: p }, p);
    if (prodView.filterCat === p) opt.selected = true;
    catSel.appendChild(opt);
  });
  searchRow.appendChild(catSel);
  wrap.appendChild(searchRow);

  const list = all.slice().sort((a, b) => (a.description || "").localeCompare(b.description || ""));

  if (bulkActive("prod")) {
    wrap.appendChild(bulkBar("prod",
      () => [...document.querySelectorAll("#prod-list .list-item")]
        .filter(i => i.style.display !== "none")
        .map(i => Number(i.dataset.id)).filter(Boolean),
      productBulkDelete, productBulkActions()));
  } else {
    const bulkRow = el("div", { style: { display: "flex", gap: "6px", marginBottom: "12px", flexWrap: "wrap" } });
    bulkRow.appendChild(el("button", { class: "btn btn-secondary", onclick: openBulkProductModal }, ic("clipboard", "Bulk add products")));
    if (list.length) bulkRow.appendChild(el("button", { class: "btn btn-secondary", onclick: () => bulkToggleMode("prod") }, ic("checkSquare", "Select")));
    wrap.appendChild(bulkRow);
  }

  const listCt = el("div", { id: "prod-list", class: list.length ? "list-table prod-table" : "" });
  if (list.length) listCt.appendChild(productListHead());
  if (list.length === 0) {
    listCt.appendChild(emptyState("box", "No products yet",
      "Products are the items you put on a document — description, unit and rate.",
      { label: "+ Add a product", onclick: () => openProductModal(null) }));
  } else {
    renderProductChunks(list, listCt);
  }
  wrap.appendChild(listCt);
  return wrap;
};

// Append product rows in batches across frames instead of all at once —
// 400+ rows built synchronously (each with its own inputs/listeners) is what
// was freezing the All Products tab. Same idea as runBulk's chunking above.
const productListHead = () => listHead("Product", [["Part no.", "p-part"], ["Rate", "p-rate num"], ["Unit", "p-unit"]], "prod");

const renderProductChunks = async (list, container, chunk = 60) => {
  for (let i = 0; i < list.length; i += chunk) {
    const frag = document.createDocumentFragment();
    list.slice(i, i + chunk).forEach(p => frag.appendChild(renderProductItem(p)));
    container.appendChild(frag);
    if (i + chunk < list.length) await nextFrame();
  }
};

// Read-only product detail preview.
const openProductPreview = (p) => {
  const wrap = el("div");
  const row = (l, v) => { if (!v && v !== 0) return; const r = el("div", { style: { display: "flex", gap: "10px", padding: "5px 0", borderBottom: "1px solid var(--border)" } }); r.appendChild(el("div", { style: { fontWeight: 600, minWidth: "140px", color: "var(--muted)" } }, l)); r.appendChild(el("div", {}, String(v))); wrap.appendChild(r); };
  row("Description", p.description);
  row("Part Number", p.partNumber);
  row("Rate", `${activeBiz().currency || "NPR"} ${fmt(p.rate)} / ${p.unit}`);
  row("Unit", p.unit);
  row("Weight", p.weight ? `${p.weight} kg/${p.unit}` : "");
  row("Packing", Number(p.packQty) > 0 ? `1 ${p.packUnit || "box"} = ${p.packQty} ${p.unit}` : "Sold loose");
  row("HSN Code", p.hsn);
  row("VAT", describeTax(productTaxFor(activeBiz(), p)) + (p.taxOverride ? " (own earlier setting)" : ""));
  row("Category", [p.category, p.subCategory1, p.subCategory2, p.subCategory3].filter(Boolean).join(" › "));
  row("Notes", p.notes);
  const actions = el("div", { class: "action-bar" });
  actions.appendChild(el("button", { class: "btn btn-secondary", onclick: closeModal }, "Close"));
  actions.appendChild(el("button", { class: "btn btn-primary", onclick: () => { closeModal(); openProductModal(p); } }, ic("edit", "Edit")));
  wrap.appendChild(actions);
  openModal(p.description, wrap, { page: true, guard: false });
};

const renderProductItem = (p) => {
  const searchIdx = [p.description, p.partNumber, p.category, p.subCategory1, p.subCategory2,
    p.subCategory3, p.hsn, p.notes, p.unit, p.packUnit, p.rate, p.packQty].filter(Boolean).join(" ").toLowerCase();
  const catPath = pathKey(productPath(p));
  const item = el("div", { class: "list-item" + (bulkSel.ids.has(p.id) && bulkActive("prod") ? " row-selected" : ""), "data-search": searchIdx, "data-category": p.category || "", "data-catpath": catPath, "data-id": p.id });
  const cbP = bulkCheckbox("prod", p.id);
  if (cbP) item.appendChild(cbP);
  const info = el("div", { class: "info", style: { cursor: "pointer" }, onclick: () => openProductPreview(p) });
  info.appendChild(el("div", { class: "name" }, p.description));
  const wt = p.weight ? ` • ${p.weight}kg/${p.unit}` : "";
  const pk = Number(p.packQty) > 0 ? ` • ${p.packQty}/${p.packUnit || "box"}` : "";
  const cats = [p.category, p.subCategory1, p.subCategory2, p.subCategory3].filter(Boolean);
  if (cats.length) info.appendChild(el("div", { style: { display: "flex", gap: "4px", flexWrap: "wrap", margin: "3px 0" } },
    cats.map(c => el("span", { style: { fontSize: "10px", fontWeight: 600, color: "var(--primary)", background: "var(--primary-tint)", padding: "1px 7px", borderRadius: "999px" } }, c))
  ));
  info.appendChild(el("div", { class: "sub" }, `${activeBiz().currency || "NPR"} ${fmt(p.rate)}/${p.unit}${wt}${pk}`));
  item.appendChild(info);
  item.appendChild(liCol(p.partNumber, "p-part"));
  item.appendChild(liCol(`${activeBiz().currency || "NPR"} ${fmt(p.rate)}`, "p-rate num"));
  item.appendChild(liCol(p.unit, "p-unit"));
  const duplicate = () => {
    const copy = { ...p, id: uid("prod"), description: p.description + " (copy)" };
    db.products.push(copy); saveDB(); render();
    toast("Product duplicated");
  };
  const deleteProduct = () => {
    const used = bizDocs().filter(d => (d.lineItems || []).some(li => lineUsesProduct(li, p))).length;
    confirmModal(
      used
        ? `Delete "${p.description}"? It stays on the ${used} document${used === 1 ? "" : "s"} that already use${used === 1 ? "s" : ""} it. You will have a few seconds to undo.`
        : `Delete "${p.description}"? You will have a few seconds to undo.`,
      () => deleteWithUndo(`"${p.description}"`,
        () => { db.products = db.products.filter(x => x.id !== p.id); },
        () => { db.products.push(p); }),
      { title: "Delete product?", confirmLabel: "Delete" });
  };
  item.appendChild(rowActions(p.description,
    { label: "Edit", icon: "edit", onclick: () => openProductModal(p) },
    [
      { label: "Share", icon: "share", onclick: () => shareText(productToLine(p), p.description) },
      { label: "Duplicate", icon: "copy", onclick: duplicate },
      { label: "Delete", icon: "trash", danger: true, onclick: deleteProduct },
    ]));
  return item;
};
