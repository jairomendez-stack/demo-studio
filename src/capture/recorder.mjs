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
 * The recorder (design §5.5, proven in the spike): Chrome's DevTools screencast sends a JPEG only when the
 * page changes, each with its own timestamp, so text stays sharp and timing is exact; an idle hour costs
 * almost nothing. Frames become a constant-30-fps H.264 video with ffmpeg's concat demuxer.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { run, toolPath } from "../sys.mjs";

/** Records one page. `start(dir)` begins, `stop()` returns `{frames:[{file,t}], t0, tEnd}` (seconds). */
export class Recorder {
  constructor(page, { size = [1920, 1080], quality = 92 } = {}) { this.page = page; this.size = size; this.quality = quality; }

  async start(dir) {
    rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
    this.frames = []; this.dir = dir;
    this.cdp = await this.page.context().newCDPSession(this.page);
    this.cdp.on("Page.screencastFrame", async (f) => {
      const file = join(dir, `f${String(this.frames.length).padStart(6, "0")}.jpg`);
      this.frames.push({ file, t: f.metadata.timestamp });
      writeFileSync(file, Buffer.from(f.data, "base64"));
      await this.cdp.send("Page.screencastFrameAck", { sessionId: f.sessionId }).catch(() => {});
    });
    await this.cdp.send("Page.startScreencast", { format: "jpeg", quality: this.quality, maxWidth: this.size[0], maxHeight: this.size[1], everyNthFrame: 1 });
    this.t0 = Date.now() / 1000;
    return this.t0;
  }

  async stop() {
    await this.cdp.send("Page.stopScreencast").catch(() => {});
    await this.cdp.detach().catch(() => {});
    return { frames: this.frames, t0: this.t0, tEnd: Date.now() / 1000 };
  }
}

const quote = (f) => `'${f.replace(/'/g, "'\\''")}'`;

/**
 * The concat-demuxer list: each frame lasts until the next (the last until tEnd); `offset` is the time before
 * the first frame, padded with that frame. The last file is listed twice so its duration is honoured.
 */
export function concatList(frames, t0, tEnd) {
  const lines = frames.map((f, i) => `file ${quote(f.file)}\nduration ${+(((frames[i + 1]?.t ?? tEnd) - Math.max(f.t, t0))).toFixed(4)}`);
  return { list: `${lines.join("\n")}\nfile ${quote(frames.at(-1).file)}\n`, offset: Math.max(0, frames[0].t - t0) };
}

/** Write `out` (H.264, yuv420p, constant fps) from recorded frames. */
export async function framesToVideo({ frames, t0, tEnd }, out, { fps = 30, size = [1920, 1080] } = {}) {
  if (!frames.length) throw new Error("no frames were recorded");
  const { list, offset } = concatList(frames, t0, tEnd);
  const listFile = `${out}.frames.txt`;
  writeFileSync(listFile, list);
  const [w, h] = size;
  await run(toolPath("ffmpeg"), ["-hide_banner", "-loglevel", "error", "-y", "-f", "concat", "-safe", "0", "-i", listFile,
    "-vf", `tpad=start_duration=${offset.toFixed(3)}:start_mode=clone,fps=${fps},scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,format=yuv420p`,
    "-c:v", "libx264", "-crf", "16", "-preset", "medium", out]);
}
