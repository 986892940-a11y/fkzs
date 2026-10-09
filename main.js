import { app, BrowserWindow, ipcMain, dialog, safeStorage } from 'electron';
import crypto from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, 'backend/.env') });
dotenv.config({ path: path.join(__dirname, '.env') });

let mainWindow;
const localApiToken = crypto.randomBytes(32).toString('hex');
process.env.FEEDBACK_API_TOKEN = localApiToken;
const bridgeMode = process.argv.includes('--bridge');
let bridgeManifestPath = '';
let credentialStorePath = '';
let secureGeminiKeyConfigured = false;
let secureSeedreamKeyConfigured = false;
let secureOpenAIKeyConfigured = false;
let secureDeepSeekKeyConfigured = false;
let secureKimiKeyConfigured = false;
let secureQwenKeyConfigured = false;

const DEFAULT_IMAGE_PROVIDER = 'gemini';
const DEFAULT_SEEDREAM_BASE_URL = 'https://ark.cn-beijing.volces.com/api/v3';
const DEFAULT_SEEDREAM_MODEL = 'doubao-seedream-4-0-250828';
const PROVIDER_IDS = ['gemini', 'seedream', 'openai', 'deepseek', 'kimi', 'qwen'];
const PROVIDER_KEY_ENV = {
  openai: 'OPENAI_API_KEY',
  deepseek: 'DEEPSEEK_API_KEY',
  kimi: 'KIMI_API_KEY',
  qwen: 'DASHSCOPE_API_KEY'
};
const PROVIDER_DEFAULTS = {
  feedbackProvider: 'gemini',
  feedbackModel: 'gemini-3.5-flash',
  transcriptionProvider: 'gemini',
  transcriptionModel: 'gemini-3.5-flash',
  imageProvider: 'gemini',
  imageModel: 'gemini-3.1-flash-image',
  openaiBaseUrl: 'https://api.openai.com/v1',
  deepseekBaseUrl: 'https://api.deepseek.com/v1',
  kimiBaseUrl: 'https://api.moonshot.ai/v1',
  qwenBaseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
  seedreamBaseUrl: DEFAULT_SEEDREAM_BASE_URL
};
let modelConfiguration = { ...PROVIDER_DEFAULTS };

function getProviderKeyConfigured() {
  return {
    gemini: secureGeminiKeyConfigured,
    seedream: secureSeedreamKeyConfigured,
    openai: secureOpenAIKeyConfigured,
    deepseek: secureDeepSeekKeyConfigured,
    kimi: secureKimiKeyConfigured,
    qwen: secureQwenKeyConfigured
  };
}

function normalizeApiKey(value) {
  const apiKey = typeof value === 'string' ? value.trim() : '';
  if (apiKey.length < 16 || apiKey.length > 1024 || /[\u0000-\u001f]/.test(apiKey)) {
    throw new Error('API Key 格式无效');
  }
  return apiKey;
}

function normalizeImageProvider(value) {
  if (['seedream', 'openai', 'qwen'].includes(value)) return value;
  return DEFAULT_IMAGE_PROVIDER;
}

function normalizeProviderId(value) {
  if (PROVIDER_IDS.includes(value)) return value;
  throw new Error('不支持的模型服务商');
}

function normalizeModelName(value, fallback) {
  const model = typeof value === 'string' && value.trim() ? value.trim() : fallback;
  if (!/^[a-zA-Z0-9._:/-]{1,160}$/.test(model)) {
    throw new Error('模型名称格式无效');
  }
  return model;
}

function defaultImageModelForProvider(provider) {
  if (provider === 'seedream') return DEFAULT_SEEDREAM_MODEL;
  if (provider === 'openai') return 'gpt-image-2';
  if (provider === 'qwen') return 'wan2.6-t2i';
  return PROVIDER_DEFAULTS.imageModel;
}

function normalizeImageModelName(provider, value) {
  const fallback = defaultImageModelForProvider(provider);
  const model = normalizeModelName(value, fallback);
  if (/^imagen-/i.test(model)) return fallback;
  if (provider === 'gemini' && /^doubao-seedream-/i.test(model)) return fallback;
  if (provider === 'seedream' && !/^doubao-seedream-/i.test(model)) return fallback;
  return model;
}

function normalizeOfficialBaseUrl(value, fallback, allowedHosts, label) {
  const rawUrl = typeof value === 'string' && value.trim() ? value.trim() : fallback;
  let parsedUrl;

  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    throw new Error(`${label} Base URL 格式无效`);
  }

  if (
    parsedUrl.protocol !== 'https:'
    || !allowedHosts.includes(parsedUrl.hostname)
    || parsedUrl.username
    || parsedUrl.password
    || parsedUrl.search
    || parsedUrl.hash
  ) {
    throw new Error(`${label} 仅支持官方 HTTPS 地址`);
  }

  return parsedUrl.toString().replace(/\/$/, '');
}

function normalizeModelConfiguration(input = {}) {
  const raw = input && typeof input === 'object' ? input : {};
  const feedbackProvider = ['gemini', 'openai', 'deepseek', 'kimi', 'qwen'].includes(raw.feedbackProvider)
    ? raw.feedbackProvider
    : PROVIDER_DEFAULTS.feedbackProvider;
  const transcriptionProvider = ['gemini', 'openai'].includes(raw.transcriptionProvider)
    ? raw.transcriptionProvider
    : PROVIDER_DEFAULTS.transcriptionProvider;
  const imageProvider = normalizeImageProvider(raw.imageProvider);

  return {
    feedbackProvider,
    feedbackModel: normalizeModelName(raw.feedbackModel, PROVIDER_DEFAULTS.feedbackModel),
    transcriptionProvider,
    transcriptionModel: normalizeModelName(raw.transcriptionModel, PROVIDER_DEFAULTS.transcriptionModel),
    imageProvider,
    imageModel: normalizeImageModelName(imageProvider, raw.imageModel),
    openaiBaseUrl: normalizeOfficialBaseUrl(raw.openaiBaseUrl, PROVIDER_DEFAULTS.openaiBaseUrl, ['api.openai.com'], 'OpenAI'),
    deepseekBaseUrl: normalizeOfficialBaseUrl(raw.deepseekBaseUrl, PROVIDER_DEFAULTS.deepseekBaseUrl, ['api.deepseek.com'], 'DeepSeek'),
    kimiBaseUrl: normalizeOfficialBaseUrl(raw.kimiBaseUrl, PROVIDER_DEFAULTS.kimiBaseUrl, ['api.moonshot.ai', 'api.moonshot.cn'], 'Kimi'),
    qwenBaseUrl: normalizeOfficialBaseUrl(raw.qwenBaseUrl, PROVIDER_DEFAULTS.qwenBaseUrl, ['dashscope.aliyuncs.com', 'dashscope-intl.aliyuncs.com'], '通义千问'),
    seedreamBaseUrl: normalizeSeedreamBaseUrl(raw.seedreamBaseUrl)
  };
}

function applyModelConfiguration(config) {
  modelConfiguration = config;
  process.env.FEEDBACK_PROVIDER = config.feedbackProvider;
  process.env.FEEDBACK_MODEL = config.feedbackModel;
  process.env.TRANSCRIPTION_PROVIDER = config.transcriptionProvider;
  process.env.TRANSCRIPTION_MODEL = config.transcriptionModel;
  process.env.IMAGE_PROVIDER = config.imageProvider;
  process.env.IMAGE_MODEL = config.imageModel;
  process.env.OPENAI_BASE_URL = config.openaiBaseUrl;
  process.env.DEEPSEEK_BASE_URL = config.deepseekBaseUrl;
  process.env.KIMI_BASE_URL = config.kimiBaseUrl;
  process.env.QWEN_BASE_URL = config.qwenBaseUrl;
  process.env.SEEDREAM_BASE_URL = config.seedreamBaseUrl;

  if (config.imageProvider === 'seedream') {
    process.env.SEEDREAM_MODEL = config.imageModel;
  }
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

function decryptStoredProviderKey(store, provider) {
  const encryptedValue = provider === 'gemini'
    ? store.geminiApiKey
    : provider === 'seedream'
      ? store.seedreamApiKey
      : store.providerApiKeys?.[provider];
  if (typeof encryptedValue !== 'string' || !encryptedValue) return '';
  assertSecureStorageAvailable();
  return normalizeApiKey(safeStorage.decryptString(Buffer.from(encryptedValue, 'base64')));
}

function applyProviderApiKey(provider, apiKey) {
  if (provider === 'gemini') {
    process.env.GEMINI_API_KEY = apiKey;
    secureGeminiKeyConfigured = true;
    return;
  }
  if (provider === 'seedream') {
    process.env.SEEDREAM_API_KEY = apiKey;
    secureSeedreamKeyConfigured = true;
    return;
  }
  process.env[PROVIDER_KEY_ENV[provider]] = apiKey;
  if (provider === 'openai') secureOpenAIKeyConfigured = true;
  if (provider === 'deepseek') secureDeepSeekKeyConfigured = true;
  if (provider === 'kimi') secureKimiKeyConfigured = true;
  if (provider === 'qwen') secureQwenKeyConfigured = true;
}

async function loadModelConfiguration() {
  const store = await readCredentialStore();
  const legacyConfig = {
    feedbackModel: process.env.FEEDBACK_MODEL,
    transcriptionModel: process.env.TRANSCRIPTION_MODEL,
    imageProvider: store.imageProvider || process.env.IMAGE_PROVIDER,
    imageModel: store.imageProvider === 'seedream'
      ? (store.seedreamModel || process.env.SEEDREAM_MODEL)
      : (store.imageModel || process.env.IMAGE_MODEL),
    seedreamBaseUrl: store.seedreamBaseUrl || process.env.SEEDREAM_BASE_URL
  };
  const storedConfig = store.modelConfiguration && typeof store.modelConfiguration === 'object'
    ? store.modelConfiguration
    : legacyConfig;
  const config = normalizeModelConfiguration(storedConfig);
  applyModelConfiguration(config);

  for (const provider of PROVIDER_IDS) {
    try {
      const apiKey = decryptStoredProviderKey(store, provider);
      if (apiKey) applyProviderApiKey(provider, apiKey);
    } catch (error) {
      console.warn(`[Electron Main] 无法读取 ${provider} 已保存的 API Key:`, error.message);
    }
  }
}

async function saveModelConfiguration(input) {
  const payload = input && typeof input === 'object' ? input : {};
  const config = normalizeModelConfiguration(payload.config);
  const apiKeys = payload.apiKeys && typeof payload.apiKeys === 'object' ? payload.apiKeys : {};
  const store = await readCredentialStore();

  store.schemaVersion = 3;
  store.modelConfiguration = config;
  store.imageProvider = config.imageProvider;
  store.seedreamBaseUrl = config.seedreamBaseUrl;
  if (config.imageProvider === 'seedream') store.seedreamModel = config.imageModel;
  if (!store.providerApiKeys || typeof store.providerApiKeys !== 'object' || Array.isArray(store.providerApiKeys)) {
    store.providerApiKeys = {};
  }

  for (const provider of PROVIDER_IDS) {
    const submittedKey = apiKeys[provider];
    if (typeof submittedKey !== 'string' || !submittedKey.trim()) continue;
    assertSecureStorageAvailable();
    const apiKey = normalizeApiKey(submittedKey);
    const encryptedKey = safeStorage.encryptString(apiKey).toString('base64');
    if (provider === 'gemini') store.geminiApiKey = encryptedKey;
    else if (provider === 'seedream') store.seedreamApiKey = encryptedKey;
    else store.providerApiKeys[provider] = encryptedKey;
    applyProviderApiKey(provider, apiKey);
  }

  await writeCredentialStore(store);
  applyModelConfiguration(config);
  return getCredentialStatus();
}

async function clearSecureProviderApiKey(providerValue) {
  const provider = normalizeProviderId(providerValue);
  const store = await readCredentialStore();
  if (provider === 'gemini') delete store.geminiApiKey;
  else if (provider === 'seedream') delete store.seedreamApiKey;
  else if (store.providerApiKeys) delete store.providerApiKeys[provider];
  await writeCredentialStore(store);

  if (provider === 'gemini') {
    delete process.env.GEMINI_API_KEY;
    secureGeminiKeyConfigured = false;
  } else if (provider === 'seedream') {
    delete process.env.SEEDREAM_API_KEY;
    secureSeedreamKeyConfigured = false;
  } else {
    delete process.env[PROVIDER_KEY_ENV[provider]];
    if (provider === 'openai') secureOpenAIKeyConfigured = false;
    if (provider === 'deepseek') secureDeepSeekKeyConfigured = false;
    if (provider === 'kimi') secureKimiKeyConfigured = false;
    if (provider === 'qwen') secureQwenKeyConfigured = false;
  }
  return getCredentialStatus();
}

function providerBaseUrl(provider, config) {
  if (provider === 'openai') return config.openaiBaseUrl;
  if (provider === 'deepseek') return config.deepseekBaseUrl;
  if (provider === 'kimi') return config.kimiBaseUrl;
  if (provider === 'qwen') return config.qwenBaseUrl;
  if (provider === 'seedream') return config.seedreamBaseUrl;
  return 'https://generativelanguage.googleapis.com/v1beta';
}

function getStoredProviderApiKey(provider) {
  if (provider === 'gemini') return process.env.GEMINI_API_KEY || '';
  if (provider === 'seedream') return process.env.SEEDREAM_API_KEY || '';
  return process.env[PROVIDER_KEY_ENV[provider]] || '';
}

async function requestProviderModels({ provider: providerValue, apiKey: submittedKey, config: submittedConfig } = {}) {
  const provider = normalizeProviderId(providerValue);
  const config = normalizeModelConfiguration({ ...modelConfiguration, ...(submittedConfig || {}) });
  const apiKey = typeof submittedKey === 'string' && submittedKey.trim()
    ? normalizeApiKey(submittedKey)
    : getStoredProviderApiKey(provider);
  if (!apiKey) throw new Error(`请先输入并保存 ${provider} API Key`);

  const baseUrl = providerBaseUrl(provider, config);
  const endpoint = `${baseUrl}/models`;
  const response = await fetch(endpoint, {
    headers: provider === 'gemini' ? { 'x-goog-api-key': apiKey } : { Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(15_000)
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = payload?.error?.message || payload?.message || `HTTP ${response.status}`;
    throw new Error(`${provider} API 验证失败：${message}`);
  }

  const rawModels = Array.isArray(payload?.data) ? payload.data : Array.isArray(payload?.models) ? payload.models : [];
  const models = rawModels
    .map((entry) => ({
      id: typeof entry === 'string' ? entry : entry?.id || entry?.name?.replace(/^models\//, ''),
      source: typeof entry === 'object' && entry ? entry : {}
    }))
    .filter(({ id }) => typeof id === 'string' && id)
    .map(({ id, source }) => ({ id, capabilities: classifyModelCapabilities(provider, id, source) }))
    .sort((left, right) => left.id.localeCompare(right.id));
  if (!models.length) throw new Error(`${provider} 未返回可选择的模型列表`);
  return { provider, models };
}

function classifyModelCapabilities(provider, modelName, metadata = {}) {
  const model = modelName.toLowerCase();
  if (provider === 'gemini') {
    const methods = metadata.supportedGenerationMethods || metadata.supported_actions || metadata.supportedActions || [];
    const supportsGenerateContent = methods.includes('generateContent');
    const specialistModel = /(antigravity|aqa|deep-research|computer-use|robotics|gemma|lyria|veo|tts|live|realtime)/.test(model);
    const image = /(image|imagen|nano-banana)/.test(model);
    return {
      image,
      transcription: supportsGenerateContent && /^gemini-/.test(model) && !specialistModel && !image,
      text: supportsGenerateContent && !specialistModel && !image
    };
  }
  return {
    image: /(image|imagen|dall-e|seedream|wanx|wan[0-9])/.test(model),
    transcription: /(transcribe|whisper|asr)/.test(model),
    text: !/(embedding|moderation|tts|speech|realtime|audio|transcribe|whisper|asr|image|imagen|dall-e|seedream|wanx|wan[0-9])/.test(model)
  };
}

function getCredentialStatus() {
  return {
    geminiConfigured: secureGeminiKeyConfigured,
    seedreamConfigured: secureSeedreamKeyConfigured,
    imageProvider: normalizeImageProvider(process.env.IMAGE_PROVIDER),
    seedreamBaseUrl: process.env.SEEDREAM_BASE_URL || DEFAULT_SEEDREAM_BASE_URL,
    seedreamModel: process.env.SEEDREAM_MODEL || DEFAULT_SEEDREAM_MODEL,
    providerKeyConfigured: getProviderKeyConfigured(),
    modelConfiguration,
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

  ipcMain.handle('credentials:save-model-configuration', async (event, configuration) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) {
      throw new Error('未授权的模型设置保存请求');
    }
    return saveModelConfiguration(configuration);
  });

  ipcMain.handle('credentials:clear-provider-key', async (event, provider) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) {
      throw new Error('未授权的凭据删除请求');
    }
    return clearSecureProviderApiKey(provider);
  });

  ipcMain.handle('credentials:list-provider-models', async (event, request) => {
    if (!mainWindow || event.sender !== mainWindow.webContents) {
      throw new Error('未授权的模型列表请求');
    }
    return requestProviderModels(request);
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
  await loadModelConfiguration();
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
