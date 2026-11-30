// ==================== TOPBAR & TABS ====================
// ---- Search everything ----
// Customers, products and documents of the open business, in one box.
const openGlobalSearch = () => {
  if (modalStack.some(m => m.querySelector(".gsearch"))) return;
  const wrap = el("div", { class: "gsearch" });
  const inp = el("input", { type: "search", placeholder: "Customer, product, document number…", "aria-label": "Search everything", autocomplete: "off" });
  const out = el("div", { class: "gsearch-out", "aria-live": "polite" });
  wrap.appendChild(inp);
  wrap.appendChild(out);
  const go = (fn) => () => { closeModal(); setTimeout(fn, 0); };
  const group = (title, items) => {
    if (!items.length) return;
    out.appendChild(el("div", { class: "gsearch-h" }, title));
    items.forEach(([main, sub, fn]) => {
      const b = el("button", { type: "button", class: "gsearch-item", onclick: go(fn) });
      b.appendChild(el("span", { class: "gsearch-main" }, main));
      if (sub) b.appendChild(el("span", { class: "gsearch-sub" }, sub));
      out.appendChild(b);
    });
  };
  const draw = () => {
    out.innerHTML = "";
    const terms = inp.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) { out.appendChild(el("p", { class: "hint" }, "Type a name, phone number, part number or document number.")); return; }
    const hit = (s) => { const h = s.toLowerCase(); return terms.every(t => h.includes(t)); };
    const cur = activeBiz().currency || "NPR";
    const custs = bizCustomers().filter(c => hit([c.companyName, c.contactName, c.phone, c.vatNo, "c" + String(c.id).padStart(4, "0")].join(" "))).slice(0, 6)
      .map(c => [c.companyName, [c.contactName, c.phone].filter(Boolean).join(" · "), () => openCustomerPreview(c)]);
    const prods = bizProducts().filter(p => hit([p.description, p.partNumber, p.hsn, pathKey(productPath(p))].join(" "))).slice(0, 6)
      .map(p => [p.description, [p.partNumber, `${cur} ${fmt(p.rate)}/${p.unit}`, pathKey(productPath(p))].filter(Boolean).join(" · "), () => openProductPreview(p)]);
    const docs = bizDocs().filter(d => hit([d.number, DOC_TYPES[d.type]?.label, custName(d.customerId), d.date, d.status].join(" "))).slice().reverse().slice(0, 8)
      .map(d => [docLabel(d), [DOC_TYPES[d.type]?.label, custName(d.customerId), d.date, `${d.currency} ${fmt(d.totals?.total || 0)}`].join(" · "), () => openDocPreview(d)]);
    group("Customers", custs); group("Products", prods); group("Documents", docs);
    if (!custs.length && !prods.length && !docs.length) out.appendChild(el("p", { class: "hint" }, `Nothing matches "${inp.value.trim()}".`));
  };
  inp.addEventListener("input", draw);
  inp.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); e.stopPropagation(); const first = out.querySelector(".gsearch-item"); if (first) first.click(); }
    if (e.key === "ArrowDown") { e.preventDefault(); const first = out.querySelector(".gsearch-item"); if (first) first.focus(); }
  });
  out.addEventListener("keydown", (e) => {
    const items = [...out.querySelectorAll(".gsearch-item")], i = items.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); (items[i + 1] || items[0]).focus(); }
    if (e.key === "ArrowUp") { e.preventDefault(); i <= 0 ? inp.focus() : items[i - 1].focus(); }
  });
  draw();
  openModal("Search", wrap, { guard: false });
  setTimeout(() => inp.focus(), 30);
};

// Mac keyboards use Cmd for the search shortcut (15-keyboard-shortcuts.js
// accepts both), so the hint says so.
const isMacLike = () => /Mac|iPhone|iPad/i.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "");

const renderTopbar = () => {
  const bar = el("header", { class: "topbar" });
  // Branding, not a heading: the <h1> belongs to the section being shown, and a
  // page should not open with a heading that says the same thing on every view.
  // Home inside the app. The website is linked from the footer ("About").
  const brand = el("a", { class: "brand-title", href: "#/", title: "Dashboard",
    onclick: (e) => { e.preventDefault(); navigateTo("dashboard"); } });
  brand.appendChild(el("img", { class: "brand-mark", src: "../icon.svg", alt: "", width: "26", height: "26" }));
  brand.appendChild(el("span", {}, "PI & PO Maker"));
  bar.appendChild(brand);
  const sw = el("select", { class: "biz-switcher", "aria-label": "Active business", onchange: (e) => {
    if (e.target.value === "__new__") { openBusinessModal(); return; }
    db.activeBusinessId = parseInt(e.target.value);
    saveDB();
    render();
  }});
  db.businesses.forEach(b => {
    const opt = el("option", { value: b.id }, b.name);
    if (b.id === db.activeBusinessId) opt.selected = true;
    sw.appendChild(opt);
  });
  sw.appendChild(el("option", { value: "__new__" }, "+ Add business…"));
  const right = el("div", { class: "topbar-right" });
  // One search for customers, products and documents (also Ctrl+K).
  right.appendChild(el("button", { class: "theme-toggle", type: "button", "aria-label": "Search everything", title: isMacLike() ? "Search (⌘K)" : "Search (Ctrl+K)",
    onclick: () => openGlobalSearch() }, [ic("search"), el("span", { class: "side-only side-search-text" }, "Search"), el("kbd", { class: "side-only" }, isMacLike() ? "⌘K" : "Ctrl K")]));
  const dark = resolvedTheme() === "dark";
  right.appendChild(el("button", { class: "theme-toggle", type: "button",
    "aria-label": dark ? "Switch to light mode" : "Switch to dark mode", title: dark ? "Light mode" : "Dark mode",
    onclick: () => { setTheme(resolvedTheme() === "dark" ? "light" : "dark"); render(); } }, ic(dark ? "sun" : "moon")));
  right.appendChild(sw);
  bar.appendChild(right);
  return bar;
};

const renderTabs = () => {
  const tabs = el("nav", { class: "tabs", "aria-label": "Sections" });
  const items = [
    // 3D icons (09b-icons-3d.js); the label under each says what it is.
    ["dashboard", "Home", "home"],
    ["customers", "Customers", "people"],
    ["products", "Products", "box"],
    ["documents", "Documents", "document"],
    ["reports", "Reports", "reports"],
    ["settings", "Settings", "settings"],
  ];
  items.forEach(([k, label, iconName]) => {
    const t = el("button", {
      class: "tab" + (currentTab === k ? " active" : ""),
      type: "button",
      "aria-current": currentTab === k ? "page" : undefined,
      onclick: () => {
        if (k === "settings") { track("settings.opened"); openSettingsModal(); return; }
        navigateTo(k);
      }
    });
    const iconSpan = el("span", { class: "tab-icon" });
    iconSpan.appendChild(icon3d(iconName, 28));
    t.appendChild(iconSpan);
    t.appendChild(el("span", { class: "tab-label" }, label));
    tabs.appendChild(t);
  });
  return tabs;
};
