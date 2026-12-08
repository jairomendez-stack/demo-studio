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

/** Child process for the Ctrl+C test: capture one spec, writing the shell's pid so the parent can check it. */
import { writeFileSync, appendFileSync } from "node:fs";
import { makeContext } from "../../src/context.mjs";
import { capture } from "../../src/capture/index.mjs";

const a = JSON.parse(process.argv[2]);
const ctx = makeContext(a.project);
ctx.config.terminal.cwd = a.cwd; ctx.config.web.base_url = a.base; ctx.config.web.allowed_urls = [`${a.base}/**`];
await capture([{ spec: a.spec, runDir: a.runDir }], ctx, { log: (l) => { if (a.logFile) appendFileSync(a.logFile, l + "\n"); }, onPty: (p) => writeFileSync(a.pidFile, String(p.pid)) }).catch(() => {});
