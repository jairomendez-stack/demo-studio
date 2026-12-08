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

/** The example app: add items to a list; each item gets a number and its own page. No server state. */
const params = new URLSearchParams(location.search);
const title = document.getElementById("title");
if (title) title.textContent = `Item ${params.get("id")}: ${params.get("name") ?? ""}`;
const form = document.getElementById("add");
if (form) {
  let next = 41;
  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("item").value.trim();
    if (!name) return;
    next += 1;
    const li = document.createElement("li");
    li.innerHTML = `<a href="item.html?id=${next}&name=${encodeURIComponent(name)}"></a>`;
    li.firstChild.textContent = `${next} · ${name}`;
    document.getElementById("list").append(li);
    document.getElementById("status").textContent = `Item ${next} added`;
    document.getElementById("item").value = "";
  });
}
