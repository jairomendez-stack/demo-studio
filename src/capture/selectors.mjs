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

/** Selector values: a string in /slashes/flags/ is a regular expression (design §5.4). */

/** Turn "/re/flags" into a RegExp; anything else is returned unchanged. */
export function parseRegex(v) {
  if (typeof v !== "string") return v;
  const m = v.match(/^\/(.*)\/([a-z]*)$/s);
  return m ? new RegExp(m[1], m[2]) : v;
}
