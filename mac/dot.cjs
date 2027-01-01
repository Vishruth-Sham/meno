/* eslint-disable @typescript-eslint/no-require-imports -- A sandboxed page of the app can load nothing else. */
const { ipcRenderer } = require('electron')
addEventListener('DOMContentLoaded', () => document.querySelector('button').addEventListener('mousedown', (e) => { if (e.button === 0) ipcRenderer.send('dot') }))
