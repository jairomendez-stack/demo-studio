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
 * The edit stage (design §5.6): long waits are recorded in real time and fast-forwarded here. A step with
 * `edit: {fit_s}` is squeezed to that length, `edit: {speedup}` divides its time; if the result is shorter
 * than the step's narration floor, its last frame is held up to the floor (the timing rule still holds).
 * Writes edited.mp4 and edited.json (steps retimed, `fastforwards` for the overlay compose draws). Without
 * edits they are copies of capture.*.
 */
import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { run, toolPath, pinned } from "./sys.mjs";

/**
 * Plan the retiming. `edits` maps step keys to `{fit_s} | {speedup}`. Returns `{segments:[{from,to,factor,pad}],
 * remap(t)}` where segments cover [0, total] in original time and `remap` gives the edited time.
 */
export function planEdit(steps, edits, total) {
  const segments = [];
  let cursor = 0;
  for (const s of steps) {
    const e = edits[s.key];
    if (!e) continue;
    if (s.start_s > cursor) segments.push({ from: cursor, to: s.start_s, factor: 1, pad: 0 });
    const len = s.end_s - s.start_s;
    // Never slower than real time: a fit_s longer than the wait leaves the step as recorded (review M1).
    const factor = Math.max(1, e.fit_s ? len / e.fit_s : e.speedup);
    const squeezed = len / factor;
    segments.push({ from: s.start_s, to: s.end_s, factor, pad: Math.max(0, s.floor_s - squeezed), key: s.key });
    cursor = s.end_s;
  }
  if (cursor < total || !segments.length) segments.push({ from: cursor, to: total, factor: 1, pad: 0 });
  const remap = (t) => {
    let out = 0;
    for (const g of segments) {
      if (t <= g.from) break;
      const inside = Math.min(t, g.to) - g.from;
      out += inside / g.factor + (t >= g.to ? g.pad : 0);
    }
    return +out.toFixed(6);
  };
  return { segments, remap };
}

/** Run the edit stage for a captured spec. */
export async function edit(spec, runDir, ctx) {
  const cap = JSON.parse(readFileSync(join(runDir, "capture.json"), "utf8"));
  const edits = Object.fromEntries((spec.steps ?? []).map((s, i) => [`step-${String(i + 1).padStart(2, "0")}`, s.edit]).filter(([, e]) => e && (e.fit_s || e.speedup)));
  const src = join(runDir, "capture.mp4"), out = join(runDir, "edited.mp4");
  if (!Object.keys(edits).length) {
    copyFileSync(src, out);
    writeFileSync(join(runDir, "edited.json"), JSON.stringify({ ...cap, fastforwards: [] }, null, 2) + "\n");
    return;
  }
  const total = cap.steps.at(-1).end_s;
  const { segments, remap } = planEdit(cap.steps, edits, total);
  // One trim per segment, retimed, the last frame held for `pad`, then concatenated.
  // tpad needs a constant frame rate, so it comes after fps (before it, the hold is silently dropped).
  const parts = segments.map((g, i) => `[0:v]trim=start=${g.from}:end=${g.to},setpts=(PTS-STARTPTS)/${g.factor},fps=30${g.pad > 0 ? `,tpad=stop_mode=clone:stop_duration=${g.pad.toFixed(3)}` : ""}[v${i}]`);
  const graph = `${parts.join(";")};${segments.map((_, i) => `[v${i}]`).join("")}concat=n=${segments.length}:v=1:a=0,format=yuv420p[out]`;
  const [cmd, args] = pinned(toolPath("ffmpeg"), ["-hide_banner", "-loglevel", "error", "-y", "-i", src, "-filter_complex", graph, "-map", "[out]", "-c:v", "libx264", "-crf", "16", "-preset", "medium", out], ctx.config.cpu, ctx.env);
  await run(cmd, args);
  const steps = cap.steps.map((s) => ({ ...s, start_s: remap(s.start_s), end_s: remap(s.end_s) }));
  for (const s of steps) if (s.end_s - s.start_s + 1e-3 < s.floor_s) throw new Error(`timing rule broken after edit: ${s.key}`);
  const fastforwards = segments.filter((g) => g.factor > 1).map((g) => ({ key: g.key, from: remap(g.from), to: +(remap(g.to) - g.pad).toFixed(6), real_s: +(g.to - g.from).toFixed(3), factor: +g.factor.toFixed(3), overlay: edits[g.key]?.overlay ?? "clock" }));
  writeFileSync(join(runDir, "edited.json"), JSON.stringify({ ...cap, steps, fastforwards }, null, 2) + "\n");
}
