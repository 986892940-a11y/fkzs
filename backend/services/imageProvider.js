import fetch from 'node-fetch';
import { composeKnowledgeCardImage } from './imageCardComposer.js';

const DEFAULT_SEEDREAM_BASE_URL = 'https://ark.cn-beijing.volces.com/api/v3';
const DEFAULT_SEEDREAM_MODEL = 'doubao-seedream-4-0-250828';
const DEFAULT_OPENAI_BASE_URL = 'https://api.openai.com/v1';
const DEFAULT_QWEN_BASE_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1';

function getSeedreamConfiguration() {
  const apiKey = process.env.SEEDREAM_API_KEY?.trim();
  if (!apiKey) {
    throw new Error('未配置豆包 Seedream API Key，请在应用设置中保存有效的 Key。');
  }

  return {
    apiKey,
    baseUrl: (process.env.SEEDREAM_BASE_URL || DEFAULT_SEEDREAM_BASE_URL).replace(/\/$/, ''),
    model: process.env.SEEDREAM_MODEL || DEFAULT_SEEDREAM_MODEL
  };
}

function buildSeedreamPrompt({ feedbackText, transcript, styleType, imageNumber, imageCount }) {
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

async function generateSeedreamImage(options, imageNumber, imageCount) {
  const { apiKey, baseUrl, model } = getSeedreamConfiguration();
  const response = await fetch(`${baseUrl}/images/generations`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model,
      prompt: buildSeedreamPrompt({ ...options, imageNumber, imageCount }),
      size: '2K',
      sequential_image_generation: 'disabled',
      stream: false,
      response_format: 'url',
      watermark: true
    }),
    timeout: 120_000
  });

  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const message = payload?.error?.message || payload?.message || `HTTP ${response.status}`;
    throw new Error(`豆包 Seedream 生图失败：${message}`);
  }

  const imageUrl = payload?.data?.[0]?.url;
  if (typeof imageUrl !== 'string' || !imageUrl) {
    throw new Error('豆包 Seedream 未返回图片地址');
  }

  return downloadImageAsBase64(imageUrl, '豆包 Seedream');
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
      prompt: buildSeedreamPrompt({ ...options, imageNumber, imageCount }),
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

function getQwenConfiguration() {
  const apiKey = process.env.DASHSCOPE_API_KEY?.trim();
  if (!apiKey) throw new Error('未配置通义千问 API Key，请在应用设置中保存有效的 Key。');
  const compatibleBaseUrl = (process.env.QWEN_BASE_URL || DEFAULT_QWEN_BASE_URL).replace(/\/$/, '');
  const baseUrl = new URL(compatibleBaseUrl).origin + '/api/v1';
  return {
    apiKey,
    baseUrl,
    model: process.env.IMAGE_MODEL || 'wan2.6-t2i'
  };
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function generateQwenImage(options, imageNumber, imageCount) {
  const { apiKey, baseUrl, model } = getQwenConfiguration();
  const isWan26 = model === 'wan2.6-t2i';
  const prompt = buildSeedreamPrompt({ ...options, imageNumber, imageCount });
  const createResponse = await fetch(`${baseUrl}${isWan26 ? '/services/aigc/image-generation/generation' : '/services/aigc/text2image/image-synthesis'}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      'X-DashScope-Async': 'enable'
    },
    body: JSON.stringify(isWan26 ? {
      model,
      input: { messages: [{ role: 'user', content: [{ text: prompt }] }] },
      parameters: { n: 1, size: '1696*960', prompt_extend: true, watermark: false }
    } : {
      model,
      input: { prompt },
      parameters: { n: 1, size: '1440*810', watermark: false }
    }),
    timeout: 120_000
  });
  const createPayload = await createResponse.json().catch(() => null);
  if (!createResponse.ok || !createPayload?.output?.task_id) {
    const message = createPayload?.error?.message || createPayload?.message || `HTTP ${createResponse.status}`;
    throw new Error(`通义千问生图任务创建失败：${message}`);
  }

  const taskId = createPayload.output.task_id;
  for (let attempt = 0; attempt < 36; attempt += 1) {
    await wait(5_000);
    const resultResponse = await fetch(`${baseUrl}/tasks/${encodeURIComponent(taskId)}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      timeout: 20_000
    });
    const resultPayload = await resultResponse.json().catch(() => null);
    const output = resultPayload?.output;
    if (!resultResponse.ok) {
      throw new Error(`通义千问生图任务查询失败：${output?.message || resultPayload?.message || `HTTP ${resultResponse.status}`}`);
    }
    if (output?.task_status === 'SUCCEEDED') {
      const imageUrl = output?.choices?.[0]?.message?.content?.find((item) => item?.type === 'image')?.image
        || output?.results?.[0]?.url;
      if (!imageUrl) throw new Error('通义千问未返回图片地址。');
      return downloadImageAsBase64(imageUrl, '通义千问');
    }
    if (['FAILED', 'CANCELLED'].includes(output?.task_status)) {
      throw new Error(`通义千问生图失败：${output?.message || output?.code || output.task_status}`);
    }
  }
  throw new Error('通义千问生图超时，请稍后重试。');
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

  const imageCount = posterMode === 'multi' ? 2 : 1;
  const allImages = [];

  for (let imageNumber = 1; imageNumber <= imageCount; imageNumber += 1) {
    if (provider === 'seedream') {
      allImages.push(await generateSeedreamImage(options, imageNumber, imageCount));
    } else if (provider === 'openai') {
      allImages.push(await generateOpenAIImage(options, imageNumber, imageCount));
    } else if (provider === 'qwen') {
      allImages.push(await generateQwenImage(options, imageNumber, imageCount));
    } else {
      throw new Error(`不支持的海报生图服务商：${provider}`);
    }
  }

  return {
    primaryImage: allImages[0] || null,
    allImages,
    imageProvider: provider,
    imageModel: process.env.IMAGE_MODEL || null
  };
}
