import { contextBridge, ipcRenderer } from 'electron'
import { IpcChannels, type OpenUmlBridge } from '../shared/ipc'

function subscribe<T extends unknown[]>(channel: string, listener: (...args: T) => void): () => void {
  const handler = (_event: Electron.IpcRendererEvent, ...args: unknown[]): void => listener(...(args as T))
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const bridge: OpenUmlBridge = {
  platform: process.platform,
  setMenu: (menu) => ipcRenderer.send(IpcChannels.setMenu, menu),
  onCommand: (listener) => subscribe<[string]>(IpcChannels.command, listener),
  openProjectFile: (filters) => ipcRenderer.invoke(IpcChannels.openProjectFile, filters),
  readTextFile: (path) => ipcRenderer.invoke(IpcChannels.readTextFile, path),
  readProjectBytes: (path) => ipcRenderer.invoke(IpcChannels.readProjectBytes, path),
  chooseSavePath: (defaultName, filters) => ipcRenderer.invoke(IpcChannels.chooseSavePath, defaultName, filters),
  writeTextFile: (path, content) => ipcRenderer.invoke(IpcChannels.writeTextFile, path, content),
  writeBinaryFile: (path, base64) => ipcRenderer.invoke(IpcChannels.writeBinaryFile, path, base64),
  showMessageBox: (options) => ipcRenderer.invoke(IpcChannels.showMessageBox, options),
  setDirty: (dirty, title) => ipcRenderer.send(IpcChannels.setDirty, dirty, title),
  onCloseRequested: (listener) => subscribe<[]>(IpcChannels.closeRequested, listener),
  confirmClose: () => ipcRenderer.send(IpcChannels.confirmClose),
  nativeEdit: (action) => ipcRenderer.send(IpcChannels.nativeEdit, action),
  chooseFolder: (title) => ipcRenderer.invoke(IpcChannels.chooseFolder, title),
  openExternal: (url) => ipcRenderer.send(IpcChannels.openExternal, url),
  showItemInFolder: (path) => ipcRenderer.send(IpcChannels.showItemInFolder, path),
  addRecentDocument: (path) => ipcRenderer.send(IpcChannels.addRecentDocument, path),
  takeStartupFile: () => ipcRenderer.invoke(IpcChannels.takeStartupFile),
  onOpenFile: (listener) => subscribe<[string]>(IpcChannels.openFile, listener),
  getAppInfo: () => ipcRenderer.invoke(IpcChannels.getAppInfo),
  checkForUpdates: () => ipcRenderer.invoke(IpcChannels.checkForUpdates),
  downloadUpdate: () => ipcRenderer.invoke(IpcChannels.downloadUpdate),
  installUpdate: (when) => ipcRenderer.invoke(IpcChannels.installUpdate, when),
  onUpdateProgress: (listener) => subscribe<[number]>(IpcChannels.updateProgress, listener),
  saveRecovery: (snapshot) => ipcRenderer.invoke(IpcChannels.saveRecovery, snapshot),
  readRecovery: () => ipcRenderer.invoke(IpcChannels.readRecovery),
  clearRecovery: () => ipcRenderer.invoke(IpcChannels.clearRecovery),
  writePdf: (path, pages) => ipcRenderer.invoke(IpcChannels.writePdf, path, pages)
}

contextBridge.exposeInMainWorld('openuml', bridge)
