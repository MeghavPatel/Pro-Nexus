import { contextBridge, ipcRenderer } from 'electron';

export interface NexusIPCBridge {
  system: {
    getSessionToken: () => Promise<string | null>;
    getHealth: () => Promise<any>;
    getMetrics: () => Promise<any>;
    exitApp: () => void;
    minimizeApp: () => void;
    toggleCompanion: () => void;
  };
  companion: {
    onStateChange: (callback: (state: any) => void) => () => void;
    sendAction: (action: string, payload?: any) => void;
    setExpanded: (expanded: boolean) => void;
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
    }
  }
});
