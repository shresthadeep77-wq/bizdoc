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
  // Persist anything normalizeDB() had to repair on load, then draw.
  saveDB();
  // Open on whatever section the address asks for, so a bookmarked or shared
  // #/products link lands on products instead of always on the dashboard.
  enterSection();
  render();
})();
