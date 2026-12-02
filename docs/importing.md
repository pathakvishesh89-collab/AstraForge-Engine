# Importing 3D models

AstraForge imports **glTF 2.0** in both containers: binary `.glb` and JSON `.gltf`.

## How to import

| Where | How |
| --- | --- |
| Desktop app | **File → Import Model…** (`Ctrl+I`), or drag a `.glb`/`.gltf` onto the viewport |
| Browser build | **File → Import Model…** (`Ctrl+I`), or drop the file on the viewport |
| Code | `await editor.importModel({ name, data })` where `data` is an `ArrayBuffer` (GLB) or JSON string (glTF) |

The importer registers meshes and materials with the engine, then builds the node hierarchy under
a single root entity named after the file. The editor camera frames the result, the import becomes
one undoable command, and the console reports stats plus any warnings.

Imported geometry is stored **inside the scene bundle** (`meshes` array, base64 typed arrays), so
**File → Save Scene As…** produces a self-contained `.scene.json` that reopens with the model
intact. Browser autosave drops the geometry payload above ~4 MB (browser quota) and says so in the
console — use Save Scene As for heavy models.

## Supported

| Area | Detail |
| --- | --- |
| Containers | `.glb` (JSON + BIN chunks), `.gltf` with embedded `data:` buffers |
| Accessors | All component types, interleaved buffer views (`byteStride`), normalized integers, sparse substitution |
| Primitives | Triangle lists, strips and fans; multiple primitives per mesh become separate child entities |
| Attributes | `POSITION`, `NORMAL` (generated when missing), `TEXCOORD_0`, `COLOR_0`, indices |
| Materials | `pbrMetallicRoughness` factors, base-colour / normal / metallic-roughness textures, emissive (+ `KHR_materials_emissive_strength`), `alphaMode` BLEND/MASK, `doubleSided`, `KHR_materials_unlit` |
| Textures | PNG/JPEG embedded as `data:` URIs or image buffer views; decoded to GPU textures at import |
| Nodes | TRS or 4×4 matrix transforms (decomposed), nested hierarchies, multiple scene roots |
| Animation | `translation` / `rotation` / `scale` channels, LINEAR and (approximated) STEP/CUBICSPLINE timing, split per node and attached as `AnimationPlayer` clips |
| Scale | Meshes are deduplicated by glTF mesh/primitive index; instanced nodes share one GPU mesh |

## Not supported yet

| Feature | Behaviour today |
| --- | --- |
| Skins / skeletal animation | Imported as static meshes; a warning is logged and a toast explains it |
| Morph targets | Ignored |
| External `.bin` buffers | Import fails with a message telling you to export a `.glb` |
| External image files | Texture is skipped with a warning |
| `KHR_draco_mesh_compression`, `KHR_texture_basisu` | Required extensions produce a hard error; optional ones are ignored |
| FBX / OBJ / USD | Not imported (see [gap analysis](engine-gap-analysis.md)) |
| Second UV set | Textures referencing `TEXCOORD_1` are skipped with a warning |
| Material variants, cameras, punctual lights, animations on bones | Not imported |

## Tips

- Export **GLB with embedded textures** from Blender (`File → Export → glTF 2.0 → Format: glTF Binary`).
- Apply modifiers and transforms before export; the importer respects node transforms but does not
  bake modifiers.
- Keep single meshes under ~1–2 million triangles — the renderer is forward-shaded and CPU-culled.
- Materials arrive as separate library entries named after the glTF material; edit them in the
  inspector like any other material.
