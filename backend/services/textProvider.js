import fetch from 'node-fetch';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PROMPT_FILE_PATH = path.resolve(__dirname, '../../docs/prompt.md');

const PROVIDER_ENV = {
  openai: { key: 'OPENAI_API_KEY', baseUrl: 'OPENAI_BASE_URL' },
  deepseek: { key: 'DEEPSEEK_API_KEY', baseUrl: 'DEEPSEEK_BASE_URL' },
  kimi: { key: 'KIMI_API_KEY', baseUrl: 'KIMI_BASE_URL' },
  qwen: { key: 'DASHSCOPE_API_KEY', baseUrl: 'QWEN_BASE_URL' }
};

function getSystemPrompt() {
  try {
    if (fs.existsSync(PROMPT_FILE_PATH)) return fs.readFileSync(PROMPT_FILE_PATH, 'utf8');
  } catch (error) {
    console.warn('[Text Provider] 无法读取系统提示词:', error.message);
  }
  return '你是一个温和细致的课堂整理助手。根据逐字稿提取授课信息，为家长写一份清爽的课后学习反馈。';
}

function getTonePrompt(feedbackTone) {
  if (feedbackTone === '温和亲切') {
    return '请采用温暖、亲切、平易近人的语气，多表达人文关怀与耐心鼓励。';
  }
  if (feedbackTone === '考纲提分') {
    return '请采用目标导向、聚焦中高考考点与解题思维的教研语气，语言干练精准。';
  }
  return '请采用专业严谨、逻辑清晰且富有正向鼓励的语气。';
}

function buildFeedbackPrompt(transcript, studentName, studentGrade, feedbackTone) {
  const currentDate = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const student = studentName?.trim() || '学员';
  const gradeRequirement = studentGrade
    ? `当前学员“${student}”的准确学段是“${studentGrade}”，必须严格匹配该学段的语文教研标准与考向。`
    : '未提供学段时，不得臆测中高考阶段。';

  return `以下是课堂录音逐字稿：\n\n${transcript}\n\n`
    + `课堂记录第一行的八位日期必须使用“${currentDate}”或真实录音修改日期。\n`
    + `${gradeRequirement}\n`
    + `学生姓名为“${student}”，全文提及学生时统一使用该姓名。\n`
    + `${getTonePrompt(feedbackTone)}\n`
    + '严格遵循系统提示词中的 Markdown 格式与教研原则，生成可直接发送家长的课后反馈。';
}

function getProviderConfiguration(provider) {
  const definition = PROVIDER_ENV[provider];
  if (!definition) throw new Error(`不支持的文本模型服务商：${provider}`);
  const apiKey = process.env[definition.key]?.trim();
  const baseUrl = process.env[definition.baseUrl]?.replace(/\/$/, '');
  if (!apiKey) throw new Error(`未配置 ${provider} API Key，请在模型设置中保存并测试。`);
  if (!baseUrl) throw new Error(`${provider} Base URL 未配置。`);
  return { apiKey, baseUrl };
}

export async function generateFeedbackWithConfiguredProvider(transcript, studentName, studentGrade, feedbackTone) {
  const provider = process.env.FEEDBACK_PROVIDER || 'gemini';
  if (provider === 'gemini') return null;

  const { apiKey, baseUrl } = getProviderConfiguration(provider);
  const model = process.env.FEEDBACK_MODEL;
  if (!model) throw new Error('未选择文本反馈模型。');

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: getSystemPrompt() },
        { role: 'user', content: buildFeedbackPrompt(transcript, studentName, studentGrade, feedbackTone) }
      ],
      temperature: 0.3
    }),
    timeout: 120_000
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = payload?.error?.message || payload?.message || `HTTP ${response.status}`;
    throw new Error(`${provider} 文本反馈生成失败：${message}`);
  }
  const content = payload?.choices?.[0]?.message?.content;
  const text = Array.isArray(content) ? content.map((part) => part?.text || '').join('') : content;
  if (typeof text !== 'string' || !text.trim()) throw new Error(`${provider} 未返回反馈文本。`);
  return text.trim();
}
