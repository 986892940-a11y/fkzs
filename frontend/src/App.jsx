import React, { useState, useEffect, useRef } from 'react';
import './App.css';

const API_BASE = 'http://127.0.0.1:5001/api';
let localApiTokenPromise;

function getLocalApiToken() {
  if (!localApiTokenPromise) {
    if (!window.electronAPI?.getLocalApiToken) {
      return Promise.reject(new Error('无法建立安全的本地服务连接'));
    }
    localApiTokenPromise = window.electronAPI.getLocalApiToken();
  }
  return localApiTokenPromise;
}

async function apiFetch(endpoint, options = {}) {
  const token = await getLocalApiToken();
  const headers = new Headers(options.headers || {});
  headers.set('X-Feedback-Token', token);
  return fetch(`${API_BASE}${endpoint}`, { ...options, headers });
}

const DEFAULT_QUICK_THEMES = [
  '疯狂动物城',
  '宋代山水画意境',
  '敦煌壁画风格',
  '3D玻璃科技脑图',
  '黑神话悟空',
  '水彩清爽插画'
];

const DEFAULT_SEEDREAM_BASE_URL = 'https://ark.cn-beijing.volces.com/api/v3';
const DEFAULT_SEEDREAM_MODEL = 'doubao-seedream-4-0-250828';
const PROVIDER_LABELS = {
  gemini: 'Gemini',
  seedream: '豆包 Seedream',
  openai: 'OpenAI',
  deepseek: 'DeepSeek',
  kimi: 'Kimi',
  qwen: '通义千问'
};
const DEFAULT_MODEL_CONFIGURATION = {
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
const DEFAULT_MODELS_BY_TASK = {
  feedback: {
    gemini: 'gemini-3.5-flash', openai: 'gpt-5-mini', deepseek: 'deepseek-v4-flash', kimi: 'kimi-k2.6', qwen: 'qwen-plus'
  },
  transcription: { gemini: 'gemini-3.5-flash', openai: 'gpt-4o-mini-transcribe' },
  image: { gemini: 'gemini-3.1-flash-image', seedream: DEFAULT_SEEDREAM_MODEL, openai: 'gpt-image-2', qwen: 'wan2.6-t2i' }
};

function modelPriority(task, provider, model) {
  const normalized = model.toLowerCase();
  const preferred = DEFAULT_MODELS_BY_TASK[task]?.[provider];
  if (model === preferred) return 0;
  if (task === 'transcription' && provider === 'openai' && /gpt-4o.*transcribe/.test(normalized)) return 1;
  if (task === 'transcription' && provider === 'gemini' && /^gemini-(3\.6|3\.5|3\.1|2\.5)-(flash|pro)/.test(normalized)) return 1;
  if (task === 'feedback' && /(^gpt-5|deepseek-v4|kimi-k|qwen-(plus|max)|gemini-(3\.6|3\.5|3\.1|2\.5))/.test(normalized)) return 1;
  if (task === 'image' && /(gpt-image|flash-image|seedream|wan2\.[56]|wanx2)/.test(normalized)) return 1;
  if (/-latest$/.test(normalized)) return 2;
  if (normalized.includes('preview')) return 4;
  return 3;
}

function ModelPicker({ task, provider, selectedModel, models, onChange }) {
  const uniqueModels = [...new Set(models)];
  const recommended = [...uniqueModels]
    .sort((left, right) => modelPriority(task, provider, left) - modelPriority(task, provider, right) || left.localeCompare(right))
    .slice(0, 8);
  if (selectedModel && !recommended.includes(selectedModel)) recommended.unshift(selectedModel);
  const listId = `models-${task}-${provider}`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem', marginTop: '0.35rem' }}>
      <select value={selectedModel} onChange={(event) => onChange(event.target.value)} className="form-select" style={{ width: '100%' }}>
        {recommended.map((model) => <option key={model} value={model}>{model}</option>)}
      </select>
      {uniqueModels.length > recommended.length && (
        <details>
          <summary className="settings-desc" style={{ cursor: 'pointer' }}>搜索其余 {uniqueModels.length - recommended.length} 个已检测模型</summary>
          <input
            type="search"
            list={listId}
            className="form-input"
            style={{ marginTop: '0.4rem' }}
            placeholder="输入模型名筛选后选择"
            onChange={(event) => {
              if (uniqueModels.includes(event.target.value)) onChange(event.target.value);
            }}
          />
          <datalist id={listId}>
            {uniqueModels.filter((model) => !recommended.includes(model)).map((model) => <option key={model} value={model} />)}
          </datalist>
        </details>
      )}
    </div>
  );
}

export default function App() {
  // 学生与业务输入
  const [studentName, setStudentName] = useState('');
  const [studentGrade, setStudentGrade] = useState(() => localStorage.getItem('default_student_grade') || '高一');
  const [customThemePrompt, setCustomThemePrompt] = useState('宋代山水画意境');
  const [transcriptText, setTranscriptText] = useState('');

  // 1. 设置偏好与选项卡
  const [activeSettingsTab, setActiveSettingsTab] = useState('visual');
  const [themeMode, setThemeMode] = useState(() => localStorage.getItem('app_theme') || 'light');
  const [feedbackTone, setFeedbackTone] = useState(() => localStorage.getItem('feedback_tone') || '严谨鼓励');
  const [pdfBrandTitle, setPdfBrandTitle] = useState(() => localStorage.getItem('pdf_brand_title') || '');
  const [pdfHeaderTitle, setPdfHeaderTitle] = useState(() => localStorage.getItem('pdf_header_title') || '尘埃落定 · 始见星辰');
  const [posterMode, setPosterMode] = useState(() => localStorage.getItem('poster_mode') || 'single'); // single, multi, none
  const [audioInsertMode, setAudioInsertMode] = useState(() => localStorage.getItem('audio_insert_mode') || 'replace'); // replace, append
  const [autoFetchMemos, setAutoFetchMemos] = useState(() => localStorage.getItem('auto_fetch_memos') !== 'false');
  const [credentialStatus, setCredentialStatus] = useState({ loading: true, geminiConfigured: false, seedreamConfigured: false, secureStorageAvailable: false });
  const [credentialNotice, setCredentialNotice] = useState('');
  const [modelConfiguration, setModelConfiguration] = useState(DEFAULT_MODEL_CONFIGURATION);
  const [providerApiKeyInputs, setProviderApiKeyInputs] = useState({});
  const [providerModels, setProviderModels] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('provider_model_catalogs_v2') || '{}');
    } catch {
      return {};
    }
  });
  const [testingProvider, setTestingProvider] = useState('');
  const [providerTestNotice, setProviderTestNotice] = useState('');
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [isEditingFeedback, setIsEditingFeedback] = useState(false);
  const [lastImageGeneration, setLastImageGeneration] = useState({ provider: '', model: '' });

  // 查找与批量替换错别字状态
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [replaceNotice, setReplaceNotice] = useState('');
  const [isPosterRegenerating, setIsPosterRegenerating] = useState(false);

  // 常用主题词库 (支持点选、添加、删除、排序)
  const [quickThemes, setQuickThemes] = useState(() => {
    try {
      const saved = localStorage.getItem('custom_quick_themes');
      return saved ? JSON.parse(saved) : DEFAULT_QUICK_THEMES;
    } catch (e) {
      return DEFAULT_QUICK_THEMES;
    }
  });
  const [newThemeInput, setNewThemeInput] = useState('');

  // 拖拽文件 overlay 状态
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  // 语音备忘录及本地音频
  const [voiceMemos, setVoiceMemos] = useState([]);
  const [selectedMemo, setSelectedMemo] = useState(null);
  const [recordingStatusNotice, setRecordingStatusNotice] = useState('');
  const [isTranscribing, setIsTranscribing] = useState(false);
  const fileInputRef = useRef(null);
  
  // 输出与 UI 状态
  const [loading, setLoading] = useState(false);
  const [pdfExporting, setPdfExporting] = useState(false);
  const [generatedFeedback, setGeneratedFeedback] = useState('');
  const [knowledgeImageBase64, setKnowledgeImageBase64] = useState('');
  const [knowledgeImagesBase64, setKnowledgeImagesBase64] = useState([]);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);

  // 应用主题模式
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', themeMode);
    localStorage.setItem('app_theme', themeMode);
  }, [themeMode]);

  useEffect(() => {
    let isActive = true;

    const initializeCredentials = async () => {
      const credentials = window.electronAPI?.credentials;
      if (!credentials) {
        if (isActive) {
          setCredentialStatus({ loading: false, geminiConfigured: false, secureStorageAvailable: false });
          setCredentialNotice('当前运行环境未提供系统安全存储。请使用桌面版反馈助手。');
        }
        return;
      }

      try {
        const legacyApiKey = localStorage.getItem('gemini_api_key');
        if (legacyApiKey?.trim()) {
          await credentials.saveGeminiKey(legacyApiKey);
          localStorage.removeItem('gemini_api_key');
        }
        const status = await credentials.getStatus();
        if (isActive) {
          setCredentialStatus({ loading: false, ...status });
          setModelConfiguration({ ...DEFAULT_MODEL_CONFIGURATION, ...(status.modelConfiguration || {}) });
          if (legacyApiKey?.trim()) setCredentialNotice('已将旧版 API Key 转入系统安全存储。');
        }
      } catch (err) {
        if (isActive) {
          setCredentialStatus({ loading: false, geminiConfigured: false, secureStorageAvailable: false });
          setCredentialNotice(`无法初始化系统安全存储：${err.message}`);
        }
      }
    };

    void initializeCredentials();
    return () => {
      isActive = false;
    };
  }, []);

  useEffect(() => {
    if (autoFetchMemos) {
      fetchVoiceMemos();
    }
  }, [autoFetchMemos]);

  const fetchVoiceMemos = async () => {
    try {
      const res = await apiFetch('/voice-memos');
      const result = await res.json();
      if (result.success && Array.isArray(result.data)) {
        setVoiceMemos(result.data);
      }
    } catch (err) {
      console.warn('[App] 刷新备忘录列表提示:', err.message);
    }
  };

  // 保存设置中心配置
  const handleSaveSettings = async (e) => {
    if (e) e.preventDefault();
    localStorage.setItem('app_theme', themeMode);
    localStorage.setItem('feedback_tone', feedbackTone);
    localStorage.setItem('pdf_brand_title', pdfBrandTitle.trim());
    localStorage.setItem('pdf_header_title', pdfHeaderTitle.trim() || '尘埃落定 · 始见星辰');
    localStorage.setItem('poster_mode', posterMode);
    localStorage.setItem('audio_insert_mode', audioInsertMode);
    localStorage.setItem('auto_fetch_memos', autoFetchMemos ? 'true' : 'false');
    localStorage.setItem('default_student_grade', studentGrade);
    localStorage.setItem('custom_quick_themes', JSON.stringify(quickThemes));

    try {
      const credentials = window.electronAPI?.credentials;
      if (!credentials) throw new Error('当前运行环境未提供系统安全存储');

      const status = await credentials.saveModelConfiguration({
        config: modelConfiguration,
        apiKeys: providerApiKeyInputs
      });
      setProviderApiKeyInputs({});
      setCredentialStatus((currentStatus) => ({ ...currentStatus, loading: false, ...status }));
      setModelConfiguration({ ...DEFAULT_MODEL_CONFIGURATION, ...(status.modelConfiguration || {}) });
      setCredentialNotice('模型配置和 API Key 已加密保存到本机系统安全存储。');
    } catch (err) {
      setError(`保存模型设置失败：${err.message}`);
      return;
    }
    setShowSettingsModal(false);
  };

  const updateModelConfiguration = (field, value) => {
    setModelConfiguration((current) => ({ ...current, [field]: value }));
  };

  const selectTaskProvider = (task, provider) => {
    const providerField = `${task}Provider`;
    const modelField = `${task}Model`;
    setModelConfiguration((current) => ({
      ...current,
      [providerField]: provider,
      [modelField]: DEFAULT_MODELS_BY_TASK[task][provider] || current[modelField]
    }));
  };

  const getTaskModels = (provider, capability, selectedModel) => {
    const available = providerModels[provider] || [];
    const filtered = available.filter((entry) => {
      if (!entry.capabilities?.[capability]) return false;
      if (capability === 'image' && /^imagen-/i.test(entry.id)) return false;
      if (provider === 'qwen' && capability === 'image') return /^(wan|wanx)/i.test(entry.id);
      return true;
    });
    const models = filtered.length ? filtered.map((entry) => entry.id) : [];
    if (selectedModel && !(capability === 'image' && /^imagen-/i.test(selectedModel)) && !models.includes(selectedModel)) {
      models.unshift(selectedModel);
    }
    return models;
  };

  const handleTestProvider = async (provider) => {
    try {
      const credentials = window.electronAPI?.credentials;
      if (!credentials) throw new Error('当前运行环境未提供系统安全存储');
      setTestingProvider(provider);
      setProviderTestNotice('');
      const result = await credentials.listProviderModels({
        provider,
        apiKey: providerApiKeyInputs[provider] || '',
        config: modelConfiguration
      });
      setProviderModels((current) => {
        const next = { ...current, [provider]: result.models };
        localStorage.setItem('provider_model_catalogs_v2', JSON.stringify(next));
        return next;
      });
      setProviderTestNotice(`${PROVIDER_LABELS[provider]} 连接成功，已获取 ${result.models.length} 个可用模型。`);
    } catch (err) {
      setProviderTestNotice(`${PROVIDER_LABELS[provider]} 连接失败：${err.message}`);
    } finally {
      setTestingProvider('');
    }
  };

  const handleClearProviderKey = async (provider) => {
    if (!window.confirm(`确认删除本机安全存储中的 ${PROVIDER_LABELS[provider]} API Key？`)) return;
    try {
      const status = await window.electronAPI.credentials.clearProviderKey(provider);
      setCredentialStatus((currentStatus) => ({ ...currentStatus, loading: false, ...status }));
      setProviderApiKeyInputs((current) => ({ ...current, [provider]: '' }));
      setProviderModels((current) => {
        const next = { ...current };
        delete next[provider];
        localStorage.setItem('provider_model_catalogs_v2', JSON.stringify(next));
        return next;
      });
      setCredentialNotice(`已删除本机保存的 ${PROVIDER_LABELS[provider]} API Key。`);
    } catch (err) {
      setError(`删除 API Key 失败：${err.message}`);
    }
  };

  // 重置恢复默认设置
  const handleResetSettings = () => {
    if (window.confirm('确认恢复所有偏好设置至初始默认状态？')) {
      setThemeMode('light');
      setFeedbackTone('严谨鼓励');
      setPdfBrandTitle('');
      setPdfHeaderTitle('尘埃落定 · 始见星辰');
      setPosterMode('single');
      setAudioInsertMode('replace');
      setAutoFetchMemos(true);
      setModelConfiguration(DEFAULT_MODEL_CONFIGURATION);
      setProviderApiKeyInputs({});
      setQuickThemes(DEFAULT_QUICK_THEMES);
      localStorage.clear();
      setShowSettingsModal(false);
    }
  };

  // 添加主题词到词库
  const handleAddThemeTag = (e) => {
    if (e) e.preventDefault();
    if (newThemeInput && newThemeInput.trim()) {
      const trimmed = newThemeInput.trim();
      if (!quickThemes.includes(trimmed)) {
        const updated = [...quickThemes, trimmed];
        setQuickThemes(updated);
        localStorage.setItem('custom_quick_themes', JSON.stringify(updated));
        setCustomThemePrompt(trimmed);
      }
      setNewThemeInput('');
    }
  };

  // 删除主题词
  const handleDeleteThemeTag = (tagToDelete) => {
    const updated = quickThemes.filter(tag => tag !== tagToDelete);
    setQuickThemes(updated);
    localStorage.setItem('custom_quick_themes', JSON.stringify(updated));
    if (customThemePrompt === tagToDelete) {
      setCustomThemePrompt(updated[0] || '');
    }
  };

  // 1. 唤起录音应用
  const handleLaunchVoiceMemos = async () => {
    setError('');
    setRecordingStatusNotice('正在唤起 macOS 原生语音备忘录...');
    try {
      const res = await apiFetch('/launch-voice-memos', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        setRecordingStatusNotice('✨ 已调起语音备忘录！录音完成后可点“📂 打开语音备忘录文件夹”直接拖选。');
      } else {
        setRecordingStatusNotice('可以手动打开 macOS 语音备忘录或直接拖拽/导入录音文件。');
      }
    } catch (err) {
      setRecordingStatusNotice('请确认后台服务正在正常运行。');
    }
  };

  // 1.5 一键在 macOS 访达 (Finder) 中打开语音备忘录存储目录
  const handleOpenVoiceMemosDir = async () => {
    setError('');
    setRecordingStatusNotice('正在 macOS 访达中定位并打开语音备忘录专属文件夹...');
    try {
      const res = await apiFetch('/open-voice-memos-dir', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        setRecordingStatusNotice('✨ 已在 macOS 访达中打开语音备忘录存储目录！可直接将其中的录音文件拖入软件窗口。');
      } else {
        setError('打开目录失败: ' + data.message);
      }
    } catch (err) {
      setError('无法打开目录，请确认后台服务正在正常运行。');
    }
  };

  // 辅助函数：根据填入策略合并逐字稿
  const applyTranscriptInsertion = (newTranscriptText) => {
    if (audioInsertMode === 'append' && transcriptText.trim()) {
      return `${transcriptText.trim()}\n\n--- (追加的录音转写文本) ---\n${newTranscriptText.trim()}`;
    }
    return newTranscriptText.trim();
  };

  // 2. 抓取选中的音频并自动转文字
  const handleTranscribeSelectedMemo = async () => {
    setIsTranscribing(true);
    setError('');
    const targetName = selectedMemo ? selectedMemo.name : '最新扫描到的音频';
    setRecordingStatusNotice(`正在解析“${targetName}”并转为文本...`);

    try {
      const res = await apiFetch('/transcribe-memo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentName: studentName.trim(),
          memoPath: selectedMemo ? selectedMemo.path : null
        })
      });

      const data = await res.json();
      if (data.success && data.transcript) {
        const finalContent = applyTranscriptInsertion(data.transcript);
        setTranscriptText(finalContent);
        setRecordingStatusNotice(`🎉 成功抓取“${data.filename || '音频文件'}”，已填入文本框！`);
      } else {
        setError(data.message || '受限于 macOS 权限未能读取文件，请使用【拖拽文件】或【选择本地音频】');
        setRecordingStatusNotice('');
      }
    } catch (err) {
      setError('转文字失败: ' + err.message);
      setRecordingStatusNotice('');
    } finally {
      setIsTranscribing(false);
    }
  };

  // 3. 处理本地音频文件上传 (支持点击选择与文件拖拽 Drop)
  const processAudioFile = async (file) => {
    if (!file) return;

    setIsTranscribing(true);
    setError('');
    setRecordingStatusNotice(`正在解析上传“${file.name}”并转写为文字...`);

    const formData = new FormData();
    formData.append('studentName', studentName.trim());
    formData.append('audioFile', file);

    try {
      const res = await apiFetch('/transcribe-uploaded-audio', {
        method: 'POST',
        body: formData
      });

      const data = await res.json();
      if (data.success && data.transcript) {
        const finalContent = applyTranscriptInsertion(data.transcript);
        setTranscriptText(finalContent);
        setRecordingStatusNotice(`🎉 导入“${file.name}”成功！已填入逐字稿文本框。`);
      } else {
        setError(data.message || '音频转文字失败，请检查音频格式');
      }
    } catch (err) {
      setError('上传转写失败: ' + err.message);
    } finally {
      setIsTranscribing(false);
    }
  };

  const handleFileUpload = (e) => {
    const file = e.target.files[0];
    if (file) processAudioFile(file);
  };

  // 全屏 Drag & Drop 文件拖拽监听
  const handleDragOver = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!isDraggingFile) setIsDraggingFile(true);
  };

  const handleDragLeave = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.clientX === 0 && e.clientY === 0) {
      setIsDraggingFile(false);
    }
  };

  const handleDrop = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingFile(false);

    // 1. 优先检查文件对象 (包括直接从 macOS 语音备忘录拖拽的 File)
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const file = e.dataTransfer.files[0];
      // 从语音备忘录直接拖出的文件 type 经常为空，或者名称不带后缀。直接全盘接收任何有效文件！
      processAudioFile(file);
      return;
    }

    // 2. 检查是否有 file:// 的 uri-list (针对某些版本的 Voice Memos 拖拽路径)
    const uriList = e.dataTransfer ? e.dataTransfer.getData('text/uri-list') : '';
    if (uriList && uriList.startsWith('file://')) {
      setError('为保护本地文件安全，请使用“选择本地音频”或拖入实际文件，不能直接读取文件路径。');
      setRecordingStatusNotice('');
    }
  };

  const handleGenerate = async () => {
    if (!transcriptText || !transcriptText.trim()) {
      setError('逐字稿内容不能为空。请拖入/选择音频转文字，或在此直接粘贴文本');
      return;
    }

    setLoading(true);
    setError('');
    setGeneratedFeedback('');
    setKnowledgeImageBase64('');
    setKnowledgeImagesBase64([]);
    setLastImageGeneration({ provider: '', model: '' });

    const formData = new FormData();
    formData.append('type', 'text');
    formData.append('studentName', studentName.trim());
    formData.append('studentGrade', studentGrade);
    formData.append('feedbackTone', feedbackTone);
    formData.append('imageStyle', customThemePrompt.trim() || '宋代山水画意境');
    formData.append('posterMode', posterMode);
    formData.append('transcript', transcriptText.trim());

    try {
      const response = await apiFetch('/generate-feedback', {
        method: 'POST',
        body: formData,
      });

      const data = await response.json();
      if (data.success) {
        setGeneratedFeedback(data.feedback);
        setLastImageGeneration({ provider: data.imageProvider || '', model: data.imageModel || '' });
        if (data.imagesBase64 && Array.isArray(data.imagesBase64) && data.imagesBase64.length > 0) {
          setKnowledgeImagesBase64(data.imagesBase64);
          setKnowledgeImageBase64(data.imagesBase64[0]);
        } else if (data.imageBase64) {
          setKnowledgeImagesBase64([data.imageBase64]);
          setKnowledgeImageBase64(data.imageBase64);
        }
      } else {
        setError(data.message || '生成课后反馈失败，请重试');
      }
    } catch (err) {
      setError('无法连接本地后端服务。请确认后台服务正在正常运行。');
    } finally {
      setLoading(false);
    }
  };

  // 批量替换文本错别字
  const handleReplaceAll = () => {
    if (!findText) return;
    try {
      const escaped = findText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'g');
      const matches = generatedFeedback.match(regex);
      const count = matches ? matches.length : 0;

      if (count === 0) {
        setReplaceNotice(`未在文本中找到 "${findText}"`);
        setTimeout(() => setReplaceNotice(''), 2500);
        return;
      }

      const updated = generatedFeedback.replaceAll(findText, replaceText);
      setGeneratedFeedback(updated);
      setReplaceNotice(`🎉 成功为您批量替换 ${count} 处 "${findText}" ➔ "${replaceText}"`);
      setTimeout(() => setReplaceNotice(''), 3500);
    } catch (err) {
      setReplaceNotice('替换过程发生异常，请检查输入字符');
      setTimeout(() => setReplaceNotice(''), 2500);
    }
  };

  // 根据修正后的最新文本重新生成 2K 海报
  const handleRegeneratePoster = async () => {
    if (!generatedFeedback) return;
    setIsPosterRegenerating(true);
    setReplaceNotice('正在根据您修正后的最新文本重新绘制 2K 知识海报...');

    try {
      const response = await apiFetch('/regenerate-poster', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          feedbackText: generatedFeedback,
          imageStyle: customThemePrompt.trim() || '宋代山水画意境',
          posterMode: posterMode
        })
      });

      const data = await response.json();
      if (data.success && data.imagesBase64 && data.imagesBase64.length > 0) {
        setKnowledgeImagesBase64(data.imagesBase64);
        setKnowledgeImageBase64(data.imagesBase64[0]);
        setLastImageGeneration({ provider: data.imageProvider || '', model: data.imageModel || '' });
        setReplaceNotice('✨ 海报已成功更新为您修正后的最新文字！');
        setTimeout(() => setReplaceNotice(''), 3500);
      } else {
        setReplaceNotice(`海报重新绘制失败: ${data.message || '未知错误'}`);
        setTimeout(() => setReplaceNotice(''), 3500);
      }
    } catch (err) {
      setReplaceNotice('海报重新绘制网络请求失败，请检查服务。');
      setTimeout(() => setReplaceNotice(''), 3000);
    } finally {
      setIsPosterRegenerating(false);
    }
  };

  const handleCopy = () => {
    if (!generatedFeedback) return;
    const cleanText = generatedFeedback.replace(/\*\*/g, '').replace(/^#+\s*/gm, '');
    navigator.clipboard.writeText(cleanText);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // 5. 导出纯文本 (.txt)
  const handleExportFullText = () => {
    if (!generatedFeedback) return;

    const dateStr = new Date().toISOString().slice(0, 10);
    const filename = `课后学习反馈纯文本_${studentName.trim() || '学员'}_${studentGrade}_${dateStr}.txt`;

    let fullTextContent = `========================================================\n`;
    fullTextContent += `        ${pdfBrandTitle.trim() || '课后学习反馈档案'}\n`;
    fullTextContent += `========================================================\n`;
    fullTextContent += `【学员姓名】：${studentName.trim() || '未指定'}\n`;
    fullTextContent += `【学员学段】：${studentGrade}\n`;
    fullTextContent += `【反馈语气】：${feedbackTone}\n`;
    fullTextContent += `【生成时间】：${dateStr}\n`;
    fullTextContent += `========================================================\n\n`;

    fullTextContent += `--------------------------------------------------------\n`;
    fullTextContent += `一、 AI 整理·课后学习反馈全文\n`;
    fullTextContent += `--------------------------------------------------------\n`;
    fullTextContent += `${generatedFeedback.replace(/\*\*/g, '').replace(/^#+\s*/gm, '')}\n\n`;

    if (transcriptText) {
      fullTextContent += `--------------------------------------------------------\n`;
      fullTextContent += `二、 原始课堂录音/逐字稿全文\n`;
      fullTextContent += `--------------------------------------------------------\n`;
      fullTextContent += `${transcriptText.trim()}\n\n`;
    }

    fullTextContent += `========================================================\n`;
    fullTextContent += `${pdfHeaderTitle.trim() || '尘埃落定 · 始见星辰'}\n`;
    fullTextContent += `========================================================\n`;

    const blob = new Blob([fullTextContent], { type: 'text/plain;charset=utf-8' });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.URL.revokeObjectURL(url);
  };

  // 6. 导出 PDF
  const handleExportPDF = async () => {
    if (!generatedFeedback) return;
    setPdfExporting(true);
    setError('');

    try {
      const res = await apiFetch('/generate-pdf', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          studentName: studentName.trim(),
          studentGrade: studentGrade,
          pdfBrandTitle: pdfBrandTitle.trim() || undefined,
          pdfHeaderTitle: pdfHeaderTitle.trim() || undefined,
          feedbackText: generatedFeedback,
          imageBase64: knowledgeImageBase64,
          imagesBase64: knowledgeImagesBase64
        })
      });

      if (!res.ok) {
        let serverMsg = '服务器生成 PDF 失败';
        try {
          const errJson = await res.json();
          if (errJson && errJson.message) serverMsg = errJson.message;
        } catch (e) {}
        throw new Error(serverMsg);
      }

      const blob = await res.blob();
      const defaultFilename = `课后反馈_${studentName.trim() || '学员'}_${studentGrade}_${new Date().toISOString().slice(0, 10)}.pdf`;

      if (window.electronAPI && typeof window.electronAPI.savePdf === 'function') {
        const reader = new FileReader();
        reader.readAsDataURL(blob);
        reader.onloadend = async () => {
          const base64Data = reader.result.split(',')[1];
          const saveResult = await window.electronAPI.savePdf(base64Data, defaultFilename);
          if (saveResult.success) {
            alert(`PDF 已成功保存至：\n${saveResult.filePath}`);
          } else if (saveResult.error !== 'User cancelled') {
            setError('PDF 保存失败: ' + saveResult.error);
          }
          setPdfExporting(false);
        };
      } else {
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = defaultFilename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(url);
        setPdfExporting(false);
      }
    } catch (err) {
      setError('导出 PDF 失败: ' + err.message);
      setPdfExporting(false);
    }
  };

  const renderFormattedMarkdownLine = (text) => {
    if (!text) return null;
    let cleanText = text.replace(/[\*#]/g, '');
    
    if (cleanText.includes('：') && !cleanText.startsWith('课堂') && cleanText.indexOf('：') < 14) {
      const colonIndex = cleanText.indexOf('：');
      const prefix = cleanText.slice(0, colonIndex + 1);
      const suffix = cleanText.slice(colonIndex + 1);
      return (
        <span>
          <strong style={{ color: 'var(--primary)', fontWeight: '700' }}>{prefix}</strong>
          {suffix}
        </span>
      );
    }
    return cleanText;
  };

  const renderScoreDonutChart = (lines) => {
    let totalScore = 95;
    let score1 = 28, score2 = 38, score3 = 28;
    let max1 = 30, max2 = 40, max3 = 30;

    for (const l of lines) {
      const clean = l.replace(/[\*#]/g, '');
      if (clean.includes('综合得分') || clean.includes('总分')) {
        const match = clean.match(/(\d{2,3})\s*[\/分]/);
        if (match) totalScore = parseInt(match[1], 10);
      } else if (clean.includes('听课专注') || clean.includes('专注与互动')) {
        const match = clean.match(/(\d{1,2})\s*\/\s*(\d{1,2})/);
        if (match) { score1 = parseInt(match[1], 10); max1 = parseInt(match[2], 10); }
      } else if (clean.includes('考点理解') || clean.includes('理解力')) {
        const match = clean.match(/(\d{1,2})\s*\/\s*(\d{1,2})/);
        if (match) { score2 = parseInt(match[1], 10); max2 = parseInt(match[2], 10); }
      } else if (clean.includes('当堂练习') || clean.includes('完成度')) {
        const match = clean.match(/(\d{1,2})\s*\/\s*(\d{1,2})/);
        if (match) { score3 = parseInt(match[1], 10); max3 = parseInt(match[2], 10); }
      }
    }

    const p1 = Math.min(1, score1 / max1);
    const p2 = Math.min(1, score2 / max2);
    const p3 = Math.min(1, score3 / max3);

    const circumference = 251.3;
    const strokeWidth = 12;

    const seg1Len = (max1 / 100) * circumference;
    const seg2Len = (max2 / 100) * circumference;
    const seg3Len = (max3 / 100) * circumference;

    const gap = 4;
    const s1 = Math.max(0, seg1Len - gap);
    const s2 = Math.max(0, seg2Len - gap);
    const s3 = Math.max(0, seg3Len - gap);

    const rot1 = -90;
    const rot2 = rot1 + (max1 / 100) * 360;
    const rot3 = rot2 + (max2 / 100) * 360;

    return (
      <div style={{
        display: 'flex',
        alignItems: 'center',
        gap: '1.4rem',
        background: 'rgba(246, 242, 233, 0.75)',
        padding: '0.9rem 1.2rem',
        borderRadius: 'var(--radius-sm)',
        border: '1px solid #E2DACD',
        margin: '0.4rem 0 0.8rem 0',
        flexWrap: 'wrap'
      }}>
        {/* 左侧 SVG 典雅环形饼图 */}
        <div style={{ position: 'relative', width: '96px', height: '96px', flexShrink: 0 }}>
          <svg width="96" height="96" viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="40" fill="none" stroke="#EAE4D7" strokeWidth={strokeWidth} />
            <circle
              cx="50" cy="50" r="40" fill="none" stroke="#8B5A42" strokeWidth={strokeWidth}
              strokeDasharray={`${s1 * p1} ${circumference - s1 * p1}`}
              strokeDashoffset="0" strokeLinecap="round"
              transform={`rotate(${rot1} 50 50)`}
            />
            <circle
              cx="50" cy="50" r="40" fill="none" stroke="#A6382B" strokeWidth={strokeWidth}
              strokeDasharray={`${s2 * p2} ${circumference - s2 * p2}`}
              strokeDashoffset="0" strokeLinecap="round"
              transform={`rotate(${rot2} 50 50)`}
            />
            <circle
              cx="50" cy="50" r="40" fill="none" stroke="#4F6F52" strokeWidth={strokeWidth}
              strokeDasharray={`${s3 * p3} ${circumference - s3 * p3}`}
              strokeDashoffset="0" strokeLinecap="round"
              transform={`rotate(${rot3} 50 50)`}
            />
          </svg>
          <div style={{ position: 'absolute', top: 0, left: 0, width: '100%', height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
            <span style={{ fontSize: '1.3rem', fontWeight: '800', color: '#3D3B37', lineHeight: '1' }}>{totalScore}</span>
            <span style={{ fontSize: '0.64rem', color: '#8B5A42', fontWeight: '600', marginTop: '2px' }}>综合得分</span>
          </div>
        </div>

        {/* 右侧维度图例明细 */}
        <div style={{ flex: 1, minWidth: '200px', display: 'flex', flexDirection: 'column', gap: '0.42rem', fontSize: '0.84rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#3D3B37', fontWeight: '600' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#8B5A42', display: 'inline-block' }}></span>
              <span>听课专注与互动 (30分)</span>
            </div>
            <span style={{ fontWeight: '700', color: '#8B5A42' }}>{score1} / {max1}</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#3D3B37', fontWeight: '600' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#A6382B', display: 'inline-block' }}></span>
              <span>核心考点理解力 (40分)</span>
            </div>
            <span style={{ fontWeight: '700', color: '#A6382B' }}>{score2} / {max2}</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', color: '#3D3B37', fontWeight: '600' }}>
              <span style={{ width: '8px', height: '8px', borderRadius: '50%', background: '#4F6F52', display: 'inline-block' }}></span>
              <span>当堂练习与完成度 (30分)</span>
            </div>
            <span style={{ fontWeight: '700', color: '#4F6F52' }}>{score3} / {max3}</span>
          </div>
        </div>
      </div>
    );
  };

  const renderTextWithImageInBetween = () => {
    if (!generatedFeedback) return null;

    const lines = generatedFeedback.split('\n').map(l => l.trim()).filter(Boolean);
    const recordLines = [];
    const restLines = [];
    let foundReview = false;

    for (const line of lines) {
      if (line.includes('课堂回顾：') || line.includes('课堂回顾') || foundReview) {
        foundReview = true;
        restLines.push(line);
      } else {
        recordLines.push(line);
      }
    }

    // 解析 restLines 为分模块区块 (支持卡片化优雅渲染)
    const sections = [];
    let currentSec = null;

    for (const line of restLines) {
      const cleanL = line.replace(/[\*#]/g, '').trim();
      const isHeader = (line.startsWith('## ') || line.startsWith('### ')) ||
                       (cleanL.length < 20 && (
                         cleanL.startsWith('课堂回顾') ||
                         cleanL.startsWith('学生课堂综合打分') ||
                         cleanL.startsWith('综合打分') ||
                         cleanL.startsWith('综合评分') ||
                         cleanL.startsWith('授课内容') ||
                         cleanL.startsWith('典型例题') ||
                         cleanL.startsWith('考点拆解') ||
                         cleanL.startsWith('学员掌握情况') ||
                         cleanL.startsWith('掌握情况') ||
                         cleanL.startsWith('核心金句') ||
                         cleanL.startsWith('名言积累') ||
                         cleanL.startsWith('课后作业') ||
                         cleanL.startsWith('作业') ||
                         cleanL.startsWith('下节课程预告') ||
                         cleanL.startsWith('课程预告')
                       ));

      if (isHeader) {
        if (currentSec && currentSec.lines.length > 0) sections.push(currentSec);
        let title = cleanL.replace(/：$/, '').trim();
        currentSec = { title, lines: [] };
      } else {
        if (!currentSec) {
          currentSec = { title: '课堂回顾', lines: [line] };
        } else {
          currentSec.lines.push(line);
        }
      }
    }
    if (currentSec && currentSec.lines.length > 0) sections.push(currentSec);

    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: '1.4rem' }}>
        {recordLines.length > 0 && (
          <div style={{ whiteSpace: 'pre-wrap', background: 'rgba(79, 70, 229, 0.04)', padding: '1.2rem', borderRadius: 'var(--radius-md)', borderLeft: '4px solid var(--primary)' }}>
            {recordLines.map((l, idx) => <div key={idx}>{renderFormattedMarkdownLine(l)}</div>)}
          </div>
        )}

        {knowledgeImagesBase64.length > 0 && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1.2rem' }}>
            {knowledgeImagesBase64.map((imgBase64, imgIdx) => (
              <div key={imgIdx} className="knowledge-image-card" style={{ padding: '1rem', textAlign: 'center' }}>
                <div style={{ fontSize: '0.88rem', color: 'var(--primary)', fontWeight: '600', marginBottom: '0.75rem', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}>
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                  本节课知识图谱 {knowledgeImagesBase64.length > 1 ? `(模块 ${imgIdx + 1})` : ''}
                  {lastImageGeneration.model ? ` · ${PROVIDER_LABELS[lastImageGeneration.provider] || lastImageGeneration.provider} / ${lastImageGeneration.model}` : ''}
                </div>
                <img
                  src={`data:image/jpeg;base64,${imgBase64}`}
                  alt={`知识海报 ${imgIdx + 1}`}
                  style={{ width: '100%', borderRadius: 'var(--radius-sm)', objectFit: 'contain' }}
                />
                
                {/* 重新绘制海报与纠错控制栏 */}
                <div style={{ marginTop: '0.75rem', display: 'flex', justifyContent: 'center', gap: '0.6rem' }}>
                  <button
                    onClick={handleRegeneratePoster}
                    disabled={isPosterRegenerating}
                    className="btn-secondary"
                    style={{ fontSize: '0.8rem', padding: '0.35rem 0.85rem', color: 'var(--primary)', borderColor: 'var(--primary)' }}
                    title="在修正文字错别字后，点击此按钮带着最新文字重新渲染海报"
                  >
                    {isPosterRegenerating ? '⚡ 海报重绘中...' : '🔄 纠错后重新绘制海报'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {sections.map((sec, secIdx) => {
          const isScoreSec = sec.title.includes('打分') || sec.title.includes('评分');
          const isPreviewSec = sec.title.includes('下节课程预告') || sec.title.includes('预告');
          
          return (
            <div key={secIdx} className="result-section-card" style={{
              background: isScoreSec ? 'linear-gradient(135deg, rgba(246, 242, 233, 0.9), rgba(250, 247, 242, 0.95))' : (isPreviewSec ? 'rgba(79, 70, 229, 0.03)' : 'var(--panel-bg)'),
              border: isScoreSec ? '1px solid #E2DACD' : (isPreviewSec ? '1px solid rgba(79, 70, 229, 0.2)' : '1px solid var(--panel-border)'),
              borderRadius: 'var(--radius-md)',
              padding: '1.25rem 1.4rem',
              boxShadow: 'var(--card-shadow, 0 2px 8px rgba(0,0,0,0.02))'
            }}>
              {sec.title && (
                <div style={{
                  fontSize: '1.08rem',
                  fontWeight: '700',
                  color: isScoreSec ? '#8B5A42' : 'var(--primary)',
                  marginBottom: '0.8rem',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.5rem'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <span>❖</span>
                    <span>{sec.title}</span>
                  </div>
                  {isScoreSec && (
                    <span style={{ fontSize: '0.78rem', background: '#FEF3C7', color: '#B45309', padding: '0.2rem 0.6rem', borderRadius: '12px', fontWeight: '600' }}>
                      满分 100 分
                    </span>
                  )}
                  {isPreviewSec && (
                    <span style={{ fontSize: '0.78rem', background: 'rgba(79, 70, 229, 0.1)', color: 'var(--primary)', padding: '0.2rem 0.6rem', borderRadius: '12px', fontWeight: '600' }}>
                      下阶段教学规划
                    </span>
                  )}
                </div>
              )}

              {/* 如果是打分模块，渲染古风 SVG 环形饼图 */}
              {isScoreSec && renderScoreDonutChart(sec.lines)}

              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', lineHeight: '1.85', fontSize: '0.96rem' }}>
                {sec.lines.map((l, lIdx) => {
                  const isScoreOverallLine = isScoreSec && (l.includes('综合得分') || l.includes('总分'));
                  if (isScoreOverallLine) {
                    return null; // 已经在饼图中心展示，跳过冗余文本行
                  }
                  return (
                    <div key={lIdx} style={{ margin: '0.25rem 0' }}>
                      {renderFormattedMarkdownLine(l)}
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div
      className="app-container"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* 顶部 Header */}
      <header className="header-bar">
        <div className="brand-title">
          <div className="brand-logo-badge">🌿</div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <h1 style={{ margin: 0, fontSize: '1.6rem' }}>反馈助手</h1>
              <span className="version-pill">v3.0 Pro</span>
            </div>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.84rem', marginTop: '0.1rem' }}>
              智绘课后 · 素雅高质感教学反馈
            </p>
          </div>
        </div>

        {/* 顶部设置按钮 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
          <button
            onClick={() => setShowSettingsModal(true)}
            className="btn-secondary"
            style={{ fontWeight: '600' }}
          >
            ⚙️ 设置偏好
          </button>
        </div>
      </header>

      {/* 核心设置中心 Modal (多选项卡控制) */}
      {showSettingsModal && (
        <div className="modal-overlay" onClick={() => setShowSettingsModal(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.8rem' }}>
              <h3 style={{ fontSize: '1.2rem', display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                ⚙️ 教学偏好设置中心
              </h3>
              <button onClick={() => setShowSettingsModal(false)} style={{ background: 'transparent', fontSize: '1.2rem', color: 'var(--text-muted)' }}>
                ✕
              </button>
            </div>

            {/* 设置 Tabs 栏 */}
            <div className="settings-tabs">
              <button
                type="button"
                onClick={() => setActiveSettingsTab('visual')}
                className={`settings-tab-btn ${activeSettingsTab === 'visual' ? 'active' : ''}`}
              >
                🎨 外观与主题
              </button>
              <button
                type="button"
                onClick={() => setActiveSettingsTab('ai')}
                className={`settings-tab-btn ${activeSettingsTab === 'ai' ? 'active' : ''}`}
              >
                🤖 AI & 海报模式
              </button>
              <button
                type="button"
                onClick={() => setActiveSettingsTab('models')}
                className={`settings-tab-btn ${activeSettingsTab === 'models' ? 'active' : ''}`}
              >
                🔐 模型服务
              </button>
              <button
                type="button"
                onClick={() => setActiveSettingsTab('audio')}
                className={`settings-tab-btn ${activeSettingsTab === 'audio' ? 'active' : ''}`}
              >
                🎙️ 音频通道
              </button>
              <button
                type="button"
                onClick={() => setActiveSettingsTab('export')}
                className={`settings-tab-btn ${activeSettingsTab === 'export' ? 'active' : ''}`}
              >
                📄 PDF & 署名
              </button>
            </div>

            {/* 选项卡内容 */}
            <div className="settings-tab-content">
              {activeSettingsTab === 'visual' && (
                <div className="settings-group">
                  {/* 外观切换 */}
                  <div className="settings-item">
                    <div>
                      <div className="settings-label">🎨 界面外观模式</div>
                      <div className="settings-desc">选择视觉配色界面模式</div>
                    </div>
                    <div style={{ display: 'flex', gap: '0.5rem' }}>
                      <button
                        type="button"
                        onClick={() => setThemeMode('light')}
                        className={`theme-toggle-btn ${themeMode === 'light' ? 'active' : ''}`}
                      >
                        🍃 素雅暖光
                      </button>
                      <button
                        type="button"
                        onClick={() => setThemeMode('dark')}
                        className={`theme-toggle-btn ${themeMode === 'dark' ? 'active' : ''}`}
                      >
                        🌙 深邃夜间
                      </button>
                    </div>
                  </div>

                  {/* 可视化常用主题词库管理器 */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                    <div>
                      <div className="settings-label">🎨 可视化常用主题词库管理</div>
                      <div className="settings-desc">自由添加、编辑或删除个人常用风格库</div>
                    </div>

                    <div className="tag-manager-box">
                      <div className="tag-manage-chip-grid">
                        {quickThemes.map((tag) => (
                          <div key={tag} className="tag-manage-chip">
                            <span>{tag}</span>
                            <span
                              onClick={() => handleDeleteThemeTag(tag)}
                              className="tag-delete-icon"
                              title="删除此主题标签"
                            >
                              ✕
                            </span>
                          </div>
                        ))}
                      </div>

                      <form onSubmit={handleAddThemeTag} style={{ display: 'flex', gap: '0.5rem', marginTop: '0.4rem' }}>
                        <input
                          type="text"
                          placeholder="新增主题风格（如：水墨中国风、赛博朋克...）"
                          value={newThemeInput}
                          onChange={(e) => setNewThemeInput(e.target.value)}
                          className="form-input"
                          style={{ fontSize: '0.85rem', padding: '0.45rem 0.8rem' }}
                        />
                        <button type="submit" className="btn-secondary" style={{ padding: '0.45rem 0.9rem', fontSize: '0.85rem', whiteSpace: 'nowrap' }}>
                          + 添加主题
                        </button>
                      </form>
                    </div>
                  </div>
                </div>
              )}

              {activeSettingsTab === 'ai' && (
                <div className="settings-group">
                  {/* 海报生成模式 */}
                  <div className="settings-item" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '0.6rem' }}>
                    <div>
                      <div className="settings-label">🖼️ 知识图谱海报生成模式</div>
                      <div className="settings-desc">选择生成反馈报告时 AI 海报的绘制张数与速度</div>
                    </div>
                    <select
                      value={posterMode}
                      onChange={(e) => setPosterMode(e.target.value)}
                      className="form-select"
                      style={{ width: '100%' }}
                    >
                      <option value="single">自动单张 (标准 16:9 2K 知识海报) - 推荐</option>
                      <option value="multi">双模块多图 (针对复杂知识点绘制 2 张海报)</option>
                      <option value="none">纯文字极速模式 (不生成图片，极速输出省流量)</option>
                    </select>
                  </div>

                  <div className="settings-item">
                    <div>
                      <div className="settings-label">海报生图模型</div>
                      <div className="settings-desc">在“模型服务”中选择 Gemini、豆包、OpenAI 或通义千问。只替换海报生图，PDF 排版不变。</div>
                    </div>
                    <button type="button" className="btn-secondary" onClick={() => setActiveSettingsTab('models')}>配置模型</button>
                  </div>

                  {/* 评语语气风格 */}
                  <div className="settings-item" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '0.6rem' }}>
                    <div>
                      <div className="settings-label">📝 评语语气风格</div>
                      <div className="settings-desc">AI 生成课后总结时的语气倾向</div>
                    </div>
                    <select
                      value={feedbackTone}
                      onChange={(e) => setFeedbackTone(e.target.value)}
                      className="form-select"
                      style={{ width: '100%' }}
                    >
                      <option value="严谨鼓励">严谨鼓励（专业严谨，富有正向关怀）</option>
                      <option value="温和亲切">温和亲切（平易近人，便于家长沟通）</option>
                      <option value="考纲提分">考纲提分（聚焦中高考考点与解题技巧）</option>
                    </select>
                  </div>

                </div>
              )}

              {activeSettingsTab === 'models' && (
                <div className="settings-group">
                  <div className="settings-item" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '0.6rem' }}>
                    <div>
                      <div className="settings-label">任务模型选择</div>
                      <div className="settings-desc">先在下方测试并保存对应 API Key。测试成功后，该账户可用模型会显示在下拉列表中。</div>
                    </div>
                    <label style={{ width: '100%' }}>
                      <div className="settings-desc">反馈文本</div>
                      <select value={modelConfiguration.feedbackProvider} onChange={(e) => selectTaskProvider('feedback', e.target.value)} className="form-select" style={{ width: '100%', marginTop: '0.3rem' }}>
                        <option value="gemini">Gemini</option><option value="openai">OpenAI</option><option value="deepseek">DeepSeek</option><option value="kimi">Kimi</option><option value="qwen">通义千问</option>
                      </select>
                      <ModelPicker
                        task="feedback"
                        provider={modelConfiguration.feedbackProvider}
                        selectedModel={modelConfiguration.feedbackModel}
                        models={getTaskModels(modelConfiguration.feedbackProvider, 'text', modelConfiguration.feedbackModel)}
                        onChange={(model) => updateModelConfiguration('feedbackModel', model)}
                      />
                    </label>
                    <label style={{ width: '100%' }}>
                      <div className="settings-desc">音频转写</div>
                      <select value={modelConfiguration.transcriptionProvider} onChange={(e) => selectTaskProvider('transcription', e.target.value)} className="form-select" style={{ width: '100%', marginTop: '0.3rem' }}>
                        <option value="gemini">Gemini</option><option value="openai">OpenAI</option>
                      </select>
                      <ModelPicker
                        task="transcription"
                        provider={modelConfiguration.transcriptionProvider}
                        selectedModel={modelConfiguration.transcriptionModel}
                        models={getTaskModels(modelConfiguration.transcriptionProvider, 'transcription', modelConfiguration.transcriptionModel)}
                        onChange={(model) => updateModelConfiguration('transcriptionModel', model)}
                      />
                    </label>
                    <label style={{ width: '100%' }}>
                      <div className="settings-desc">知识图谱海报</div>
                      <select value={modelConfiguration.imageProvider} onChange={(e) => selectTaskProvider('image', e.target.value)} className="form-select" style={{ width: '100%', marginTop: '0.3rem' }}>
                        <option value="gemini">Gemini</option><option value="seedream">豆包 Seedream</option><option value="openai">OpenAI</option><option value="qwen">通义千问</option>
                      </select>
                      <ModelPicker
                        task="image"
                        provider={modelConfiguration.imageProvider}
                        selectedModel={modelConfiguration.imageModel}
                        models={getTaskModels(modelConfiguration.imageProvider, 'image', modelConfiguration.imageModel)}
                        onChange={(model) => updateModelConfiguration('imageModel', model)}
                      />
                    </label>
                  </div>

                  {['gemini', 'openai', 'deepseek', 'kimi', 'qwen', 'seedream'].map((provider) => {
                    const baseUrlField = provider === 'openai' ? 'openaiBaseUrl' : provider === 'deepseek' ? 'deepseekBaseUrl' : provider === 'kimi' ? 'kimiBaseUrl' : provider === 'qwen' ? 'qwenBaseUrl' : provider === 'seedream' ? 'seedreamBaseUrl' : '';
                    const isConfigured = credentialStatus.providerKeyConfigured?.[provider];
                    return (
                      <details key={provider} className="settings-item" defaultOpen={!isConfigured}>
                        <summary style={{ cursor: 'pointer', fontWeight: '600' }}>
                          {PROVIDER_LABELS[provider]} API {isConfigured ? '（已保存）' : '（未配置）'}
                        </summary>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem', marginTop: '0.7rem' }}>
                          <div className="settings-desc">Key 仅加密保存在本机系统安全存储；测试会向该服务商请求模型列表，不生成付费内容。</div>
                          {baseUrlField && <input type="url" value={modelConfiguration[baseUrlField]} onChange={(e) => updateModelConfiguration(baseUrlField, e.target.value)} className="form-input" placeholder={`${PROVIDER_LABELS[provider]} Base URL`} />}
                          <input type="password" value={providerApiKeyInputs[provider] || ''} onChange={(e) => setProviderApiKeyInputs((current) => ({ ...current, [provider]: e.target.value }))} className="form-input" placeholder={isConfigured ? '如需替换，请输入新的 API Key' : `输入 ${PROVIDER_LABELS[provider]} API Key`} />
                          <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                            <button type="button" className="btn-secondary" onClick={() => void handleTestProvider(provider)} disabled={testingProvider === provider}>{testingProvider === provider ? '正在测试…' : '测试并获取模型'}</button>
                            <button type="button" className="btn-secondary" onClick={() => void handleClearProviderKey(provider)} disabled={!isConfigured}>删除已保存的 Key</button>
                          </div>
                        </div>
                      </details>
                    );
                  })}
                  {providerTestNotice && <div className="settings-desc" style={{ color: providerTestNotice.includes('失败') ? 'var(--danger)' : 'var(--success)' }}>{providerTestNotice}</div>}
                </div>
              )}

              {activeSettingsTab === 'audio' && (
                <div className="settings-group">
                  {/* 音频自动抓取与刷新 */}
                  <div className="settings-item">
                    <div>
                      <div className="settings-label">🎙️ 启动时自动扫描语音备忘录</div>
                      <div className="settings-desc">打开软件时自动感知 macOS 语音备忘录最新的音频</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={autoFetchMemos}
                      onChange={(e) => setAutoFetchMemos(e.target.checked)}
                      style={{ width: '18px', height: '18px', cursor: 'pointer' }}
                    />
                  </div>

                  {/* 逐字稿填入策略 */}
                  <div className="settings-item" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '0.6rem' }}>
                    <div>
                      <div className="settings-label">📝 录音转写填入策略</div>
                      <div className="settings-desc">音频转为文字后填入文本框的叠加逻辑</div>
                    </div>
                    <select
                      value={audioInsertMode}
                      onChange={(e) => setAudioInsertMode(e.target.value)}
                      className="form-select"
                      style={{ width: '100%' }}
                    >
                      <option value="replace">覆盖当前逐字稿 (默认，清空旧文本并写入新文字)</option>
                      <option value="append">追加到当前逐字稿末尾 (保留已有文本，方便多段音频合并)</option>
                    </select>
                  </div>
                </div>
              )}

              {activeSettingsTab === 'export' && (
                <div className="settings-group">
                  {/* PDF 机构/教师署名 */}
                  <div className="settings-item" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '0.6rem' }}>
                    <div>
                      <div className="settings-label">📄 PDF 导出抬头/署名</div>
                      <div className="settings-desc">生成的 PDF 报告顶部显示的个人或工作室名称</div>
                    </div>
                    <input
                      type="text"
                      placeholder="如：彭老师语文名师工作室"
                      value={pdfBrandTitle}
                      onChange={(e) => setPdfBrandTitle(e.target.value)}
                      className="form-input"
                    />
                  </div>

                  {/* 自定义页眉标语 */}
                  <div className="settings-item" style={{ flexDirection: 'column', alignItems: 'flex-start', gap: '0.6rem' }}>
                    <div>
                      <div className="settings-label">🔖 PDF 页眉标语 (Slogan)</div>
                      <div className="settings-desc">导出的 PDF 顶部横线上方显示的标语（默认为品牌 Slogan）</div>
                    </div>
                    <input
                      type="text"
                      placeholder="尘埃落定 · 始见星辰"
                      value={pdfHeaderTitle}
                      onChange={(e) => setPdfHeaderTitle(e.target.value)}
                      className="form-input"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* 底部按钮栏 */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '1.2rem', paddingTop: '0.8rem', borderTop: '1px solid var(--panel-border)' }}>
              <button type="button" onClick={handleResetSettings} className="btn-secondary" style={{ color: 'var(--danger)', borderColor: 'rgba(239, 68, 68, 0.3)' }}>
                ↺ 恢复默认设置
              </button>
              <div style={{ display: 'flex', gap: '0.6rem' }}>
                <button type="button" onClick={() => setShowSettingsModal(false)} className="btn-secondary">
                  取消
                </button>
                <button type="button" onClick={handleSaveSettings} className="btn-cta" style={{ width: 'auto', padding: '0.55rem 1.4rem', fontSize: '0.9rem' }}>
                  保存设置
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 核心工作区 */}
      <main className="grid-cols-2">
        {/* 左侧控制区 */}
        <section className="glass-panel form-section">
          
          {/* 1. 学生姓名与学段 */}
          <div>
            <div className="section-title">
              <span className="icon">👤</span> 学生基本信息
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1.6fr 1fr', gap: '0.75rem', marginTop: '0.5rem' }}>
              <div>
                <label className="form-label">学生姓名</label>
                <input
                  type="text"
                  placeholder="请输入学生姓名"
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value)}
                  className="form-input"
                />
              </div>

              <div>
                <label className="form-label">学段</label>
                <select
                  value={studentGrade}
                  onChange={(e) => setStudentGrade(e.target.value)}
                  className="form-select"
                  style={{ width: '100%' }}
                >
                  <option value="初一">初一</option>
                  <option value="初一(自招)">初一 (自招)</option>
                  <option value="初二">初二</option>
                  <option value="初二(自招)">初二 (自招)</option>
                  <option value="初三(中考)">初三 (中考)</option>
                  <option value="初三(自招)">初三 (自招)</option>
                  <option value="高一">高一</option>
                  <option value="高二">高二</option>
                  <option value="高三(高考)">高三 (高考)</option>
                  <option value="高三(春考)">高三 (春考)</option>
                </select>
              </div>
            </div>
          </div>

          {/* 2. 知识点总结图艺术主题 */}
          <div>
            <div className="section-title">
              <span className="icon">🎨</span> 知识点图谱主题/视觉风格
            </div>
            <input
              type="text"
              placeholder="输入相关主题（如：疯狂动物城、宋代山水画、黑神话悟空...）"
              value={customThemePrompt}
              onChange={(e) => setCustomThemePrompt(e.target.value)}
              className="form-input"
              style={{ marginTop: '0.5rem' }}
            />
            {/* 快捷点选 Chips */}
            <div className="quick-themes-grid">
              {quickThemes.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setCustomThemePrompt(tag)}
                  className={`theme-chip ${customThemePrompt === tag ? 'active' : ''}`}
                >
                  {customThemePrompt === tag && '✓ '}
                  {tag}
                </button>
              ))}
            </div>
          </div>

          {/* 3. 音频转写通道 */}
          <div>
            <div className="section-title" style={{ justifyContent: 'space-between' }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span className="icon">🎙️</span> 课堂音频通道
              </span>
              {isTranscribing && (
                <div className="waveform-container">
                  <div className="waveform-bar"></div>
                  <div className="waveform-bar"></div>
                  <div className="waveform-bar"></div>
                  <div className="waveform-bar"></div>
                  <div className="waveform-bar"></div>
                </div>
              )}
            </div>

            <div className="audio-hub-box" style={{ marginTop: '0.5rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {/* 唯一全屏大尺寸拖拽与点击打开区 */}
              <div
                onClick={handleOpenVoiceMemosDir}
                className={`audio-drop-zone ${isDraggingFile ? 'dragging' : ''}`}
                style={{
                  border: isDraggingFile ? '2px dashed var(--primary)' : '2px dashed var(--panel-border)',
                  borderRadius: 'var(--radius-md)',
                  padding: '1.6rem 1rem',
                  textAlign: 'center',
                  background: isDraggingFile ? 'rgba(79, 70, 229, 0.08)' : 'rgba(0,0,0,0.015)',
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justify: 'center',
                  gap: '0.4rem'
                }}
                title="拖拽录音文件放开即可转写，或点击直接打开 macOS 录音专属文件夹"
              >
                <div style={{ fontSize: '2.2rem', opacity: 0.85 }}>📥</div>
                <div style={{ fontSize: '0.95rem', fontWeight: '600', color: 'var(--text-primary)' }}>
                  拖拽文件至此处，进行逐字稿转写提取
                </div>
                <div style={{ fontSize: '0.78rem', color: 'var(--primary)', fontWeight: '500' }}>
                  或点击此区域，自动打开 macOS 录音专属文件夹
                </div>

                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleFileUpload}
                  accept="audio/*,.m4a,.mp3,.wav"
                  style={{ display: 'none' }}
                />
              </div>

              {recordingStatusNotice && (
                <div className="audio-notice-bar">
                  <span>{recordingStatusNotice}</span>
                </div>
              )}
            </div>
          </div>

          {/* 4. 逐字稿文本框 */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', flex: 1 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <label className="form-label" style={{ margin: 0 }}>
                📝 课堂逐字稿文本
              </label>
              <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
                <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                  字数: {transcriptText.length}
                </span>
                {transcriptText && (
                  <button onClick={() => setTranscriptText('')} style={{ fontSize: '0.75rem', color: 'var(--text-muted)', background: 'transparent' }}>
                    清空
                  </button>
                )}
              </div>
            </div>
            <textarea
              placeholder="直接把音频文件拖入软件，或转写文字后将自动填入此处。亦可直接粘贴逐字稿..."
              value={transcriptText}
              onChange={(e) => setTranscriptText(e.target.value)}
              className="form-input"
              style={{ height: '140px', resize: 'none', lineHeight: '1.6', fontSize: '0.9rem' }}
            />
          </div>

          {/* 核心主生成按钮 */}
          <button
            onClick={handleGenerate}
            disabled={loading || !transcriptText || !transcriptText.trim()}
            className="btn-cta"
          >
            {loading ? '⚡ AI 双引擎生成中...' : '✨ 生成图文课后反馈 (AI 物理引擎)'}
          </button>
        </section>

        {/* 右侧反馈展示区 */}
        <section className="glass-panel result-arena">
          <div className="result-header">
            <h3>📊 课后学习反馈报告</h3>
            
            {generatedFeedback && (
              <div style={{ display: 'flex', gap: '0.45rem', alignItems: 'center' }}>
                <button
                  onClick={() => setIsEditingFeedback(!isEditingFeedback)}
                  className="btn-secondary"
                  style={{ color: 'var(--primary)', borderColor: 'var(--primary)', fontWeight: '600' }}
                  title="可在线直接修正反馈字句或错别字"
                >
                  {isEditingFeedback ? '👁️ 预览报告' : '✏️ 编辑修改'}
                </button>
                <button onClick={handleExportFullText} className="btn-secondary">
                  📝 纯文本
                </button>
                <button onClick={handleCopy} className="btn-secondary">
                  {copied ? '✓ 已复制' : '📋 复制'}
                </button>
                <button onClick={handleExportPDF} disabled={pdfExporting} className="btn-cta" style={{ width: 'auto', padding: '0.45rem 1.1rem', fontSize: '0.85rem' }}>
                  {pdfExporting ? '导出中...' : '📄 导出 PDF'}
                </button>
              </div>
            )}
          </div>

          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', position: 'relative' }}>
            {loading && (
              <div style={{ position: 'absolute', inset: 0, background: 'var(--panel-bg)', backdropFilter: 'blur(16px)', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', borderRadius: 'var(--radius-md)', zIndex: 10 }}>
                <div className="empty-icon-glow" style={{ marginBottom: '1.2rem' }}>
                  ⚡
                </div>
                <div style={{ fontWeight: '700', color: 'var(--text-primary)', fontSize: '1.2rem', marginBottom: '0.5rem' }}>
                  正在生成反馈中...
                </div>
                <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem' }}>
                  AI 正在分析课堂文本并绘制 2K 风格脑图海报
                </p>
              </div>
            )}

            {error && (
              <div style={{ padding: '1rem', background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.2)', borderRadius: 'var(--radius-md)', color: 'var(--danger)', fontSize: '0.9rem', marginBottom: '1rem' }}>
                <strong>提示：</strong> {error}
              </div>
            )}

            {generatedFeedback ? (
              <div className="result-content-container" style={{ flex: 1, display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>
                {isEditingFeedback ? (
                  <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.6rem', height: '100%' }}>
                    {/* 查找与批量替换错别字工具条 */}
                    <div style={{ background: 'rgba(79, 70, 229, 0.04)', padding: '0.6rem 0.75rem', borderRadius: 'var(--radius-sm)', border: '1px stroke var(--panel-border)', display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <span style={{ fontSize: '0.8rem', fontWeight: '600', color: 'var(--primary)', whiteSpace: 'nowrap' }}>🔍 批量替换错别字:</span>
                        <input
                          type="text"
                          placeholder="查找的错别字 (如: 李阳)"
                          value={findText}
                          onChange={(e) => setFindText(e.target.value)}
                          className="form-input"
                          style={{ width: '160px', padding: '0.25rem 0.5rem', fontSize: '0.8rem' }}
                        />
                        <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>➔</span>
                        <input
                          type="text"
                          placeholder="替换为正确字 (如: 李向阳)"
                          value={replaceText}
                          onChange={(e) => setReplaceText(e.target.value)}
                          className="form-input"
                          style={{ width: '160px', padding: '0.25rem 0.5rem', fontSize: '0.8rem' }}
                        />
                        <button
                          onClick={handleReplaceAll}
                          className="btn-secondary"
                          style={{ padding: '0.25rem 0.75rem', fontSize: '0.8rem', color: 'var(--primary)', borderColor: 'var(--primary)' }}
                        >
                          ⚡ 全部替换
                        </button>
                      </div>

                      {replaceNotice && (
                        <div style={{ fontSize: '0.78rem', color: 'var(--primary)', fontWeight: '600' }}>
                          {replaceNotice}
                        </div>
                      )}
                    </div>

                    <textarea
                      value={generatedFeedback}
                      onChange={(e) => setGeneratedFeedback(e.target.value)}
                      className="form-input"
                      style={{ flex: 1, minHeight: '380px', resize: 'none', lineHeight: '1.85', fontSize: '0.92rem', padding: '1rem' }}
                    />
                  </div>
                ) : (
                  renderTextWithImageInBetween()
                )}
              </div>
            ) : (
              <div className="empty-state-box">
                <div className="empty-icon-glow">
                  🍃
                </div>
                <div>
                  <h4 style={{ fontSize: '1.1rem', marginBottom: '0.3rem' }}>尚未生成反馈报告</h4>
                  <p style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                    通过左侧面板填入学员信息，直接拖拽录音文件或贴入逐字稿，点击“生成图文课后反馈”。
                  </p>
                </div>

                <div className="steps-guide">
                  <div className="step-card">
                    <div className="step-number">1</div>
                    <div className="step-title">填学员 & 风格</div>
                    <div className="step-desc">选学生姓名与主题样式</div>
                  </div>
                  <div className="step-card">
                    <div className="step-number">2</div>
                    <div className="step-title">拖拽/转写录音</div>
                    <div className="step-desc">录音拖入软件一键提取</div>
                  </div>
                  <div className="step-card">
                    <div className="step-number">3</div>
                    <div className="step-title">生成图文 PDF</div>
                    <div className="step-desc">双引擎一键输出海报报告</div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </section>
      </main>

      {/* 底部 Footer */}
      <footer style={{ textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem', padding: '0.5rem 0', marginTop: 'auto', letterSpacing: '2px', fontWeight: '500' }}>
        尘埃落定 · 始见星辰 | 反馈助手 v3.0 Pro Edition
      </footer>
    </div>
  );
}
