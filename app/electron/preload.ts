import { contextBridge, ipcRenderer } from 'electron';

contextBridge.exposeInMainWorld('cadence', {
  storage: {
    call: (method: string, ...args: unknown[]) => ipcRenderer.invoke('storage', method, args),
  },
});
