---
name: demo-presentation
description: Plan and render a narrated presentation with Demo Studio - slides generated or taken from a deck, narration per slide or per beat with motion cues, and live web or terminal demos interleaved - with the narration approved first; outputs an MP4 and a PDF of the slides. Use when someone wants a recorded talk, a project review video, or a deck turned into a narrated video with demos.
---
<!-- Copyright (C) 2026, All rights reserved by Niobium Microsystems Inc. See LICENSE_HEADER. -->

# Make a narrated presentation

1. Gather the sources: a design document, the repository, an existing deck (a Claude Slides deck saved
   locally: `deck: {adapter: slides-dir}`), or a prompt. Ask for the goal, the audience and the target length.
2. Ask for the structure: `interleaved` (slide, then its demo) or `overlays`.
3. Draft `type: presentation`: `sections` in play order, each with a `slide` (generated `content`, or a deck
   slide id) and narration; split narration into `beats` with cues (`in`, `count`, `focus`, `flow`, `zoom`…)
   where motion helps the point; demos as `demo: {spec}` pointing at feature specs (write those with the
   demo-feature skill). Rewrite first-person scripts for a synthetic voice and say so.
4. Never put a secret in a spec or on a slide.
5. Show the narration slide by slide and **get it approved**. Once approved, keep it as the `base` spec so
   later motion edits cannot change the words.
6. `npx demo-studio validate`, then `npx demo-studio run`. Report QA, `video.mp4` and `slides.pdf`.
