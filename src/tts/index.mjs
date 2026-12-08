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
 * The narration stage (design §6.4 step 4, "TTS first"): one WAV per segment, mastered, measured with
 * ffprobe, cached by (text, voice, speed, model) so an unchanged line is never re-synthesised and a re-run is
 * byte-identical (proven in the spike). Writes `<runDir>/tts/<key>.wav` and `<runDir>/timing.json`.
 */
import { copyFileSync, existsSync, rmSync, writeFileSync, renameSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { segments } from "../spec/load.mjs";
import { run, toolPath, probeDuration } from "../sys.mjs";
import { masterChain } from "./master.mjs";
import { speak, listVoices, ensure, MODEL } from "./kokoro.mjs";
import { CliError } from "../cli.mjs";

/** sha256 of the inputs that decide the audio, 16 hex characters. */
export function cacheKey(text, voice, speed, model) {
  return createHash("sha256").update(JSON.stringify([text, voice, speed, model])).digest("hex").slice(0, 16);
}

/**
 * Fill a cache file atomically: `synth` writes a temporary file that is renamed into place only when complete,
 * so a killed job never leaves a truncated WAV that every later run would reuse (final review I5).
 */
export async function cachedSynth(target, synth) {
  if (existsSync(target)) return target;
  const tmp = `${target}.tmp.${process.pid}.wav`;
  try { await synth(tmp); renameSync(tmp, target); } finally { rmSync(tmp, { force: true }); }
  return target;
}

/** Everything the narration stage needs, without the project: a Slurm job reads it from the run dir. */
export function ttsRequest(spec) {
  const { voice, speed, master } = spec.narration;
  return { voice, speed, model: MODEL, master: masterChain(master), segments: segments(spec) };
}

/** Synthesise every segment of a spec; returns the timing object also written to timing.json. */
export async function synthesize(spec, runDir, ctx) {
  ensure(runDir);
  const req = ttsRequest(spec);
  writeFileSync(join(runDir, "tts-request.json"), JSON.stringify(req, null, 2) + "\n");
  return runTts(req, runDir, ctx);
}

/** The narration stage proper: one mastered, measured WAV per segment of `req`. */
export async function runTts(req, runDir, ctx) {
  const { voice, speed, master: chain } = req;
  const cache = ensure(join(ctx.dirs.runsDir, "_narration-cache"));
  const out = join(runDir, "tts");
  rmSync(out, { recursive: true, force: true });
  ensure(out);
  const timing = { voice, speed, model: MODEL, master: chain, segments: [] };
  for (const seg of req.segments) {
    const raw = join(cache, `${cacheKey(seg.narration, voice, speed, MODEL)}.wav`);
    await cachedSynth(raw, (tmp) => speak(seg.narration, { voice, speed }, tmp, ctx));
    const wav = join(out, `${seg.key}.wav`);
    if (chain) await run(toolPath("ffmpeg"), ["-hide_banner", "-loglevel", "error", "-y", "-i", raw, "-af", chain, "-c:a", "pcm_s16le", wav]);
    else copyFileSync(raw, wav);
    timing.segments.push({ key: seg.key, caption: seg.caption, narration: seg.narration, audio: wav, duration_s: await probeDuration(wav) });
  }
  timing.total_s = timing.segments.reduce((t, s) => t + s.duration_s, 0);
  writeFileSync(join(runDir, "timing.json"), JSON.stringify(timing, null, 2) + "\n");
  return timing;
}

export function register(program) {
  program.command("voices").description("list the voices of the installed model, or render a sample")
    .option("--sample <voice>", "write a sample WAV of this voice")
    .option("--project <dir>", "project directory", ".")
    .action(async (opts) => {
      const { makeContext } = await import("../context.mjs");
      const ctx = makeContext(opts.project);
      const voices = await listVoices(ctx);
      if (!opts.sample) return console.log(voices.join("\n"));
      if (!voices.includes(opts.sample)) throw new CliError(`unknown voice ${opts.sample}`, 2);
      const f = join(ensure(join(ctx.dirs.runsDir, "_voices")), `${opts.sample}.wav`);
      await speak("This is how this voice sounds in a Demo Studio video.", { voice: opts.sample, speed: ctx.config.narration.speed }, f, ctx);
      console.log(f);
    });
}
