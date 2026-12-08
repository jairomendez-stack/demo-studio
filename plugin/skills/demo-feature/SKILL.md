---
name: demo-feature
description: Plan and render a short narrated demo of one feature - of a web app or of a terminal command or script - as a Demo Studio spec, with the narration approved before anything is recorded. Use when someone asks for a demo video, a screen recording, or a walkthrough of a feature, a CLI, a build or a script.
---
<!-- Copyright (C) 2026, All rights reserved by Niobium Microsystems Inc. See LICENSE_HEADER. -->

# Make a feature demo

1. Understand the feature from the code (routes, components, tests; or the script and its output) and, if
   useful, by trying it in the test environment. Ask at most three questions: the key message, the audience,
   the steps that must be shown.
2. Draft `.demo-studio/specs/<id>.yaml` (`type: web` or `type: terminal`; `use: terminal` on a step mixes both):
   one step per thing the viewer should notice, each with a short `caption`, one or two sentences of
   `narration`, the `action(s)`, and an `expect` that proves the step worked. Prefer labels and roles over CSS.
   Capture values the demo creates (`capture`) and undo them in `cleanup`. Long waits: `edit: {fit_s: 4}`.
3. Never put a secret in a spec: logins come from the config's login method, secrets from `secret_env` names.
4. Show the narration as a table (caption, narration) and **get it approved** before recording.
   Note anything that will be visible on screen (emails, names) so the person can decide.
5. `npx demo-studio validate` the spec, then `npx demo-studio run` it. Report the QA result and the path of
   `video.mp4`; if a step fails, fix the spec (selectors, waits) and ask again if the narration changes.
