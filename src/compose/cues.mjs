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
 * Presentation cues → GSAP tweens (design §5.4; proven in the spike's v2). Selectors are scoped to the
 * slide's `<section id>`. HyperFrames seeks the timeline frame by frame, so nothing here may rely on callbacks:
 * count-ups use GSAP modifiers, positions for flows and zooms are function values measured at first render
 * (after fonts load). RUNTIME is the page-side helper code these tweens call.
 */
const r3 = (x) => Math.round(x * 1000) / 1000;
const js = (v) => JSON.stringify(v);
export const scoped = (slide, sel) => sel.split(",").map((s) => `#${slide} ${s.trim()}`).join(", ");

export const FX = {
  rise: [{ opacity: 0, y: 28 }, { opacity: 1, y: 0, duration: 0.6, ease: "power2.out" }],
  fade: [{ opacity: 0 }, { opacity: 1, duration: 0.5, ease: "power1.out" }],
  pop: [{ opacity: 0, scale: 0.85 }, { opacity: 1, scale: 1, duration: 0.45, ease: "back.out(1.6)" }],
  grow: [{ opacity: 0, scaleX: 0, transformOrigin: "left center" }, { opacity: 1, scaleX: 1, duration: 0.8, ease: "power2.out" }],
  draw: [{ opacity: 0, y: -12 }, { opacity: 1, y: 0, duration: 0.4, ease: "power2.out" }],
  ghost: [{ opacity: 0 }, { opacity: 0.3, duration: 0.5, ease: "power1.out" }],
};

/**
 * GSAP calls for one cue at time `at`. `extras` collects elements the cue needs on the slide (flow dots);
 * `glow` collects selectors that need the outline rule for focus/pulse.
 */
export function cueTweens(slide, cue, at, extras, glow = new Set()) {
  const S = (sel) => js(scoped(slide, sel));
  const t = r3(at);
  if (cue.in) { const [from, to] = FX[cue.fx ?? "rise"]; return [`tl.fromTo(${S(cue.in)}, ${js(from)}, ${js({ ...to, stagger: cue.stagger ?? 0 })}, ${t});`]; }
  if (cue.count) return [`countUp(${S(cue.count)}, ${t});`];
  if (cue.focus) { glow.add(scoped(slide, cue.focus)); return [`tl.to(${S(cue.focus)}, {"--glow": 1, duration: 0.4}, ${t});`]; }
  if (cue.unfocus) return [`tl.to(${S(cue.unfocus)}, {"--glow": 0, duration: 0.3}, ${t});`];
  if (cue.pulse) { glow.add(scoped(slide, cue.pulse)); return [`tl.fromTo(${S(cue.pulse)}, {"--glow": 0}, {"--glow": 1, duration: 0.35, yoyo: true, repeat: 1, stagger: 0.12}, ${t});`]; }
  if (cue.dim) return [`tl.to(${S(cue.dim)}, {opacity: 0.3, duration: 0.5}, ${t});`];
  if (cue.undim) return [`tl.to(${S(cue.undim)}, {opacity: 1, duration: 0.4}, ${t});`];
  if (cue.flow) {
    const id = `fx-dot-${slide}-${extras.length + 1}`; extras.push(`<div id="${id}" class="fx-dot"></div>`);
    const [a, b] = cue.flow.map((s) => js(scoped(slide, s)));
    return [`flow("#${id}", "#${slide}", ${a}, ${b}, ${t});`];
  }
  if (cue.zoom === "reset") return [`tl.to("#fx-cam-${slide}", {scale: 1, duration: 0.8, ease: "power2.inOut"}, ${t});`];
  if (cue.zoom) return [`zoomTo("#fx-cam-${slide}", "#${slide}", ${S(cue.zoom.to)}, ${cue.zoom.scale}, ${t});`];
  if (cue.zoomimg) {
    const z = cue.zoomimg;
    return [z.reset ? `tl.to(${S(z.sel)}, {scale: 1, duration: 0.8, ease: "power2.inOut"}, ${t});`
      : `tl.to(${S(z.sel)}, {scale: ${z.scale}, transformOrigin: "${z.at[0]}% ${z.at[1]}%", duration: 0.9, ease: "power2.inOut"}, ${t});`];
  }
  throw new Error(`unknown cue ${js(cue)}`);
}

/** Page-side helpers the tweens call. Plain functions on the timeline; no callbacks (seek suppresses them). */
export const RUNTIME = `
  function countUp(sel, at) {
    document.querySelectorAll(sel).forEach((el) => {
      const m = el.textContent.trim().match(/^([\\d,]+)(.*)$/); if (!m) return;
      const n = Number(m[1].replace(/,/g, "")), suffix = m[2];
      tl.fromTo(el, { textContent: 0 }, { textContent: n, duration: 1.2, ease: "power2.out", modifiers: { textContent: (v) => Math.round(v).toLocaleString("en-US") + suffix } }, at);
    });
  }
  function centre(slideSel, sel) {
    const s = document.querySelector(slideSel).getBoundingClientRect(), r = document.querySelector(sel).getBoundingClientRect(), k = s.width / 1920;
    return { x: (r.left - s.left + r.width / 2) / k, y: (r.top - s.top + r.height / 2) / k };
  }
  function flow(dot, slideSel, a, b, at) {
    tl.fromTo(dot, { opacity: 0, x: () => centre(slideSel, a).x, y: () => centre(slideSel, a).y }, { opacity: 1, duration: 0.15 }, at);
    tl.fromTo(dot, { x: () => centre(slideSel, a).x, y: () => centre(slideSel, a).y },
      { x: () => centre(slideSel, b).x, y: () => centre(slideSel, b).y, duration: 0.9, ease: "power1.inOut", immediateRender: false }, at + 0.1);
    tl.to(dot, { opacity: 0, duration: 0.2 }, at + 1.0);
  }
  function zoomTo(cam, slideSel, sel, scale, at) {
    tl.to(cam, { scale, transformOrigin: () => { const c = centre(slideSel, sel); return c.x + "px " + c.y + "px"; }, duration: 1.1, ease: "power2.inOut" }, at);
  }`;
