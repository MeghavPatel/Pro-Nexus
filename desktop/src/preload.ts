import { contextBridge, ipcRenderer } from 'electron';

export interface BackgroundTaskPayload {
  active: boolean;
  title?: string;
  detail?: string;
  progress?: number;
  status?: 'running' | 'done' | 'error';
}

export interface PickedFileResult {
  name?: string;
  path?: string;
  content?: string;
  truncated?: boolean;
  error?: string;
}

export interface NexusIPCBridge {
  system: {
    getSessionToken: () => Promise<string | null>;
    getBackendUrl: () => Promise<string | null>;
    getHealth: () => Promise<any>;
    getMetrics: () => Promise<any>;
    exitApp: () => void;
    minimizeApp: () => void;
    toggleCompanion: () => void;
    enterMiniMode: () => void;
    enterMainMode: () => void;
    setGenerationBusy: (busy: boolean) => void;
    getProcessMemory: () => Promise<{ total_working_set_mb: number; renderer_mb: number; total_private_mb: number; process_count: number }>;
    readClipboardText: () => Promise<string>;
    pickFileAndRead: () => Promise<PickedFileResult | null>;
    pickFolder: () => Promise<string | null>;
    pickExecutable: () => Promise<{ displayName?: string; executablePath?: string; error?: string } | null>;
    openModelsFolder: () => Promise<string>;
    importGgufModel: () => Promise<{ fileName?: string; destPath?: string; error?: string } | null>;
  };
  companion: {
    onStateChange: (callback: (state: any) => void) => () => void;
    sendAction: (action: string, payload?: any) => void;
    setExpanded: (opts: boolean | { expanded: boolean; width?: number; height?: number }) => void;
    close: () => void;
    reportBackgroundTask: (task: BackgroundTaskPayload) => void;
    getFloatingState: () => Promise<any>;
    setFloatingEnabled: (enabled: boolean) => Promise<any>;
    toggleFloating: () => Promise<any>;
    showFloating: () => Promise<any>;
    hideFloating: () => Promise<any>;
    moveTo: (pos: { x?: number; y?: number; dx?: number; dy?: number }) => Promise<{ x: number; y: number; width: number; height: number }>;
    setLaunchOnStartup: (launchOnStartup: boolean) => Promise<any>;
    setFloatingShortcut: (shortcut: string) => Promise<any>;
    getVisionCapabilities: () => Promise<any>;
    captureListSources: () => Promise<any>;
    captureScreen: (req: { mode: 'display' | 'window'; sourceId: string }) => Promise<any>;
    captureStartRegion: () => Promise<any>;
    captureConfirm: (captureId: string) => Promise<any>;
    captureDiscard: (captureId?: string) => Promise<any>;
  };
  regionSelect?: {
    submit: (region: { displayId: string; rx: number; ry: number; rw: number; rh: number }) => Promise<any>;
    cancel: () => Promise<any>;
  };
}

contextBridge.exposeInMainWorld('nexusAPI', {
  system: {
    getSessionToken: () => ipcRenderer.invoke('system:session-token'),
    getBackendUrl: () => ipcRenderer.invoke('system:backend-url'),
    getHealth: () => ipcRenderer.invoke('system:health'),
    getMetrics: () => ipcRenderer.invoke('system:metrics'),
    exitApp: () => ipcRenderer.send('app:exit'),
    minimizeApp: () => ipcRenderer.send('app:minimize'),
    toggleCompanion: () => ipcRenderer.send('companion:toggle'),
    enterMiniMode: () => ipcRenderer.send('app:enter-mini-mode'),
    enterMainMode: () => ipcRenderer.send('app:enter-main-mode'),
    setGenerationBusy: (busy: boolean) => ipcRenderer.send('app:set-busy', Boolean(busy)),
    getProcessMemory: () => ipcRenderer.invoke('system:process-memory'),
    readClipboardText: () => ipcRenderer.invoke('system:read-clipboard'),
    pickFileAndRead: () => ipcRenderer.invoke('dialog:pick-file'),
    pickFolder: () => ipcRenderer.invoke('dialog:pick-folder'),
    pickExecutable: () => ipcRenderer.invoke('dialog:pick-executable'),
    openModelsFolder: () => ipcRenderer.invoke('system:open-models-folder'),
    importGgufModel: () => ipcRenderer.invoke('dialog:import-gguf'),
  },
  companion: {
    onStateChange: (callback: (state: any) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, state: any) => callback(state);
      ipcRenderer.on('companion:state-update', listener);
      return () => {
        ipcRenderer.removeListener('companion:state-update', listener);
      };
    },
    sendAction: (action: string, payload?: any) => {
      ipcRenderer.send('companion:action', { action, payload });
    },
    setExpanded: (opts: boolean | { expanded: boolean; width?: number; height?: number }) => {
      if (typeof opts === 'boolean') {
        ipcRenderer.send('companion:resize', Boolean(opts));
      } else {
        ipcRenderer.send('companion:resize', {
          expanded: Boolean(opts?.expanded),
          width: opts?.width,
          height: opts?.height,
        });
      }
    },
    close: () => {
      ipcRenderer.send('companion:close');
    },
    reportBackgroundTask: (task: BackgroundTaskPayload) => {
      ipcRenderer.send('companion:background-task', task);
    },
    getFloatingState: () => ipcRenderer.invoke('companion:get-state'),
    setFloatingEnabled: (enabled: boolean) => ipcRenderer.invoke('companion:set-enabled', Boolean(enabled)),
    toggleFloating: () => ipcRenderer.invoke('companion:toggle-floating'),
    showFloating: () => ipcRenderer.invoke('companion:show-floating'),
    hideFloating: () => ipcRenderer.invoke('companion:hide-floating'),
    moveTo: (pos: { x?: number; y?: number; dx?: number; dy?: number }) => ipcRenderer.invoke('companion:move', pos),
    setLaunchOnStartup: (launchOnStartup: boolean) =>
      ipcRenderer.invoke('companion:set-launch-on-startup', Boolean(launchOnStartup)),
    setFloatingShortcut: (shortcut: string) =>
      ipcRenderer.invoke('companion:set-shortcut', String(shortcut ?? '')),
    getVisionCapabilities: () => ipcRenderer.invoke('companion:vision-status'),
    captureListSources: () => ipcRenderer.invoke('companion:capture-sources'),
    captureScreen: (req: { mode: 'display' | 'window'; sourceId: string }) =>
      ipcRenderer.invoke('companion:capture-execute', req),
    captureStartRegion: () => ipcRenderer.invoke('companion:capture-start-region'),
    captureConfirm: (captureId: string) =>
      ipcRenderer.invoke('companion:capture-confirm', { captureId }),
    captureDiscard: (captureId?: string) =>
      ipcRenderer.invoke('companion:capture-discard', { captureId }),
  },
  regionSelect: {
    submit: (region: { displayId: string; rx: number; ry: number; rw: number; rh: number }) =>
      ipcRenderer.invoke('region-select:submit', region),
    cancel: () => ipcRenderer.invoke('region-select:cancel'),
  }
});
