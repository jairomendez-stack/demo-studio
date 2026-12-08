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
import { writeFileSync, existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { run, pinned, toolPath } from "../sys.mjs";

export const MODEL = "kokoro-v1.0";

/** Synthesise `text` to `out` (WAV). */
export async function speak(text, { voice, speed }, out, ctx) {
  const textFile = `${out}.txt`;
  writeFileSync(textFile, text);
  const [cmd, args] = pinned(toolPath("hyperframes"), ["tts", "--text-file", textFile, "--voice", voice, "--speed", String(speed), "-o", out, "--json"], ctx.config.cpu);
  await run(cmd, args, { env: { ...ctx.env, HOME: join(ctx.dirs.workDir, "home") } });
}

/** All voices of the installed model (54 for v1.0; the HyperFrames CLI lists only 12). */
export async function listVoices(ctx) {
  const models = join(ctx.dirs.installDir, "hyperframes", "tts");
  const find = (sub, ext) => { const d = join(models, sub); return existsSync(d) ? readdirSync(d).filter((f) => f.endsWith(ext)).map((f) => join(d, f))[0] : undefined; };
  const model = find("models", ".onnx"), voices = find("voices", ".bin");
  if (!model || !voices) throw new Error("no Kokoro model yet: run demo-studio setup");
  const py = "import sys,json\nfrom kokoro_onnx import Kokoro\nprint(json.dumps(sorted(Kokoro(sys.argv[1], sys.argv[2]).get_voices())))";
  const r = await run(join(ctx.dirs.installDir, "venv", "bin", "python"), ["-c", py, model, voices], { env: ctx.env });
  return JSON.parse(r.stdout.trim().split("\n").at(-1));
}

/** Make sure a folder exists and return it. */
export const ensure = (d) => (mkdirSync(d, { recursive: true }), d);
