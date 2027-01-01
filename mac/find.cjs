/* eslint-disable @typescript-eslint/no-require-imports -- A sandboxed page of the app can load nothing else. */
const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('finder', {
  find: (words, how) => ipcRenderer.send('find', words, how), close: () => ipcRenderer.send('find-close'),
  on: (found, again) => { ipcRenderer.on('found', (_, at, of) => found(at, of)); ipcRenderer.on('again', () => again()) },
})
