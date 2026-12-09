# Demo Studio: design

Status: proposed, 2026-12-08. Author: Jairo Mendez (with Claude). Licence: Niobium (see §7.1).

## 1. Intent

Demo Studio turns a short, approved script into a narrated video of software being used, and does it again
on demand with the same result. It must work for **web applications** and for **terminal sessions and
scripts** (a CLI, a build, a simulation, a deploy), and for **presentations** that mix slides with those
demos.

It is a personal project of Jairo Mendez, used at Niobium. It is shared with colleagues once it works, so
**anyone** must be able to install it and point it at **their own** project without editing its code.

It generalises a spike (`/home/users/jmendez/code/demo-studio`, 2026-12-08) that produced the DQA-286 PoC
review video: a 9-minute narrated presentation with two live web demos, motion on every slide, PDF slides and
automatic QA. Everything below that says "proven" was done in that spike; the spike's `NOTES.md` records how.

## 2. Goals, non-goals, anti-goals

**Goals**

1. One install, one command (`demo-studio`) that renders a spec to `video.mp4` (+ `slides.pdf` for
   presentations) + `qa-report.md`, with no AI at render time.
2. Three kinds of spec: **web demo**, **terminal demo**, **presentation** (slides with beats, optionally
   interleaved with web or terminal demos).
3. Everything project-specific (URLs, login, environment gate, paths, branding, voice) lives in one per-project
   config file, never in code.
4. A Claude Code plugin in the same repository whose `/demo-*` skills help people write, approve and update
   specs (design document of 2026-12-07, §5.1).
5. Works on the Niobium cluster out of the box (heavy files on node-local disk, nothing in `/tmp` or `$HOME`,
   heavy stages submitted through Slurm, CPU-pinned when run locally) and on an ordinary Linux laptop by
  changing config.

**Non-goals (v1)**: native desktop apps; avatars or presenter video; non-English narration; PPTX; publishing or
hosting videos; CI publishing of artifacts; a GUI editor; Windows.

**Anti-goals** (a failure even if it works):

- Anything sent to an outside service by default: no cloud TTS, telemetry off, no uploads.
- A secret (token, password, login link) on screen, in a spec, log, video or report.
- Running against an environment the config has not cleared (production by accident).
- A tool only its author can run (hardcoded paths, hosts, users, colours).
- A render that differs from run to run for the same inputs (beyond what the app itself changes).
- Starving a shared host: unpinned, full-machine CPU use.

## 3. Users and constraints

- **Users**: engineers and designers at Niobium; comfortable with a terminal; not necessarily with Node.
- **Runtime**: Linux x86-64; Node ≥ 22; Google Chrome or Chromium; Python ≥ 3.10 (for Kokoro TTS).
- **Licence**: every source file carries the Niobium licence header, creation year only (2026). A test enforces
  it (§7.1). It is shared **inside Niobium** (the header forbids distribution outside without an agreement); the
  repository and plugin marketplace will live on Niobium's GitLab when Jairo decides to share it.
  Dependencies: free to use internally, versions pinned exactly, each licence recorded in `docs/decisions.md`.
  *(Builder's call)* Two are not permissive open source and are acceptable because they are used, not
  modified or linked: ffmpeg (static GPL build, run as a separate program, downloaded and checksummed by
  `setup`) and GSAP (GreenSock's no-charge licence, bundled for the render page).
- **Offline renders** *(builder's call)*: a render makes no network request. `setup` downloads GSAP, the
  Kokoro model and the fonts named in the config or deck (Google Fonts) once into the work dir, checksummed;
  compose references only local files. A render that would need the network fails with the missing file.
- **Cluster** (defaults, all overridable; chosen by Jairo 2026-12-08: option b, §5.10):
  - capture always runs on the host where `demo-studio` is started (it must reach the app and use the user's
    shell); the CPU-heavy stages (TTS, render) are **submitted through Slurm** when `sbatch` is available, and
    run locally only when it is not (a laptop) or with `--local`;
  - **shared install** (`setup`): tools, Python venv, Kokoro model, GSAP, fonts, ffmpeg in a directory every node
    mounts, default `/share/basingse/scratch/$USER/demo-studio/install` on the cluster (config `install_dir`),
    `${XDG_DATA_HOME:-~/.local/share}/demo-studio` elsewhere;
  - **runs**: a run's inputs and outputs live on `/share` (config `runs_dir`, default
    `/share/basingse/scratch/$USER/demo-studio/runs`); a job works in node-local `/opt/$USER/demo-studio_$SLURM_JOB_ID`
    (frames, HyperFrames temp) and copies keepers back before it exits (the Epilog deletes that directory);
  - never `/tmp`, nothing under `$HOME` (`TMPDIR`, `HOME` for HyperFrames, npm/pip/HF caches all redirected);
  - local runs of heavy stages use a CPU limit (`taskset` to N cores, default 16, and `nice 19`).
- **Secrets** only via files (mode 600) or environment variables named in the config; never on a command line
  that is logged, never echoed.

## 4. Approaches considered (chosen: A)

How terminal demos are recorded was the open question; all approaches share the spec format, config,
narration-first timing, HyperFrames composition and QA.

| | Approach | Trade-off |
|---|---|---|
| **A (chosen)** | **One recorder.** A terminal demo runs a real shell in an xterm.js page in the same headless Chrome (node-pty behind a local WebSocket); the same Playwright recorder captures web and terminal | One timing model for both (type, wait for output, expect, hold for narration, compress long waits); web and terminal can mix in one video. Costs a native module (node-pty; prebuilt for Linux x64, else compiles) |
| B | Playwright for web, VHS (charmbracelet) for terminal | Polished terminal look, but two more binaries (Go VHS + ttyd) and fixed `Sleep` timing: cannot hold a step for its narration or wait for real output |
| C | Record terminal sessions with asciinema, render later | Good for hour-long runs, but narration cannot drive the action and specs stop being re-runnable |

Chosen by Jairo, 2026-12-08: **A**, borrowing C's idea that long waits are recorded in real time and compressed
in the edit (§5.6).

## 5. Design

### 5.1 Repository layout

```
demo-studio-kit/
  package.json, package-lock.json     # pinned deps; bin: demo-studio
  bin/demo-studio.mjs                 # CLI entry
  src/
    config.mjs        # load + validate .demo-studio/config.yaml, defaults, env gate
    spec/             # schemas (JSON Schema), load, validate, segments, beats-vs-approved check
    tts/              # engine interface; kokoro (via HyperFrames tts) ; mastering
    capture/          # recorder (CDP screencast -> frames -> CFR mp4), actions, selectors
      web.mjs         # web driver: login adapters, page actions
      terminal/       # pty server (node-pty + ws), xterm page, terminal actions
    edit.mjs          # speed-ups / cuts on captures -> edited capture + new step timing
    slides/           # deck adapters (slides-dir, html-dir, generated), stills + PDF
    compose/          # HyperFrames project builder: slides-as-HTML, beats/cues -> GSAP, overlays
    qa.mjs            # hard checks + warnings -> qa-report.md
    run.mjs           # the pipeline: tts -> capture -> edit -> slides -> compose -> render -> qa
    sys.mjs           # work dir, env for children, CPU pinning, secret-safe spawning
  templates/          # built-in slide templates and the terminal page, styled from brand tokens
  plugin/             # Claude Code plugin: .claude-plugin/plugin.json, skills/demo-*/SKILL.md
  examples/
    web-fixture/      # a tiny static web app served by the tests, with a feature spec
    terminal-hello/   # a terminal demo of a short script, incl. a compressed long wait
    presentation/     # a 3-slide generated presentation with one web and one terminal demo
  docs/design.md, docs/decisions.md, docs/guide.md (user guide + spec reference)
  test/               # unit + integration (§7.2)
  LICENSE_HEADER
```

Per user project (created by `demo-studio init`):

```
.demo-studio/
  config.yaml
  specs/<id>.yaml           # web, terminal or presentation
  brand/                    # optional logo, fonts
  out/                      # git-ignored: <id>/video.mp4, slides.pdf, qa-report.md, meta.json
```
Run dirs (frames, audio, HyperFrames projects) live in the work dir, not in the project.

### 5.2 CLI

| Command | Does |
|---|---|
| `demo-studio setup` | Checks/installs runtime pieces into the work dir: Python venv with kokoro-onnx + soundfile (finds a Python ≥ 3.10), Kokoro model (SHA-pinned), verifies ffmpeg/ffprobe (static, pinned), Chrome, node-pty. Idempotent |
| `demo-studio doctor` | Reports what is missing or wrong, with the fix; exit 1 if a hard requirement fails |
| `demo-studio init` | Writes `.demo-studio/config.yaml` with commented defaults and an example spec; never overwrites |
| `demo-studio validate <spec>` | Schema + semantic checks (selectors present, inputs available, beats match approved text) |
| `demo-studio run <spec> [--stage S] [--from S]` | Whole pipeline or one stage; stages: `tts capture edit slides compose render qa` |
| `demo-studio voices` | Lists the model's voices (all 54, not the 12 the HyperFrames CLI lists) and renders a sample |
| `demo-studio clean [--all]` | Removes run dirs (and caches with `--all`) |

Exit codes: 0 ok, 1 failure, 2 usage, 3 environment gate refused. Every stage writes a JSON result next to its
outputs so stages can be re-run independently.

### 5.3 Config (`.demo-studio/config.yaml`)

```yaml
version: 1
install_dir: null                  # default per §3 (on /share on the cluster)
runs_dir: null                     # default per §3 (on /share on the cluster)
executor: auto                     # auto | local | slurm (§5.9)
slurm: { partition: batch, cpus: 16, mem: 32G, time: { tts: "00:30:00", render: "02:00:00" }, extra: [] }
cpu: { cores: 16, nice: 19 }       # pinning for local heavy stages; cores: all to disable
environment:
  name: test
  kind: testing                    # testing | staging | other
  user_permission_granted: false   # must be true when kind is other
web:
  base_url: http://127.0.0.1:8771
  allowed_urls: ["http://127.0.0.1:8771/**"]   # navigation outside these fails the step
  viewport: { width: 1280, height: 720, scale: 1.5 }   # recorded at 1920x1080
  login:
    method: link_command           # none | link_command | form | storage_state
    command: ["./scripts/login-link.sh"]       # prints a one-time URL; output to a 600 file, never logged
    then_click: { role: button, name: "/sign in/i" }
    # form: { url, user_env: DEMO_USER, password_env: DEMO_PASSWORD, fields: {...}, submit: {...} }
terminal:
  shell: ["bash", "--login"]
  cwd: .                           # relative to the project
  env: { PS1: "$ " }               # added to the user's env; secrets by *_env names only
  size: { cols: 110, rows: 30 }
  font: { family: "JetBrains Mono", size: 18 }
brand:                             # used by captions, badges, cards, progress bar, terminal theme, slides
  colors: { ink: "#14213D", paper: "#F6F5F1", accent: "#E07A2E", accent_2: "#2A78D6" }
  fonts: { heading: "Space Grotesk", body: "Inter" }
  logo: brand/logo.svg
narration:
  engine: kokoro
  voice: af_bella
  speed: 0.95
  master: default                  # the spike's chain + a true-peak limiter at -3 dBTP
overlays: { badge: "TEST INSTANCE · TEST DATA", highlight_clicks: true }
sensitive_patterns: [email, token]   # QA warns (never fails); built-ins + regexes
```

The **environment gate** (design 2026-12-07 §7) is enforced in code before any capture: `kind: other` without
`user_permission_granted: true` refuses with exit 3; web navigation outside `allowed_urls` fails the step;
terminal demos print the resolved `cwd`, shell and environment name in `capture.json`.

### 5.4 Specs

All specs share: `id`, `type` (`web` | `terminal` | `presentation`), `title`, `audience`, `target_length`,
`reproducible` (false when there is no snapshot), `narration` (overrides config), `overlays`, `outro`, `cleanup`.

`cleanup` *(builder's call)*: a list of steps in the same format (terminal `run` or web actions), never
recorded, run after capture **always** (also when a step failed), with the values captured so far
(`{rule_id}`); steps needing a missing value are skipped and reported. It is under the same environment gate
and gets credentials the same way as everything else (files or `*_env` variables from the config). A demo that
undoes its own changes on camera (the spike's retire demo) needs no cleanup.
Schemas are JSON Schema files; `validate` reports the path of each error.

**Steps** (web and terminal): `caption`, `narration`, `action` or `actions`, `expect`, `capture`, `hold_min_s`,
`edit`. The timing rule holds for every step: on screen ≥ narration + 0.4 s, or `hold_min_s` (proven).

Web actions (proven in the spike): `goto`, `click`, `type {into, text, delay_ms}`, `scroll_to`, `hover`, `upload {into, files}`,
`save {from, file}` (a page value into a 0600 file, never into meta.json; D14), `key`, `wait`,
selectors `{css | label | placeholder | role+name | text}` (visible elements only; labels match non-exactly
because required fields carry " *"). Values captured with a regex become `{name}` for later steps and specs.

Terminal actions (new): `run: "<command>"` (types it, presses Enter), `type`, `key` (`Enter`, `Ctrl+C`, `Tab`,
`Up`…), `wait_for: { text | regex, timeout_s }` on the terminal's text, `wait_exit: { code: 0 }` (the shell
reports the last exit code through a prompt hook), `clear`. `expect` and `capture` read the terminal's text
buffer. `scrollback` is kept so `capture` can read output that scrolled away.

Mixing: a spec may switch drivers with `use: web | terminal` on a step; both pages live in one browser and the
recorder follows the active one.

**Presentations** (proven as v2): `deck` (adapter + overrides), `sections` with `slide` and `beats` (`say`,
`do` cues: `in` with fx `rise|fade|pop|grow|draw|ghost`, `count`, `focus/unfocus`, `dim/undim`, `pulse`, `flow`,
`zoom`, `zoomimg`), optional `demo: { spec, outro, inputs, zooms, still }`, `chapters`, `demo_card`. When a
spec names a `base` approved spec, beats must join back to its narration word for word (proven).
Deck adapters: `slides-dir` (deck.json + deck.css + slides/*.html, the Claude Slides format, read-only),
`html-dir` (one 1920×1080 HTML file per slide), `generated` (title/bullets/image/statement slides from built-in
templates styled by `brand`; the plugin writes these).

### 5.5 Terminal driver

- `capture` starts a local server bound to 127.0.0.1 on a random port with a random token in the URL; it
  spawns the configured shell under node-pty with the configured `cwd`/env/size, and serves an xterm.js page
  (theme from `brand`, font from config) that talks to the pty over a WebSocket. The page is recorded by the
  same CDP-screencast recorder as web pages (sharp frames, exact timestamps; proven).
- Keystrokes are sent through the page so what is typed is what is recorded; `delay_ms` per character.
- The shell is the user's real environment (modules, PATH); the server never runs anything the spec did not
  type. The process tree is killed when the stage ends, on error and on Ctrl+C of `demo-studio`.
- The terminal's text (not pixels) is saved per step for `expect`, `capture` and the QA sensitive-data scan.

### 5.6 Long waits and the edit stage

A step may carry `edit: { speedup: <factor> | fit_s: <seconds>, overlay: clock }`. The recorder records in real
time (screencast frames arrive only on change, so an idle hour is small); the `edit` stage rewrites the capture
with ffmpeg: the marked interval is retimed (`setpts`) to the factor or to fit `fit_s`, and an overlay shows the
real elapsed time ("⏩ 47 min"). Step times in `capture.json` are rewritten to the edited video, and the timing
rule is re-checked on the edited times. Narration of a compressed step plays over the compressed segment.
`timeout_s` defaults to 10 min for `wait_for`; longer waits must say so in the spec.

### 5.7 Composition, render, QA

- **Compose** (proven): a HyperFrames project per run; slides as live deck HTML; cues → GSAP tweens at beat
  times; demos as video clips with per-step narration, lower-third captions, badge, zooms; demo card; chapter
  progress bar. All generated CSS classes are namespaced `fx-*` (the spike's evidence slide broke on a `.sw`
  clash). Count-ups use GSAP modifiers (callbacks are suppressed when seeking). Media elements always get ids
  (otherwise HyperFrames renders them silent).
- **Render**: `hyperframes lint --strict` must pass, then `hyperframes render` under the CPU limit (proven
  necessary: HyperFrames passes `-threads <cores+1>`, which breaks ffmpeg 7's mjpeg encoder above 64 threads).
  HyperFrames is run with `HOME`, cache and config dirs redirected into the work dir, telemetry and update
  checks off, skill installation off (it otherwise installs skills into `~/.claude/skills`).
- **QA** (proven + new): hard checks: codec/size/fps, audio present, duration in target, no black > 1 s, timing
  rule, PDF page count. Warnings: silences > 3 s, loudness off −16 LUFS by > 2 LU, sensitive data found in the
  page or terminal **text** of each step (new: real matches with the step and frame, instead of the spike's
  blanket warning). Frames per step and a contact sheet for review.
- **Metadata** (`meta.json`): spec hash, tool versions (HyperFrames, ffmpeg, Kokoro model sha, Chrome),
  environment name, `reproducible`, captured values (no secrets), timings.

### 5.8 Claude Code plugin

`plugin/` is installable from the repository (marketplace manifest at the root). Skills call the CLI and never
render anything themselves:

- `/demo-init`: reads the project, proposes `config.yaml` (URL, environment kind, login method, terminal
  shell, brand derived from the app's CSS or given colours), runs `doctor`, mentions the side-effects risk
  once.
- `/demo-feature`: drafts a web or terminal spec from the code and a short interview, shows narration for
  approval, then `run`.
- `/demo-presentation`: drafts a presentation (structure mode, slides from a deck or generated, beats and
  cues), checks the narration with the user, then `run`.
- `/demo-update`: re-runs a spec; if a step breaks, proposes the spec change and leaves it for approval.

### 5.9 Executors: local and Slurm

`executor: auto | local | slurm` (config; `auto` = `slurm` when `sbatch` is on PATH). Stages `tts`, `render`
(and `slides` stills/PDF) go to the executor; `capture` and `edit` always run locally (`edit` is a short ffmpeg
pass, pinned).

- **Slurm job**: `demo-studio` writes a job script under the run dir on `/share`, submits it with `sbatch` from
  that directory (cluster rule: submit from `/share`, never `/opt`), with `--parsable`, and waits with
  `slurm-wait-job <jobid>` (never polling `squeue`/`sacct`); the job's exit code is the stage's. The script:
  `mkdir -p /opt/$USER/demo-studio_$SLURM_JOB_ID && cd` there, sets `TMPDIR`/`HOME` there, runs
  `demo-studio run <spec> --stage <s> --local --run-dir <share path>` from the shared install, and copies outputs
  back to the run dir on `/share` before exiting. Logs: `<run>/jobs/<stage>_<jobid>.log`.
- **Envelope** (config `slurm:`): `partition` (default `batch`; contractors must set a `-contr` partition, raw
  sbatch is never rerouted), `cpus` (16), `mem` (32G), `time` (2h for render, 30m for TTS), `extra` (list of
  extra sbatch flags, e.g. `--constraint el9`). No licence seats (no EDA tool). Mail per cluster default.
- **Node requirements**: Chrome or Chromium and the shared install must be visible on the node. `doctor --slurm`
  submits a one-minute probe job that checks Chrome, Node, Python, ffmpeg and the install from the node and
  reports what is missing; `setup` refuses a node-local `install_dir` when the executor is `slurm`.
- **Waiting**: one job per heavy stage, chained with `--dependency=afterok` when `run` submits several; a
  Ctrl+C of `demo-studio` cancels its own jobs (`scancel`), nothing else.

### 5.10 Decisions carried over from the spike (to `docs/decisions.md`)

Node for all helpers; HyperFrames 0.10.22 pinned (it releases several times a day); Kokoro v1.0 through
HyperFrames' `tts`, deterministic output; default voice `af_bella`, speed 0.95, mastering chain + limiter;
narration first, then capture; CDP screencast recorder; timing rule; beats must match approved narration;
`fx-*` namespacing; lint before render; CPU pinning; HyperFrames isolated from `$HOME`; secrets by file/env
only; login URL errors masked (Playwright errors quote URLs).

## 6. Open items left to the builder

- Internal module boundaries beyond §5.1, test framework (Node's built-in `node:test` is the default), and
  JSON Schema validator choice (pinned, permissive licence).
- The exact prompt hook used to report exit codes (`PROMPT_COMMAND` for bash; zsh `precmd`), and which shells
  are supported in v1 (bash required, zsh if cheap).
- Built-in slide template designs (3–4 layouts) within the brand tokens.
- Whether `examples/web-fixture` is plain HTML or a tiny Node server.
- The Slurm defaults in §5.9 (partition, sizes) are first guesses: measure a render with `seff` and adjust;
  whether to use a cluster command wrapper (`build-run`) instead of raw `sbatch` if it fits better.

## 7. Quality

### 7.1 Licence and documentation

`LICENSE_HEADER` holds the Niobium header text; a test fails on any source file (`.mjs`, `.js`, `.sh`, `.py`,
`.yaml` schemas, `.css`, `.html` templates) without it. Code is documented: a module comment saying what the
module does and why, comments citing this design for non-obvious choices.

### 7.2 Tests

- Unit: config defaults and gate; spec schemas and semantic checks; segment/beat keys; beats-vs-approved;
  cue → tween generation; timing rule; edit retiming maths; secret masking.
- Integration (needs Chrome, runs locally, ~2–3 min): the web fixture spec and the terminal-hello spec render
  end to end to short MP4s that pass QA; a terminal spec with a 30 s `sleep` compressed to 3 s; a 2-slide
  generated presentation with one demo.
- A check that no file under the work dir or project is written outside the configured locations (no `/tmp`,
  no `$HOME` besides the project).
- Executor: unit tests of the generated job script (submit dir on `/share`, node-local work dir, copy-back,
  `slurm-wait-job`); one real Slurm render of the terminal-hello example on the cluster, run by hand.

## 8. Done means

A colleague on the cluster with Node and Chrome can: clone, `npm ci`, `demo-studio setup`, `demo-studio init`
in their project, write a terminal spec for one of their scripts, and get a narrated MP4 that passes QA (its
narration and render done as Slurm jobs, `doctor --slurm` green),
without editing Demo Studio's code; and the three examples (web fixture, terminal-hello, presentation) render
and pass QA in the integration tests. *(Builder's call)* The DQA-286 specs and deck are **not** copied into
this repository (they show internal data and an employee's email, and the DQA-286 work stays in its own repos);
the spike keeps them, and porting that presentation is a separate check done by Jairo, not part of "done".
