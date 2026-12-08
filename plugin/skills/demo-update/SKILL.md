---
name: demo-update
description: Re-render an existing Demo Studio spec after the app changed, and when a step breaks, propose the smallest spec change and leave it for approval. Use when someone asks to regenerate, refresh or fix a demo video or presentation, or when a demo run failed.
---
<!-- Copyright (C) 2026, All rights reserved by Niobium Microsystems Inc. See LICENSE_HEADER. -->

# Update a demo

1. `npx demo-studio run` the spec. If it passes QA, report the new outputs.
2. If a step fails, read the error and the step's text in the run dir (`text/<step>.txt`), check the app or
   the script, and change the spec as little as possible: selectors, waits, timeouts.
3. If the narration must change, show old and new and **get it approved**; never publish an unapproved
   narration change. In CI, open a merge request with the spec change instead of re-rendering.
4. Specs with `reproducible: false` are re-rendered only on request.
5. Never add a secret to the spec while fixing it; `npx demo-studio clean` removes stale intermediate files.
