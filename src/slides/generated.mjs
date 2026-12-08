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
 * Generated slides (design §5.4, `deck: {adapter: generated}`): a section's `content` filled into one of four
 * layouts (title, bullets, statement, image). Text is HTML-escaped. Class names (`.g`, `.bullets`…) are what
 * cues select.
 */
import { pathToFileURL } from "node:url";

export const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const LAYOUTS = {
  title: (c) => `${c.eyebrow ? `<p class="eyebrow">${esc(c.eyebrow)}</p>` : ""}<div class="rule"></div><h1>${esc(c.title)}</h1>${c.subtitle ? `<p class="sub">${esc(c.subtitle)}</p>` : ""}`,
  bullets: (c) => `${c.eyebrow ? `<p class="eyebrow">${esc(c.eyebrow)}</p>` : ""}<h2>${esc(c.title)}</h2><ul class="bullets">${(c.bullets ?? []).map((b) => `<li>${esc(b)}</li>`).join("")}</ul>`,
  statement: (c) => `${c.eyebrow ? `<p class="eyebrow">${esc(c.eyebrow)}</p>` : ""}<p class="big">${esc(c.statement)}</p>`,
  image: (c, base) => `${c.title ? `<h2>${esc(c.title)}</h2>` : ""}<img src="${pathToFileURL(new URL(c.image, base).pathname)}" alt="${esc(c.alt ?? c.title ?? "")}">${c.caption ? `<p class="caption">${esc(c.caption)}</p>` : ""}`,
};

/** One generated slide's `<section>`. `base` is the spec's file URL, for relative image paths. */
export function generatedSlide(id, content, base) {
  const layout = content?.layout ?? "statement";
  if (!LAYOUTS[layout]) throw new Error(`slide ${id}: unknown layout "${layout}" (title, bullets, statement, image)`);
  return `<section id="${esc(id)}" class="g ${layout}">${LAYOUTS[layout](content ?? {}, base)}</section>`;
}
