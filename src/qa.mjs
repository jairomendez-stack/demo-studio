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
 * QA (design §5.7, §8): hard checks fail the run (format, audio, duration in target, no black stretch, timing
 * rule, PDF pages); warnings never do (long silences, loudness, sensitive data). Sensitive data is searched in
 * the page or terminal text of every step (not pixels): emails, long tokens, the config's extra patterns, and
 * the values of `terminal.secret_env` variables, which are reported by name only.
 * Writes <outDir>/qa-report.md and <outDir>/frames/ (one frame per timeline item, for review).
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { run, toolPath } from "./sys.mjs";

const BUILTIN = [["email", /[\w.+-]+@[\w-]+(\.[\w-]+)+/], ["token", /\b[A-Za-z0-9_-]{32,}\b/]];

/** `["<label> <step>: <what>"]` for every step text that matches. */
export function sensitiveFindings(runs, { patterns = [], secrets = {} } = {}) {
  const tests = [...BUILTIN, ...patterns.map((p) => [`/${p}/`, new RegExp(p)])];
  const out = [];
  for (const { label, dir } of runs) {
    const tdir = join(dir, "text");
    if (!existsSync(tdir)) continue;
    for (const f of readdirSync(tdir).sort()) {
      const text = readFileSync(join(tdir, f), "utf8"), step = f.replace(/\.txt$/, "");
      for (const [what, re] of tests) if (re.test(text)) out.push(`${label} ${step}: ${what}`);
      for (const [name, value] of Object.entries(secrets)) if (value && text.includes(value)) out.push(`${label} ${step}: the value of ${name}`);
    }
  }
  return out;
}

/** One image of all review frames, four across (review M11). */
export async function contactSheet(framesDir, out) {
  const n = readdirSync(framesDir).filter((f) => f.endsWith(".png")).length;
  if (!n) return;
  await run(toolPath("ffmpeg"), ["-hide_banner", "-loglevel", "error", "-y", "-pattern_type", "glob", "-i", join(framesDir, "*.png"),
    "-vf", `scale=480:-1,tile=4x${Math.ceil(n / 4)}:padding=4`, "-frames:v", "1", out]);
}

const TARGETS = { short: [0, 60], medium: [60, 180], long: [180, Infinity] };

export async function qa(spec, runDir, outDir, ctx, { runs = [] } = {}) {
  const video = join(outDir, "video.mp4");
  const checks = [], warnings = [];
  const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });
  const ff = (args) => run(toolPath("ffmpeg"), ["-hide_banner", ...args]).then((r) => r.stderr, (e) => e.result?.stderr ?? "");
  const p = JSON.parse((await run(toolPath("ffprobe"), ["-v", "error", "-show_streams", "-show_format", "-of", "json", video])).stdout);
  const v = p.streams.find((s) => s.codec_type === "video"), a = p.streams.find((s) => s.codec_type === "audio");
  const dur = Number(p.format.duration);
  check("Video codec and size", v?.codec_name === "h264" && v.width === 1920 && v.height === 1080, `${v?.codec_name} ${v?.width}x${v?.height}`);
  check("Frame rate", v?.r_frame_rate === "30/1", v?.r_frame_rate);
  check("Narration audio present", a?.codec_name === "aac", a ? `${a.codec_name} ${a.sample_rate} Hz` : "none");
  if (spec.target_length_min) check("Duration within target", Math.abs(dur - spec.target_length_min * 60) <= 60, `${(dur / 60).toFixed(2)} min (target ${spec.target_length_min} ± 1 min)`);
  else if (TARGETS[spec.target_length]) { const [lo, hi] = TARGETS[spec.target_length]; check("Duration within target", dur >= lo && dur <= hi + 15, `${dur.toFixed(1)} s (${spec.target_length})`); }
  const black = [...(await ff(["-i", video, "-vf", "blackdetect=d=1:pix_th=0.05", "-an", "-f", "null", "-"])).matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)];
  check("No black stretch over 1 s", !black.length, black.map((m) => `${m[1]}–${m[2]} s`).join(", ") || "none");
  const tl = JSON.parse(readFileSync(join(runDir, "film", "timeline.json"), "utf8"));
  const short = tl.items.filter((i) => i.duration_s + 1e-3 < i.narration_s);
  check("Timing rule: nothing shorter than its narration", !short.length, short.map((i) => i.id ?? `${i.demo} ${i.key}`).join(", ") || `${tl.items.length} items`);
  if (spec.type === "presentation") {
    const pages = (readFileSync(join(outDir, "slides.pdf"), "latin1").match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    check("PDF has one page per slide", pages === spec.sections.length, `${pages} pages, ${spec.sections.length} slides`);
  }
  const sil = [...(await ff(["-i", video, "-af", "silencedetect=n=-45dB:d=3", "-vn", "-f", "null", "-"])).matchAll(/silence_start: ([\d.]+)[\s\S]*?silence_duration: ([\d.]+)/g)];
  if (sil.length) warnings.push(`Silences over 3 s: ${sil.map((m) => `${(+m[1]).toFixed(1)} s (${(+m[2]).toFixed(1)} s)`).join(", ")}`);
  const lufs = +((await ff(["-i", video, "-af", "ebur128", "-vn", "-f", "null", "-"])).match(/I:\s+(-?[\d.]+) LUFS\s*\n\s*Threshold/)?.[1]);
  if (!(Math.abs(lufs + 16) <= 2)) warnings.push(`Integrated loudness ${lufs} LUFS (aim −16)`);
  const secrets = Object.fromEntries((ctx.config.terminal.secret_env ?? []).map((n) => [n, process.env[n]]));
  for (const f of sensitiveFindings(runs, { patterns: ctx.config.sensitive_patterns, secrets })) warnings.push(`Sensitive data: ${f}`);
  const fdir = join(outDir, "frames"); rmSync(fdir, { recursive: true, force: true }); mkdirSync(fdir, { recursive: true });
  for (const [n, i] of tl.items.entries()) {
    const at = i.kind === "slide" ? i.start_s + i.duration_s / 2 : i.start_s + Math.max(0, i.duration_s - 0.5);
    await ff(["-loglevel", "error", "-y", "-ss", at.toFixed(2), "-i", video, "-frames:v", "1", "-vf", "scale=960:-1", join(fdir, `${String(n + 1).padStart(3, "0")}-${i.id ?? `${i.demo}-${i.key}`}.png`)]);
  }
  await contactSheet(fdir, join(outDir, "contact.png"));
  const failed = checks.filter((c) => !c.ok);
  const report = `# QA report: ${spec.id}\n\nResult: **${failed.length ? "FAIL" : "PASS"}** (${checks.length - failed.length}/${checks.length} hard checks), ${warnings.length} warning(s).\n\n` +
    `| Check | Result | Detail |\n|---|---|---|\n${checks.map((c) => `| ${c.name} | ${c.ok ? "pass" : "**FAIL**"} | ${c.detail} |`).join("\n")}\n\n` +
    `## Warnings\n\n${warnings.map((w) => `- ${w}`).join("\n") || "None."}\n\nFrames for review: \`frames/\` (one per step, beat or slide), all on one page in \`contact.png\`.\n`;
  writeFileSync(join(outDir, "qa-report.md"), report);
  return { pass: !failed.length, checks, warnings };
}
