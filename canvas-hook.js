// Runs in the page itself (MAIN world) before Google's scripts, because Docs and
// Sheets draw the document and the grid on <canvas>, which CSS cannot recolour.
// Every colour the page sets on a 2D context passes through GDD_COLOR.darkenCss.
// Text drawn in a monospace font (code blocks, code in cells) gets the code palette.
// It only acts while <html data-gdd> is present; content.js sets that attribute.
(() => {
  const C = globalThis.GDD_COLOR;
  if (!C || globalThis.__gddHooked) return;
  globalThis.__gddHooked = true;

  const root = document.documentElement;
  const isOn = () => root.hasAttribute("data-gdd");

  const MONO = /mono|courier|consolas|menlo|monaco|source code|fira code|inconsolata|cousine|lucida console|anonymous pro/i;
  const monoCache = new Map();
  const isMono = (font) => {
    let v = monoCache.get(font);
    if (v === undefined) { v = MONO.test(font); monoCache.set(font, v); }
    return v;
  };

  // Mark every canvas we recolour, so dark.css knows not to invert it.
  const marked = new WeakSet();
  const mark = (ctx) => {
    const el = ctx.canvas;
    if (el && !marked.has(el)) {
      marked.add(el);
      if (el.setAttribute) el.setAttribute("data-gdd-c", "");
    }
  };

  const PROPS = ["fillStyle", "strokeStyle", "shadowColor"];
  const protos = [globalThis.CanvasRenderingContext2D, globalThis.OffscreenCanvasRenderingContext2D]
    .filter(Boolean).map((k) => k.prototype);

  for (const proto of protos) {
    const native = {};
    for (const p of PROPS) native[p] = Object.getOwnPropertyDescriptor(proto, p);

    // Per context and property: what the page asked for, and what we set instead.
    // The getter hands back the page's own colour, so code like
    //   const old = ctx.fillStyle; ...; ctx.fillStyle = old;
    // never darkens a colour twice.
    const state = new WeakMap(); // ctx -> { fillStyle: {asked, set}, ... }
    const stack = new WeakMap(); // ctx -> saved states, mirrors save()/restore()
    const get = (ctx) => { let s = state.get(ctx); if (!s) state.set(ctx, (s = {})); return s; };

    // Normalise a colour the way the canvas would ("black" -> "#000000").
    const probe = (proto === globalThis.CanvasRenderingContext2D.prototype
      ? document.createElement("canvas") : new OffscreenCanvas(1, 1)).getContext("2d");
    const normCache = new Map();
    // Returns null for a string the canvas would ignore.
    const normalise = (v) => {
      let n = normCache.get(v);
      if (n === undefined) {
        const f = native.fillStyle;
        f.set.call(probe, "#000"); f.set.call(probe, v); const a = f.get.call(probe);
        f.set.call(probe, "#fff"); f.set.call(probe, v); const b = f.get.call(probe);
        n = a === b ? a : null;
        if (normCache.size > 5000) normCache.clear();
        normCache.set(v, n);
      }
      return n;
    };

    for (const p of PROPS) {
      const d = native[p];
      if (!d) continue;
      Object.defineProperty(proto, p, {
        configurable: true,
        enumerable: d.enumerable,
        get() {
          const now = d.get.call(this);
          const s = state.get(this)?.[p];
          return s && s.set === now ? s.asked : now;
        },
        set(v) {
          const n = typeof v === "string" && isOn() ? normalise(v) : null;
          if (n === null) {
            if (state.has(this)) delete get(this)[p];
            return d.set.call(this, v);
          }
          mark(this);
          d.set.call(this, C.darkenCss(n));
          get(this)[p] = { asked: n, set: d.get.call(this) };
        },
      });
    }

    const { save, restore, fillText } = proto;
    proto.save = function () {
      let s = stack.get(this);
      if (!s) stack.set(this, (s = []));
      s.push({ ...state.get(this) });
      return save.call(this);
    };
    proto.restore = function () {
      const s = stack.get(this);
      if (s && s.length) state.set(this, s.pop());
      return restore.call(this);
    };

    proto.fillText = function (...args) {
      const asked = state.get(this)?.fillStyle?.asked;
      if (asked && isOn() && isMono(this.font)) {
        const d = native.fillStyle;
        const current = d.get.call(this);
        d.set.call(this, C.codeCss(asked));
        try { return fillText.apply(this, args); } finally { d.set.call(this, current); }
      }
      return fillText.apply(this, args);
    };
  }
})();
