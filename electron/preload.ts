import { contextBridge, ipcRenderer } from 'electron';

function subscribe<T>(channel: string, callback: (value: T) => void): () => void {
  const listener = (_event: unknown, value: T) => callback(value);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

contextBridge.exposeInMainWorld('clipvault', {
  query: (filter: string, search: string, limit: number, offset: number) =>
    ipcRenderer.invoke('clips:query', filter, search, limit, offset),
  counts: () => ipcRenderer.invoke('clips:counts'),
  content: (id: number) => ipcRenderer.invoke('clips:content', id),
  copy: (id: number) => ipcRenderer.invoke('clips:copy', id),
  setPinned: (id: number, pinned: boolean) => ipcRenderer.invoke('clips:pin', id, pinned),
  setFavorite: (id: number, favorite: boolean) => ipcRenderer.invoke('clips:favorite', id, favorite),
  remove: (id: number) => ipcRenderer.invoke('clips:remove', id),
  clearAll: () => ipcRenderer.invoke('clips:clear'),
  getPaused: () => ipcRenderer.invoke('monitor:get-paused'),
  setPaused: (paused: boolean) => ipcRenderer.invoke('monitor:set-paused', paused),
  hide: () => ipcRenderer.send('window:hide'),
  onChanged: (callback: () => void) => subscribe<void>('clips:changed', callback),
  onPaused: (callback: (paused: boolean) => void) => subscribe<boolean>('monitor:paused', callback),
  onFocusSearch: (callback: () => void) => subscribe<void>('ui:focus-search', callback),
});
