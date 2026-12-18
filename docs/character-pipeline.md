# Character pipeline

How Eclipse turns a description or a picture into a rigged, textured player character, and why it
uses the models it does.

```
description ──FLUX.1 [schnell]──► reference image (front view, A-pose, plain background)
                                        │  or the user's own upload
                                        ▼
                         Hunyuan3D-2.1 shape (DiT, flow matching) ──► mesh
                                        ▼
                         Hunyuan3D-Paint 2.1 ──► baked PBR textures (albedo, metal/rough)
                                        ▼
            studio (browser): skeleton fitting + geodesic skin binding ──► rigged GLB
                                        ▼
            game: procedural animation + character shader (src/vessa.js)
```

## Where each step runs

| Step | Code | Runs on |
|---|---|---|
| Reference image | `src/studio/hf.js` `generateConcept` | Space `black-forest-labs/FLUX.1-schnell` (ZeroGPU) |
| Shape and texture | `src/studio/hf.js` `imageTo3D` | Space `tencent/Hunyuan3D-2.1`, endpoint `/generation_all` (ZeroGPU) |
| Skeleton and skin | `src/studio/autorig.js` in `rig.worker.js` | the viewer's browser, about 1 s |
| Export | `src/studio/build.js` (three.js GLTFExporter) | the viewer's browser |
| Into the game | `src/charstore.js` (IndexedDB) read by `src/vessa.js` | the viewer's browser |

Open the studio with `npm run studio`, or from the game's main menu. `npm run character -- --desc "…"`
runs the two generation steps from the command line (`tools/character/generate.mjs`).

**Inside the Claude artifact viewer**, pages cannot call other sites, so the two Hugging Face
steps only work when the studio is served from `npm run dev` or any ordinary web host. The artifact
copy can still open, rig, preview and download a GLB and put it in the game.

## Model survey (December 2026)

Checked against each model card, repository and the Hugging Face API. "Space tested" means a real
inference call from this project, not just the Space's RUNNING status.

| Model | Licence | Output | PBR textures | GPU need | Speed | Space tested |
|---|---|---|---|---|---|---|
| **Hunyuan3D-2.1** (Tencent) | Tencent Hunyuan Community; not valid in the EU, UK, South Korea; separate licence above 1M monthly users | GLB, mesh + baked texture | Yes: albedo, metallic, roughness (Paint 2.1) | 10 GB shape, 21 GB texture, 29 GB both | 32 s shape + 90 s texture on the Space | **Yes, works.** 133 s end to end for Vessa |
| Hunyuan3D-2 / 2mini | same family licence | GLB | albedo only (Paint 2.0) | ~6–16 GB | faster than 2.1 | Space running, not called |
| **TRELLIS.2-4B** (Microsoft) | MIT | GLB, O-Voxel → mesh | Yes, including opacity | 24 GB+ (A100/H100 verified) | 3 s at 512³, 17 s at 1024³, 60 s at 1536³ on H100 | **Refused:** the Space asks for 360 s of ZeroGPU, more than a free account's per-call limit (needs HF PRO) |
| TRELLIS (v1, image-large) | MIT | GLB, Gaussians | albedo | ~16 GB | ~10–20 s | community Space running, not called |
| Stable Fast 3D (Stability) | Stability AI Community (free under $1M revenue) | GLB with UV unwrap | albedo + roughness/metal *values*, not maps | ~6 GB | under 1 s | Space running, not called |
| TripoSR (Stability + Tripo) | MIT | OBJ/GLB, vertex colours | No | ~6 GB | under 1 s | Space in RUNTIME_ERROR |
| TripoSG (VAST) | MIT | shape only | No | 8 GB+ | seconds | not called |
| FLUX.1 [schnell] (concept step) | Apache-2.0 | image | — | ZeroGPU | **7.5 s** for 768×1024 | **Yes, works** |

### Why Hunyuan3D-2.1

- **Characters.** Its shape model keeps thin parts that game characters live on: fingers, horns,
  wing membranes, hair strands and boot laces all came through on Vessa. Faster single-pass
  reconstructors (SF3D, TripoSR) round them off.
- **Real PBR.** It is the only accessible model here that bakes metal and roughness maps, not just
  albedo or a single value.
- **Works today on free hardware.** It was the one high-quality Space that completed a run from this
  project. TRELLIS.2 is comparable or better in geometry and has the friendlier MIT licence, but its
  Space needs an HF PRO account, and running it yourself needs a 24 GB+ data-centre GPU.
- **Integration.** One call returns a textured GLB that three.js loads as-is.

**Costs of the choice.** The licence does not cover the EU, the UK or South Korea, and it extends to
*outputs* ("must not use, reproduce, modify, distribute, or display … Output … outside the
Territory"). A project that serves players there should swap the mesh step to TRELLIS.2 (MIT):
`imageTo3D` is the only function that would change. The generated metal map is also unreliable
(Hunyuan marked Vessa's wings as metal), so the game re-derives materials from the albedo instead
of trusting it (see below).

## Skeleton fitting (`src/studio/autorig.js`)

Image-to-3D models return a static mesh. The studio fits the game's 28-joint skeleton:

1. **Voxelise** the surface at height/170 and flood-fill the outside, so solid = inside the body.
2. **Measure, don't assume.** Horizontal cross-sections of the solid are split into connected
   components:
   - *Neck*: the upper-body slice of least area. Head height / total height picks proportions
     between adult anthropometry (Drillis & Contini, 1966) and chibi (Vessa's hand-placed rig).
   - *Crotch*: scanning up from the feet, the first slice where the two leg sections join.
     Knee, ankle and hip-joint heights are fractions of the measured leg length; hips, spine, chest
     and shoulders are fractions of the measured trunk (crotch to neck).
   - *Knees, ankles*: centroids of the leg sections at those heights; the stance width comes from
     the ankles. Sections behind the hips (a tail tip near the ground) are ignored.
   - *Arms*: followed slice by slice down from the armpit, each section next to the last. An arm
     that merges into the body early (a hand on the hip) takes the mirror image of the other arm.
     A T-pose is detected when the shoulder line stays solid far out at chest depth.
   - *Tail and wings*: placed from Vessa's layout and bound only if the model has volume there.
   - *No separate legs* (mermaid, long robe): leg joints stay in the skeleton but bind nothing, so
     the lower body follows the hips instead of being torn by the walk cycle.
3. **Bind** with geodesic voxel binding (Dionne & de Lasa, 2013): each joint's distance field is
   grown *through the solid* (26-neighbourhood Dijkstra, run as a Dial bucket queue on integer
   distances, about 50 times faster than a binary heap), `w = ((1−α)d + αd²)^−λ` with α = 0.5,
   λ = 4, d in units of 5% of the height; top four joints per vertex. An arm never pulls the torso
   and the tail never pulls a leg, because the distance between them through the body is long.

Measured on three meshes (desktop CPU, Node):

| Mesh | Found | Time |
|---|---|---|
| Vessa (hand-rigged reference) | chibi, crotch 35.5%, tail and wings; joints within 1–3 cm of the hand rig | 1.1 s |
| Hunyuan example boy | chibi, crotch 21.4%, right arm mirrored | 0.9 s |
| Hunyuan example mermaid | no separate legs, lower body on the hips | 0.9 s |

## Materials in the game (`src/vessa.js`)

Generated textures are re-read with PBR rules instead of trusted as-is. Vessa uses a profile tuned to
her palette: lilac skin with wrap-lit subsurface scattering (F0 0.028), Kajiya-Kay dual-lobe hair,
brass as the only metal, back-lit wing membranes, cyan rune paint as emissive, and an eye rig.
Studio characters (`userData.eclipse.profile = "generic"`) use generic rules: subsurface scattering
only on human-range skin hues, no metal, no eye rig, and an untextured model gets its base colour.

## Licences to keep with distributed builds

- Hunyuan3D-2.1 outputs (`public/char/vessa.glb` and anything the studio generates): Tencent Hunyuan
  3D 2.1 Community License, territory-limited as above. "Tencent claims no rights in Outputs You
  generate."
- FLUX.1 [schnell] images: Apache-2.0.
- three.js, three.quarks, Rapier, @gradio/client: MIT / Apache-2.0.
