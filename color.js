// Colour maths for canvas-hook.js (both run in the page's MAIN world).
// Light colours become dark and dark colours become light, keeping their hue.
// The work is done in OKLCH, so a yellow highlight and a blue link of the same
// perceived lightness end up equally dark (or light).
(() => {
  if (globalThis.GDD_COLOR) return;

  // ---- theme (Notion's dark greys) -----------------------------------------
  const PAGE = { r: 25, g: 25, b: 25 };    // white paper     -> #191919
  const TEXT = { r: 212, g: 212, b: 212 }; // black text      -> #d4d4d4
  const PANEL = { r: 38, g: 38, b: 38 };   // light grey fills (code blocks, shading) -> #262626

  // Code (monospace text): source colours are matched to the nearest hue below.
  const CODE_FG = { r: 212, g: 212, b: 212 };      // plain code text
  const CODE_COMMENT = { r: 127, g: 127, b: 127 }; // grey text in code, usually comments
  const CODE_HUES = [
    { r: 240, g: 113, b: 120 }, // red
    { r: 247, g: 140, b: 108 }, // orange
    { r: 255, g: 203, b: 107 }, // yellow
    { r: 195, g: 232, b: 141 }, // green
    { r: 137, g: 221, b: 255 }, // cyan
    { r: 130, g: 170, b: 255 }, // blue
    { r: 199, g: 146, b: 234 }, // purple
    { r: 255, g: 117, b: 181 }, // pink
  ];

  // ---- sRGB <-> OKLab -------------------------------------------------------
  const toLin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
  const fromLin = (c) => 255 * (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

  function rgbToOklch({ r, g, b }) {
    const R = toLin(r), G = toLin(g), B = toLin(b);
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
    const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
    const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s;
    const A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s;
    const Bb = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
    return { L, C: Math.hypot(A, Bb), h: Math.atan2(Bb, A) };
  }

  function oklchToLinear(L, C, h) {
    const A = C * Math.cos(h), Bb = C * Math.sin(h);
    const l = (L + 0.3963377774 * A + 0.2158037573 * Bb) ** 3;
    const m = (L - 0.1055613458 * A - 0.0638541728 * Bb) ** 3;
    const s = (L - 0.0894841775 * A - 1.2914855480 * Bb) ** 3;
    return [
      4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
      -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
      -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
    ];
  }

  // Lower the chroma until the colour fits in sRGB.
  function oklchToRgb(L, C, h) {
    const inGamut = (c) => oklchToLinear(L, c, h).every((v) => v >= -1e-4 && v <= 1.0001);
    if (!inGamut(C)) {
      let lo = 0, hi = C;
      for (let i = 0; i < 16; i++) { const mid = (lo + hi) / 2; if (inGamut(mid)) lo = mid; else hi = mid; }
      C = lo;
    }
    const [r, g, b] = oklchToLinear(L, C, h).map((v) => Math.round(Math.min(255, Math.max(0, fromLin(Math.min(1, Math.max(0, v)))))));
    return { r, g, b };
  }

  // ---- the two mappings -----------------------------------------------------
  const PAGE_L = rgbToOklch(PAGE).L;
  const TEXT_L = rgbToOklch(TEXT).L;

  // Everything except code.
  function darken(c) {
    const { L, C, h } = rgbToOklch(c);
    // Light, nearly grey fills that are not paper white: code blocks, table shading.
    if (C < 0.02 && L > 0.9 && L < 0.995) return { ...PANEL, a: c.a };
    const t = Math.pow(Math.max(0, 1 - L), 0.8); // a bit of extra lift for mid tones
    const out = oklchToRgb(PAGE_L + (TEXT_L - PAGE_L) * t, C, h);
    return { ...out, a: c.a };
  }

  // Text in a monospace font: a syntax palette made for dark backgrounds.
  function codeText(c) {
    const { L, C, h } = rgbToOklch(c);
    if (C < 0.04) return { ...(L < 0.45 ? CODE_FG : L < 0.9 ? CODE_COMMENT : CODE_FG), a: c.a };
    let best = CODE_HUES[0], bestD = Infinity;
    for (const p of CODE_HUES) {
      p.h ??= rgbToOklch(p).h;
      const d = Math.abs(Math.atan2(Math.sin(h - p.h), Math.cos(h - p.h)));
      if (d < bestD) { bestD = d; best = p; }
    }
    return { r: best.r, g: best.g, b: best.b, a: c.a };
  }

  // ---- CSS colour strings ---------------------------------------------------
  // Parses what a canvas or getComputedStyle hands back: #rrggbb, rgb() and rgba().
  function parse(str) {
    if (typeof str !== "string") return null;
    let m = str.match(/^#([0-9a-f]{6})$/i);
    if (m) {
      const n = parseInt(m[1], 16);
      return { r: n >> 16, g: (n >> 8) & 255, b: n & 255, a: 1 };
    }
    m = str.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i);
    if (m) {
      let a = m[4] === undefined ? 1 : parseFloat(m[4]);
      if (m[4] && m[4].endsWith("%")) a /= 100;
      return { r: +m[1], g: +m[2], b: +m[3], a };
    }
    return null;
  }

  const format = ({ r, g, b, a }) => (a >= 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${a})`);

  // Cached string -> string versions. Unknown formats come back unchanged.
  function cached(fn) {
    const cache = new Map();
    return (str) => {
      let out = cache.get(str);
      if (out === undefined) {
        const c = parse(str);
        out = c ? format(fn(c)) : str;
        if (cache.size > 5000) cache.clear();
        cache.set(str, out);
      }
      return out;
    };
  }

  globalThis.GDD_COLOR = {
    parse, format, darken, codeText, rgbToOklch,
    darkenCss: cached(darken),
    codeCss: cached(codeText),
  };
})();
