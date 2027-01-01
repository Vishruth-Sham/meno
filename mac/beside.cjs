/* eslint-disable @typescript-eslint/no-require-imports -- A sandboxed page of the app can load nothing else. */
/** What Meno's page knows in the small window beside Preview. That it is there makes the page show only that. */
const { contextBridge, ipcRenderer } = require('electron')
let on = null
const early = []
ipcRenderer.on('beside', (_, what) => { if (on) on(what); else early.push(what) })
if (location.protocol === 'http:') contextBridge.exposeInMainWorld('menoBeside', {
  on: (fn) => { on = fn; for (const what of early.splice(0)) fn(what) },
  size: (height) => ipcRenderer.send('beside-size', height),
  close: () => ipcRenderer.send('beside-close'),
  permit: () => ipcRenderer.send('beside-permit'),
  open: (chat) => ipcRenderer.send('beside-open', chat),
})
