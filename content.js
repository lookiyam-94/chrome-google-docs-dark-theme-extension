// Runs in the extension's own world at document_start.
// Turns the theme on or off: <html data-gdd> drives dark.css and canvas-hook.js.
(() => {
  const root = document.documentElement;
  const isEditor = /^\/(document|spreadsheets)\/(u\/\d+\/)?d\//.test(location.pathname);

  // chrome.storage is async, but the page may start drawing before it answers.
  // A copy of the setting in the site's localStorage gives the right state at once.
  const CACHE = "docs-sheets-dark:enabled";
  const cached = () => { try { return localStorage.getItem(CACHE) !== "0"; } catch { return true; } };
  const remember = (on) => { try { localStorage.setItem(CACHE, on ? "1" : "0"); } catch {} };

  root.toggleAttribute("data-gdd", cached());
  chrome.storage.local.get({ enabled: true }, ({ enabled }) => { remember(enabled); setOn(enabled); });

  // Home pages are plain CSS and switch live. Editors keep their state until the
  // tab reloads, because what is already drawn on the canvas cannot be redrawn.
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== "local" || !changes.enabled) return;
    remember(changes.enabled.newValue);
    if (!isEditor) setOn(changes.enabled.newValue);
  });

  function setOn(on) {
    root.toggleAttribute("data-gdd", !!on);
  }
})();
