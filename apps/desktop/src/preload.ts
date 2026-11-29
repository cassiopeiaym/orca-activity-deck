import { contextBridge, ipcRenderer } from 'electron';
import type { ItemPort, ListQuery, Ref, ChoiceRequest, StatusRequest } from '../../../packages/core/src/index.ts';
import type { Locale } from './i18n.ts';
// One named method per operation; no generic IPC, filesystem or process surface.
const api: ItemPort = Object.freeze({
  listBots: () => ipcRenderer.invoke('demo:listBots'),
  listItems: (query: ListQuery) => ipcRenderer.invoke('demo:listItems', query),
  getItem: (query: Ref) => ipcRenderer.invoke('demo:getItem', query),
  submitChoice: (request: ChoiceRequest) => ipcRenderer.invoke('demo:submitChoice', request),
  changeItemStatus: (request: StatusRequest) => ipcRenderer.invoke('demo:changeItemStatus', request)
});
contextBridge.exposeInMainWorld('orcaDemo', api);
contextBridge.exposeInMainWorld('orcaLanguage', Object.freeze({
  load: () => ipcRenderer.invoke('app:get-locale'),
  save: (locale: Locale) => ipcRenderer.invoke('app:set-locale', locale)
}));

const mode = process.argv.includes('--orca-widget-mode=remote') ? 'remote' :
  process.argv.includes('--orca-widget-mode=live') ? 'live' : 'demo';
contextBridge.exposeInMainWorld('orcaConnection', Object.freeze({
  mode,
  toggleMode: () => ipcRenderer.invoke('app:toggle-mode'),
  status: () => ipcRenderer.invoke('remote:status'),
  pair: (code: string, endpointOverride?: string) => ipcRenderer.invoke('remote:pair', code, endpointOverride),
  disconnect: () => ipcRenderer.invoke('remote:disconnect')
}));
