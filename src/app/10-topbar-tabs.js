// ==================== TOPBAR & TABS ====================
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
