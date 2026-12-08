// Copyright (C) 2026, All rights reserved by Niobium Microsystems Inc.
//
// The contents of this file and all related materials provided herein (the "Product")
// may not be used except pursuant to a separate written agreement signed by a duly
// authorized officer of Niobium Microsystems, Inc. (a "License Agreement").
//
// Without limiting the foregoing, you may not, at any time or for any reason,
// directly or indirectly, in whole or in part: (i) copy, modify, or create
// derivative works of the Product; (ii) rent, lease, lend, sell, sublicense,
// assign, distribute, publish, transfer, or otherwise make available the Product;
// (iii) reverse engineer, disassemble, decompile, decode, or adapt the Product;
// or (iv) remove any proprietary notices from the Product.

/**
 * The slides stage (design §5.4 "Presentations", §6.4 step 7): read a deck through its adapter, apply the
 * spec's overrides to our copy (the source deck is never written), and render each slide to a 1920x1080 still
 * and all of them to one PDF, from the same HTML the composition uses.
 *
 * Adapters: `slides-dir` (deck.json + deck.css + slides/<id>.html, the Claude Slides format; images
 * `/_blob/<id>` from `<source>/../blobs/<id>.png`), `html-dir` (<id>.html per slide, optional style.css),
 * `generated` (built-in layouts from each section's `content`).
 */
import { chromium } from "playwright";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { generatedSlide } from "./generated.mjs";
import { fetchFonts } from "../setup.mjs";

const VIEWER = readFileSync(new URL("./viewer.css", import.meta.url), "utf8");
const GENERATED = readFileSync(new URL("../../templates/slides/generated.css", import.meta.url), "utf8");

/** CSS custom properties for the brand (used by generated slides and the film's overlays). */
export function brandVars(config) {
  const c = config.brand.colors, f = config.brand.fonts;
  return `:root { --ink: ${c.ink}; --paper: ${c.paper}; --accent: ${c.accent}; --accent-2: ${c.accent_2 ?? c.accent}; --heading: '${f.heading}'; --body: '${f.body}'; }`;
}

function applyOverrides(id, html, o = {}) {
  for (const [from, to] of Object.entries(o.replace ?? {})) {
    const n = html.split(from).length - 1;
    if (n !== 1) throw new Error(`slide ${id}: override text ${n ? "occurs more than once" : "not found"}: ${from}`);
    html = html.replace(from, to);
  }
  if (o.append_meta) html = html.replace(/(<div class="meta">[\s\S]*?)(<\/div>)/, `$1<p>${o.append_meta}</p>\n$2`);
  return html;
}

/**
 * Load a presentation's deck. `stills` maps slide ids to images that replace a demo slide's video box
 * (`img.vid`), e.g. a frame of the new recording. Returns `{css, families, slides:[{id, html}]}`.
 */
export function loadDeck(spec, config, { stills = {} } = {}) {
  const deck = spec.deck;
  const specDir = dirname(spec._path);
  const order = spec.sections.map((s) => s.slide);
  let css = "", families = [config.brand.fonts.heading, config.brand.fonts.body], raw = {};
  if (deck.adapter === "generated") {
    css = GENERATED;
    for (const s of spec.sections) raw[s.slide] = generatedSlide(s.slide, s.content, pathToFileURL(spec._path));
  } else {
    const src = resolve(specDir, deck.source);
    if (deck.adapter === "slides-dir") {
      const index = JSON.parse(readFileSync(join(src, "deck.json"), "utf8"));
      css = existsSync(join(src, "deck.css")) ? readFileSync(join(src, "deck.css"), "utf8") : "";
      families = [...new Set(Object.values(index.faces ?? {}).map((f) => f.family))];
      for (const id of order) if (!index.order.includes(id)) throw new Error(`slide ${id} is not in ${src}/deck.json`);
    } else css = existsSync(join(src, "style.css")) ? readFileSync(join(src, "style.css"), "utf8") : "";
    const dir = deck.adapter === "slides-dir" ? join(src, "slides") : src;
    for (const id of order) {
      const f = join(dir, `${id}.html`);
      if (!existsSync(f)) throw new Error(`no slide file ${f}`);
      raw[id] = readFileSync(f, "utf8").replace(/^<!--[\s\S]*?-->\s*/, "");
      raw[id] = raw[id].replace(/src="\/_blob\/([0-9a-f]{32})"/g, (_, b) => {
        const img = join(src, "..", "blobs", `${b}.png`);
        if (!existsSync(img)) throw new Error(`slide ${id}: missing deck image ${b} (save it to ${dirname(img)})`);
        return `src="${pathToFileURL(img)}"`;
      });
    }
  }
  const slides = spec.sections.map((s) => {
    let html = applyOverrides(s.slide, raw[s.slide], deck.overrides?.[s.slide]);
    const still = stills[s.slide] ?? (s.demo?.still && resolve(specDir, s.demo.still));
    if (still) html = html.replace(/<img class="vid" src="[^"]*"( data-video="[^"]*")?/, `<img class="vid" src="${pathToFileURL(still)}"`);
    return { id: s.slide, html: html.replace(/<aside>[\s\S]*?<\/aside>/g, "") };
  });
  return { css: `${brandVars(config)}\n${css}\n${VIEWER}`, families, slides };
}

/** The font stylesheets for a deck (downloaded once into the install dir by fetchFonts). */
export async function fontCss(families, ctx) {
  const dir = join(ctx.dirs.installDir, "fonts");
  await fetchFonts(families, dir);
  return families.map((f) => join(dir, `${f.replace(/\s+/g, "-")}.css`)).filter(existsSync);
}

/** Render stills (<runDir>/slides/<id>.png) and <runDir>/slides.pdf. Returns `{stills, pdf}`. */
export async function renderSlides(deck, runDir, ctx) {
  const out = join(runDir, "slides"); mkdirSync(out, { recursive: true });
  const fonts = await fontCss(deck.families, ctx);
  const head = `<!doctype html><html><head><meta charset="utf-8">${fonts.map((f) => `<link rel="stylesheet" href="${pathToFileURL(f)}">`).join("")}<style>${deck.css}</style></head><body>`;
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 });
    const stills = [];
    for (const s of deck.slides) {
      const f = join(out, `${s.id}.html`);
      writeFileSync(f, `${head}${s.html}</body></html>\n`);
      await page.goto(pathToFileURL(f).href, { waitUntil: "load" });
      await page.evaluate(() => document.fonts.ready);
      const png = join(out, `${s.id}.png`);
      await page.locator("section").first().screenshot({ path: png });
      stills.push(png);
    }
    const all = join(out, "_all.html");
    writeFileSync(all, `${head}${deck.slides.map((s) => s.html).join("\n")}</body></html>\n`);
    await page.goto(pathToFileURL(all).href, { waitUntil: "load" });
    await page.evaluate(() => document.fonts.ready);
    const pdf = join(runDir, "slides.pdf");
    await page.pdf({ path: pdf, width: "1920px", height: "1080px", printBackground: true, margin: { top: 0, right: 0, bottom: 0, left: 0 } });
    return { stills, pdf };
  } finally { await browser.close(); }
}
