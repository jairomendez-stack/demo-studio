# Demo Studio

Narrated, reproducible demo videos and presentations, from short YAML scripts, for **web apps** and
**terminal sessions**. You write (or have Claude draft) a spec with steps, captions and narration; Demo Studio
makes the narration, records the app or a real shell holding each step until its line is spoken, edits long
waits, composes slides and overlays, and renders an MP4 (plus a PDF of the slides) with a QA report. No AI runs
at render time: the same spec gives the same video.

Niobium internal. Design: `docs/design.md`; decisions: `docs/decisions.md`; full guide: `docs/guide.md`.

## Install

Linux x86-64 with Node 22+, Google Chrome (or Chromium) and Python 3.10+.

```bash
git clone https://github.com/jairomendez-stack/demo-studio.git && cd demo-studio
npm ci                        # approve the install scripts of ffmpeg-static, esbuild and node-pty when asked
export PATH="$PWD/bin:$PATH"  # put it in your shell rc; never use `npx demo-studio` (it would fetch from the
                              # public npm registry, where "demo-studio" is not this tool)
demo-studio setup             # voice model, venv, ffmpeg, GSAP, fonts, render browser, a shared copy for jobs
demo-studio doctor            # all ok?   On the Niobium cluster also: demo-studio doctor --slurm
```

## Quick start

```bash
cd my-project
demo-studio init                                  # .demo-studio/config.yaml + example specs
$EDITOR .demo-studio/config.yaml                      # base_url, environment, login, terminal shell, brand
demo-studio validate .demo-studio/specs/example-terminal.yaml
demo-studio run .demo-studio/specs/example-terminal.yaml
# -> .demo-studio/out/example-terminal/{video.mp4, qa-report.md, meta.json, frames/}
```

A terminal demo:

```yaml
id: build
type: terminal
title: "Build and test"
steps:
  - caption: "Build"
    narration: "We build the project."
    action: { run: "make -j8" }
  - caption: "The tests run"
    narration: "The tests take a few minutes; here they are fast-forwarded."
    actions: [{ wait_for: { text: "ALL PASSED", timeout_s: 1800 } }, { wait_exit: { code: 0 } }]
    edit: { fit_s: 4 }
```

Web demos (`type: web`, Playwright actions on labels, roles and placeholders) and presentations (`type:
presentation`, slides that build with the narration and interleaved demos) are in `docs/guide.md`. Examples:
`examples/web-fixture`, `examples/terminal-hello`, `examples/presentation`.

## Claude Code plugin

The `plugin/` folder holds `/demo-init`, `/demo-feature`, `/demo-presentation` and `/demo-update`, which help
write a spec, get its narration approved, and run it. Install it from this repository's marketplace:

```
/plugin install demo-studio --marketplace jairomendez-stack/demo-studio
```

(From a local clone instead: `/plugin marketplace add /path/to/demo-studio` and
`/plugin install demo-studio@demo-studio`.)

## Safety

- **Environment gate**: Demo Studio only records environments of kind `testing` or `staging` unless the
  environment owner's permission is recorded in the config; web navigation outside `web.allowed_urls` fails.
- **Side effects are real**: a demo that creates something in a test environment really creates it (and
  that environment may still send emails or webhooks). Use `cleanup` to undo what a demo does.
- **Secrets** never go in specs or config: login links come from a command and are never logged; passwords
  and tokens come from environment variables named in the config. QA warns about emails, long tokens and
  the values of those variables when they appear on screen.
- **Shared hosts**: heavy stages run as Slurm jobs on the cluster, or locally on at most `cpu.cores` cores at
  `nice 19`. Nothing is written to `/tmp` or your home folder.
