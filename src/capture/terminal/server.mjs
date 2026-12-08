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
 * The terminal server (design §5.5): the configured shell under node-pty, served as an xterm.js page over a
 * WebSocket, both bound to 127.0.0.1 on a random port and guarded by a random token. The shell is the
 * user's real environment (plus `terminal.env`, TMPDIR in the work dir); it runs only what the spec types.
 * `close()` kills the whole session, background jobs included.
 */
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import pty from "node-pty";
import { WebSocketServer } from "ws";

const ROOT = new URL("../../../", import.meta.url).pathname;
const XTERM = join(ROOT, "node_modules", "@xterm", "xterm");
// Bash runs PROMPT_COMMAND before every prompt: report the last exit code to the page (OSC 1337).
const PROMPT_HOOK = `printf '\\033]1337;DSExit=%s\\007' "$?"`;

/** Start the shell and its page. Returns `{url, token, pid, close()}`. */
export async function startPty(ctx) {
  const { config, dirs } = ctx;
  const t = config.terminal;
  const token = randomBytes(32).toString("hex");
  const shell = pty.spawn(t.shell[0], t.shell.slice(1), {
    name: "xterm-256color", cols: t.size.cols, rows: t.size.rows, cwd: resolve(config._dir, t.cwd),
    env: { ...process.env, TMPDIR: dirs.tmpDir, TERM: "xterm-256color", ...t.env, PROMPT_COMMAND: PROMPT_HOOK },
  });
  const pending = []; const clients = new Set();
  shell.onData((d) => { if (clients.size) for (const c of clients) c.send(d); else pending.push(d); });

  const c = config.brand.colors;
  const page = readFileSync(join(ROOT, "templates", "terminal.html"), "utf8")
    .replaceAll("__TOKEN__", token)
    .replace("__CONFIG__", JSON.stringify({ cols: t.size.cols, rows: t.size.rows, fontFamily: `'${t.font.family}', monospace`, fontSize: t.font.size,
      background: c.ink, foreground: c.paper, cursor: c.accent, edge: c.accent_2 ?? c.accent }));
  const files = { "/": ["text/html", () => page], "/xterm.js": ["text/javascript", () => readFileSync(join(XTERM, "lib", "xterm.js"))],
    "/xterm.css": ["text/css", () => readFileSync(join(XTERM, "css", "xterm.css"))] };
  const server = createServer((req, res) => {
    const u = new URL(req.url, "http://x");
    const f = files[u.pathname];
    if (u.searchParams.get("t") !== token) { res.writeHead(403).end(); return; }
    if (!f) { res.writeHead(404).end(); return; }
    res.writeHead(200, { "Content-Type": f[0] }).end(f[1]());
  });
  const wss = new WebSocketServer({ noServer: true });
  server.on("upgrade", (req, sock, head) => {
    const u = new URL(req.url, "http://x");
    if (u.pathname !== "/ws" || u.searchParams.get("t") !== token) { sock.destroy(); return; }
    wss.handleUpgrade(req, sock, head, (ws) => {
      clients.add(ws);
      for (const d of pending.splice(0)) ws.send(d);
      ws.on("message", (m) => {
        let msg; try { msg = JSON.parse(m); } catch { return; } // a malformed message is ignored (review M5)
        if (msg?.t === "in" && typeof msg.d === "string") shell.write(msg.d);
      });
      ws.on("close", () => clients.delete(ws));
    });
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}/?t=${token}`;
  let closed = false;
  return {
    url, token, pid: shell.pid,
    async close() {
      if (closed) return; closed = true;
      // The shell leads its own session; background jobs get their own process groups, so kill by session.
      spawnSync("pkill", ["-KILL", "-s", String(shell.pid)]);
      try { shell.kill("SIGKILL"); } catch { /* already gone */ }
      for (const ws of clients) ws.terminate();
      wss.close();
      await new Promise((r) => server.close(r));
    },
  };
}
