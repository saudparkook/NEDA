import { contextBridge, ipcRenderer } from 'electron'
import type { NedaBridge } from '../shared/bridge'

const listen = (channel: string) => (cb: (s: any) => void) => {
  const fn = (_: unknown, s: any): void => cb(s)
  ipcRenderer.on(channel, fn)
  return () => void ipcRenderer.off(channel, fn)
}

const bridge: NedaBridge = {
  getApp: () => ipcRenderer.invoke('app:get'),
  onApp: listen('app'),
  getPopup: () => ipcRenderer.invoke('popup:get'),
  onPopup: listen('popup'),
  call: (method, params) => ipcRenderer.invoke('call', method, params),
  findHubs: () => ipcRenderer.invoke('hubs:find'),
  setupHub: (p) => ipcRenderer.invoke('hub:setup', p),
  joinHub: (p) => ipcRenderer.invoke('hub:join', p),
  leave: () => ipcRenderer.invoke('leave'),
  askAgain: () => ipcRenderer.send('ask-again'),
  setPort: (port) => ipcRenderer.invoke('hub:port', port),
  hideRequest: (id) => ipcRenderer.send('request:hide', id),
  setAutoStart: (on) => ipcRenderer.invoke('autostart', on),
  popupHeight: (px) => ipcRenderer.send('popup:height', px),
  dismissNotice: (id) => ipcRenderer.send('notice:dismiss', id),
  openMain: () => ipcRenderer.send('main:open'),
  installUpdate: () => ipcRenderer.send('update:install'),
  openChat: (id) => ipcRenderer.send('chat:open', id),
  chatVisible: (id) => ipcRenderer.send('chat:visible', id),
  onOpenChat: listen('open-chat'),
  onChat: listen('chat'),
  openQuick: () => ipcRenderer.send('quick:open'),
  hideQuick: () => ipcRenderer.send('quick:hide'),
  windowHeight: (px) => ipcRenderer.send('window:height', px),
  setPrefs: (p) => ipcRenderer.invoke('prefs', p)
}
contextBridge.exposeInMainWorld('neda', bridge)
