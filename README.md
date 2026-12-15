# Nox

Build a 3D physics experiment from a sketch or a command. Change one variable and compare the motion with the original run.

[Open Nox](https://nox-icehacks.vercel.app) · [Watch the original 76-second demo](https://youtu.be/wTUoFWWepdk) · [Demo files and captions](https://github.com/Advaita-G/nox-icehacks/releases/tag/final-film-2026-11-15)

Built for IceHacks by **Advaita Gupta** (physics workbench, measurements and recovery) and **Juwon** (sketch interpretation, voice and editor). We shared integration and testing.

## Try the same ramp under two gravities

1. Open **Try the ramp**. The ball starts from rest and rolls for two simulated seconds. The dots mark its recorded positions.
2. Choose **Compare Moon gravity**. Nox keeps the original run, restores the starting setup and changes gravity from 9.81 to 1.62 m/s² downward. The gold wireframe follows the original ball.
3. Select the speed readout or ask **“Compare”**. In the default scene, the ball reached **4.432 m/s** and **0.732 m/s** respectively at 2.000 s. These numbers come from Rapier. They describe this simulated ramp.

The demo runs locally without a model, microphone or account. [The test](tests/physics-conversation.test.mjs) checks both starting poses, the final tick and the retained baseline.

## Speak or type

Use **Talk to Nox** or **Type instead**. Nox replies on screen. Voice is opt-in and may use your browser’s online recognition service. A partial transcript never executes a command.

Try “Create a pendulum”, “Pause”, “Step forward”, “Run for two seconds”, “How fast is it?” or “Show me the graph”. An ordinary edit such as “Set the ball’s mass to two kilograms” creates a version from the visible state. Use “Undo” to return to the previous version. **Save** stores the experiment in this browser and reopens it paused.

For a custom sketch, add a drawing without personal information. The external model estimates missing measurements and may ask a question. Its free quota can run out.

## Does a drawn ramp actually work?

A rectangular box can have the same width, height and depth as a triangular ramp. Drop a ball on the box and it stays put. That makes the experiment wrong even if the model recognized the word “ramp.”

The [drawing compiler](server/drawing.ts) now takes the high side of a wedge and builds [six vertices](src/physics/geometry.ts) for the renderer and collider. A wedge with no high side fails validation. We tested the same ball dropped from the same point above three surfaces.

| Surface | Horizontal position after one simulated second |
| --- | ---: |
| Flat box | 0.000 m |
| High on the left | +1.059 m |
| High on the right | -1.059 m |

[Reproduce the test](tests/drawing-plan.test.mjs) after `npm ci` with Node.js 22.18 or newer.

```sh
node --test --test-name-pattern=ramp tests/drawing-plan.test.mjs
```

The test starts with a structured drawing plan, then runs Rapier for 120 steps. It checks the compiler and physics. Image recognition can still misread a sketch.

## Run locally

Use Node.js **22.18 or newer**.

```sh
npm ci
npm test
npm run build
npm run dev
```

Open the localhost URL printed by Vite. The real solver and three recorded experiments run without credentials. For a local production build, run `npm run preview` after building.

The shared input package has its own regression suite:

```sh
npm ci --prefix packages/input
npm test --prefix packages/input
npm run build --prefix packages/input
```

Use the root app for Nox's 3D interface. The standalone input-package UI is a preserved earlier prototype, not another product entry point. [Runtime setup](docs/RUNTIME.md)

## How it works

| Layer | Implementation |
| --- | --- |
| Input | Typed requests and final speech transcripts use one command handler. Camera, upload, drop and paste retain the drawing identity. |
| Interpretation and edits | Picture uploads start source-aware interpretation automatically. Metric geometry and model-proposed degree rotations/supports compile to validated physics. Clear reversible edits apply and acknowledge; ambiguous/destructive/mechanism changes retain question/review paths. Versions support local undo. |
| Physics and rendering | Rapier3D 0.21.0 advances rigid bodies at 120 fixed steps/s. Three.js 0.186.0 renders the same geometry used for collision. |
| Measurement and recovery | Selected-body samples drive plots; baseline, versions, source and checkpoints survive Save/reload and portable export. |

[Architecture](docs/ARCHITECTURE.md) · [Verification and evidence boundaries](docs/VERIFICATION.md)

## What is live, and what is recorded

The ramp-and-ball and ordinary domino requests create fresh local scene data and run the real solver. The spring demonstration also produces new local measurements. Library examples are labelled recorded experiments, with the solver running their saved scenes. None of these is fresh vision inference.

New drawing/photo interpretation and language outside the local command set use the free server-side NVIDIA/OpenRouter provider. Images go to the external free service: use drawings without personal or confidential information. Its daily allowance is finite; exhausted capacity must stop or report an error rather than charge money or select a paid fallback. The metric drawing plan compiles into the same strictly validated scene; language edits remain reviewed. Requests have a 120-second deadline and clarification can require further requests. There is no universal conversion-time or recognition guarantee. [Verification](docs/VERIFICATION.md).

Nox models rigid mechanics and a declared fan-airflow approximation. Drawn water, cloth or electrical objects can have explicitly labelled rigid visual proxies; fluid flow, deformation and electricity are not simulated. If such behavior is central to the request, Nox asks about the intended approximation. Invalid geometry, unavailable service and cancelled work remain visible. Results describe the declared setup, not a guarantee about a real object.

The demo film shows an earlier build with synthetic speech. See the [original release notes](https://github.com/Advaita-G/nox-icehacks/blob/92be1dd20e22a47fdbd54ed130967702632f3ef0/README.md), [model checks](docs/evidence/public-free-ai-2026-11-15/README.md) and [conversation tests](docs/evidence/automatic-conversation-2026-11-15/README.md) for the recorded versions and limitations.

## Credits

We used Rapier for physics and Three.js for rendering. Codex and Claude Code assisted with implementation and review.

[Attribution and provenance](ATTRIBUTION.md) · [Third-party notices](THIRD_PARTY_NOTICES.md) · [Copyright status](COPYRIGHT.md)
