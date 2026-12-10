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
    getHealth: () => Promise<any>;
    getMetrics: () => Promise<any>;
    exitApp: () => void;
    minimizeApp: () => void;
    toggleCompanion: () => void;
    enterMiniMode: () => void;
    enterMainMode: () => void;
    readClipboardText: () => Promise<string>;
    pickFileAndRead: () => Promise<PickedFileResult | null>;
    pickFolder: () => Promise<string | null>;
  };
  companion: {
    onStateChange: (callback: (state: any) => void) => () => void;
    sendAction: (action: string, payload?: any) => void;
    setExpanded: (expanded: boolean) => void;
    close: () => void;
    reportBackgroundTask: (task: BackgroundTaskPayload) => void;
  };
}

contextBridge.exposeInMainWorld('nexusAPI', {
  system: {
    getSessionToken: () => ipcRenderer.invoke('system:session-token'),
    getHealth: () => ipcRenderer.invoke('system:health'),
    getMetrics: () => ipcRenderer.invoke('system:metrics'),
    exitApp: () => ipcRenderer.send('app:exit'),
    minimizeApp: () => ipcRenderer.send('app:minimize'),
    toggleCompanion: () => ipcRenderer.send('companion:toggle'),
    enterMiniMode: () => ipcRenderer.send('app:enter-mini-mode'),
    enterMainMode: () => ipcRenderer.send('app:enter-main-mode'),
    readClipboardText: () => ipcRenderer.invoke('system:read-clipboard'),
    pickFileAndRead: () => ipcRenderer.invoke('dialog:pick-file'),
    pickFolder: () => ipcRenderer.invoke('dialog:pick-folder'),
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
    setExpanded: (expanded: boolean) => {
      ipcRenderer.send('companion:resize', Boolean(expanded));
    },
    close: () => {
      ipcRenderer.send('companion:close');
    },
    reportBackgroundTask: (task: BackgroundTaskPayload) => {
      ipcRenderer.send('companion:background-task', task);
    }
  }
});
