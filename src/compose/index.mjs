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
 * The compose stage (design §5.7): build the HyperFrames project for a run.
 *
 * - Feature specs (web, terminal): a title card, then the recording (edited.mp4) with each step's narration at
 *   that step's time, its caption, the environment badge and fast-forward labels.
 * - Presentations: each slide as live deck HTML; every beat's narration in turn, its cues as GSAP tweens at the
 *   beat's start; crossfades; a card before each demo, then the demo as above with zooms; chapter bar.
 * The timing rule is checked again here. The page uses only local files (GSAP and fonts copied into media/).
 * Writes <runDir>/film/{index.html, hyperframes.json, meta.json, media/, timeline.json}.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { loadDeck, brandVars } from "../slides/index.mjs";
import { checkSpec, loadSpec, specRelative } from "../spec/load.mjs";
import { cueTweens, RUNTIME } from "./cues.mjs";
import { FILM_CSS, esc, ffLabel } from "./overlays.mjs";

const r3 = (x) => Math.round(x * 1000) / 1000;
const LEAD_S = 0.6, XF_S = 0.5, DEMO_IN_S = 0.4, TITLE_S = 2.0;
const read = (f) => JSON.parse(readFileSync(f, "utf8"));

class Film {
  constructor(dir) { this.dir = dir; this.clips = []; this.tl = []; this.record = []; this.glow = new Set(); this.z = 10; this.ids = new Set(); }
  /** Copy a file into media/ under a unique name; returns the project-relative path. */
  put(file, name = basename(file)) {
    if (!existsSync(file)) throw new Error(`missing ${file}`);
    mkdirSync(join(this.dir, "media"), { recursive: true });
    copyFileSync(file, join(this.dir, "media", name)); return `media/${name}`;
  }
  audio(id, file, at, dur) { this.clips.push(`<audio id="${id}" class="clip" src="${this.put(file, `${id}.wav`)}" data-start="${r3(at)}" data-duration="${r3(dur)}"></audio>`); }
}

/** The "⏩ 30 min" labels for a demo's fast-forwards; `overlay: none` on the step draws none (review M1). */
export function ffClips(fastforwards, t0, from, demoId) {
  return fastforwards.map((f, i) => f.overlay === "none" ? null
    : `<div id="fx-ff-${demoId}-${i}" class="clip fx-ff" data-start="${r3(t0 + f.from - from)}" data-duration="${r3(f.to - f.from)}">${ffLabel(f.real_s)}</div>`).filter(Boolean);
}

/** A title or demo card (starts invisible: a full-frame overlay must not cover earlier frames). */
function card(film, id, eyebrow, title, at, dur) {
  film.clips.push(`<div id="${id}" class="clip fx-dcard" data-start="${r3(at)}" data-duration="${r3(dur)}" style="z-index:${film.z++};opacity:0">${eyebrow ? `<p class="fx-dc-eyebrow">${esc(eyebrow)}</p>` : ""}<p class="fx-dc-title">${esc(title)}</p></div>`);
  film.tl.push(`tl.fromTo("#${id}", {opacity: 0}, {opacity: 1, duration: ${XF_S}}, ${r3(at)});`);
  film.tl.push(`tl.fromTo("#${id} .fx-dc-title", {opacity: 0, y: 24}, {opacity: 1, y: 0, duration: 0.6, ease: "power2.out"}, ${r3(at + 0.3)});`);
  film.tl.push(`tl.to("#${id}", {opacity: 0, duration: ${XF_S}}, ${r3(at + dur - XF_S)});`);
}

/** Place a recorded demo at `t`. Returns its length. `dd` holds timing.json, edited.json, edited.mp4. */
function placeDemo(film, t, dd, demo, { outro = true, zooms = [], cardBefore } = {}) {
  const ed = read(join(dd, "edited.json")), tm = read(join(dd, "timing.json"));
  const steps = ed.steps.filter((s) => outro || s.key !== "outro");
  const from = steps[0].start_s, len = steps.at(-1).end_s - from;
  const id = `fx-d-${demo.id}`, t0 = t + DEMO_IN_S;
  film.clips.push(`<video id="${id}" class="clip fx-demo" src="${film.put(join(dd, "edited.mp4"), `demo-${demo.id}.mp4`)}" muted data-start="${r3(t)}" data-duration="${r3(len + DEMO_IN_S + XF_S)}" data-media-start="${r3(Math.max(0, from - DEMO_IN_S))}" style="z-index:${film.z}"></video>`);
  film.z += 2;
  if (!cardBefore) film.tl.push(`tl.fromTo("#${id}", {opacity: 0}, {opacity: 1, duration: ${XF_S}}, ${r3(t)});`);
  if (demo.overlays?.badge) film.clips.push(`<div id="fx-b-${demo.id}" class="clip fx-badge" data-start="${r3(t)}" data-duration="${r3(len + DEMO_IN_S)}">${esc(demo.overlays.badge)}</div>`);
  for (const [i, s] of steps.entries()) {
    const seg = tm.segments.find((x) => x.key === s.key);
    const at = t0 + (s.start_s - from), shown = s.end_s - s.start_s;
    if (shown + 1e-3 < seg.duration_s) throw new Error(`timing rule broken: ${demo.id} ${s.key} is on screen ${shown.toFixed(2)} s, its narration is ${seg.duration_s.toFixed(2)} s`);
    film.audio(`fx-a-${demo.id}-${i}`, seg.audio, at, seg.duration_s);
    film.clips.push(`<div id="fx-c-${demo.id}-${i}" class="clip fx-cap" data-start="${r3(at)}" data-duration="${r3(shown)}">${esc(s.caption)}</div>`);
    film.tl.push(`tl.fromTo("#fx-c-${demo.id}-${i}", {opacity: 0, y: 12}, {opacity: 1, y: 0, duration: 0.3, ease: "power2.out"}, ${r3(at)});`);
    for (const z of zooms.filter((z) => z.step === s.key)) {
      film.tl.push(`tl.to("#${id}", {scale: ${z.scale}, transformOrigin: "${z.at[0]}% ${z.at[1]}%", duration: 0.9, ease: "power2.inOut"}, ${r3(at + (z.from_s ?? 1))});`);
      film.tl.push(`tl.to("#${id}", {scale: 1, duration: 0.6, ease: "power2.inOut"}, ${r3(at + shown - 0.7)});`);
    }
    film.record.push({ kind: "demo-step", demo: demo.id, key: s.key, start_s: r3(at), duration_s: r3(shown), narration_s: seg.duration_s });
  }
  film.clips.push(...ffClips(ed.fastforwards ?? [], t0, from, demo.id));
  return len + DEMO_IN_S;
}

function fontFiles(film, families, ctx) {
  const dir = join(ctx.dirs.installDir, "fonts");
  const links = [];
  for (const fam of families) {
    const css = join(dir, `${fam.replace(/\s+/g, "-")}.css`);
    if (!existsSync(css)) continue;
    for (const m of readFileSync(css, "utf8").matchAll(/url\(([0-9a-f]{16}\.woff2)\)/g)) film.put(join(dir, m[1]), m[1]);
    links.push(film.put(css));
  }
  return links;
}

/** Build the film for `spec` from `runDir`. Returns `{dir, timeline}`. */
export function buildFilm(spec, runDir, ctx) {
  const errors = checkSpec(spec);
  if (errors.length) throw new Error(`spec does not pass validate:\n  ${errors.join("\n  ")}`);
  const dir = join(runDir, "film");
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const film = new Film(dir);
  const N = spec.narration ?? {};
  let t = 0, deck, chapters = [];
  if (spec.type !== "presentation") {
    card(film, "fx-title", spec.overlays?.badge ?? "", spec.title, 0, TITLE_S + XF_S);
    t = TITLE_S;
    t += placeDemo(film, t, runDir, spec, { cardBefore: true });
  } else {
    const stills = Object.fromEntries(spec.sections.filter((s) => s.demo).map((s) => [s.slide, join(runDir, `demo-${loadSpec(specRelative(spec, s.demo.spec), ctx.config).id}`, "still.jpg")]).filter(([, f]) => existsSync(f)));
    deck = loadDeck(spec, ctx.config, { stills });
    const timing = read(join(runDir, "timing.json"));
    const PAD = N.slide_pad_s ?? 1.0, GAP = N.beat_gap_s ?? 0.2;
    for (const sec of spec.sections) {
      const start = t, extras = [];
      let bt = t + LEAD_S;
      (sec.beats ?? [{ say: sec.narration }]).forEach((beat, i) => {
        const key = `slide-${sec.slide}-b${String(i + 1).padStart(2, "0")}`;
        const seg = timing.segments.find((s) => s.key === key);
        if (!seg) throw new Error(`no narration for ${key}; run the tts stage`);
        film.audio(`fx-a-${key}`, seg.audio, bt, seg.duration_s);
        for (const cue of beat.do ?? []) film.tl.push(...cueTweens(sec.slide, cue, bt, extras, film.glow));
        film.record.push({ kind: "beat", id: key, start_s: r3(bt), duration_s: r3(seg.duration_s), narration_s: seg.duration_s });
        bt += seg.duration_s + GAP;
      });
      const end = bt - GAP + PAD;
      // HyperFrames serves the film over http, where Chrome refuses file:// images: copy each into media/ (I12).
      const html = deck.slides.find((s) => s.id === sec.slide).html
        .replace(/(src|href)="(file:\/\/[^"]+)"/g, (_, attr, url) => {
          const f = fileURLToPath(url);
          return `${attr}="${film.put(f, `${createHash("sha256").update(f).digest("hex").slice(0, 12)}-${basename(f)}`)}"`;
        })
        .replace(/<\/section>\s*$/, `${extras.join("\n")}\n</section>`);
      film.clips.push(`<div id="fx-w-${sec.slide}" class="clip fx-slide" data-start="${r3(start)}" data-duration="${r3(end - start + XF_S)}" style="z-index:${film.z++}"><div id="fx-cam-${sec.slide}" class="fx-cam">\n${html}\n</div></div>`);
      if (start > 0) film.tl.push(`tl.fromTo("#fx-w-${sec.slide}", {opacity: 0}, {opacity: 1, duration: ${XF_S}, ease: "power1.inOut"}, ${r3(start)});`);
      if (sec.drift) film.tl.push(`tl.fromTo("#fx-cam-${sec.slide}", {scale: 1}, {scale: 1.03, duration: ${r3(end - start)}, ease: "none"}, ${r3(start)});`);
      film.record.push({ kind: "slide", id: sec.slide, start_s: r3(start), duration_s: r3(end - start), narration_s: r3(bt - GAP - start - LEAD_S) });
      t = end;
      if (!sec.demo) continue;
      const demo = loadSpec(specRelative(spec, sec.demo.spec), ctx.config);
      const dc = spec.demo_card;
      if (dc?.seconds) {
        card(film, `fx-card-${demo.id}`, dc.eyebrow, demo.title, t, dc.seconds + (dc.hold_into_demo_s ?? 0));
        t += dc.seconds;
      }
      t += placeDemo(film, t, join(runDir, `demo-${demo.id}`), demo, { outro: sec.demo.outro !== false, zooms: sec.demo.zooms, cardBefore: !!dc?.seconds });
    }
    const starts = Object.fromEntries(film.record.filter((r) => r.kind === "slide").map((r) => [r.id, r.start_s]));
    chapters = (spec.chapters ?? []).map((c, i, all) => ({ ...c, start: starts[c.from], end: i + 1 < all.length ? starts[all[i + 1].from] : undefined }));
  }
  const total = r3(t);
  let prog = "";
  if (chapters.length) {
    prog = `<div id="fx-prog"><div class="fx-track"></div><div id="fx-prog-fill"></div>${chapters.map((c, i) => `<p class="fx-chap" id="fx-chap-${i}" style="left:${((c.start / total) * 100).toFixed(3)}%">${esc(c.title)}</p><div class="fx-tick" style="left:${((c.start / total) * 100).toFixed(3)}%"></div>`).join("")}</div>`;
    film.tl.push(`tl.fromTo("#fx-prog-fill", {scaleX: 0}, {scaleX: 1, duration: ${total}, ease: "none"}, 0);`);
    chapters.forEach((c, i) => {
      film.tl.push(`tl.fromTo("#fx-chap-${i}", {opacity: 0.45}, {opacity: 1, duration: 0.3}, ${r3(c.start)});`);
      if (c.end !== undefined) film.tl.push(`tl.to("#fx-chap-${i}", {opacity: 0.45, duration: 0.3}, ${r3(c.end)});`);
    });
  }
  const gsapFile = join(ctx.dirs.installDir, "assets", "gsap.min.js");
  if (!existsSync(gsapFile)) throw new Error("GSAP is not installed: run demo-studio setup");
  const gsap = film.put(gsapFile);
  const fonts = fontFiles(film, deck?.families ?? [ctx.config.brand.fonts.heading, ctx.config.brand.fonts.body], ctx);
  const glowCss = film.glow.size ? `${[...film.glow].join(",\n  ")} { outline: calc(var(--glow, 0) * 5px) solid color-mix(in srgb, var(--accent) calc(var(--glow, 0) * 100%), transparent); outline-offset: 6px; }` : "";
  const html = `<!doctype html>
<html lang="en" data-resolution="landscape">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=1920, height=1080">
<!-- Generated by demo-studio compose from ${esc(spec._path ?? spec.id)}; edit the spec, not this file. -->
${fonts.map((f) => `<link rel="stylesheet" href="${f}">`).join("\n")}
<script src="${gsap}"></script>
<style>
${deck ? deck.css : brandVars(ctx.config)}
  html, body { margin: 0; width: 1920px; height: 1080px; overflow: hidden; background: var(--ink); }
  #fx-root { position: relative; width: 1920px; height: 1080px; overflow: hidden; }
${FILM_CSS}
  ${glowCss}
</style>
</head>
<body>
<div id="fx-root" data-composition-id="main" data-start="0" data-duration="${total}" data-width="1920" data-height="1080">
${film.clips.join("\n")}
${prog}
</div>
<script>
  const tl = gsap.timeline({ paused: true });
  ${RUNTIME}
  ${film.tl.join("\n  ")}
  window.__timelines["main"] = tl;
  tl.seek(0);
</script>
</body>
</html>
`;
  writeFileSync(join(dir, "index.html"), html);
  writeFileSync(join(dir, "hyperframes.json"), JSON.stringify({ paths: { blocks: "compositions", components: "compositions/components", assets: "assets" }, media: { autoProxy: true } }, null, 2) + "\n");
  writeFileSync(join(dir, "meta.json"), JSON.stringify({ id: spec.id, name: spec.id }, null, 2) + "\n");
  const timeline = { spec: spec._path ?? spec.id, total_s: total, items: film.record };
  writeFileSync(join(dir, "timeline.json"), JSON.stringify(timeline, null, 2) + "\n");
  return { dir, timeline };
}
