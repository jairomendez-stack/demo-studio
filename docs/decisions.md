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
