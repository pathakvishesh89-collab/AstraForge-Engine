/**
 * Contract implemented by `desktop/preload.cjs`.
 *
 * The desktop host is optional: the same editor bundle also runs in a browser,
 * where `window.astraDesktop` is simply undefined.
 */

export interface DesktopSceneFile {
  name: string;
  path: string;
  text: string;
  error?: string;
}

export interface DesktopSaveRequest {
  text: string;
  suggestedName?: string;
  forceDialog?: boolean;
}

export interface DesktopSaveResult {
  saved: boolean;
  canceled?: boolean;
  path?: string;
  name?: string;
  error?: string;
}

export interface DesktopImportFile {
  name: string;
  path: string;
  base64: string;
  error?: string;
}

export interface DesktopVersions {
  app: string;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
  arch: string;
}

export interface AstraDesktopBridge {
  readonly isDesktop: true;
  readonly platform: string;
  versions(): Promise<DesktopVersions>;
  openScene(): Promise<DesktopSceneFile | null>;
  importModel(): Promise<DesktopImportFile | null>;
  saveScene(request: DesktopSaveRequest): Promise<DesktopSaveResult>;
  showAbout(): Promise<boolean>;
  onMenu(callback: (action: string) => void): () => void;
}

declare global {
  interface Window {
    astraDesktop?: AstraDesktopBridge;
  }
}
