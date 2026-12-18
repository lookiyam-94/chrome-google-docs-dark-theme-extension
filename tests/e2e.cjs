// End-to-end test: loads the unpacked extension in Chromium and serves fake
// docs.google.com pages, so it runs offline and needs no Google account.
//   npm install && npm test        (CHROMIUM_PATH=/path/to/chromium to override)
// Set SHOTS=1 to save screenshots in test-results/.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { chromium } = require("playwright-core");

const EXT = path.join(__dirname, "..");
const OUT = path.join(EXT, "test-results");

// A fake document: Docs-like UI around a canvas that draws a paragraph and a code block.
const DOC = `<!doctype html><html><head><style>
  body { margin: 0; font: 14px Arial; background: #f9fbfd; }
  #chrome { background: #f9fbfd; color: #1f1f1f; padding: 8px 16px; border-bottom: 1px solid #c4c7c5; }
  #chrome button { background: #c2e7ff; color: #001d35; border: 0; border-radius: 16px; padding: 6px 14px; }
  #chrome img { width: 24px; height: 24px; vertical-align: middle; }
  #editor { background: #f9fbfd; height: 520px; overflow: auto; padding: 16px; }
  .page { background: #ffffff; border: 1px solid #dadce0; width: 640px; margin: auto; }
  .late { background: #ffffff; }
  canvas { display: block; }
</style></head><body>
<div id="chrome"><b>Untitled document</b> <button>Share</button>
  <img id="avatar" src="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><rect width="24" height="24" fill="#e8710a"/></svg>')}"></div>
<div id="editor"><div class="page"><canvas id="c" width="640" height="420"></canvas></div>
  <div id="holder"><canvas id="t" width="640" height="120"></canvas></div></div>
<script>
  const ctx = document.getElementById("c").getContext("2d");
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, 640, 420);
  ctx.font = "16px Arial"; ctx.fillStyle = "black"; ctx.fillText("A paragraph of ordinary text.", 40, 50);
  ctx.fillStyle = "#1155cc"; ctx.fillText("a link", 40, 80);
  ctx.fillStyle = "#f8f9fa"; ctx.fillRect(40, 110, 560, 150);
  ctx.strokeStyle = "#dadce0"; ctx.strokeRect(40, 110, 560, 150);
  ctx.font = '15px "Roboto Mono"';
  const code = [["#1967d2", "const", 60, 145], ["#000000", "x =", 120, 145], ["#188038", '"hello"', 160, 145],
                ["#5f6368", "// a comment", 60, 180], ["#a142f4", "return", 60, 215], ["#c5221f", "42", 130, 215]];
  for (const [c, t, x, y] of code) { ctx.fillStyle = c; ctx.fillText(t, x, y); }
  // Docs-style save of the current colour and setting it back: must not darken twice.
  ctx.font = "16px Arial"; ctx.fillStyle = "#000000";
  const old = ctx.fillStyle; ctx.fillStyle = "#ff0000"; ctx.fillStyle = old;
  window.readBack = old;
  ctx.fillText("restored", 40, 300);
  ctx.save(); ctx.fillStyle = "#ffffff"; ctx.restore();
  window.afterRestore = ctx.fillStyle;
  ctx.fillText("after restore", 40, 330);
  // A tile with no paper of its own, which Docs later moves into a new page
  // container and restyles: the case that left real documents white.
  const t = document.getElementById("t").getContext("2d");
  t.font = "16px Arial"; t.fillStyle = "#000"; t.fillText("text on a moved tile", 40, 60);
  setTimeout(() => {
    const p = document.createElement("div"); p.className = "page late"; p.id = "moved";
    document.getElementById("editor").append(p); p.append(document.getElementById("t"));
    document.getElementById("holder").remove();
    document.getElementById("editor").style.cssText = "background: #ffffff; height: 520px; overflow: auto; padding: 16px";
  }, 30);
  setTimeout(() => { const m = document.createElement("div"); m.id = "menu";
    m.style.cssText = "position:fixed;top:40px;left:20px;background:#fff;color:#000;padding:8px;box-shadow:0 2px 6px #0004";
    m.textContent = "Menu item"; document.body.append(m); }, 50);
</script></body></html>`;

const SHEET = `<!doctype html><html><body style="margin:0;background:#fff">
<div id="toolbar" style="background:#f9fbfd;padding:8px">Toolbar</div>
<div id="grid"><canvas id="c" width="400" height="200"></canvas></div>
<script>
  const ctx = document.getElementById("c").getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, 400, 200);
  ctx.strokeStyle = "#e2e3e3";
  for (let x = 0; x <= 400; x += 100) { ctx.beginPath(); ctx.moveTo(x + .5, 0); ctx.lineTo(x + .5, 200); ctx.stroke(); }
  ctx.fillStyle = "#000"; ctx.font = "13px Arial"; ctx.fillText("Revenue", 8, 20);
  ctx.font = "13px 'Courier New'"; ctx.fillStyle = "#000"; ctx.fillText("=SUM(A1)", 108, 20);
</script></body></html>`;

const HOME = `<!doctype html><html><body style="margin:0;background:#fff;color:#202124;font:14px Arial">
<header style="background:#fff;padding:12px;border-bottom:1px solid #dadce0">Docs</header>
<main style="padding:16px"><h3>Recent documents</h3>
<img id="thumb" width="80" height="100" src="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="80" height="100"><rect width="80" height="100" fill="#ffffff"/><rect x="10" y="10" width="60" height="8" fill="#4285f4"/></svg>')}">
</main></body></html>`;

const pages = {
  "https://docs.google.com/document/d/test/edit": DOC,
  "https://docs.google.com/spreadsheets/d/test/edit": SHEET,
  "https://docs.google.com/document/u/0/": HOME,
  "https://docs.google.com/spreadsheets/u/0/": HOME,
};

const pixel = (page, x, y) => page.evaluate(([x, y]) => {
  const d = document.getElementById("c").getContext("2d").getImageData(x, y, 1, 1).data;
  return [d[0], d[1], d[2]];
}, [x, y]);
// Colour of the darkest/lightest-differing pixel inside a box (text is antialiased).
const inkIn = (page, x, y, w, h, bg) => page.evaluate(([x, y, w, h, bg]) => {
  const d = document.getElementById("c").getContext("2d").getImageData(x, y, w, h).data;
  let best = null, bestD = -1;
  for (let i = 0; i < d.length; i += 4) {
    const dist = Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2]);
    if (dist > bestD) { bestD = dist; best = [d[i], d[i + 1], d[i + 2]]; }
  }
  return best;
}, [x, y, w, h, bg]);
// A pixel as it appears on screen, CSS filters included. Decoded in a blank
// page, where the extension does not run.
let decoder;
const screenPixel = async (page, x, y) => {
  const png = (await page.screenshot({ clip: { x, y, width: 1, height: 1 } })).toString("base64");
  return decoder.evaluate(async (png) => {
    const img = new Image(); img.src = "data:image/png;base64," + png; await img.decode();
    const c = document.createElement("canvas"); c.width = c.height = 1;
    const ctx = c.getContext("2d"); ctx.drawImage(img, 0, 0);
    return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
  }, png);
};
const near = (a, b, tol = 3) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
const lum = ([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const filterOf = (page, sel) => page.$eval(sel, (el) => getComputedStyle(el).filter);

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "gdd-test-"));
  const context = await chromium.launchPersistentContext(profile, {
    executablePath: process.env.CHROMIUM_PATH || "/usr/bin/chromium",
    headless: false,
    args: ["--headless=new", `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
    viewport: { width: 900, height: 700 },
  });
  let failed = 0;
  const test = async (name, fn) => {
    try { await fn(); console.log(`ok   ${name}`); }
    catch (e) { failed++; console.log(`FAIL ${name}\n     ${e.message.split("\n").join("\n     ")}`); }
  };
  try {
    await context.route("https://docs.google.com/**", (route) => {
      const body = pages[route.request().url()];
      return body ? route.fulfill({ contentType: "text/html", body }) : route.fulfill({ status: 404, body: "" });
    });
    let [worker] = context.serviceWorkers();
    if (!worker) worker = await context.waitForEvent("serviceworker");
    if (process.env.SHOTS) fs.mkdirSync(OUT, { recursive: true });
    const shot = (page, name) => process.env.SHOTS && page.screenshot({ path: path.join(OUT, `${name}.png`) });

    decoder = await context.newPage();
    const page = await context.newPage();
    await page.goto("https://docs.google.com/document/d/test/edit");
    await page.waitForSelector("#menu");
    await page.waitForSelector("#moved");
    await shot(page, "doc");

    await test("doc: theme is on and the canvas is marked", async () => {
      assert.equal(await page.evaluate(() => document.documentElement.hasAttribute("data-gdd")), true);
      assert.equal(await page.$eval("#c", (c) => c.hasAttribute("data-gdd-c")), true);
    });
    await test("doc: paper is dark, text is light", async () => {
      const paper = await pixel(page, 5, 5);
      assert.deepEqual(paper, [25, 25, 25], "paper is #191919");
      const ink = await inkIn(page, 40, 34, 200, 20, paper);
      assert.ok(lum(ink) > 180, `text ${ink}`);
    });
    await test("doc: link keeps a blue hue and gets lighter", async () => {
      const [r, g, b] = await inkIn(page, 40, 64, 50, 20, await pixel(page, 5, 5));
      assert.ok(b > r && b > g && lum([r, g, b]) > 80, `link ${[r, g, b]}`);
    });
    await test("doc: code block is a distinct dark panel", async () => {
      const panel = await pixel(page, 590, 250);
      assert.deepEqual(panel, [38, 38, 38]);
    });
    await test("doc: code uses the syntax palette", async () => {
      const panel = [38, 38, 38];
      const keyword = await inkIn(page, 60, 130, 50, 20, panel);
      const string = await inkIn(page, 160, 130, 60, 20, panel);
      const comment = await inkIn(page, 60, 165, 110, 20, panel);
      const purple = await inkIn(page, 60, 200, 60, 20, panel);
      const red = await inkIn(page, 130, 200, 25, 20, panel);
      const plain = await inkIn(page, 120, 130, 30, 20, panel);
      assert.deepEqual(keyword, [130, 170, 255], "keyword blue");
      assert.deepEqual(string, [195, 232, 141], "string green");
      assert.deepEqual(comment, [127, 127, 127], "comment grey");
      assert.deepEqual(purple, [199, 146, 234], "purple");
      assert.deepEqual(red, [240, 113, 120], "red");
      assert.deepEqual(plain, [212, 212, 212], "plain code");
    });
    await test("doc: reading fillStyle back returns the page's own colour", async () => {
      assert.equal(await page.evaluate(() => window.readBack), "#000000");
      assert.equal(await page.evaluate(() => window.afterRestore), "#000000");
      const paper = await pixel(page, 5, 5);
      assert.ok(lum(await inkIn(page, 40, 284, 80, 20, paper)) > 180, "restored text is light");
      assert.ok(lum(await inkIn(page, 40, 314, 110, 20, paper)) > 180, "text after restore() is light");
    });
    await test("doc: UI is inverted, canvas and its ancestors are not", async () => {
      assert.match(await filterOf(page, "#chrome"), /invert/);
      assert.match(await filterOf(page, "#menu"), /invert/);
      for (const sel of ["#editor", ".page", "#c"]) assert.equal(await filterOf(page, sel), "none", sel);
    });
    await test("doc: images inside the UI are inverted back", async () => {
      assert.match(await filterOf(page, "#avatar"), /invert/);
    });
    await test("doc: on screen, the editor, the moved tile's page and the UI are Notion greys", async () => {
      const box = (sel) => page.$eval(sel, (el) => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; });
      const [ex, ey] = await box("#editor");
      assert.ok(near(await screenPixel(page, ex + 4, ey + 4), [25, 25, 25]), `editor ${await screenPixel(page, ex + 4, ey + 4)}`);
      const [mx, my] = await box("#moved");
      const blank = await screenPixel(page, mx + 600, my + 100);
      assert.ok(near(blank, [25, 25, 25]), `moved page ${blank}`);
      const [cx, cy, cw] = await box("#chrome");
      const ui = await screenPixel(page, cx + cw - 20, cy + 6);
      assert.ok(near(ui, [25, 25, 25], 6), `toolbar ${ui}`);
    });
    await test("doc: text on the moved tile is light on screen", async () => {
      const [x, y] = await page.$eval("#t", (el) => { const r = el.getBoundingClientRect(); return [r.x, r.y]; });
      let best = 0;
      for (let dx = 40; dx < 200; dx += 2) for (let dy = 46; dy < 64; dy += 2) best = Math.max(best, lum(await screenPixel(page, x + dx, y + dy)));
      assert.ok(best > 180, `brightest text pixel ${best}`);
    });
    await test("doc: photos in the UI keep their hue on screen (a little dimmer)", async () => {
      const [x, y] = await page.$eval("#avatar", (el) => { const r = el.getBoundingClientRect(); return [r.x, r.y]; });
      const [r, g, b] = await screenPixel(page, x + 12, y + 12); // source #e8710a
      assert.ok(r > 180 && r > g + 60 && g > b + 40, `avatar ${[r, g, b]}`);
    });

    const sheet = await context.newPage();
    await sheet.goto("https://docs.google.com/spreadsheets/d/test/edit");
    await sheet.waitForTimeout(100);
    await shot(sheet, "sheet");
    await test("sheet: grid is dark with light text, mono cell uses code colours", async () => {
      const bg = await pixel(sheet, 50, 100);
      assert.ok(lum(bg) < 50, `cell ${bg}`);
      assert.ok(lum(await inkIn(sheet, 8, 6, 60, 18, bg)) > 180, "cell text");
      assert.deepEqual(await inkIn(sheet, 108, 6, 80, 18, bg), [212, 212, 212], "mono cell");
      assert.match(await filterOf(sheet, "#toolbar"), /invert/);
    });

    for (const url of ["https://docs.google.com/document/u/0/", "https://docs.google.com/spreadsheets/u/0/"]) {
      const home = await context.newPage();
      await home.goto(url);
      await test(`home ${new URL(url).pathname}: page inverted, thumbnails kept`, async () => {
        assert.match(await filterOf(home, "header"), /invert/);
        assert.match(await filterOf(home, "main"), /invert/);
        assert.match(await filterOf(home, "#thumb"), /invert/);
      });
      if (url.includes("document")) {
        await shot(home, "home");
        await test("home: switching off applies live", async () => {
          await worker.evaluate(() => chrome.storage.local.set({ enabled: false }));
          await home.waitForFunction(() => !document.documentElement.hasAttribute("data-gdd"));
          assert.equal(await filterOf(home, "header"), "none");
          await worker.evaluate(() => chrome.storage.local.set({ enabled: true }));
          await home.waitForFunction(() => document.documentElement.hasAttribute("data-gdd"));
        });
      }
      await home.close();
    }

    await test("off: a reloaded document is left untouched", async () => {
      await worker.evaluate(() => chrome.storage.local.set({ enabled: false }));
      await page.reload();
      await page.waitForSelector("#menu");
      assert.equal(await page.evaluate(() => document.documentElement.hasAttribute("data-gdd")), false);
      assert.deepEqual(await pixel(page, 5, 5), [255, 255, 255]);
      assert.deepEqual(await pixel(page, 590, 250), [248, 249, 250]);
      assert.equal(await filterOf(page, "#chrome"), "none");
      await worker.evaluate(() => chrome.storage.local.set({ enabled: true }));
    });
  } finally {
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
  console.log(failed ? `\n${failed} failed` : "\nall passed");
  process.exitCode = failed ? 1 : 0;
})();
