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

/** Deck adapters: overrides, images, the viewer shim, generated slides (design §5.4 "Presentations"). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadDeck } from "../../src/slides/index.mjs";

const SRC = new URL("../fixtures/deck/project", import.meta.url).pathname;
const config = { brand: { colors: { ink: "#14213D", paper: "#F6F5F1", accent: "#E07A2E", accent_2: "#2A78D6" }, fonts: { heading: "Space Grotesk", body: "Inter" } } };
const spec = (extra = {}) => ({ type: "presentation", deck: { adapter: "slides-dir", source: SRC, ...extra }, sections: [{ slide: "intro", narration: "x" }, { slide: "flow", narration: "y" }], _path: `${SRC}/../spec.yaml` });

test("slides-dir: slides in spec order, notes removed, blob images resolved to files", () => {
  const d = loadDeck(spec(), config);
  assert.deepEqual(d.slides.map((s) => s.id), ["intro", "flow"]);
  assert.ok(!d.slides[0].html.includes("<aside>"));
  assert.match(d.slides[0].html, /src="file:\/\/.*blobs\/0123456789abcdef0123456789abcdef\.png"/);
});

test("the viewer shim draws x-shape arrows", () => {
  assert.match(loadDeck(spec(), config).css, /x-shape\[kind="arrow-down"\]/);
});

test("an override whose text is not found names the slide and the text", () => {
  assert.throws(() => loadDeck(spec({ overrides: { intro: { replace: { "no such text": "x" } } } }), config), /intro.*no such text/s);
});

test("an override replaces its text", () => {
  const d = loadDeck(spec({ overrides: { intro: { replace: { "old text here": "new text" } } } }), config);
  assert.match(d.slides[0].html, /new text/);
});

test("generated slides escape their content and use brand tokens", () => {
  const d = loadDeck({ type: "presentation", deck: { adapter: "generated" }, sections: [
    { slide: "t", narration: "x", content: { layout: "title", title: "A < B & \"C\"", subtitle: "sub" } },
    { slide: "b", narration: "y", content: { layout: "bullets", title: "Why", bullets: ["one", "<two>"] } },
  ], _path: "/x/spec.yaml" }, config);
  assert.match(d.slides[0].html, /A &lt; B &amp; &quot;C&quot;/);
  assert.match(d.slides[1].html, /<li>&lt;two&gt;<\/li>/);
  assert.match(d.css, /--accent:\s*#E07A2E/);
});
