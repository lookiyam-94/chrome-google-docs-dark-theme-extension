// Runs in the extension's own world at document_start.
// 1. Turns the theme on or off: <html data-gdd> drives dark.css and canvas-hook.js.
// 2. Elements that hold the recoloured canvas cannot be inverted (that would undo
//    the canvas colours), so their own backgrounds are recoloured here instead.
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
    if (on) recolourAll();
  }

  // ---- colours ----------------------------------------------------------------
  function parse(str) {
    const m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/i.exec(str || "");
    return m ? { r: +m[1], g: +m[2], b: +m[3], a: m[4] === undefined ? 1 : +m[4] } : null;
  }

  // What CSS `filter: invert(1) hue-rotate(180deg)` does to one colour, so these
  // elements match the inverted UI around them.
  function invertLike(str) {
    const c = parse(str);
    if (!c) return null;
    const [x, y, z] = [1 - c.r / 255, 1 - c.g / 255, 1 - c.b / 255];
    const k = (v) => Math.round(255 * Math.min(1, Math.max(0, v)));
    return `rgba(${k(-0.574 * x + 1.43 * y + 0.144 * z)}, ${k(0.426 * x + 0.43 * y + 0.144 * z)}, ${k(0.426 * x + 1.43 * y - 0.856 * z)}, ${c.a})`;
  }

  // ---- ancestors of the canvas ----------------------------------------------
  const done = new WeakSet();

  function recolour(el) {
    if (done.has(el)) return;
    done.add(el);
    const cs = getComputedStyle(el);
    const bg = parse(cs.backgroundColor);
    if (bg && bg.a > 0) el.style.setProperty("background-color", invertLike(cs.backgroundColor), "important");
    for (const side of ["top", "right", "bottom", "left"]) {
      if (parseFloat(cs[`border-${side}-width`]) > 0) {
        const c = invertLike(cs[`border-${side}-color`]);
        if (c) el.style.setProperty(`border-${side}-color`, c, "important");
      }
    }
  }

  function recolourAncestors(canvas) {
    for (let el = canvas.parentElement; el && el !== document.body && el !== root; el = el.parentElement) recolour(el);
  }

  function recolourAll() {
    document.querySelectorAll("canvas[data-gdd-c]").forEach(recolourAncestors);
  }

  // canvas-hook.js marks a canvas with data-gdd-c the first time it draws on it.
  // Watching only that attribute keeps this cheap on pages that change constantly.
  new MutationObserver((records) => {
    if (!root.hasAttribute("data-gdd")) return;
    for (const r of records) recolourAncestors(r.target);
  }).observe(root, { subtree: true, attributes: true, attributeFilter: ["data-gdd-c"] });
})();
