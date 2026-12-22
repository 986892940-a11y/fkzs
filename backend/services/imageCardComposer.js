import { GoogleGenAI } from '@google/genai';
import { setGlobalDispatcher, ProxyAgent } from 'undici';
import dotenv from 'dotenv';
import { Resvg } from '@resvg/resvg-js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 强效跨路径 .env 配置文件自动搜索器
const possibleEnvPaths = [
  path.resolve(__dirname, '../.env'),
  path.resolve(__dirname, '../../.env'),
  path.resolve(__dirname, '.env'),
  '/Users/ziwelz/工作/AI/反馈助手/backend/.env',
  '/Users/ziwelz/工作/AI/反馈助手/.env',
  path.resolve(process.cwd(), 'backend/.env'),
  path.resolve(process.cwd(), '.env')
];

for (const envPath of possibleEnvPaths) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath });
    if (process.env.GEMINI_API_KEY) {
      console.log(`[ImageComposer] 成功在 ${envPath} 中加载 GEMINI_API_KEY！`);
      break;
    }
  }
}

// 自动接管代理服务器端口
try {
  const commonPorts = [process.env.HTTPS_PROXY, process.env.HTTP_PROXY, 'http://127.0.0.1:10808', 'http://127.0.0.1:7890', 'http://127.0.0.1:7897', 'http://127.0.0.1:1087'];
  for (const p of commonPorts) {
    if (p) {
      try {
        setGlobalDispatcher(new ProxyAgent(p));
        break;
      } catch (e) {}
    }
  }
} catch (e) {}

const DEFAULT_GEMINI_IMAGE_MODEL = 'gemini-nano-banana-3';
const DEFAULT_GEMINI_HELPER_TEXT_MODEL = 'gemini-4-helium';

function getGeminiHelperTextModels() {
  const feedbackProvider = process.env.FEEDBACK_PROVIDER || 'gemini';
  const configured = feedbackProvider === 'gemini' ? process.env.FEEDBACK_MODEL?.trim() : '';
  const validConfigured = configured && /^gemini-/i.test(configured) && !/(image|nano-banana|transcribe|argon|tts|live)/i.test(configured)
    ? configured
    : '';
  return [...new Set([validConfigured, DEFAULT_GEMINI_HELPER_TEXT_MODEL, 'gemini-3.8-flash', 'gemini-flash-latest'].filter(Boolean))];
}

function getGeminiClient() {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey.trim() === '') {
    throw new Error('未配置 Gemini API Key，请在应用设置中保存有效的 API Key。');
  }
  return new GoogleGenAI({ apiKey: apiKey.trim() });
}

/**
 * 从逐字稿提取核心考点与逻辑模块 (增加严密去重机制)
 */
export async function extractModulesAndKnowledgePoints(transcriptText) {
  try {
    const ai = getGeminiClient();
    const helperModels = getGeminiHelperTextModels();
    const safeText = typeof transcriptText === 'string' ? transcriptText : String(transcriptText || '');

    const prompt = `
你是一个严谨的语文学科知识图谱提取专家。请仔细阅读以下课堂逐字稿，按逻辑模块提取出本节课中所有重要的核心考点与知识要点。

【提取与去重规则】：
1. 梳理本节课涉及的核心模块；
2. 每个模块列出 2-3 个【互不相同】的核心知识考点与详细解析（考点名称8字以内，详细解析20字以内）；
3. 严禁出现重复或相似的解析文本！每个考点解析必须独一无二。
4. 必须直接输出标准 JSON。

【输出 JSON 结构】：
{
  "courseTitle": "本课核心知识图谱",
  "modules": [
    {
      "moduleName": "模块名称（如：文言实虚词积累与句式解析）",
      "points": [
        {
          "topic": "知识点名称A",
          "detail": "专属独一无二的核心解析A"
        },
        {
          "topic": "知识点名称B",
          "detail": "专属独一无二的核心解析B"
        }
      ]
    }
  ]
}

【课堂逐字稿文本】：
${safeText.slice(0, 2500)}
    `;

    let res = null;
    for (const modelName of helperModels) {
      try {
        res = await ai.models.generateContent({
          model: modelName,
          contents: [{ text: prompt }],
          config: { temperature: 0.1 }
        });
        if (res && res.text) break;
      } catch (helperErr) {
        console.warn(`[ImageComposer] 辅助提取模型 ${modelName} 失败: ${helperErr.message}`);
      }
    }

    if (res && res.text) {
      const cleanJson = res.text.replace(/```json/gi, '').replace(/```/g, '').trim();
      const data = JSON.parse(cleanJson);
      if (data && data.modules && data.modules.length > 0) {
        // 程序级深度去重过滤
        data.modules.forEach(mod => {
          if (Array.isArray(mod.points)) {
            const seen = new Set();
            mod.points = mod.points.filter(pt => {
              if (!pt || !pt.topic || !pt.detail) return false;
              const key = `${pt.topic.trim()}_${pt.detail.trim()}`;
              const detailKey = pt.detail.trim();
              if (seen.has(key) || seen.has(detailKey)) return false;
              seen.add(key);
              seen.add(detailKey);
              return true;
            });
          }
        });
        return data;
      }
    }
  } catch (err) {
    console.warn('[ImageComposer] 提取模块告警:', err.message);
  }

  return {
    courseTitle: "本课核心知识图谱",
    modules: [
      {
        moduleName: "现代文阅读核心考点精讲",
        points: [
          { topic: "环境描写作用", detail: "交代背景、渲染氛围、烘托人物孤寂内心。" },
          { topic: "环境分析五步骤", detail: "概括画面、多角度剖析、联系主旨解析。" },
          { topic: "核心意象解析", detail: "以小见大，彰显宏大精神与时代主题。" }
        ]
      }
    ]
  };
}

/**
 * 在线搜索视觉参考引擎
 */
async function searchWebVisualReferences(themeTopic) {
  const rawTopic = String(themeTopic || 'Chinese Art').trim();

  if (rawTopic.includes('悟空') || rawTopic.includes('黑神话')) {
    return 'Black Myth Wukong dark fantasy oil painting artwork background, epic Monkey King with golden glowing Ruyi Jingu Bang staff on misty ancient Chinese mountain peak, ancient temple, volumetric red and gold fog, 8k cinematic poster background';
  }
  if (rawTopic.includes('疯狂动物城') || rawTopic.includes('动物城') || rawTopic.toLowerCase().includes('zootopia')) {
    return 'Disney Zootopia 3D animated metropolis city skyline artwork at sunset, Judy Hopps electric cyan badge and Nick Wilde golden orange lighting, modern city silhouette background';
  }
  if (rawTopic.includes('宋代') || rawTopic.includes('山水') || rawTopic.includes('水墨')) {
    return 'Song Dynasty Ink Landscape Painting with misty mountains, ancient pine trees, cloud ocean, traditional pavilion, epic ink atmosphere';
  }

  try {
    const ai = getGeminiClient();
    for (const modelName of getGeminiHelperTextModels()) {
      try {
        const res = await ai.models.generateContent({
          model: modelName,
          contents: [{ text: `Create a detailed 16:9 cinematic artwork prompt for an AI image generator based on theme "${rawTopic}". Return ONLY the English prompt string.` }],
          config: { temperature: 0.3 }
        });
        if (res && res.text && res.text.trim()) {
          return res.text.trim();
        }
      } catch (helperErr) {
        console.warn(`[ImageComposer] 视觉参考模型 ${modelName} 失败: ${helperErr.message}`);
      }
    }
  } catch (e) {}

  return `A high quality 16:9 cinematic artwork in visual style of "${rawTopic}", atmospheric lighting, epic masterwork background`;
}

/**
 * 构建 Gemini 动态画风全图 AI 艺术有机融合 Prompt
 */
export async function buildNanoBananaModulePrompt(themeTopic, moduleItem, courseTitle) {
  const rawPoints = moduleItem.points || [];
  
  // 严密去重
  const seen = new Set();
  const uniquePoints = [];
  for (const p of rawPoints) {
    if (!p || !p.topic || !p.detail) continue;
    const cleanDetail = p.detail.trim();
    if (!seen.has(cleanDetail)) {
      seen.add(cleanDetail);
      uniquePoints.push(p);
    }
  }

  // 精简至最多 3 个关键分支
  const displayPoints = uniquePoints.slice(0, 3);
  const pointsText = displayPoints.map((p, i) => 
    `Branch Node ${i + 1}:
  - Node Emblem Title: "${p.topic}"
  - Explanatory Text: "${i + 1}.${p.topic}: ${p.detail.slice(0, 22)}"`
  ).join('\n');

  const visualRefPrompt = await searchWebVisualReferences(themeTopic);
  const mainTitleText = `${courseTitle || '本课核心知识图谱'}——${moduleItem.moduleName}`;

  return `
Create a magnificent 16:9 infographic poster artwork in authentic visual style of "${themeTopic}".

[Artistic Visual Atmosphere & Worldbuilding]:
${visualRefPrompt}, 16:9 ratio, 2K resolution, masterwork composition, immersive atmosphere matching "${themeTopic}".

[Organic Mindmap Structure & Integrated Text Art (自适应艺术融合)]:
1. Main Title Emblem Banner: A stylized title banner, scroll, plaque, billboard, or emblem matching the visual medium, texture, and aesthetic style of "${themeTopic}", containing the Chinese title: "${mainTitleText}".
2. Mindmap Branch Nodes:
${pointsText}
3. Stylized Connecting Lines: Elegant connecting lines or branches matching the visual medium of "${themeTopic}" (e.g. ink strokes for watercolors/landscape, neon beams for cyberpunk/city, silk ribbons for dunhuang, carved vines for nature) connecting the main title to each branch node.

[CRITICAL ORGANIC TEXT INTEGRATION RULES]:
1. 100% SEAMLESS ARTWORK INTEGRATION (文本深度融入环境): All Chinese text, title banners, branch nodes, and connecting lines MUST be painted and rendered directly AS AN ORGANIC PART OF THE ARTWORK SCENERY of "${themeTopic}". The text must naturally adopt the painting medium, texture, brushstrokes, shadows, reflections, and lighting of the surrounding background. NEVER place flat digital computer text, raw transparent overlays, or detached UI boxes on top of the image.
2. STRICTLY ZERO TEXT DUPLICATION: Each branch node MUST render its OWN UNIQUE text. DO NOT copy or repeat text across branches.
3. Masterpiece quality, 16:9 ratio, 2K resolution.
  `.trim();
}

/**
 * 调起 Gemini 艺术生图 (精细解析 output_image.data)
 */
export async function generateSingleModuleImage(themeTopic, moduleItem, courseTitle) {
  const apiKey = process.env.GEMINI_API_KEY;
  const prompt = await buildNanoBananaModulePrompt(themeTopic, moduleItem, courseTitle);

  console.log(`[ImageComposer] 正在调用 Gemini 生图模型生成主题【${themeTopic}】16:9 2K 海报...`);

  if (apiKey) {
    const selectedModel = process.env.IMAGE_MODEL?.trim();
    const candidateModels = [...new Set([
      selectedModel,
      DEFAULT_GEMINI_IMAGE_MODEL,
      'gemini-nano-banana-2.1',
      'gemini-3.1-flash-image'
    ].filter((model) => model && /^gemini-/i.test(model) && /(nano-banana|image)/i.test(model) && !/^imagen-/i.test(model)))];

    for (const targetModel of candidateModels) {
      try {
        const ai = getGeminiClient();

        if (ai.interactions && typeof ai.interactions.create === 'function') {
          try {
            const response = await ai.interactions.create({
              model: targetModel,
              input: prompt,
              response_format: { type: 'image', aspect_ratio: '16:9', image_size: '2K' }
            });

            if (response) {
              if (response.output_image && response.output_image.data) {
                console.log(`[ImageComposer] 成功通过 ${targetModel} (output_image) 生成全图 AI 艺术融合海报！`);
                return { imageBase64: response.output_image.data.trim(), imageModel: targetModel };
              }
              if (response.images && response.images[0]) {
                const b64 = response.images[0].base64 || response.images[0].bytesBase64Encoded || response.images[0].data;
                if (b64) {
                  console.log(`[ImageComposer] 成功通过 ${targetModel} (images[0]) 生成全图 AI 艺术融合海报！`);
                  return { imageBase64: b64.trim(), imageModel: targetModel };
                }
              }
            }
          } catch (interactionErr) {
            console.warn(`[ImageComposer] 模型 ${targetModel} Interactions 生图失败，尝试 generateContent: ${interactionErr.message}`);
          }
        }

        const contentRes = await ai.models.generateContent({
          model: targetModel,
          contents: [{ text: prompt }],
          config: {
            responseModalities: ['IMAGE'],
            imageConfig: { aspectRatio: '16:9' }
          }
        });

        const parts = contentRes?.candidates?.[0]?.content?.parts || [];
        const imagePart = parts.find((part) => part?.inlineData?.data);
        if (imagePart?.inlineData?.data) {
          console.log(`[ImageComposer] 成功通过 ${targetModel} (generateContent) 生成全图 AI 艺术融合海报！`);
          return { imageBase64: imagePart.inlineData.data.trim(), imageModel: targetModel };
        }
      } catch (err) {
        console.warn(`[ImageComposer] 模型 ${targetModel} 生图响应: ${err.message}`);
      }
    }
  }

  // 降级场景：渲染方案 B 高质感全画框海报
  return {
    imageBase64: renderAtmosphericCinematicPoster(themeTopic, moduleItem, courseTitle),
    imageModel: '本地 SVG 兜底图'
  };
}

/**
 * 方案 B 沉浸式高质感艺术海报渲染器 (SVG 典雅轴画框版，带深度去重机制)
 */
function renderAtmosphericCinematicPoster(themeTopic, moduleItem, courseTitle) {
  const rawPoints = moduleItem.points || [];

  // 程序级严格去重
  const seen = new Set();
  const points = [];
  for (const p of rawPoints) {
    if (!p || !p.topic || !p.detail) continue;
    const key = `${p.topic.trim()}_${p.detail.trim()}`;
    const detailKey = p.detail.trim();
    if (!seen.has(key) && !seen.has(detailKey)) {
      seen.add(key);
      seen.add(detailKey);
      points.push(p);
    }
  }

  const str = String(themeTopic || '').toLowerCase();

  let isWukong = str.includes('悟空') || str.includes('黑神话');
  let isZootopia = str.includes('动物城') || str.includes('疯狂动物城');
  let isUkiyoe = str.includes('浮世绘');

  let primaryGlow = '#06b6d4';
  let accentGold = '#f59e0b';
  let baseDark1 = '#090d16';
  let baseDark2 = '#111827';
  let cardBorderColor = 'rgba(245, 158, 11, 0.4)';

  if (isUkiyoe) {
    primaryGlow = '#1e3a8a';
    accentGold = '#b45309';
    baseDark1 = '#faf6ed';
    baseDark2 = '#f3ece0';
    cardBorderColor = '#b45309';
  } else if (isWukong) {
    primaryGlow = '#dc2626';
    accentGold = '#fbbf24';
    baseDark1 = '#0a090b';
    baseDark2 = '#2a110d';
    cardBorderColor = '#fbbf24';
  } else if (isZootopia) {
    primaryGlow = '#06b6d4';
    accentGold = '#f59e0b';
    baseDark1 = '#080d1a';
    baseDark2 = '#1e1b4b';
    cardBorderColor = '#06b6d4';
  }

  let pointsSvg = '';
  let startY = 220;

  points.forEach((item, idx) => {
    pointsSvg += `
      <g transform="translate(100, ${startY})">
        <rect x="0" y="0" width="1176" height="110" rx="12" fill="rgba(255,255,255,0.06)" stroke="${cardBorderColor}" stroke-width="1.2" />
        <rect x="0" y="0" width="8" height="110" rx="4" fill="${accentGold}" />
        <circle cx="42" cy="55" r="18" fill="${primaryGlow}" />
        <text x="42" y="61" text-anchor="middle" font-family="PingFang SC, Arial Unicode MS, sans-serif" font-size="16" font-weight="bold" fill="#ffffff">${idx + 1}</text>
        <text x="76" y="44" font-family="PingFang SC, Arial Unicode MS, sans-serif" font-size="22" font-weight="bold" fill="${accentGold}">${escapeXml(item.topic)}</text>
        <text x="76" y="80" font-family="PingFang SC, Arial Unicode MS, sans-serif" font-size="17" fill="${isUkiyoe ? '#334155' : '#f8fafc'}">${escapeXml(item.detail)}</text>
      </g>
    `;
    startY += 135;
  });

  const svgHeight = Math.max(774, startY + 60);

  const svgString = `
    <svg width="1376" height="${svgHeight}" viewBox="0 0 1376 ${svgHeight}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${baseDark1}" />
          <stop offset="100%" stop-color="${baseDark2}" />
        </linearGradient>
      </defs>
      <rect width="1376" height="${svgHeight}" fill="url(#bgGrad)" />
      
      <!-- 外围古典轴画边框 -->
      <rect x="25" y="25" width="1326" height="${svgHeight - 50}" rx="16" fill="none" stroke="${accentGold}" stroke-width="2" opacity="0.7" />

      <!-- 主标题卷轴块 -->
      <g transform="translate(388, 50)">
        <rect x="0" y="0" width="600" height="120" rx="16" fill="rgba(0,0,0,0.25)" stroke="${accentGold}" stroke-width="1.8" />
        <text x="300" y="55" text-anchor="middle" font-family="PingFang SC, Arial Unicode MS, sans-serif" font-size="28" font-weight="bold" fill="${accentGold}">${escapeXml(courseTitle || '本课核心知识图谱')} · ${escapeXml(moduleItem.moduleName)}</text>
        <text x="300" y="95" text-anchor="middle" font-family="PingFang SC, Arial Unicode MS, sans-serif" font-size="17" font-weight="bold" fill="${primaryGlow}">◆ 视觉风格：${escapeXml(themeTopic || '通用主题')} (方案 B 全图艺术融合) ◆</text>
      </g>

      ${pointsSvg}

      <text x="688" y="${svgHeight - 20}" text-anchor="middle" font-family="PingFang SC, Arial Unicode MS, sans-serif" font-size="14" fill="#94a3b8">本地兜底图 · 知识海报</text>
    </svg>
  `;

  const resvg = new Resvg(svgString, { fitTo: { mode: 'width', value: 1376 } });
  return resvg.render().asPng().toString('base64');
}

/**
 * 主入口导出函数
 */
export async function composeKnowledgeCardImage(options, styleTypeOpt = '宋代山水画意境') {
  let feedbackText = options;
  let styleType = styleTypeOpt;
  let posterMode = 'single';

  if (options && typeof options === 'object') {
    feedbackText = options.feedbackText || options.transcript || options.feedback || '';
    styleType = options.styleType || options.style || '宋代山水画意境';
    posterMode = options.posterMode || 'single';
  }

  if (posterMode === 'none') {
    console.log(`[ImageComposer] ⚡ 模式为【纯文字极速模式】，跳过海报生成。`);
    return { primaryImage: null, allImages: [], imageProvider: 'gemini', imageModel: null };
  }

  console.log(`[ImageComposer] 调起 Gemini 模块化海报引擎 (模式: ${posterMode}, 主题: "${styleType}")...`);

  const extractedData = await extractModulesAndKnowledgePoints(feedbackText);
  let modules = extractedData.modules || [];
  const courseTitle = extractedData.courseTitle || '本课核心知识图谱';

  if (posterMode === 'single') {
    modules = modules.slice(0, 1);
  } else if (posterMode === 'multi') {
    modules = modules.slice(0, 2);
  }

  const imagesBase64 = [];
  let imageModel = null;

  for (const moduleItem of modules) {
    const imageResult = await generateSingleModuleImage(styleType, moduleItem, courseTitle);
    if (imageResult?.imageBase64 && typeof imageResult.imageBase64 === 'string' && imageResult.imageBase64.trim().length > 0) {
      imagesBase64.push(imageResult.imageBase64.trim());
      imageModel ||= imageResult.imageModel || null;
    }
  }

  const primaryImage = imagesBase64[0] || null;

  return {
    primaryImage,
    allImages: imagesBase64,
    imageProvider: 'gemini',
    imageModel
  };
}

function escapeXml(unsafe) {
  return String(unsafe || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}
