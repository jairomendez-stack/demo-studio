# Decisions

What we decided and why. Newest last. Design: `docs/design.md`.

## D1. Node for all helpers (2026-12-08)
HyperFrames and Playwright are Node; the cluster's default Python is 3.9. Python is used only inside the
Kokoro TTS venv that HyperFrames calls.

## D2. Pinned HyperFrames 0.10.22 (2026-12-08)
HyperFrames releases several times a day; an unpinned version changed behaviour between runs of the spike.

## D3. Terminal demos: a real shell in xterm.js, recorded like a web page (2026-12-08, Jairo: option A)
One recorder and one timing model for web and terminal; VHS (fixed sleeps, two more binaries) and asciinema
(narration cannot drive the action) were rejected. Long waits are recorded and compressed in an edit stage.

## D4. Heavy stages through Slurm when available (2026-12-08, Jairo: option b)
Cluster rule: tools run through Slurm, direct runs on a host are the fallback. Capture stays on the host
(it must reach the app and the user's shell); TTS and render go to a job; install and runs live on /share.

## D5. Licences of non-permissive dependencies (2026-12-08)
- ffmpeg: a static GPL build (npm `ffmpeg-static` 5.3.0), run as a separate program, never linked: fine for
  internal use.
- GSAP 3.15.0: GreenSock's "Standard no-charge" licence (not OSI); used unmodified in the render page.
- Everything else: MIT, ISC or Apache-2.0. The tool itself is Niobium-internal (licence header).

## D6. Install scripts approved (2026-12-08)
npm blocks install scripts by default. Approved after reading them: `ffmpeg-static` (downloads its pinned
binary), `esbuild` (HyperFrames' bundler, binary check), `node-pty` (selects its bundled prebuilt binary,
compiles only if none fits).

## D7. Recording at full resolution with CSS zoom (2026-12-08)
Chrome's screencast sends frames at the page's layout size and ignores the device scale factor, so a
1280x720 page at scale 1.5 gave 1280x720 frames, upscaled to 1080p (the spike's videos too). The recording
context lays pages out at the video size and applies CSS `zoom: <scale>`: apps still see a 1280-wide layout
and frames are true 1920x1080. If an app misbehaves under zoom, set `web.viewport.scale: 1`.

## D8. Terminal exit codes through the prompt (2026-12-08)
`wait_exit` reads the exit code bash reports through `PROMPT_COMMAND` (an OSC 1337 marker the page strips).
The default shell is `bash --noprofile --norc` so a user's rc cannot replace the hook; with `--login` it works
unless the rc overwrites `PROMPT_COMMAND`.

## D9. Slurm jobs read only the run dir, and run a shared copy of the tool (2026-12-08)
A probe job on a contractor node (katara) could not see /home/users, so neither the checkout nor a project
under $HOME is visible to a job. `setup` copies the tool to `<install_dir>/app` (on /share; refreshed when the
code changes), and a job runs `demo-studio job <stage> --run-dir <dir>` on what the submitter put in the run
dir: `job-context.json`, `tts-request.json` for narration, `film/` for render. Slides stay local (light).
Verified 2026-12-08: `doctor --slurm` all ok on katara; a render job on pakku (17 s).

## D10. Slurm partition `auto` (2026-12-08)
Raw `sbatch` is never rerouted, and `batch` refuses contractor groups. `auto` follows the EDA wrappers'
routing from `id -Gn`: `niobium` members get `batch`, contractor groups `batch-contr`.

## D11. Fixes from the first full review (2026-12-08)
Renders use the browser installed by `setup` (never a per-run download) and a persistent node-local cache;
terminal waits look only at output after the command line; cleanup stops a hung command first; Ctrl+C runs
cleanup and kills the shell; run dirs are per project; frames stay on node-local scratch; slide images are
copied into the film; each step's result stays at least 1 s (`settle_s`); no `npx`.

## D12. Minor review findings fixed (2026-12-08)
Fast-forwards never slow a step down and `overlay: none` hides the label; captions wrap; login commands time out
(the whole process group is killed); the URL gate covers popups; a malformed terminal message is ignored;
`wait_exit` fails at once when the shell's rc replaced the exit-code hook; Slurm: `auto` needs slurm-wait-job, a
failed wait or a SIGTERM cancels the job; demo specs are validated up front; setup refuses a node-local install
under Slurm; probe dirs are removed; QA adds `contact.png`, meta adds captured values and the browser version;
e2e helpers use the real capture stage; an interrupted capture keeps its cleanup report.

## D13. Web actions `hover`, `upload` and `key` (2026-12-08)
The DQA-286 waiver tool's onboarding videos need a hover tooltip, a log upload and a key press (Escape closes a
panel), and v0.1 could do none of them. `hover: <selector>` hovers with the click highlight and leaves the pointer
there for the step's hold; `upload: {into, files}` sets files on the input itself, so a hidden `<input
type=file>` behind a styled button works (the one place selectors may match a hidden element); `key: <Name>`
presses a key on the page, with the terminal's names (Up and Down become Playwright's arrows). Paths in `upload`
are absolute or relative to the project folder and are checked before any browser starts, so a typo costs
nothing. The schema validates the shapes (a selector needs one of css, label, placeholder, role or text).

## D14. Web action `save`: a page value into a private file (2026-12-09)
DQA-286 video 13 creates a personal API token on a web page (shown once, on screen) and then types `cad-portal
login`, which must receive that token. `capture` could carry it only as a spec variable, and variables are listed
in `meta.json` and the run's `capture.json`; the design allows the token on screen and nowhere else. A new action,
`save: {from: <selector>, file: <path>}`, writes the text or input value of the element to a file created with
mode 0600 (a folder it creates is 0700; an existing file is replaced, so it cannot keep looser permissions). The
terminal side needs nothing new: the spec's hidden shell setup reads the file (`cad-portal login --token
"$(cat ...)"`). It is an action, not a `capture` option, because `capture` is a step-level regex over the whole page
text feeding `{name}`; a selector and a file are a different contract and must not share its path into variables.
The value is held in memory only: the step's record gets `saved: [<path>]` (no value, no length), and the value is
replaced by `[saved]` in the step text files (`text/<step>.txt`, which the QA scan reads), in step error messages
and in logs. Paths expand `~` and `$VAR` (an unset one is an error) and are otherwise relative to the project
folder. The file stays after the run (a spec `cleanup` can remove it); the video still shows what was on screen.
