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
 * Narration mastering (design §5.3): the chain Jairo picked in the spike (sample 5: 48 kHz, EQ, gentle
 * compression, loudness to −16 LUFS) plus a true-peak limiter near −3 dBTP, because HyperFrames lowered the
 * whole mix 1–3 dB whenever a peak passed its ceiling (spike NOTES, v2 item 7).
 */
export const DEFAULT_CHAIN = "aresample=48000,highpass=f=80,equalizer=f=300:t=q:w=1:g=-2,equalizer=f=3500:t=q:w=1.2:g=2," +
  "acompressor=threshold=-20dB:ratio=2.5:attack=8:release=120:makeup=2,loudnorm=I=-16:TP=-1.5:LRA=7," +
  "alimiter=limit=0.7:level=false";

/** The ffmpeg audio filter for `narration.master`: "default", null/"none" (no mastering), or a custom chain. */
export function masterChain(master) {
  if (master === null || master === undefined || master === "none") return null;
  return master === "default" ? DEFAULT_CHAIN : master;
}
