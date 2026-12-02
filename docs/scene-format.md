# Scene format

AstraForge scenes are JSON documents. The format is versioned and tolerant: unknown components are reported, missing optional fields fall back to defaults, and entity order does not matter.

## Envelope

```json
{
  "format": "astraforge.scene",
  "version": 1,
  "name": "Astra Foundry",
  "settings": { "sky": { }, "fog": { }, "post": { }, "shadows": { }, "gravity": [0, -19.62, 0] },
  "entities": [ ],
  "materials": [ ],
  "scripts": [ ],
  "animations": [ ],
  "meshes": [ ]
}
```

`materials`, `scripts`, `animations` and `meshes` turn a scene into a **self-contained bundle**. `serializeScene` writes only the first six keys; `Engine.getSceneBundle` appends the assets. `Engine.loadSceneBundle` accepts both shapes.

## Entities

```json
{
  "id": 12,
  "name": "Energy Core",
  "parent": 4,
  "active": true,
  "transform": {
    "position": [0, 2.4, 0],
    "rotation": [0, 0.258819, 0, 0.965926],
    "scale": [0.9, 0.9, 0.9]
  },
  "components": [
    {
      "type": "PointLight",
      "properties": {
        "color": [1, 0.42, 0.13, 1],
        "intensity": 30,
        "range": 16,
        "enabled": true
      }
    },
    {
      "type": "ScriptComponent",
      "properties": { "script": "script:pulse", "enabled": true },
      "props": { "speed": 1.8, "amount": 0.12 }
    }
  ]
}
```

Rules:

- `id` is a number; `parent` references another entity's `id` or is `null`.
- `transform.rotation` is a quaternion `[x, y, z, w]`; the engine uses **YXZ** Euler ordering when converting.
- `active` is the entity's own flag; hierarchy activation is derived.
- Component values live under **`properties`** (format v1.1). The loader also accepts legacy flat payloads where values sit directly on the component object, which keeps hand-written files and older autosaves working.
- `props` holds a script's free-form property bag.
- Unknown component `type` entries are skipped and appended to `errors` instead of aborting the load.
- Component values are coerced through each property schema (`vec3` arrays become `Vec3`, colours become linear `Color`, numbers are clamped by the inspector but not by the loader).

## Value encodings

| Schema type | JSON |
| --- | --- |
| `number`, `integer` | number |
| `boolean` | boolean |
| `string`, `text` | string |
| `enum` | string |
| `asset` | string id (`primitive:cube`, `forge-steel`, `script:pulse`, `tex:brushed`) |
| `vec2`, `vec3`, `vec4` | `[x, y]`, `[x, y, z]`, `[x, y, z, w]` |
| `quat` | `[x, y, z, w]` |
| `euler` | `[x, y, z]` degrees |
| `color` | `[r, g, b, a]` linear 0–1 |

## Scene settings

| Group | Fields |
| --- | --- |
| `sky` | `sunDirection`, `sunColor`, `sunIntensity`, `sunSize`, `skyTop`, `skyHorizon`, `groundColor`, `ambient`, `haze` |
| `fog` | `enabled`, `color`, `density`, `height`, `heightFalloff` |
| `shadows` | `enabled`, `distance`, `bias`, `softness` |
| `post` | `bloom`, `bloomIntensity`, `bloomThreshold`, `exposure`, `vignette`, `saturation`, `contrast`, `toneMapping`, `fxaa` |
| `gravity` | `[x, y, z]` |
| `background` | `sky` or `color` |
| `backgroundColor` | `[r, g, b, a]` |
| `lightIntensity` | global multiplier for realtime lights |

Colours are `[r, g, b, a]`; directions are normalised vectors.

## Bundled assets

`materials` uses `MaterialJson`:

```json
{
  "id": "forge-steel",
  "name": "Forge Steel",
  "albedo": [0.32, 0.35, 0.4, 1],
  "metallic": 0.9,
  "roughness": 0.32,
  "emissive": [0, 0, 0, 1],
  "emissiveStrength": 0,
  "albedoTexture": "tex:brushed",
  "normalTexture": "tex:brushed-normal",
  "roughnessTexture": "",
  "uvScale": [2, 2],
  "normalStrength": 1,
  "opacity": 1,
  "transparent": false,
  "doubleSided": false,
  "unlit": false,
  "castShadow": true,
  "ao": 1
}
```

`meshes` carries geometry that is not a built-in primitive — currently the output of the glTF importer. Each entry is `{ id, name, vertexCount, positions, normals, uvs, colors, indices }` where the five payloads are base64-encoded typed arrays. `Engine.registerMesh(id, data)` adds a runtime mesh and keeps it in this list; `loadSceneBundle` rebuilds every mesh before entities are resolved, so an imported model survives save/reopen.

`scripts` is an array of `{ id, name, description, source }` and `animations` an array of clip JSON:

```json
{
  "id": "anim:drone-hover",
  "name": "Drone Hover",
  "duration": 4,
  "loop": true,
  "tracks": [
    { "channel": "position", "keys": [{ "t": 0, "v": [0, 0, 0] }, { "t": 2, "v": [0, 0.28, 0] }] }
  ]
}
```

## Versioning

`version` currently is `1`; the nested `properties` payload is a v1.1 reader/writer change and remains backward compatible with v1 files. Loaders are expected to ignore keys they do not know, which lets newer editors add settings without breaking older runtimes.

## Working with files

- **Ctrl+S** writes the bundle to `localStorage` (`astraforge.autosave.v2`) and shows the autosave time in the status bar.
- **File → Export Scene** downloads `<name>.astra.json`.
- **File → Open Scene** reads a file back; malformed payloads surface a toast and leave the current scene untouched.
- `npm run content` regenerates `samples/astra-foundry.scene.json` from the TypeScript scene builder, which is handy for diffing scene changes in review.
