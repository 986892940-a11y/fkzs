import fs from 'fs';
import path from 'path';
import os from 'os';
import { exec, execFile } from 'child_process';
import util from 'util';

const execAsync = util.promisify(exec);
const execFileAsync = util.promisify(execFile);

// 涵盖所有 macOS 系统的语音备忘录原生存储目录
const CANDIDATE_DIRS = [
  path.join(os.homedir(), 'Library/Group Containers/group.com.apple.VoiceMemos.shared/Recordings'),
  path.join(os.homedir(), 'Library/Containers/com.apple.VoiceMemos/Data/Documents'),
  path.join(os.homedir(), 'Library/Application Support/com.apple.VoiceMemos/Recordings'),
  path.join(os.homedir(), 'Library/Group Containers/group.com.apple.VoiceMemos.shared'),
  path.join(os.homedir(), 'Downloads'),
  path.join(os.homedir(), 'Desktop'),
  path.join(os.homedir(), '.feedback_assistant', 'recordings')
];

const AUDIO_EXTENSIONS = new Set(['.m4a', '.mp3', '.wav', '.aac']);

function isAudioFile(filePath) {
  return AUDIO_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

/**
 * 唤起 macOS 原生语音备忘录应用 (VoiceMemos)
 */
export async function launchVoiceMemosApp() {
  try {
    await execAsync('open -a "Voice Memos" || open -a "语音备忘录" || open -a "VoiceMemos"');
    console.log('[VoiceMemos] 成功唤起 macOS 语音备忘录');
    return { success: true };
  } catch (err) {
    console.warn('[VoiceMemos] 唤起语音备忘录警告:', err.message);
    return { success: false, message: '唤起失败: ' + err.message };
  }
}

/**
 * 在 macOS 访达 (Finder) 中直接打开语音备忘录原生存储目录
 */
export async function openVoiceMemosFolder() {
  const targetDir = path.join(os.homedir(), 'Library/Group Containers/group.com.apple.VoiceMemos.shared/Recordings');
  try {
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
    await execAsync(`open "${targetDir}"`);
    return { success: true, path: targetDir };
  } catch (err) {
    console.warn('[VoiceMemos] 打开文件夹失败:', err.message);
    return { success: false, message: err.message };
  }
}

/**
 * 获取 macOS 语音备忘录及本地音频列表
 */
export function getVoiceMemosList() {
  const memoFiles = [];

  for (const dirPath of CANDIDATE_DIRS) {
    if (fs.existsSync(dirPath)) {
      try {
        const files = fs.readdirSync(dirPath);
        for (const file of files) {
          if (isAudioFile(file)) {
            const filePath = path.join(dirPath, file);
            try {
              const stat = fs.statSync(filePath);
              if (!stat.isFile()) continue;
              memoFiles.push({
                id: filePath,
                name: file.replace(/\.\w+$/, ''),
                path: filePath,
                size: stat.size,
                createdAt: stat.mtime
              });
            } catch (e) {}
          }
        }
      } catch (e) {
        // macOS EPERM 权限限制时捕获不崩溃
      }
    }
  }

  // 去重 & 按时间倒序排序
  const uniqueMemosMap = new Map();
  memoFiles.forEach(m => uniqueMemosMap.set(m.path, m));
  const uniqueList = Array.from(uniqueMemosMap.values());

  uniqueList.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  return uniqueList;
}

export const getVoiceMemos = getVoiceMemosList;

export function getVoiceMemoByPath(memoPath) {
  if (typeof memoPath !== 'string' || !memoPath) return null;
  const normalizedPath = path.resolve(memoPath);
  return getVoiceMemosList().find((memo) => path.resolve(memo.path) === normalizedPath) || null;
}

/**
 * 通过 macOS 辅助功能读取语音备忘录已生成的听写文本。
 * 此能力依赖系统语言与语音备忘录当前 UI；失败时由调用方选择云端转写兜底。
 */
export async function copyVoiceMemoTranscript(memoPath) {
  const memo = getVoiceMemoByPath(memoPath);
  if (!memo) {
    throw new Error('只能读取应用已列出的本地录音');
  }

  const script = `
on run argv
  set memoTitle to item 1 of argv
  tell application "Voice Memos" to activate
  delay 1
  tell application "System Events"
    tell process "Voice Memos"
      set frontmost to true
      keystroke "f" using {command down}
      delay 0.3
      keystroke memoTitle
      delay 1
      key code 36
      delay 1
      set transcriptLabels to {"Show Transcript", "View Transcript", "显示听写文本", "查看听写文本", "听写文本", "Transcript"}
      set didOpenTranscript to false
      repeat with transcriptLabel in transcriptLabels
        try
          click button (transcriptLabel as text) of window 1
          set didOpenTranscript to true
          exit repeat
        end try
      end repeat
      if didOpenTranscript is false then error "未找到“听写文本”按钮。请确认该录音已完成听写，并已授予辅助功能权限。"
      delay 0.8
      keystroke "a" using {command down}
      keystroke "c" using {command down}
      delay 0.3
    end tell
  end tell
  return the clipboard as text
end run`;

  try {
    const { stdout } = await execFileAsync('osascript', ['-e', script, memo.name], {
      timeout: 15_000,
      maxBuffer: 8 * 1024 * 1024
    });
    const transcript = stdout.trim();
    if (!transcript) {
      throw new Error('语音备忘录没有返回听写文本');
    }
    return { memo, transcript };
  } catch (error) {
    const message = error?.stderr?.trim() || error?.message || '读取语音备忘录听写文本失败';
    throw new Error(`无法自动读取“${memo.name}”的听写文本：${message}`);
  }
}

/**
 * 获取最新的录音文件
 */
export function getLatestRecordingFile() {
  const memos = getVoiceMemosList();
  if (!memos || memos.length === 0) return null;
  return memos[0];
}
