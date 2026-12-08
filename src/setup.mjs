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
import { copyFileSync, existsSync, mkdirSync, writeFileSync, chmodSync, readFileSync, readdirSync, statSync, rmSync, cpSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join } from "node:path";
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

/** With the Slurm executor on the cluster, the install must be on /share: jobs run on other nodes (review M9). */
export function checkInstallForSlurm(dirs, kind) {
  if (kind === "slurm" && dirs.cluster && !dirs.installDir.startsWith("/share/"))
    throw new CliError(`install_dir ${dirs.installDir} is node-local, but Slurm jobs run on other nodes: put it on /share or set executor: local`);
}

/** A hash of the tool's own files (bin, src, templates, package-lock): changes whenever the code does. */
export function appStamp() {
  const h = createHash("sha256");
  const walk = (d) => { for (const n of readdirSync(d).sort()) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else h.update(p.slice(ROOT.length)).update(readFileSync(p)); } };
  for (const d of ["bin", "src", "templates"]) walk(join(ROOT, d));
  h.update(readFileSync(join(ROOT, "package-lock.json")));
  return h.digest("hex").slice(0, 16);
}

/** The shared copy of the tool that Slurm jobs run (contractor nodes do not see /home). */
export function appCli(ctx) {
  const app = join(ctx.dirs.installDir, "app");
  const stamp = join(app, ".stamp");
  if (!existsSync(stamp) || readFileSync(stamp, "utf8").trim() !== appStamp()) throw new Error(`the shared copy of the tool in ${app} is missing or out of date: run demo-studio setup`);
  return join(app, "bin", "demo-studio.mjs");
}

/** Copy the tool (with node_modules) to <installDir>/app when its stamp changed. */
export function installApp(ctx, say = () => {}) {
  const app = join(ctx.dirs.installDir, "app"), stamp = appStamp();
  if (existsSync(join(app, ".stamp")) && readFileSync(join(app, ".stamp"), "utf8").trim() === stamp) return;
  say(`copying the tool to ${app} (Slurm jobs run this copy)`);
  rmSync(app, { recursive: true, force: true }); mkdirSync(app, { recursive: true });
  for (const n of ["bin", "src", "templates", "node_modules", "package.json", "package-lock.json", "LICENSE_HEADER"]) cpSync(join(ROOT, n), join(app, n), { recursive: true, verbatimSymlinks: true });
  writeFileSync(join(app, ".stamp"), stamp + "\n");
}

/**
 * The browser HyperFrames renders with, copied into the shared install so no render ever downloads it (final
 * review C1: each Slurm job on a fresh node downloaded chrome-headless-shell into its cache).
 */
export async function installBrowser(ctx, say = () => {}) {
  const dest = join(ctx.dirs.installDir, "browser");
  if (existsSync(join(dest, "chrome-headless-shell"))) return;
  say("downloading the render browser once (chrome-headless-shell)");
  const env = { ...ctx.env, HOME: join(ctx.dirs.workDir, "home") };
  delete env.HYPERFRAMES_BROWSER_PATH;
  await run(toolPath("hyperframes"), ["browser", "ensure"], { env });
  const bin = (await run(toolPath("hyperframes"), ["browser", "path"], { env })).stdout.trim().split("\n").find((l) => l.startsWith("/"));
  if (!bin || !existsSync(bin)) throw new CliError("hyperframes did not report its browser path");
  rmSync(dest, { recursive: true, force: true });
  cpSync(dirname(bin), dest, { recursive: true });
}

export async function setup(ctx) {
  const { dirs, env } = ctx;
  const say = (s) => console.log(`setup: ${s}`);
  checkInstallForSlurm(dirs, await (await import("./exec/index.mjs")).executorKind(ctx.config));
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
  await installBrowser(ctx, say);
  installApp(ctx, say);
  say("done; run demo-studio doctor");
}

export function register(program) {
  program.command("setup").description("install the runtime pieces (Python venv, Kokoro model, ffmpeg, GSAP, fonts)")
    .option("--project <dir>", "project directory", ".")
    .action(async (opts) => setup((await import("./context.mjs")).makeContext(opts.project)));
}
