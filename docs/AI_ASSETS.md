# AI-generated assets

Every asset on the site that was produced by an AI model is listed here, with
its path, what it is, and the prompt used, so each one can be found and
replaced by hand-made or photographed work later.

## Current status

**No AI-generated files are shipped yet.** The hero redesign was built while
the image-generation account had no credits, so every surface in it is
procedural (generated in code at runtime):

| What | Where it comes from |
| --- | --- |
| Concrete texture on the architecture wall | `src/scripts/concrete-texture.js` (procedural, drawn into a canvas) |
| Amber glow on the wall behind the octree | Radial gradient drawn into a canvas in `src/scripts/octree-scene.js` |
| Wall, juts, octree, swarm | `src/lib/architecture.js`, `src/lib/octree-build.js`, `src/scripts/octree-scene.js` |

The only AI-generated input to this redesign is the **design mockup** the
layout is modelled on. It is a reference image only and is not in the repo.

## Asset slots

These are the files the site will pick up automatically if they exist. Drop a
replacement in, rebuild, and it is used; delete it and the site falls back to
the procedural version.

| Path | What it is | Used by | Status |
| --- | --- | --- | --- |
| `public/textures/concrete.jpg` | Seamless, tileable cast-concrete texture, square, 512 to 1024 px, flat and evenly lit. Mapped triplanar onto every block of the wall. | `src/components/Stage.astro` passes it to the scene | Empty: procedural concrete in use |

## Planned prompts

Prompts prepared for the slots above, ready to run once a generator is
available (Fal, Meshy, or similar). When one is generated, move its row to
"Generated assets" below with the model and date.

| Slot | Prompt |
| --- | --- |
| `public/textures/concrete.jpg` | Seamless tileable texture, flat orthographic top-down photo of weathered brutalist cast concrete surface, fine pitting and air holes, subtle board-formed grain, faint water staining, neutral warm grey, evenly lit with no shadows, no vignette, no perspective, no objects, edges tile perfectly |

## Generated assets

| Path | What it is | Model | Prompt | Date |
| --- | --- | --- | --- | --- |
| _none yet_ | | | | |
