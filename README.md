# Docs & Sheets Dark

A Manifest V3 extension that gives Google Docs and Google Sheets a dark theme, with code blocks that are easy to read. Works in Chrome, Vivaldi and other Chromium browsers (111 or newer).

## Install (unpacked)
1. Clone this repo.
2. Open `chrome://extensions` (or `vivaldi://extensions`) and turn on **Developer mode**.
3. Click **Load unpacked** and select this folder.

## Features
- Dark documents (`docs.google.com/document/...`) and spreadsheets (`docs.google.com/spreadsheets/...`)
- Dark Docs and Sheets home pages (the document and spreadsheet lists)
- Code blocks: text in a monospace font gets a syntax palette made for dark backgrounds, and code block backgrounds become a distinct dark panel
- Text colours keep their hue: a blue link stays blue, a red word stays red, only lighter
- Photos, avatars and thumbnails keep their real colours
- Click the toolbar icon to turn the theme on or off. The tab reloads, and a grey OFF badge shows while it is off. Home pages in other tabs switch at once; open documents in other tabs switch the next time they load.

## How it works
Docs and Sheets draw the document and the grid on a `<canvas>`, which CSS cannot recolour. So the extension works in two layers:

| File | What it does |
| --- | --- |
| `canvas-hook.js` | Runs in the page before Google's scripts and recolours every colour set on a 2D canvas (`fillStyle`, `strokeStyle`, `shadowColor`). Text drawn in a monospace font gets the code palette. Marks each canvas it recolours with `data-gdd-c`. |
| `color.js` | The colour maths: lightness is flipped in OKLCH, so colours of the same perceived lightness end up equally dark or light, and hue is kept. Also holds the code palette. |
| `dark.css` | Inverts the UI (menus, toolbar, dialogs, home pages) with `filter: invert(1) hue-rotate(180deg)`, on every element that does not contain a recoloured canvas. Images are inverted back. |
| `content.js` | Turns the theme on or off (`<html data-gdd>`) and gives the canvas's own ancestors dark backgrounds, since they cannot carry the filter. |
| `background.js` | The toolbar button. |

If Google changes how it draws and the hook sees nothing, no canvas is marked and the whole page is simply inverted: still dark, only without the code palette.

### Changing the colours
The theme lives at the top of `color.js`: `PAGE_L` and `TEXT_L` (paper and text lightness), `PANEL` (code block background), and `CODE_FG`, `CODE_COMMENT` and `CODE_HUES` (the code palette). A coloured word in code is matched to the palette colour with the nearest hue.

## Tests
```bash
npm install
npm test
```
`tests/e2e.cjs` loads the extension in Chromium (`/usr/bin/chromium`, or set `CHROMIUM_PATH`) and serves fake `docs.google.com` pages, so it needs no network or Google account. `SHOTS=1 npm test` saves screenshots in `test-results/`.

## Known limits
- The tests use fake pages. Google's real pages change often, so some panels or dialogs may need extra rules; PRs welcome.
- A light-grey fill in a document (for example table shading) also becomes the dark code panel colour, because on a canvas it cannot be told apart from a code block.
- Text you write in a monospace font outside a code block also gets the code colours.

## License
MIT
