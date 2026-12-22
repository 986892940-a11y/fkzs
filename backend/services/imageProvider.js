import fetch from 'node-fetch';
import { composeKnowledgeCardImage } from './imageCardComposer.js';

const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';

function buildPosterPrompt({ feedbackText, transcript, styleType, imageNumber, imageCount }) {
  const sourceText = String(feedbackText || transcript || '').trim().slice(0, 1800);

  return `生成第 ${imageNumber}/${imageCount} 张 16:9 横版 2K 中文语文课后知识图谱海报。
视觉主题：${styleType || '宋代山水画意境'}。
要求：画面为完整、可直接放入家长反馈 PDF 的知识海报；用清晰、简体中文呈现本课核心知识点，版式有主标题、2 至 4 个知识分支和简洁解释；文字必须准确、可读，不要出现学生姓名、联系方式、二维码、水印或与课程无关的内容；整体风格与主题统一，留出适度边距。
课程反馈素材：
${sourceText}`;
}

async function downloadImageAsBase64(imageUrl, providerName = '模型服务') {
  const parsedUrl = new URL(imageUrl);
  if (parsedUrl.protocol !== 'https:') {
    throw new Error(`${providerName} 返回了不安全的图片地址`);
  }

  const response = await fetch(imageUrl, { timeout: 90_000 });
  if (!response.ok) {
    throw new Error(`无法下载 ${providerName} 生成的图片：${response.status}`);
  }

  const imageBuffer = await response.arrayBuffer();
  if (!imageBuffer.byteLength) {
    throw new Error(`${providerName} 生成的图片为空`);
  }

  return Buffer.from(imageBuffer).toString('base64');
}

function getOpenAIConfiguration() {
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) throw new Error('未配置 OpenAI API Key，请在应用设置中保存有效的 Key。');
  return {
    apiKey,
    baseUrl: (process.env.OPENAI_BASE_URL || DEFAULT_OPENAI_BASE_URL).replace(/\/$/, ''),
    model: process.env.IMAGE_MODEL || 'gpt-image-2'
  };
}

async function generateOpenAIImage(options, imageNumber, imageCount) {
  const { apiKey, baseUrl, model } = getOpenAIConfiguration();
  const response = await fetch(`${baseUrl}/images/generations`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model,
      prompt: buildPosterPrompt({ ...options, imageNumber, imageCount }),
      size: '1536x1024'
    }),
    timeout: 120_000
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = payload?.error?.message || payload?.message || `HTTP ${response.status}`;
    throw new Error(`OpenAI 生图失败：${message}`);
  }
  const image = payload?.data?.[0];
  if (typeof image?.b64_json === 'string' && image.b64_json) return image.b64_json;
  if (typeof image?.url === 'string' && image.url) return downloadImageAsBase64(image.url, 'OpenAI');
  throw new Error('OpenAI 未返回图片数据。');
}

export async function composeKnowledgeCardImageWithProvider(options) {
  const provider = process.env.IMAGE_PROVIDER || 'gemini';
  if (provider === 'gemini') {
    return composeKnowledgeCardImage(options);
  }

  const posterMode = options?.posterMode || 'single';
  if (posterMode === 'none') {
    return { primaryImage: null, allImages: [], imageProvider: provider, imageModel: null };
  }

  if (provider !== 'openai') {
    throw new Error(`不支持的海报生图服务商：${provider}`);
  }

  const imageCount = posterMode === 'multi' ? 2 : 1;
  const allImages = [];

  for (let imageNumber = 1; imageNumber <= imageCount; imageNumber += 1) {
    allImages.push(await generateOpenAIImage(options, imageNumber, imageCount));
  }

  return {
    primaryImage: allImages[0] || null,
    allImages,
    imageProvider: provider,
    imageModel: process.env.IMAGE_MODEL || 'gpt-image-2'
  };
}
