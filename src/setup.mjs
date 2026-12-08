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
 * `demo-studio setup` (design §5.2): install the runtime pieces into the install dir, idempotently: a Python
 * venv with Kokoro (pinned), ffmpeg/ffprobe copied next to it, GSAP and the brand fonts for offline renders,
 * and the Kokoro model (downloaded by HyperFrames on first use, SHA-pinned by it).
 */
import { copyFileSync, existsSync, mkdirSync, writeFileSync, chmodSync, readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { run, toolPath } from "./sys.mjs";
import { realProbe, findPython } from "./doctor.mjs";
import { speak, keepModel } from "./tts/kokoro.mjs";
import { CliError } from "./cli.mjs";

const PIP = ["kokoro-onnx==0.6.1", "soundfile==0.14.0"];
const ROOT = new URL("../", import.meta.url).pathname;
// A browser user agent: Google Fonts serves woff2 only to browsers it recognises.
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";

/** Download Google Fonts families into <install>/fonts/<family>.css + woff2 files with local URLs. */
export async function fetchFonts(families, fontsDir) {
  mkdirSync(fontsDir, { recursive: true });
  for (const fam of families) {
    const css = join(fontsDir, `${fam.replace(/\s+/g, "-")}.css`);
    if (existsSync(css)) continue;
    const url = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(fam)}:wght@300..700&display=swap`;
    const res = await fetch(url, { headers: { "User-Agent": UA } });
    if (!res.ok) { console.warn(`font ${fam}: not on Google Fonts (${res.status}); using system fonts`); continue; }
    let text = await res.text();
    for (const m of [...text.matchAll(/url\((https:[^)]+\.woff2)\)/g)]) {
      const name = createHash("sha256").update(m[1]).digest("hex").slice(0, 16) + ".woff2";
      writeFileSync(join(fontsDir, name), Buffer.from(await (await fetch(m[1])).arrayBuffer()));
      text = text.replace(m[1], name);
    }
    writeFileSync(css, text);
  }
}

export async function setup(ctx) {
  const { dirs, env } = ctx;
  const say = (s) => console.log(`setup: ${s}`);
  for (const d of ["bin", "assets", "fonts"]) mkdirSync(join(dirs.installDir, d), { recursive: true });
  const venv = join(dirs.installDir, "venv");
  if (!existsSync(join(venv, "bin", "python"))) {
    const py = await findPython(realProbe(ctx).pythons);
    if (!py) throw new CliError("no Python >= 3.10 found; install one, then run setup again");
    say(`creating ${venv} with ${py}`);
    await run(py, ["-m", "venv", venv], { env });
  }
  say(`pip install ${PIP.join(" ")}`);
  await run(join(venv, "bin", "pip"), ["install", "-q", ...PIP], { env });
  for (const t of ["ffmpeg", "ffprobe"]) {
    const dst = join(dirs.installDir, "bin", t);
    if (!existsSync(dst)) { copyFileSync(toolPath(t), dst); chmodSync(dst, 0o755); }
  }
  const gsap = join(ROOT, "node_modules", "gsap", "dist", "gsap.min.js");
  copyFileSync(gsap, join(dirs.installDir, "assets", "gsap.min.js"));
  writeFileSync(join(dirs.installDir, "assets", "gsap.min.js.sha256"), createHash("sha256").update(readFileSync(gsap)).digest("hex") + "\n");
  const fams = [...new Set(Object.values(ctx.config.brand.fonts))];
  say(`fonts: ${fams.join(", ")}`);
  await fetchFonts(fams, join(dirs.installDir, "fonts"));
  say("warming the Kokoro model (downloads it once)");
  mkdirSync(join(dirs.workDir, "setup"), { recursive: true });
  await speak("Setup check.", { voice: ctx.config.narration.voice, speed: 1 }, join(dirs.workDir, "setup", "check.wav"), ctx);
  keepModel(ctx);
  say("done; run demo-studio doctor");
}

export function register(program) {
  program.command("setup").description("install the runtime pieces (Python venv, Kokoro model, ffmpeg, GSAP, fonts)")
    .option("--project <dir>", "project directory", ".")
    .action(async (opts) => setup((await import("./context.mjs")).makeContext(opts.project)));
}
