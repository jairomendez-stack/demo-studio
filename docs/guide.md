# Demo Studio guide

User guide and spec reference. Sections are added as features land.

## Config

`demo-studio init` writes `.demo-studio/config.yaml` (commented) and two example specs; it never overwrites.
Every key except `version` is optional; `templates/config.yaml` shows them all with their defaults.

- **Where things live**: `install_dir`, `runs_dir`, `work_dir`. On the Niobium cluster the install and runs
  default to `/share/basingse/scratch/$USER/demo-studio/` (every node sees them) and scratch to
  `/opt/$USER/demo-studio`. Nothing is written to `/tmp`.
- **Environment gate**: `environment.kind` is `testing`, `staging` or `other`. `other` is refused (exit 3)
  unless `user_permission_granted: true`, which you set only with the environment owner's permission.
  Web pages outside `web.allowed_urls` (default: `web.base_url` and below) are refused too.
- **Heavy stages**: `executor: auto | local | slurm` and the `slurm:` envelope; `cpu:` limits local runs.
- **Secrets** never go in the config: name environment variables in `terminal.secret_env`, or give a command
  (`web.login.command`) that prints a one-time login link.

## Spec reference

A spec is a YAML file (usually `.demo-studio/specs/<id>.yaml`). `demo-studio validate <spec>` checks it.
The schema is `src/spec/spec.schema.json`.

| Key | Where | Meaning |
|---|---|---|
| `id`, `type`, `title` | all | `type`: `web`, `terminal` or `presentation` |
| `steps` | web, terminal | the demo, in order (below) |
| `outro` | web, terminal | `{caption, narration}` shown on the last frame |
| `inputs` | web, terminal | values this spec needs from an earlier spec, e.g. `[rule_id]` |
| `cleanup` | web, terminal | actions run after recording, always, never recorded |
| `reproducible` | all | `false` when the environment cannot be reset to a known state |
| `narration`, `overlays` | all | override the config's |
| `deck`, `sections`, `base`, `chapters`, `demo_card` | presentation | see "Presentations" |

**A step**: `caption`, `narration`, `action` (or `actions`: a list), optional `use: web|terminal` (switch
driver for this step), `expect` (a selector, or `{text|regex}` in a terminal, that must appear), `capture`
(`{name: "/regex with (group)/"}`, then `{name}` works in later steps and specs), `hold_min_s`, `settle_s`
(how long the result stays after the action finishes; default 1 s), `edit`.
Each step stays on screen at least as long as its narration plus 0.4 s.

**Web actions**: `goto: "/path"`, `click: <selector>`, `type: {into: <selector>, text, delay_ms}`,
`scroll_to: <selector>`, `hover: <selector>` (outlined like a click; the pointer stays until the next action, so a
tooltip stays on screen for the step's hold), `upload: {into: <selector>, files: [<path>, ...]}` (sets files on a
file input, hidden ones included; paths absolute or relative to the project folder; a missing file fails the run
before recording with `upload: no such file: <path>`), `save: {from: <selector>, file: <path>}` (writes the element's text or input value to a file with mode 0600, folders it
creates 0700; `~` and `$VAR` expand, relative paths are relative to the project folder, an empty element fails
the step. Use it for a secret on the page that a later terminal step must read, e.g. `cad-portal login --token
"$(cat .demo-studio/secret/token)"`: unlike `capture` the value never reaches `meta.json`, `capture.json`, logs or
`text/` files, where it reads `[saved]`; the step's record keeps only the path), `key: <Name>` (presses a key on the page: `Enter`, `Escape`,
`Tab`, `Up`, `Down`, `Ctrl+A`, any Playwright key name), `wait: <seconds>`. Selectors: `{css}`, `{label}`, `{placeholder}`, `{role, name}`,
`{text}`; a value in `/slashes/` is a regular expression.

**Terminal actions**: `run: "<command>"`, `type: {text, delay_ms}`, `key: Enter|Ctrl+C|Tab|Up|Down|Escape`,
`wait_for: {text|regex, timeout_s}`, `wait_exit: {code}`, `clear: true`, `wait: <seconds>`.

## Voices and narration

Narration is generated before recording, one line per step (or per slide beat), and each step is held on
screen at least as long as its line. The default voice is `af_bella` at speed 0.95 with a mastering chain
(EQ, compression, −16 LUFS, a limiter). `demo-studio voices` lists all 54 voices of the installed model;
`demo-studio voices --sample am_michael` writes a sample WAV. Set `narration.voice` / `speed` in the config
or per spec. Lines are cached: an unchanged line is never re-synthesised and gives identical audio.

## Install

Needs Linux x86-64, Node 22+, Google Chrome or Chromium, and Python 3.10+ (for the Kokoro voice).

```bash
git clone https://github.com/jairomendez-stack/demo-studio.git && cd demo-studio
npm ci                         # pinned dependencies; npm asks to approve install scripts of ffmpeg-static,
                               # esbuild and node-pty (docs/decisions.md D6)
demo-studio setup          # Python venv + Kokoro (pinned), voice model, ffmpeg, GSAP, fonts
demo-studio doctor         # every check should say ok
```

`setup` is safe to run again. On the Niobium cluster everything is installed under
`/share/basingse/scratch/$USER/demo-studio/install`, which every node sees; the voice model is copied into a
private node-local cache (`/opt/$USER/demo-studio/hyperframes`) the first time a node needs it, because
HyperFrames refuses caches under folders other users can write to.

## Web demos

A `type: web` spec drives Chrome with Playwright at `web.viewport` (default 1280x720 at scale 1.5, so the
video is 1920x1080 with sharp text). Before each click the target gets an outline in the brand accent colour
(`overlays.highlight_clicks`). Typed fields have spell-check off. Any navigation outside `web.allowed_urls`
(default: `web.base_url` and below) is blocked and fails the step. Example: `examples/web-fixture`.

## Login

`web.login.method`, done before recording starts:

- `none`.
- `link_command`: a command (run in the project folder) prints a one-time login URL on its first line; it is
  written to a mode-600 file, opened, and deleted. Its output never appears in errors or logs.
  `then_click` clicks a button after opening the link; `timeout_s` (default 60) stops a command that hangs.
- `form`: `form: {url, fields: {"<label>": "<ENV_VAR>"}, submit: <selector>}`; values come from environment
  variables only.
- `storage_state`: a Playwright storage-state file (cookies) made beforehand.

## Terminal demos

A `type: terminal` spec (or a step with `use: terminal`) runs a real shell (`terminal.shell`, default
`bash --noprofile --norc`) in `terminal.cwd`, shown in an xterm.js page in the brand colours and recorded like
a web page. The shell gets your environment plus `terminal.env`, with `TMPDIR` in the work dir; it is bound to
127.0.0.1 behind a random token and killed (with its background jobs) when the recording ends.

- `run: "make test"` types the command visibly and presses Enter.
- `wait_for: {text: "PASSED", timeout_s: 900}` (or `regex:`) waits for output; default timeout 10 min.
- `wait_exit: {code: 0}` waits for the last `run` to finish with that exit code. It relies on bash's
  `PROMPT_COMMAND`; if the shell's rc overwrites it, `wait_exit` fails at once and says so.
- `wait_for` and `expect` look only at output printed after the last `run`'s command line.
- `expect` and `capture` read the terminal's text, scrollback included.
Example: `examples/terminal-hello`.

## Long waits

A build, a test run or a simulation can take minutes. Record it in real time and fast-forward it in the video:

```yaml
  - caption: "The regression runs"
    narration: "The regression takes about twenty minutes; here it is fast-forwarded."
    actions: [{ wait_for: { text: "ALL PASSED", timeout_s: 1800 } }, { wait_exit: { code: 0 } }]
    edit: { fit_s: 4 }        # or: { speedup: 20 }
```

The step is squeezed to `fit_s` seconds (or divided by `speedup`); if that is shorter than its narration, the
last frame is held until the narration ends. The video shows a "⏩ 20 min" label during the fast-forward
(`edit: {fit_s: 4, overlay: none}` hides it). A `fit_s` longer than the real wait leaves the step as recorded.
`wait_for` times out after 10 minutes unless `timeout_s` says otherwise.

## Presentations: decks

A `type: presentation` spec has `deck` and `sections` (one per slide, in play order). Three deck sources:

- `deck: {adapter: generated}`: each section's `content` fills a built-in layout in your brand:
  `{layout: title, title, subtitle, eyebrow}`, `{layout: bullets, title, bullets: [...]}`,
  `{layout: statement, statement}`, `{layout: image, title, image: path, caption}`.
- `deck: {adapter: slides-dir, source: path}`: a Claude Slides deck saved locally (`deck.json`, `deck.css`,
  `slides/<id>.html`; uploaded images as `../blobs/<id>.png`). Read-only: changes go in `overrides`.
- `deck: {adapter: html-dir, source: path}`: one `<id>.html` per slide (a 1920x1080 `<section>`), optional
  `style.css`.

`overrides: {<slide>: {replace: {"old text": "new text"}, append_meta: "text"}}` changes the video's copy
(each `replace` text must occur exactly once). The same HTML gives the video and `slides.pdf`.

## Presentations: beats and cues

A section's narration can be split into `beats`; each beat's `do` cues fire when that beat starts speaking.
Selectors are CSS inside the slide (`#<slide>` is added for you).

| Cue | Effect |
|---|---|
| `in: <sel>`, `fx: rise\|fade\|pop\|grow\|draw\|ghost`, `stagger: s` | hidden until this beat, then enters (`ghost`: to 30%) |
| `count: <sel>` | the number counts up from 0 (commas and `%` kept) |
| `focus` / `unfocus: <sel>` | an accent outline on / off |
| `pulse: <sel>` | a short accent pulse |
| `dim` / `undim: <sel>` | fade to 30% / back |
| `flow: [<a>, <b>]` | an accent dot travels from a to b |
| `zoom: {to: <sel>, scale}` / `zoom: reset` | camera move on the whole slide |
| `zoomimg: {sel, at: [x%, y%], scale}` / `{sel, reset: true}` | zoom inside an image's box |

`base: approved.yaml` makes the build refuse beats whose words differ from the approved narration.
Other presentation keys: `demo: {spec, outro: false, inputs, zooms: [{step, at: [x%, y%], scale, from_s}], still}`
after a section; `chapters: [{title, from: <slide>}]` (progress bar); `demo_card: {seconds, hold_into_demo_s,
eyebrow}`; `drift: true` (slow push-in) on a section.

## Running on Slurm

With `executor: auto` (the default), narration and rendering run as Slurm jobs when both `sbatch` and
`slurm-wait-job` (module `slurm-eda`) are available; capture,
edit and slides always run where you start `demo-studio` (capture must reach the app and your shell).

- `demo-studio setup` puts everything jobs need in `install_dir` (on /share on the cluster), including a copy
  of the tool itself; run it again after updating Demo Studio.
- `demo-studio doctor --slurm` runs the checks inside a one-minute job and prints the node's report.
- Jobs are submitted from the run dir on /share, work in `/opt/$USER/demo-studio_<jobid>` (wiped by the
  Epilog), write their outputs back to the run dir, and are waited for with `slurm-wait-job`. Logs:
  `<run dir>/jobs/<stage>_<jobid>.log`. Ctrl+C cancels your job.
- `slurm:` in the config sets the envelope: `partition: auto` (`batch`, or `batch-contr` for contractor
  groups), `cpus`, `mem`, `time: {tts, render}`, `extra: ["--constraint=el9"]`.
- `executor: local` (or `--local`) runs everything here, limited to `cpu.cores` cores at `nice 19`.

## Running a spec

`demo-studio run <spec>` runs every stage: `tts → capture → edit → (slides) → compose → render → qa`.
`--stage <s>` runs one, `--from <s>` the rest; each stage first removes its own outputs. Outputs go to
`<project>/.demo-studio/out/<id>/`: `video.mp4`, `slides.pdf` (presentations), `qa-report.md`, `meta.json`
(spec hash, tool versions, browser version, captured values, environment, `reproducible`), and `frames/`
(one frame per step for review) with all of them on one page in `contact.png`.
QA fails the run on a wrong format, missing audio, a duration outside the target, a black stretch, a step
shorter than its narration, or a PDF page count that does not match; silences, loudness and sensitive data
are warnings. `demo-studio clean <spec> [--all]` removes intermediate files.
