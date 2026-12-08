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
 * Film overlays (design §5.7): captions, the environment badge, demo and title cards, the fast-forward label
 * and the chapter progress bar, in the brand's colours. Every class and id starts with `fx-`: the spike's
 * evidence slide turned solid orange when a film class (`.sw`) matched a deck class.
 */
export const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export const FILM_CSS = `
  .fx-slide { position: absolute; inset: 0; width: 1920px; height: 1080px; overflow: hidden; }
  .fx-cam { width: 1920px; height: 1080px; transform-origin: 50% 50%; }
  .fx-demo { position: absolute; inset: 0; width: 1920px; height: 1080px; object-fit: contain; background: var(--ink); }
  .fx-dot { position: absolute; left: 0; top: 0; width: 26px; height: 26px; margin: -13px 0 0 -13px; border-radius: 13px; background: var(--accent); box-shadow: 0 0 0 8px color-mix(in srgb, var(--accent) 25%, transparent); opacity: 0; z-index: 50; }
  .fx-dcard { position: absolute; inset: 0; background: var(--ink); display: flex; flex-direction: column; justify-content: center; padding: 0 160px; gap: 24px; }
  .fx-dc-eyebrow { font: 700 30px/1 var(--body), sans-serif; letter-spacing: 4px; color: var(--accent); margin: 0; text-transform: uppercase; }
  .fx-dc-title { font: 700 96px/1.05 var(--heading), sans-serif; color: var(--paper); margin: 0; }
  .fx-cap { position: absolute; left: 50%; bottom: 52px; transform: translateX(-50%); z-index: 900; width: max-content; max-width: 1600px; text-align: center; background: color-mix(in srgb, var(--ink) 94%, transparent);
    color: var(--paper); font: 600 34px/1.3 var(--body), sans-serif; padding: 16px 40px; border-radius: 14px; border-left: 9px solid var(--accent); box-shadow: 0 8px 32px rgba(0,0,0,.45); }
  .fx-badge { position: absolute; left: 22px; top: 22px; z-index: 901; background: var(--accent); color: var(--ink); font: 700 18px/1 var(--body), sans-serif; letter-spacing: .06em; padding: 9px 14px; border-radius: 8px; }
  .fx-ff { position: absolute; right: 28px; top: 22px; z-index: 902; background: var(--ink); color: var(--paper); border: 3px solid var(--accent); font: 700 30px/1 var(--body), sans-serif; padding: 12px 20px; border-radius: 10px; }
  #fx-prog { position: absolute; left: 0; right: 0; bottom: 0; height: 34px; z-index: 950; pointer-events: none; }
  #fx-prog-fill { position: absolute; left: 0; bottom: 0; width: 1920px; height: 6px; background: var(--accent); transform-origin: left center; }
  .fx-track { position: absolute; left: 0; right: 0; bottom: 0; height: 6px; background: rgba(138,150,168,.35); }
  .fx-tick { position: absolute; bottom: 0; width: 2px; height: 12px; background: #8A96A8; }
  .fx-chap { position: absolute; bottom: 12px; margin: 0 0 0 8px; font: 600 15px/1 var(--body), sans-serif; letter-spacing: .08em; text-transform: uppercase; color: var(--paper); opacity: .45; text-shadow: 0 1px 3px rgba(0,0,0,.6); }`;

/** "⏩ 30 min" / "⏩ 45 s" for a fast-forwarded wait of `real_s` seconds. */
export function ffLabel(real_s) {
  return real_s >= 90 ? `⏩ ${Math.round(real_s / 60)} min` : `⏩ ${Math.round(real_s)} s`;
}
