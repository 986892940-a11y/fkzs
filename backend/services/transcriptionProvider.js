import fetch, { File, FormData } from 'node-fetch';
import fs from 'fs/promises';
import path from 'path';
import { transcribeAudioToText } from './gemini.js';

export async function transcribeWithConfiguredProvider(audioPath, mimeType) {
  const provider = process.env.TRANSCRIPTION_PROVIDER || 'gemini';
  if (provider === 'gemini') return transcribeAudioToText(audioPath, mimeType);
  if (provider !== 'openai') throw new Error('当前仅支持 Gemini 或 OpenAI 作为录音转写模型。');

  const apiKey = process.env.OPENAI_API_KEY?.trim();
  const baseUrl = process.env.OPENAI_BASE_URL?.replace(/\/$/, '');
  const model = process.env.TRANSCRIPTION_MODEL;
  if (!apiKey) throw new Error('未配置 OpenAI API Key，请在模型设置中保存并测试。');
  if (!baseUrl || !model) throw new Error('未完成 OpenAI 转写模型配置。');

  const buffer = await fs.readFile(audioPath);
  const form = new FormData();
  form.append('file', new File([buffer], path.basename(audioPath), { type: mimeType || 'audio/m4a' }));
  form.append('model', model);
  form.append('language', 'zh');
  form.append('response_format', 'json');

  const response = await fetch(`${baseUrl}/audio/transcriptions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
    timeout: 10 * 60_000
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = payload?.error?.message || payload?.message || `HTTP ${response.status}`;
    throw new Error(`OpenAI 音频转写失败：${message}`);
  }
  if (typeof payload?.text !== 'string' || !payload.text.trim()) {
    throw new Error('OpenAI 未返回逐字稿文本。');
  }
  return payload.text.trim();
}
