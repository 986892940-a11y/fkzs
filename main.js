import { app, BrowserWindow, ipcMain, dialog, safeStorage } from 'electron';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let mainWindow;
const localApiToken = crypto.randomBytes(32).toString('hex');
process.env.FEEDBACK_API_TOKEN = localApiToken;
const bridgeMode = process.argv.includes('--bridge');
let bridgeManifestPath = '';
let credentialStorePath = '';
let secureGeminiKeyConfigured = false;
let secureSeedreamKeyConfigured = false;

const DEFAULT_IMAGE_PROVIDER = 'gemini';
const DEFAULT_SEEDREAM_BASE_URL = 'https://ark.cn-beijing.volces.com/api/v3';
const DEFAULT_SEEDREAM_MODEL = 'doubao-seedream-4-0-250828';

function normalizeApiKey(value) {
  const apiKey = typeof value === 'string' ? value.trim() : '';
  if (apiKey.length < 16 || apiKey.length > 1024 || /[\u0000-\u001f]/.test(apiKey)) {
    throw new Error('API Key 格式无效');
  }
  return apiKey;
}

function normalizeImageProvider(value) {
  if (value === 'seedream') return 'seedream';
  return DEFAULT_IMAGE_PROVIDER;
}

function normalizeSeedreamBaseUrl(value) {
  const rawUrl = typeof value === 'string' && value.trim() ? value.trim() : DEFAULT_SEEDREAM_BASE_URL;
  let parsedUrl;

  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new Error('豆包生图 Base URL 格式无效');
  }

  if (
    parsedUrl.protocol !== 'https:'
    || parsedUrl.hostname !== 'ark.cn-beijing.volces.com'
    || parsedUrl.username
    || parsedUrl.password
    || parsedUrl.search
    || parsedUrl.hash
    || !parsedUrl.pathname.startsWith('/api/v3')
  ) {
    throw new Error('豆包生图 Base URL 仅支持官方火山方舟 HTTPS 地址');
  }

  return parsedUrl.toString().replace(/\/$/, '');
}

function normalizeSeedreamModel(value) {
  const model = typeof value === 'string' && value.trim() ? value.trim() : DEFAULT_SEEDREAM_MODEL;
  if (!/^[a-zA-Z0-9._-]{1,160}$/.test(model)) {
    throw new Error('豆包生图模型名称格式无效');
  }
  return model;
}

async function readCredentialStore() {
  try {
    const contents = await fs.promises.readFile(credentialStorePath, 'utf8');
    const parsed = JSON.parse(contents);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      throw new Error('凭据文件格式无效');
    }
    return parsed;
  } catch (error) {
    if (error.code === 'ENOENT') return { schemaVersion: 1 };
    throw error;
  }
}

async function writeCredentialStore(store) {
  await fs.promises.mkdir(path.dirname(credentialStorePath), { recursive: true });
  const temporaryPath = `${credentialStorePath}.${crypto.randomUUID()}.tmp`;
  await fs.promises.writeFile(temporaryPath, `${JSON.stringify(store)}\n`, { encoding: 'utf8', mode: 0o600 });
  await fs.promises.rename(temporaryPath, credentialStorePath);
  await fs.promises.chmod(credentialStorePath, 0o600);
}

function assertSecureStorageAvailable() {
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('系统安全存储当前不可用，无法保存 API Key');
  }
}

async function loadSecureGeminiApiKey() {
  const store = await readCredentialStore();
  if (typeof store.geminiApiKey !== 'string' || !store.geminiApiKey) {
    secureGeminiKeyConfigured = false;
    return false;
  }

  try {
    assertSecureStorageAvailable();
    process.env.GEMINI_API_KEY = normalizeApiKey(
      safeStorage.decryptString(Buffer.from(store.geminiApiKey, 'base64'))
    );
    secureGeminiKeyConfigured = true;
    return true;
  } catch (error) {
    secureGeminiKeyConfigured = false;
    console.warn('[Electron Main] 无法读取已保存的 API Key:', error.message);
    return false;
  }
}

async function loadImageProviderConfiguration() {
  const store = await readCredentialStore();
  const imageProvider = normalizeImageProvider(store.imageProvider);
  const seedreamBaseUrl = normalizeSeedreamBaseUrl(store.seedreamBaseUrl);
  const seedreamModel = normalizeSeedreamModel(store.seedreamModel);

  process.env.IMAGE_PROVIDER = imageProvider;
  process.env.SEEDREAM_BASE_URL = seedreamBaseUrl;
  process.env.SEEDREAM_MODEL = seedreamModel;

  if (typeof store.seedreamApiKey !== 'string' || !store.seedreamApiKey) {
    secureSeedreamKeyConfigured = false;
    delete process.env.SEEDREAM_API_KEY;
    return;
  }

  try {
    assertSecureStorageAvailable();
    process.env.SEEDREAM_API_KEY = normalizeApiKey(
      safeStorage.decryptString(Buffer.from(store.seedreamApiKey, 'base64'))
    );
    secureSeedreamKeyConfigured = true;
  } catch (error) {
    secureSeedreamKeyConfigured = false;
    delete process.env.SEEDREAM_API_KEY;
    console.warn('[Electron Main] 无法读取已保存的豆包生图 API Key:', error.message);
  }
}

async function saveSecureGeminiApiKey(value) {
  assertSecureStorageAvailable();
  const apiKey = normalizeApiKey(value);
  const store = await readCredentialStore();
  store.schemaVersion = 2;
  store.geminiApiKey = safeStorage.encryptString(apiKey).toString('base64');
  await writeCredentialStore(store);
  process.env.GEMINI_API_KEY = apiKey;
  secureGeminiKeyConfigured = true;
}

async function clearSecureGeminiApiKey() {
  const store = await readCredentialStore();
  delete store.geminiApiKey;
  await writeCredentialStore(store);
  delete process.env.GEMINI_API_KEY;
  secureGeminiKeyConfigured = false;
}

async function saveImageProviderConfiguration(input) {
  const config = input && typeof input === 'object' ? input : {};
  const imageProvider = normalizeImageProvider(config.imageProvider);
  const seedreamBaseUrl = normalizeSeedreamBaseUrl(config.seedreamBaseUrl);
  const seedreamModel = normalizeSeedreamModel(config.seedreamModel);
  const store = await readCredentialStore();

  store.schemaVersion = 2;
  store.imageProvider = imageProvider;
  store.seedreamBaseUrl = seedreamBaseUrl;
  store.seedreamModel = seedreamModel;

  if (typeof config.seedreamApiKey === 'string' && config.seedreamApiKey.trim()) {
    assertSecureStorageAvailable();
    const apiKey = normalizeApiKey(config.seedreamApiKey);
    store.seedreamApiKey = safeStorage.encryptString(apiKey).toString('base64');
    process.env.SEEDREAM_API_KEY = apiKey;
    secureSeedreamKeyConfigured = true;
  }

  await writeCredentialStore(store);
  process.env.IMAGE_PROVIDER = imageProvider;
  process.env.SEEDREAM_BASE_URL = seedreamBaseUrl;
  process.env.SEEDREAM_MODEL = seedreamModel;
}

async function clearSecureSeedreamApiKey() {
  const store = await readCredentialStore();
  delete store.seedreamApiKey;
  await writeCredentialStore(store);
  delete process.env.SEEDREAM_API_KEY;
  secureSeedreamKeyConfigured = false;
}

function getCredentialStatus() {
  return {
    geminiConfigured: secureGeminiKeyConfigured,
    seedreamConfigured: secureSeedreamKeyConfigured,
    imageProvider: normalizeImageProvider(process.env.IMAGE_PROVIDER),
    seedreamBaseUrl: process.env.SEEDREAM_BASE_URL || DEFAULT_SEEDREAM_BASE_URL,
    seedreamModel: process.env.SEEDREAM_MODEL || DEFAULT_SEEDREAM_MODEL,
    secureStorageAvailable: safeStorage.isEncryptionAvailable(),
    platform: process.platform
  };
}

async function publishBridgeManifest() {
  bridgeManifestPath = path.join(app.getPath('userData'), 'bridge.json');
  const manifest = {
    version: 1,
    pid: process.pid,
    port: Number(process.env.PORT || 5001),
    token: localApiToken,
    updatedAt: new Date().toISOString()
  };
  await fs.promises.mkdir(path.dirname(bridgeManifestPath), { recursive: true });
  await fs.promises.writeFile(bridgeManifestPath, JSON.stringify(manifest), { encoding: 'utf8', mode: 0o600 });
  await fs.promises.chmod(bridgeManifestPath, 0o600);
}

async function removeBridgeManifest() {
  if (!bridgeManifestPath) return;
  try {
    const current = JSON.parse(await fs.promises.readFile(bridgeManifestPath, 'utf8'));
    if (current.token === localApiToken) await fs.promises.unlink(bridgeManifestPath);
  } catch (error) {
    if (error.code !== 'ENOENT') console.warn('[Electron Main] 清理桥接清单失败:', error.message);
  }
}

// 1. 在 Electron 主进程中优雅同进程启动 Express 后端 API 服务
async function startBackendService() {
  try {
    console.log('[Electron Main] 正在启动内置 Express 后端服务...');
    const serverModulePath = path.join(__dirname, 'backend/server.js');
    console.log('[Electron Main] 正在引入 Server 模块:', serverModulePath);
    await import(`file://${serverModulePath}`);
    console.log('[Electron Main] Express 本地服务已成功启动！');
  } catch (err) {
    console.error('[Electron Main] 启动 Express 服务失败告警:', err);
    dialog.showErrorBox('后端 API 服务启动告警', `服务启动异常: ${err.message}\n${err.stack}`);
  }
}

// 2. 创建应用主窗口
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 900,
    title: '反馈助手',
    titleBarStyle: 'default',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true
    }
  });

  // 判断开发与生产环境
  const isDev = process.env.NODE_ENV === 'development';
  
  if (isDev) {
    console.log('[Electron Main] 运行于开发调试模式...');
    mainWindow.loadURL('http://localhost:5173');
  } else {
    console.log('[Electron Main] 运行于 macOS 原生 .app 打包发行模式...');
    const htmlPath = path.resolve(__dirname, 'frontend/dist/index.html');
    console.log('[Electron Main] 正在加载 HTML 页面:', htmlPath);

    if (fs.existsSync(htmlPath)) {
      mainWindow.loadFile(htmlPath).catch(err => {
        console.error('[Electron Main] 加载本地 HTML 页面失败:', err);
      });
    } else {
      console.error('[Electron Main] HTML 页面不存在:', htmlPath);
    }
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// 3. 原生 PDF 保存对话框 IPC
function setupIpcHandlers() {
  ipcMain.handle('get-local-api-token', (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) {
      throw new Error('未授权的 API 令牌请求');
    }
    return localApiToken;
  });

  ipcMain.handle('credentials:get-status', async (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) {
      throw new Error('未授权的凭据状态请求');
    }
    return getCredentialStatus();
  });

  ipcMain.handle('credentials:save-gemini-key', async (event, apiKey) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) {
      throw new Error('未授权的凭据保存请求');
    }
    await saveSecureGeminiApiKey(apiKey);
    return { geminiConfigured: true };
  });

  ipcMain.handle('credentials:clear-gemini-key', async (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) {
      throw new Error('未授权的凭据删除请求');
    }
    await clearSecureGeminiApiKey();
    return { geminiConfigured: false };
  });

  ipcMain.handle('credentials:save-image-provider', async (event, config) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) {
      throw new Error('未授权的模型设置保存请求');
    }
    await saveImageProviderConfiguration(config);
    return getCredentialStatus();
  });

  ipcMain.handle('credentials:clear-seedream-key', async (event) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) {
      throw new Error('未授权的凭据删除请求');
    }
    await clearSecureSeedreamApiKey();
    return getCredentialStatus();
  });

  ipcMain.handle('save-pdf', async (event, { pdfBase64, defaultName }) => {
    if (!mainWindow) return { success: false, error: '窗口无效' };

    const { filePath } = await dialog.showSaveDialog(mainWindow, {
      title: '选择课后反馈 PDF 保存位置',
      defaultPath: defaultName,
      filters: [
        { name: 'PDF Document', extensions: ['pdf'] }
      ]
    });

    if (!filePath) {
      return { success: false, error: 'User cancelled' };
    }

    try {
      const buffer = Buffer.from(pdfBase64, 'base64');
      fs.writeFileSync(filePath, buffer);
      console.log(`[Electron Main] PDF 保存成功: ${filePath}`);
      return { success: true, filePath };
    } catch (err) {
      console.error('[Electron Main] PDF 保存失败:', err);
      return { success: false, error: err.message };
    }
  });
}

// 应用生命周期
app.whenReady().then(async () => {
  credentialStorePath = path.join(app.getPath('userData'), 'credentials.json');
  await loadSecureGeminiApiKey();
  await loadImageProviderConfiguration();
  await startBackendService();
  await publishBridgeManifest();
  setupIpcHandlers();
  if (!bridgeMode) {
    createWindow();
  } else if (process.platform === 'darwin') {
    app.dock?.hide();
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('before-quit', () => {
  void removeBridgeManifest();
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
