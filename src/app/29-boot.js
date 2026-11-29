// ==================== BOOT ====================
// Persist anything normalizeDB() had to repair on load, then draw.
// Storage opens asynchronously (IndexedDB), so the first screen waits for it —
// drawing before it was ready would show an empty app for a moment and, worse,
// could save that emptiness.
(async () => {
  currentTab = tabFromHash();
  try {
    await initStorage();
  } catch (e) {
    renderRecovery(e);
    return;
  }
  // Move each business onto the current VAT model (once).
  db.businesses.forEach(migrateVatModel);
  // Recurring documents due today or earlier (18d-extras.js).
  const repeated = runRecurring();
  // Persist anything normalizeDB() had to repair on load, then draw.
  saveDB();
  // Open on whatever section the address asks for, so a bookmarked or shared
  // #/products link lands on products instead of always on the dashboard.
  // App lock: the PIN comes before anything of the business is drawn.
  await ensureUnlocked();
  const openSettings = initRoute();
  enterSection();
  render();
  if (openSettings) openSettingsModal();
  if (repeated.length) toast(repeated.length === 1
    ? `Recurring ${docLabel(repeated[0])} made as a draft. Check it and send it.`
    : `${repeated.length} recurring documents made as drafts: ${repeated.slice(0, 3).map(docLabel).join(", ")}${repeated.length > 3 ? "…" : ""}. Check and send them.`, "ok", 8000);
})();
