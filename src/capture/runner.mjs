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
 * The step runner (design §5.4, §6.4 timing rule): plays a spec's steps through drivers and holds each step
 * on screen at least as long as its narration plus 0.4 s. Drivers implement
 * `{act(action), expect(selector, {timeoutMs}), text()}`; `step.use` picks the driver for one step.
 */
import { parseRegex } from "./selectors.mjs";

export const BUFFER_S = 0.4;
export const LEAD_S = 0.3;
/** After its action, a step's result stays on screen at least this long (`settle_s` per step; final review I8). */
export const SETTLE_S = 1.0;

/** The timing rule: narration + 0.4 s, or `hold_min_s` when that is longer. */
export function floorFor(step, narration_s) {
  return Math.max(+(narration_s + BUFFER_S).toFixed(6), step.hold_min_s ?? 0);
}

/** Replace `{name}` with captured values; an unknown name throws. */
export function fill(text, vars) {
  return text.replace(/\{(\w+)\}/g, (_, k) => { if (!(k in vars)) throw new Error(`no value for {${k}} yet`); return vars[k]; });
}
const fillDeep = (v, vars) => typeof v === "string" ? fill(v, vars)
  : Array.isArray(v) ? v.map((x) => fillDeep(x, vars))
  : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, fillDeep(x, vars)])) : v;

/** Replace every secret (a value `save` wrote to a file) in `text` with "[saved]". */
export function redact(text, secrets) {
  let out = text;
  for (const s of secrets) out = out.split(s).join("[saved]");
  return out;
}
const secretsOf = (drivers) => new Set(Object.values(drivers).flatMap((d) => [...(d.secrets ?? [])]));

const realClock = { now: () => Date.now() / 1000, sleep: (ms) => new Promise((r) => setTimeout(r, ms)) };

/**
 * Run every step. Returns `[{key, caption, start_s, end_s, narration_s, floor_s, action_s, text}]` with times
 * relative to `t0` (the recording's start). `vars` is updated in place by `capture`.
 */
export async function runSteps({ spec, timing, drivers, vars, clock = realClock, t0, log = () => {}, onStep }) {
  const steps = [];
  const seg = (key) => timing.segments.find((s) => s.key === key);
  for (const [i, step] of spec.steps.entries()) {
    const key = `step-${String(i + 1).padStart(2, "0")}`;
    const narration_s = seg(key)?.duration_s ?? 0;
    const floor = floorFor(step, narration_s);
    const driver = drivers[step.use ?? spec.type];
    if (!driver) throw new Error(`${key}: no ${step.use ?? spec.type} driver in this capture`);
    onStep?.(step.use ?? spec.type);
    const start = clock.now();
    await clock.sleep(LEAD_S * 1000);
    try {
      for (const a of step.actions ?? [step.action]) await driver.act(fillDeep(a, vars));
      if (step.expect) await driver.expect(fillDeep(step.expect, vars), { timeoutMs: (step.expect.timeout_s ?? 30) * 1000 });
    } catch (e) { e.message = redact(`${key} (${step.caption}): ${e.message}`, secretsOf(drivers)); throw e; }
    const saved = Object.values(drivers).flatMap((d) => d.takeSaved?.() ?? []);
    const text = redact(await driver.text().catch(() => ""), secretsOf(drivers));
    for (const [name, re] of Object.entries(step.capture ?? {})) {
      const m = text.match(parseRegex(re));
      if (!m) throw new Error(`${key} (${step.caption}): could not capture ${name} with ${re}`);
      vars[name] = m[1] ?? m[0];
    }
    const acted = clock.now() - start;
    const hold = Math.max(floor - acted, step.settle_s ?? SETTLE_S);
    if (hold > 0) await clock.sleep(hold * 1000);
    const end = clock.now();
    steps.push({ key, caption: step.caption, driver: step.use ?? spec.type, start_s: +(start - t0).toFixed(3), end_s: +(end - t0).toFixed(3), narration_s, floor_s: floor, action_s: +acted.toFixed(3), ...(saved.length ? { saved } : {}), text });
    log(`${key} action ${acted.toFixed(2)} s, floor ${floor.toFixed(2)} s`);
  }
  // A value on screen before it was saved (the step that showed the token) is in earlier steps' text too.
  const secrets = secretsOf(drivers);
  if (secrets.size) for (const s of steps) s.text = redact(s.text, secrets);
  const outro = seg("outro");
  if (spec.outro && outro) {
    const s = clock.now();
    await clock.sleep((outro.duration_s + BUFFER_S) * 1000);
    steps.push({ key: "outro", caption: spec.outro.caption, start_s: +(s - t0).toFixed(3), end_s: +(clock.now() - t0).toFixed(3), narration_s: outro.duration_s, floor_s: outro.duration_s + BUFFER_S, action_s: 0, text: "" });
  }
  return steps;
}
