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
 * Kokoro TTS through HyperFrames' `tts` command (design §4, §5.10). HyperFrames runs isolated from $HOME
 * (childEnv) and under the CPU limit. Text goes through a file: `--text-file /dev/stdin` fails (spike NOTES).
 */
import { writeFileSync, existsSync, mkdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";
import { run, pinned, toolPath } from "../sys.mjs";

export const MODEL = "kokoro-v1.0";

const MODEL_FILES = { models: "kokoro-v1.0.onnx", voices: "voices-v1.0.bin" };
/** The shared copy of the Kokoro model (on /share on the cluster, so every node finds it). */
export const sharedModelDir = (ctx) => join(ctx.dirs.installDir, "models", "kokoro");
/** HyperFrames' node-local model cache. */
const nodeModelDir = (ctx, sub) => join(ctx.env.HYPERFRAMES_CACHE_DIR, "tts", sub);

/** Copy the shared model into this node's HyperFrames cache when it is missing there. */
export function seedModel(ctx) {
  for (const [sub, file] of Object.entries(MODEL_FILES)) {
    const src = join(sharedModelDir(ctx), file), dst = join(nodeModelDir(ctx, sub), file);
    if (!existsSync(dst) && existsSync(src)) { mkdirSync(nodeModelDir(ctx, sub), { recursive: true }); copyFileSync(src, dst); }
  }
}

/** After HyperFrames downloaded the model (setup), keep a shared copy for other nodes. */
export function keepModel(ctx) {
  mkdirSync(sharedModelDir(ctx), { recursive: true });
  for (const [sub, file] of Object.entries(MODEL_FILES)) {
    const src = join(nodeModelDir(ctx, sub), file), dst = join(sharedModelDir(ctx), file);
    if (!existsSync(src)) throw new Error(`HyperFrames did not download ${file}`);
    if (!existsSync(dst)) copyFileSync(src, dst);
  }
}

/** Synthesise `text` to `out` (WAV). */
export async function speak(text, { voice, speed }, out, ctx) {
  seedModel(ctx);
  const textFile = `${out}.txt`;
  writeFileSync(textFile, text);
  const [cmd, args] = pinned(toolPath("hyperframes"), ["tts", "--text-file", textFile, "--voice", voice, "--speed", String(speed), "-o", out, "--json"], ctx.config.cpu, ctx.env);
  await run(cmd, args, { env: { ...ctx.env, HOME: join(ctx.dirs.workDir, "home") } });
}

/** All voices of the installed model (54 for v1.0; the HyperFrames CLI lists only 12). */
export async function listVoices(ctx) {
  const model = join(sharedModelDir(ctx), MODEL_FILES.models), voices = join(sharedModelDir(ctx), MODEL_FILES.voices);
  if (!existsSync(model) || !existsSync(voices)) throw new Error("no Kokoro model yet: run demo-studio setup");
  const py = "import sys,json\nfrom kokoro_onnx import Kokoro\nprint(json.dumps(sorted(Kokoro(sys.argv[1], sys.argv[2]).get_voices())))";
  const r = await run(join(ctx.dirs.installDir, "venv", "bin", "python"), ["-c", py, model, voices], { env: ctx.env });
  return JSON.parse(r.stdout.trim().split("\n").at(-1));
}

/** Make sure a folder exists and return it. */
export const ensure = (d) => (mkdirSync(d, { recursive: true }), d);
