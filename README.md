# oxifoc slides

Talk slides about [oxifoc](https://github.com/okhsunrog/oxifoc), built with
[Slidev](https://sli.dev) on top of [Vite+](https://viteplus.dev).

The live demo slide runs the actual firmware control stack in the browser:
`oxifoc-core`'s `FocDriver` (velocity loop, Hall estimator, back-EMF observer
with sensorless cold start, SVPWM) closed-loop against its `VirtualMotor` plant,
compiled to `wasm32-unknown-unknown` (~92 KiB). The
3D Flipsky 5065 model is driven straight from the simulation, and the
12N14P stator teeth glow with the flux of the simulated phase currents.

## Layout

- `slides.md` — the deck
- `global-top.vue` and `components/MotorLab.vue` — the motor shared across slides
- `lib/` — wasm wrapper, strip charts, 3D motor model, winding layout
- `wasm/` — Rust crate wrapping the closed loop (`sim.rs`) for wasm-bindgen;
  `examples/` hold the estimator forensics scripts used while building it

## Running

Needs Rust with the `wasm32-unknown-unknown` target and
[`wasm-pack`](https://github.com/wasm-bindgen/wasm-pack).

```sh
vp install
vp run dev      # builds the wasm pkg, then starts Slidev on :3030
vp run build    # static build into dist/
vp test         # winding layout tests
cargo test --release --manifest-path wasm/Cargo.toml   # closed-loop tests
```

For PDF export, install Chromium with `vpx playwright install chromium`, then run
`vp run export`.

Advance with the presentation remote or `PageDown`. The 30-minute RustCon talk occupies slides 1–42. Slide 42 keeps the slides and feedback QR codes on screen for questions. Speaker notes include rehearsal times. Slide 27 drops the command link and lets the firmware deadman stop the motor. The demo on slide 30 opens on the
assembled motor, then each click reveals the cutaway, runs a velocity-control
transient, runs a current-control transient, then disconnects the Hall inputs and uses the back-EMF observer. The graphs hold the result
until the next click. The next slide returns the motor to the background.
The demo slide's `motor: demo` and `clicks: 4` are set in `slides.md`.

The closing QR points to the deck on its serving host. A localhost rehearsal
links to the slides repository. Set `VITE_TALK_URL` when building for a
specific audience URL.

The deck is published at <https://okhsunrog.github.io/oxifoc-slides/> by `.github/workflows/pages.yml` on every push to `main`; the offline single file is at `oxifoc-slides-offline.html` next to it.

`bun run build:offline` writes `dist-offline/oxifoc-slides.html`: the whole deck,
wasm demo included, in one file that opens by double-click from `file://` with
no network. Append `#/presenter/1` to its URL in a second window for the
presenter view.

For Interloquarium, open `http://localhost:3030/1?interloquarium=1` in the
show tab during `vp run dev`. Run `vp run presentation:export` to generate
`presentation.json`, then select that file in Interloquarium for cues and timing.
Run the export again after editing the slides or `talk-draft.md`.
The tab keeps its UUID and sequence in session storage. Slidev sends position
changes and a two-second heartbeat to the local control socket. The show
continues if the resident application is unavailable. The slide's
`presentationId` matches the `<!-- presentation: ID -->` marker in the script.
A `<!-- step: N -->` marker selects the following quoted speech for that click.

The background runs the same 20 kHz simulation in slow motion. At the
700 rpm setpoint, the rotor makes one visible turn in 30 seconds. The
playback rate doubles in the middle of a slide transition. Chart scenarios
use their own playback rate and hold their last sample while the rotor
continues moving.

Open `/1?editPose=1` to edit the poses outside the talk. Each ordinary slide gets its own pose in the editor. Set a stable
`motorPoseId` when a slide may be reordered. To publish a pose with the
deck, set its fields in the slide frontmatter, for example:

```yaml
motorPoseId: torque-speed
motorPose: { scale: 1.6, x: 3, y: 0.1, z: 2, rx: 75, ry: 0, rz: -20, style: drawing, fov: 0 }
```

Slidev 53.1's Twoslash integration requires TypeScript 6.

`wasm/Cargo.toml` pins `oxifoc-core` to a git revision; uncomment the
`[patch]` block there to develop against a local oxifoc checkout.
