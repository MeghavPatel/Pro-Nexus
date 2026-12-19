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
    toggleMaximize: () => void;
    toggleCompanion: () => void;
    enterMiniMode: () => void;
    enterMainMode: () => void;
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
    moveBy: (dx: number, dy: number) => void;
    close: () => void;
    reportBackgroundTask: (task: BackgroundTaskPayload) => void;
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
    toggleMaximize: () => ipcRenderer.send('app:toggle-maximize'),
    toggleCompanion: () => ipcRenderer.send('companion:toggle'),
    enterMiniMode: () => ipcRenderer.send('app:enter-mini-mode'),
    enterMainMode: () => ipcRenderer.send('app:enter-main-mode'),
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
    moveBy: (dx: number, dy: number) => {
      ipcRenderer.send('companion:move-by', { dx, dy });
    },
    close: () => {
      ipcRenderer.send('companion:close');
    },
    reportBackgroundTask: (task: BackgroundTaskPayload) => {
      ipcRenderer.send('companion:background-task', task);
    }
  }
});
