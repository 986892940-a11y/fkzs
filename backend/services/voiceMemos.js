import fs from 'fs';
import path from 'path';
import os from 'os';
import { execFile } from 'child_process';
import util from 'util';

const execFileAsync = util.promisify(execFile);
const VOICE_MEMOS_BUNDLE_ID = 'com.apple.VoiceMemos';
const SYSTEM_EVENTS_PATH = '/System/Library/CoreServices/System Events.app';
const NATIVE_RECORDINGS_DIR = path.join(os.homedir(), 'Library/Group Containers/group.com.apple.VoiceMemos.shared/Recordings');

// 涵盖所有 macOS 系统的语音备忘录原生存储目录
const CANDIDATE_DIRS = [
  NATIVE_RECORDINGS_DIR,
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
    await execFileAsync('open', ['-b', VOICE_MEMOS_BUNDLE_ID]);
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
    await execFileAsync('open', [targetDir]);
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

  const normalizedNativeDir = `${path.resolve(NATIVE_RECORDINGS_DIR)}${path.sep}`;
  if (!path.resolve(memo.path).startsWith(normalizedNativeDir)) {
    throw new Error('只有“语音备忘录”原生目录中的录音可以读取系统听写文本');
  }

  const nativeMemos = getVoiceMemosList().filter((item) => path.resolve(item.path).startsWith(normalizedNativeDir));
  const targetPosition = nativeMemos.findIndex((item) => path.resolve(item.path) === path.resolve(memo.path)) + 1;
  if (targetPosition < 1) {
    throw new Error('无法确定该录音在“语音备忘录”中的位置');
  }

  const script = `
on run argv
  set targetPosition to (item 1 of argv) as integer
  delay 1
  tell application "${SYSTEM_EVENTS_PATH}"
    if UI elements enabled is false then error "反馈助手没有辅助功能权限" number -25211
    set voiceMemosProcess to first application process whose bundle identifier is "${VOICE_MEMOS_BUNDLE_ID}"
    tell voiceMemosProcess
      set frontmost to true

      -- 清除可能遗留的搜索条件，让录音列表恢复为按时间倒序排列。
      keystroke "f" using {command down}
      delay 0.3
      keystroke "a" using {command down}
      key code 51
      key code 53
      delay 0.3

      -- 文件名通常是时间戳，界面标题却可能是地点，不能再按标题搜索。
      set recordingsList to missing value
      set windowElements to entire contents of window 1
      repeat with currentElement in windowElements
        try
          set elementIdentifier to value of attribute "AXIdentifier" of currentElement as text
          if elementIdentifier is "RecordingsList" then
            set recordingsList to currentElement
            exit repeat
          end if
        end try
      end repeat

      if recordingsList is missing value then error "未找到录音列表"
      set visibleRecordings to every button of recordingsList
      if (count of visibleRecordings) is 0 then error "录音列表为空"
      click item 1 of visibleRecordings
      delay 0.2
      key code 126 using {command down}
      delay 0.3
      repeat (targetPosition - 1) times
        key code 125
        delay 0.02
      end repeat
      delay 0.8

      -- 若听写已经显示，直接读取；否则通过稳定的控件标识打开听写。
      set transcriptText to ""
      set windowElements to entire contents of window 1
      repeat with currentElement in windowElements
        try
          set elementDescription to description of currentElement as text
          if elementDescription is "时间长度" or elementDescription is "Duration" then
            set candidateText to value of currentElement as text
            if (length of candidateText) > 20 then
              set transcriptText to candidateText
              exit repeat
            end if
          end if
        end try
      end repeat

      if transcriptText is "" then
        set transcriptButton to missing value
        repeat with currentElement in windowElements
          try
            set elementIdentifier to value of attribute "AXIdentifier" of currentElement as text
            if elementIdentifier is "PlaybackView/TranscriptionButton" then
              set transcriptButton to currentElement
              exit repeat
            end if
          end try
        end repeat
        if transcriptButton is missing value then error "未找到“听写文本”控件。请确认该录音支持系统听写。"
        click transcriptButton
        delay 1

        set windowElements to entire contents of window 1
        repeat with currentElement in windowElements
          try
            set elementDescription to description of currentElement as text
            if elementDescription is "时间长度" or elementDescription is "Duration" then
              set candidateText to value of currentElement as text
              if (length of candidateText) > 20 then
                set transcriptText to candidateText
                exit repeat
              end if
            end if
          end try
        end repeat
      end if

      if transcriptText is "" then error "该录音尚未生成可读取的听写文本"
      return transcriptText
    end tell
  end tell
end run`;

  try {
    await execFileAsync('open', ['-b', VOICE_MEMOS_BUNDLE_ID]);
    const { stdout } = await execFileAsync('osascript', ['-e', script, String(targetPosition)], {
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
    if (/(-25211|没有辅助功能权限|not allowed assistive access)/i.test(message)) {
      throw new Error('反馈助手没有“辅助功能”权限。请前往“系统设置 → 隐私与安全性 → 辅助功能”，开启“反馈助手.app”，然后完全退出并重新启动反馈助手。');
    }
    if (/(-1743|Not authorized to send Apple events|不允许发送 Apple 事件)/i.test(message)) {
      throw new Error('反馈助手没有“自动化”权限。请前往“系统设置 → 隐私与安全性 → 自动化”，允许反馈助手控制“系统事件”和“语音备忘录”，然后重试。');
    }
    if (/(-1728|不能获得.*application|can.?t get application)/i.test(message)) {
      throw new Error('无法通过系统 Bundle ID 定位“语音备忘录”。请确认系统应用仍位于 /System/Applications/VoiceMemos.app，并重新启动反馈助手。');
    }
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
