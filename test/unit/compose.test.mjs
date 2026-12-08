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

/** The HyperFrames project builder (design §5.7; ported from the spike's compose-v2). Run dirs are faked. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { buildFilm } from "../../src/compose/index.mjs";
import { cueTweens } from "../../src/compose/cues.mjs";
import { FILM_CSS } from "../../src/compose/overlays.mjs";
import { makeContext } from "../../src/context.mjs";

const PROJ = new URL("../fixtures/proj/", import.meta.url).pathname;
const ctx = makeContext(PROJ);
const ROOT = join(ctx.dirs.workDir, "unit-compose");

/** A fake recorded feature run: timing.json, edited.json/mp4 and narration files. */
function fakeFeature(dir, { steps, narr, fastforwards = [] }) {
  rmSync(dir, { recursive: true, force: true }); mkdirSync(join(dir, "tts"), { recursive: true });
  const segs = steps.map((s, i) => { const audio = join(dir, "tts", `${s.key}.wav`); writeFileSync(audio, ""); return { key: s.key, audio, duration_s: narr[i] }; });
  writeFileSync(join(dir, "timing.json"), JSON.stringify({ segments: segs }));
  writeFileSync(join(dir, "edited.json"), JSON.stringify({ steps, fastforwards }));
  writeFileSync(join(dir, "edited.mp4"), ""); writeFileSync(join(dir, "still.jpg"), "");
}
const feature = (title = "Add an item") => ({ id: "f", type: "web", title, steps: [{ caption: "a", narration: "x", action: { goto: "/" } }, { caption: "b", narration: "y", action: { goto: "/" } }], overlays: { badge: "TEST" }, narration: ctx.config.narration, _path: join(PROJ, "f.yaml") });
const goodSteps = [{ key: "step-01", caption: "Open <it> & \"go\"", start_s: 0, end_s: 3, floor_s: 2.4 }, { key: "step-02", caption: "b", start_s: 3, end_s: 6, floor_s: 2.4 }];

test("a feature film: media have ids, captions are escaped, the fast-forward label is drawn", () => {
  const dir = join(ROOT, "feat");
  fakeFeature(dir, { steps: goodSteps, narr: [2, 2], fastforwards: [{ key: "step-02", from: 3.2, to: 5, real_s: 1800, factor: 1000 }] });
  const { dir: film } = buildFilm(feature(), dir, ctx);
  const html = readFileSync(join(film, "index.html"), "utf8");
  for (const m of html.matchAll(/<(audio|video)\b[^>]*>/g)) assert.match(m[0], /\bid="[^"]+"/, m[0]);
  assert.match(html, /Open &lt;it&gt; &amp; &quot;go&quot;/);
  assert.match(html, /class="clip fx-ff"[^>]*>⏩ 30 min</);
  assert.ok(!/https?:\/\//.test(html.replace(/<!--[\s\S]*?-->/g, "")), "no network URL in the render page");
});

test("a step shown shorter than its narration fails the timing rule", () => {
  const dir = join(ROOT, "short");
  fakeFeature(dir, { steps: goodSteps, narr: [5, 2] });
  assert.throws(() => buildFilm(feature(), dir, ctx), /timing rule/);
});

test("film classes and ids start with fx- and none is a class the decks use", () => {
  const names = [...FILM_CSS.matchAll(/[.#]([A-Za-z][\w-]*)/g)].map((m) => m[1]);
  for (const n of names) assert.match(n, /^fx-/, n);
  const deckCss = readFileSync(new URL("../fixtures/deck/project/deck.css", import.meta.url), "utf8") + readFileSync(new URL("../../templates/slides/generated.css", import.meta.url), "utf8");
  const deckClasses = new Set([...deckCss.matchAll(/\.([A-Za-z][\w-]*)/g)].map((m) => m[1]));
  for (const n of names) assert.ok(!deckClasses.has(n), `${n} collides with a deck class`);
});

test("cueTweens: an entrance is a fromTo at the beat's time, scoped to the slide", () => {
  const t = cueTweens("why", { in: ".a, .b", fx: "pop" }, 2, []).join("\n");
  assert.match(t, /tl\.fromTo\("#why \.a, #why \.b"/);
  assert.match(t, /, 2\);$/);
  assert.throws(() => cueTweens("why", { wobble: ".a" }, 2, []), /unknown cue/);
});

test("a presentation whose beats drift from the approved base is refused", () => {
  const base = join(ROOT, "base.yaml"); mkdirSync(ROOT, { recursive: true });
  writeFileSync(base, "id: b\ntype: presentation\ntitle: t\ndeck: { adapter: generated }\nsections:\n  - { slide: s, narration: Approved words. }\n");
  const spec = { id: "p", type: "presentation", title: "t", base, deck: { adapter: "generated" }, narration: ctx.config.narration, _path: join(ROOT, "p.yaml"),
    sections: [{ slide: "s", content: { layout: "statement", statement: "x" }, beats: [{ say: "Other words." }] }] };
  assert.throws(() => buildFilm(spec, join(ROOT, "pres"), ctx), /approved/);
});

test("I12: slide images are copied into the film, never referenced as file:// URLs", () => {
  const dir = join(ROOT, "img"); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const png = join(dir, "pic.png"); writeFileSync(png, "png");
  writeFileSync(join(dir, "timing.json"), JSON.stringify({ segments: [{ key: "slide-p-b01", audio: png, duration_s: 1 }] }));
  const spec = { id: "pi", type: "presentation", title: "t", deck: { adapter: "generated" }, narration: ctx.config.narration, _path: join(dir, "spec.yaml"),
    sections: [{ slide: "p", narration: "x", content: { layout: "image", image: "pic.png", title: "A picture" } }] };
  const { dir: film } = buildFilm(spec, dir, ctx);
  const html = readFileSync(join(film, "index.html"), "utf8");
  assert.ok(!html.includes("file://"), "no file:// URL");
  assert.match(html, /<img src="media\/[^"]+\.png"/);
});
