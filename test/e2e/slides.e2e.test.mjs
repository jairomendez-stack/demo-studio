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

/** Slides to stills and a PDF from the same HTML (design §6.4 step 7). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { makeContext } from "../../src/context.mjs";
import { loadDeck, renderSlides } from "../../src/slides/index.mjs";

const PROJ = new URL("../fixtures/proj/", import.meta.url).pathname;

test("a generated deck of 3 slides gives 3 stills and a 3-page PDF", async () => {
  const ctx = makeContext(PROJ);
  const spec = { type: "presentation", deck: { adapter: "generated" }, _path: join(PROJ, "x.yaml"), sections: [
    { slide: "a", narration: "x", content: { layout: "title", title: "Demo Studio", subtitle: "Narrated demos" } },
    { slide: "b", narration: "y", content: { layout: "bullets", title: "Why", bullets: ["Repeatable", "Narrated", "Reviewed"] } },
    { slide: "c", narration: "z", content: { layout: "statement", statement: "Specs, not screen recordings." } },
  ] };
  const runDir = join(ctx.dirs.workDir, "e2e", "slides");
  const r = await renderSlides(loadDeck(spec, ctx.config), runDir, ctx);
  assert.equal(r.stills.length, 3);
  for (const s of r.stills) assert.ok(existsSync(s));
  const pdf = readFileSync(r.pdf, "latin1");
  assert.equal((pdf.match(/\/Type\s*\/Page[^s]/g) ?? []).length, 3);
});
