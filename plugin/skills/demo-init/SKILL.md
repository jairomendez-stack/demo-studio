---
name: demo-init
description: Set up Demo Studio in a project - write .demo-studio/config.yaml (app URL, environment kind, login method, terminal shell, brand colours) and check the machine with doctor. Use when someone wants to start making demo videos or presentations in a repository, or when the tool reports that the project has no config.
---
<!-- Copyright (C) 2026, All rights reserved by Niobium Microsystems Inc. See LICENSE_HEADER. -->

# Set up Demo Studio in a project

1. Check the tool is on PATH (`command -v demo-studio`; if not, the person adds `<their clone>/bin` to PATH —
   never run it through `npx`, which would fetch an unrelated package from the public registry). Then `demo-studio doctor`. If anything fails, show the fix it prints; `demo-studio setup`
   installs the missing pieces (ask before running it: it downloads a 325 MB voice model). On the Niobium cluster
   also run `demo-studio doctor --slurm`.
2. `demo-studio init` in the project writes `.demo-studio/config.yaml` and two example specs. It never overwrites.
3. Fill the config from the project, asking only what the code cannot tell you:
   - **web**: `base_url` of a *testing or staging* instance and `allowed_urls`; how to log in
     (`link_command` printing a one-time link, `form` with environment-variable names, `storage_state`, or `none`).
   - **environment**: `kind: testing | staging`. If the only option is another environment, stop and ask the
     owner for permission; only then set `kind: other` and `user_permission_granted: true`.
   - **terminal**: the shell (`bash --noprofile --norc` keeps exit codes reliable; `bash --login` for modules),
     the working folder, and `secret_env` names for any secret a demo needs.
   - **brand**: colours and fonts from the app's CSS (`--primary` variables, the logo colour) or what the person gives.
4. Say once: demos in a test environment have real side effects there (rules created, emails sent); `cleanup`
   steps undo what a demo does.
5. `demo-studio validate` each example spec, then show the person the config in a few lines.
