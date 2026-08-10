const { contextBridge, ipcRenderer } = require('electron');

// 桥接 API，使前端能够安全地调用 Electron 主进程的 native 功能
contextBridge.exposeInMainWorld('electronAPI', {
  getLocalApiToken: () => ipcRenderer.invoke('get-local-api-token'),
  credentials: {
    getStatus: () => ipcRenderer.invoke('credentials:get-status'),
    saveGeminiKey: (apiKey) => ipcRenderer.invoke('credentials:save-gemini-key', apiKey),
    clearGeminiKey: () => ipcRenderer.invoke('credentials:clear-gemini-key'),
    saveImageProvider: (config) => ipcRenderer.invoke('credentials:save-image-provider', config),
    clearSeedreamKey: () => ipcRenderer.invoke('credentials:clear-seedream-key'),
    saveModelConfiguration: (configuration) => ipcRenderer.invoke('credentials:save-model-configuration', configuration),
    clearProviderKey: (provider) => ipcRenderer.invoke('credentials:clear-provider-key', provider),
    listProviderModels: (request) => ipcRenderer.invoke('credentials:list-provider-models', request)
  },
  /**
   * 保存 PDF 文件
   * @param {string} pdfBase64 Base64 格式的 PDF 字节流
   * @param {string} defaultName 默认文件名
   */
  savePdf: (pdfBase64, defaultName) => ipcRenderer.invoke('save-pdf', { pdfBase64, defaultName })
});
