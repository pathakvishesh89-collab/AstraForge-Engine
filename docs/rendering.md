# Renderer

WebGL2 / GLSL ES 3.00, forward shaded, HDR intermediate, with a hand-written post chain. Everything lives in `packages/renderer`.

## Frame graph

```
scene ──► shadow pass (2048² depth, orthographic sun) ──► uShadowMap
      ──► PBR forward pass  ──► hdr (RGBA16F, depth24)
      ──► bright pass       ──► bloom mip 0
      ──► 5× downsample    ──► bloom mips 1..4
      ──► 5× upsample      ──► bloom mips 4..0 (additive)
      ──► composite: tone map, grade, vignette, FXAA ──► back buffer
      ──► grid pass (world-space, distance-faded infinite grid)
      ──► overlay: selection bounds + gizmo lines (2D, LINES)
```

The sky is drawn first inside the HDR target as a fullscreen triangle; geometry then overwrites it. The grid and overlay run after the composite against the back buffer, so they stay crisp at display resolution.

`Renderer.resize(cssWidth, cssHeight)` applies `dpr` (clamped to 3, the editor clamps to 2), recreates every render target and letterboxes nothing — the canvas backing store always matches the CSS size times DPR.

If `EXT_color_buffer_float` is unavailable the HDR target falls back to `RGBA8`, and tone mapping still applies. This is reported in **Help → About** so support issues are diagnosable.

## Shadows

A single directional shadow map follows the scene camera:

- The sun direction comes from `world.settings.sky.sunDirection`.
- The light volume is fitted around the visible scene bounds, so shadows stay crisp near the camera without a cascaded setup.
- The PBR shader samples a 3×3 PCF kernel scaled by `shadows.softness`, with slope-scaled bias plus `shadows.bias`.
- Only entities whose `MeshRenderer.castShadow` is true are drawn in the depth pass; receivers are controlled by `receiveShadow`.

Shadow casters write linear depth into an `R32F`/`DEPTH` texture and the fragment shader compares projected depth with a small normal offset.

## Materials

`Material` is a flat PBR parameter block, not a node graph:

| Parameter | Uniform |
| --- | --- |
| `albedo` | `uAlbedo` (linear RGBA) |
| `metallic`, `roughness` | `uMetallic`, `uRoughness` |
| `emissive`, `emissiveStrength` | `uEmissive`, `uEmissiveStrength` |
| `albedoTexture`, `normalTexture`, `roughnessTexture` | `uAlbedoTex`, `uNormalTex`, `uRoughnessTex` + `uFlags` bits |
| `uvScale`, `normalStrength`, `ao` | `uUVScale`, `uNormalStrength`, `uAO` |
| `opacity`, `transparent`, `doubleSided`, `unlit` | blend state, cull state, `uFlags` bit 8 |

Textures are procedurally generated canvases (`tex:panel`, `tex:concrete`, `tex:brushed`, `tex:hazard`, `tex:checker`, `tex:noise`, `tex:grid-emissive`, `tex:cell` plus matching normal maps) uploaded with mipmaps and anisotropy 8. Normal maps use tangent reconstruction from screen-space derivatives, so meshes do not need tangents.

Builtins: `default`, `metal`, `gold`, `copper`, `darkmetal`, `concrete`, `crate`, `deck`, `forge-steel`, `ember`, … plus anything authored in the editor or loaded from a scene bundle. Missing ids resolve to `default`.

## Lighting

- 1 directional sun (`sky.sunColor`, `sky.sunIntensity`).
- Up to 16 point lights: position + range packed in `uPointPos[i].xyzw`, colour in `uPointColor[i].rgb`, windowed inverse-square attenuation.
- Up to 8 spot lights: direction + cosine outer angle in `uSpotDir[i].w`, inner cosine in `uSpotColor[i].w`, smooth cone falloff.
- Hemisphere ambient (`sky.ambient`, `sky.skyTop`, `sky.groundColor`) plus a cheap environment specular term evaluated from the reflected view vector. No prefiltered probes are required.
- `unlit` materials skip lighting entirely — useful for emissive accents and debug shapes.

The BRDF is GGX: `D_GGX`, height-correlated Smith visibility, Schlick Fresnel, energy-conserving diffuse (`kd = (1 - F)(1 - metallic)`) and Lambert `1/π`.

## Post processing

`world.settings.post`:

| Field | Effect |
| --- | --- |
| `bloom`, `bloomIntensity`, `bloomThreshold` | 5-level dual-filter bloom with additive upsample |
| `exposure` | exposure applied before tone mapping |
| `toneMapping` | `aces` (default), `reinhard`, `linear` |
| `saturation`, `contrast` | grade applied after tone mapping |
| `vignette` | radial darkening |
| `fxaa` | edge-directed anti-aliasing in the composite pass |

Bloom thresholds the HDR colour, so only genuinely bright pixels (emissive cores, sun glints) bleed.

## Sky

A fullscreen triangle reconstructs a world-space view direction from the inverse view-projection, then shades:

- zenith ↔ horizon gradient,
- ground bounce colour below the horizon,
- sun disk with size (`sky.sunSize`) and two-lobe glow,
- horizon haze biased toward the sun azimuth (`sky.haze`),
- ordered dithering to hide 8-bit banding.

The same horizon/ground colours feed fog and ambient, so sky and scene stay consistent when the environment is edited.

## Fog

Exponential-squared distance fog with an optional exponential height falloff (`fog.height`, `fog.heightFalloff`) blended per fragment. Fog colour is mixed in linear space before tone mapping, so it reads correctly with bloom.

## Overlay and gizmos

A single dynamic line buffer (`Overlay`) is filled every frame with:

- the infinite-feeling ground grid (adaptive spacing, fading with distance),
- selection AABB bounds,
- the translate / rotate / scale gizmo (three coloured axes, rotation rings, scale boxes, centre handle).

Gizmos are hit-tested in screen space (`Gizmo.hitTest`) against the current camera, then dragged with a ray/plane intersection (`beginDrag`, `dragTo`). Rotation and scale deltas are returned as a quaternion and a per-axis multiplier, so the editor applies them to the captured transform rather than accumulating error.

## Picking

`Renderer.pickEntity(world, camera, x, y)` builds a ray from the cursor, transforms it into each mesh's local space, intersects the mesh's local AABB (cached on the GPU mesh) and returns the nearest hit. `computeEntityBounds` unions the world-space boxes of an entity and its descendants for focus/outline.

This is analytic and GPU-free: selection works even while the renderer is paused or the canvas is being resized.

## Quality knobs

- `renderer.setDpr()` — resolution scaling (editor caps at 2).
- Shadow distance/softness/bias and post effects are exposed in **Inspector → Scene**.
- Lights beyond 16/8 are ignored per draw; the profiler shows active counts.
- Statistics (`drawCalls`, `shadowDrawCalls`, `triangles`, `visibleObjects`, `culledObjects`, `pointLights`, `spotLights`) are updated every pass and surfaced in the HUD and profiler.

## Shader layout

All GLSL lives in `packages/renderer/src/shaders.ts`: `pbrVS/pbrFS`, `shadowVS/shadowFS`, `gridVS/gridFS`, `skyFS`, `fullscreenVS`, `overlayVS/overlayFS`, `bloomPrefilterFS`, `downsampleFS`, `upsampleFS`, `compositeFS`, `fxaaFS` and `depthDebugFS`. Keeping them in one module means the uniform contract in `renderer.ts` can be audited next to the code that binds it.

Attribute locations are fixed (`0 position`, `1 normal`, `2 uv`, `3 colour`), so VAOs are built once per mesh and shared by every material.
