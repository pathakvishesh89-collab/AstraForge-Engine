# Desktop application

AstraForge ships as a Windows desktop application. The editor bundle is identical to the browser build; Electron provides the native window, menus, file dialogs and the installer.

## Process model

```
desktop/main.cjs      Electron main process — windows, menu, dialogs, state, packaging metadata
desktop/preload.cjs   context-isolated bridge (window.astraDesktop)
dist/                 the Vite build of apps/editor, loaded from file:// inside app.asar
```

The renderer bundle is loaded with `BrowserWindow.loadFile('dist/index.html')`. Vite is configured with `base: './'`, so every asset reference is relative and works from `file://`, including inside an asar archive. In development (`npm run desktop:dev`) the same renderer is loaded from the Vite dev server through `ASTRA_DEV_URL` instead.

The main process imports **no engine code**. Engine work happens in the renderer, exactly like the browser build, which keeps the host replaceable (a future native shell only has to provide the same four preload methods).

## Security posture

| Setting | Value | Why |
| --- | --- | --- |
| `contextIsolation` | `true` | Renderer code cannot reach Electron internals |
| `nodeIntegration` | `false` | No `require`, `process` or filesystem in the renderer |
| `sandbox` | `true` | Chromium renderer sandbox stays enabled |
| Preload surface | 4 methods | `openScene`, `saveScene`, `showAbout`, `onMenu` (+ `versions`) |
| `setWindowOpenHandler` | deny + `shell.openExternal` | Links open in the user's browser, never in-app |
| `will-navigate` | external http(s) blocked | The window cannot navigate away from the editor |
| Network | none | No remote URLs, no telemetry, no update pings |

File access is entirely mediated by the main process: the renderer sends scene JSON strings, the main process runs the native open/save dialog and writes/reads the file. The renderer never receives a path it can use to read arbitrary files.

## Native behaviour

- **Single instance** — a second launch focuses the existing window (`requestSingleInstanceLock`).
- **Window state** — bounds and maximised flag are persisted to `window-state.json` in `app.getPath('userData')` and restored on launch, clamped by the 1180×720 minimum size.
- **Menu accelerators** — menu items own the shortcuts and forward logical actions (`save-scene`, `play-toggle`, …) to the renderer, so the menu and the editor cannot drift apart.
- **Save semantics** — `Ctrl+S` writes to the last opened/saved path; `Ctrl+Shift+S` always prompts; `Ctrl+E` exports to a new file. The editor marks the scene clean on a successful write.
- **File association** — `.scene.json` documents are registered by the installer (`fileAssociations` in `desktop/electron-builder.yml`).
- **GPU fallback** — `ignore-gpu-blocklist`, `enable-gpu-rasterization`, `enable-zero-copy` and `enable-unsafe-swiftshader` let the editor start on VMs and remote desktops where Chrome would otherwise refuse WebGL2.
- **Crash reporting** — an uncaught main-process exception is surfaced in a native error dialog rather than dying silently.

## Building

```bash
npm install                  # installs electron + electron-builder (dev only)
npm run desktop              # production bundle, then launch the shell locally
npm run desktop:dev          # Vite dev server + Electron, hot reload
npm run dist:win             # release/AstraForge-Engine-Setup-<version>.exe + portable .exe
npm run dist:linux           # release/AstraForge-Engine-<version>-x64.AppImage
npm run dist:mac             # release/AstraForge-Engine-<version>-<arch>.dmg
```

Packaging configuration lives in [`desktop/electron-builder.yml`](../desktop/electron-builder.yml):

| Key | Value |
| --- | --- |
| `appId` | `dev.astraforge.engine` |
| `productName` | `AstraForge Engine` |
| `directories.output` | `release/` |
| `files` | `dist/**`, `desktop/main.cjs`, `desktop/preload.cjs`, icon, `package.json` |
| `asar` | `true`, maximum compression |
| `win.target` | `nsis` (x64) + `portable` (x64) |
| `nsis` | assisted installer, changeable install dir, elevation allowed, desktop + start-menu shortcuts |
| `fileAssociations` | `.scene.json` → AstraForge Scene |
| icons | `desktop/resources/icon.ico` (Windows), `icon.png` (Linux/macOS) |

Because the engine has zero runtime dependencies, the asar contains only the built bundle (~300 kB of JS/CSS) plus the two host scripts; the rest of the installer is the Electron runtime.

## Continuous delivery

[`.github/workflows/desktop.yml`](../.github/workflows/desktop.yml) triggers on tags matching `v*` (and manual dispatch):

1. `npm ci`, `npm run typecheck`, `npm test`, `npm run build` — a red test suite blocks packaging.
2. `electron-builder --win nsis portable --x64` on `windows-latest`.
3. `release/*.exe` uploaded as a workflow artifact and attached to the GitHub release (`contents: write`).
4. A parallel `ubuntu-latest` job builds the AppImage, extracts it, asserts `resources/app.asar` exists and is not truncated, then **boots the packaged application headlessly** under Xvfb and fails unless the renderer reports `{"ok":true}` — editor mounted, canvas present, WebGL2 context live. The verify path is `ASTRA_SMOKE_TEST=1`, which makes the main process evaluate the packaged bundle, print a JSON summary and exit with the result code.
5. The Windows job also rejects artifacts that are not oversized MZ/PE executables, so a broken packaging run cannot publish a stub.

Release a version with:

```bash
npm version patch          # bumps package.json + tags
git push origin HEAD --tags
```

## Code signing

The workflow does not sign binaries. To remove the SmartScreen prompt, add a signing certificate to the repository secrets and electron-builder will pick it up automatically:

```
CSC_LINK            base64 of the .pfx, or a URL
CSC_KEY_PASSWORD    certificate password
```

`CSC_IDENTITY_AUTO_DISCOVERY` is already disabled for unsigned builds so the pipeline does not fail looking for a certificate that is not there.

## Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| Blank window on launch | `dist/index.html` missing — run `npm run build` (`npm run desktop` does it for you) |
| "WebGL2 unavailable" | Driver blocklisted; the shell enables SwiftShader, but a real GPU driver is strongly recommended |
| `electron: not found` | `npm install` did not finish; Electron is downloaded by its postinstall script |
| Installer blocked by SmartScreen | Unsigned build — use "More info → Run anyway", or configure code signing |
| Second launch does nothing | Expected: the single-instance lock focuses the existing window |

## Headless verification

`ASTRA_SMOKE_TEST=1 <app> --no-sandbox --enable-unsafe-swiftshader` starts the shell without showing a window, waits for `#app` to mount, checks `canvas.getContext('webgl2')`, prints a single `[smoke] {...}` line and exits `0` only when the editor really initialised. CI runs it against the packaged AppImage, which shares `dist/`, `main.cjs`, `preload.cjs` and the Electron version with the Windows build.
