import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { fileURLToPath } from 'url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packageJson = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const appName = '反馈助手.app';
const releaseAppPath = path.join(rootDir, 'release', 'mac-arm64', appName);
const installedAppPath = path.join('/Applications', appName);
const historyDir = path.join(os.homedir(), 'Library', 'Application Support', 'feedback-assistant', 'release-history');
const command = process.argv[2] || '';

function run(executable, args, options = {}) {
  execFileSync(executable, args, { cwd: rootDir, stdio: 'inherit', ...options });
}

function ensureDirectory(directoryPath) {
  fs.mkdirSync(directoryPath, { recursive: true });
}

function getAppVersion(appPath) {
  const infoPath = path.join(appPath, 'Contents', 'Info.plist');
  return execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString', infoPath], { encoding: 'utf8' }).trim();
}

function getBinarySha256(appPath) {
  const binaryPath = path.join(appPath, 'Contents', 'MacOS', '反馈助手');
  const content = fs.readFileSync(binaryPath);
  return crypto.createHash('sha256').update(content).digest('hex');
}

function findEnvironmentFiles(directoryPath, matches = []) {
  for (const entry of fs.readdirSync(directoryPath, { withFileTypes: true })) {
    const entryPath = path.join(directoryPath, entry.name);
    if (entry.isDirectory()) {
      findEnvironmentFiles(entryPath, matches);
    } else if (entry.name === '.env' || entry.name.endsWith('.env')) {
      matches.push(entryPath);
    }
  }
  return matches;
}

function verifyReleaseApp(appPath) {
  if (!fs.existsSync(appPath)) {
    throw new Error(`未找到应用包：${appPath}`);
  }

  const environmentFiles = findEnvironmentFiles(appPath);
  if (environmentFiles.length > 0) {
    throw new Error(`应用包包含环境文件：${environmentFiles.join(', ')}`);
  }

  run('codesign', ['--verify', '--deep', '--strict', '--verbose=2', appPath]);
  return {
    version: getAppVersion(appPath),
    binarySha256: getBinarySha256(appPath)
  };
}

function timestamp() {
  return new Date().toISOString().replace(/[-:.TZ]/g, '');
}

function writeManifest(metadata) {
  const manifestPath = path.join(rootDir, 'release', 'manifest.json');
  fs.writeFileSync(manifestPath, `${JSON.stringify(metadata, null, 2)}\n`, 'utf8');
  return manifestPath;
}

function copyApp(sourcePath, destinationPath) {
  fs.rmSync(destinationPath, { recursive: true, force: true });
  run('ditto', [sourcePath, destinationPath]);
}

function build() {
  run('npm', ['run', 'pack']);
  const metadata = verifyReleaseApp(releaseAppPath);
  const manifestPath = writeManifest({
    appName,
    generatedAt: new Date().toISOString(),
    packageVersion: packageJson.version,
    ...metadata,
    signing: 'ad-hoc-local-test-only'
  });
  console.log(`本地测试包已验证：v${metadata.version}`);
  console.log(`清单文件：${manifestPath}`);
}

function verify() {
  const metadata = verifyReleaseApp(releaseAppPath);
  console.log(`验证通过：v${metadata.version}`);
  console.log(`主程序 SHA-256：${metadata.binarySha256}`);
}

function listBackups() {
  if (!fs.existsSync(historyDir)) {
    console.log('暂无本地应用备份。');
    return;
  }

  const backups = fs.readdirSync(historyDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name.endsWith('.app'))
    .map((entry) => entry.name)
    .sort()
    .reverse();

  if (backups.length === 0) {
    console.log('暂无本地应用备份。');
    return;
  }

  for (const backup of backups) {
    console.log(backup);
  }
}

function replaceInstalledApp(sourcePath, backupLabel) {
  const sourceMetadata = verifyReleaseApp(sourcePath);
  ensureDirectory(historyDir);
  const backupPath = path.join(historyDir, `${backupLabel}-v${fs.existsSync(installedAppPath) ? getAppVersion(installedAppPath) : 'none'}.app`);
  const stagingPath = path.join('/Applications', `.${appName}.${crypto.randomUUID()}.staging`);
  const previousPath = path.join('/Applications', `.${appName}.${crypto.randomUUID()}.previous`);

  if (fs.existsSync(installedAppPath)) {
    copyApp(installedAppPath, backupPath);
    verifyReleaseApp(backupPath);
  }

  copyApp(sourcePath, stagingPath);
  verifyReleaseApp(stagingPath);

  try {
    if (fs.existsSync(installedAppPath)) {
      fs.renameSync(installedAppPath, previousPath);
    }
    fs.renameSync(stagingPath, installedAppPath);
    const installedMetadata = verifyReleaseApp(installedAppPath);
    if (installedMetadata.version !== sourceMetadata.version || installedMetadata.binarySha256 !== sourceMetadata.binarySha256) {
      throw new Error('安装后的应用校验结果与发布包不一致');
    }
    fs.rmSync(previousPath, { recursive: true, force: true });
  } catch (error) {
    fs.rmSync(stagingPath, { recursive: true, force: true });
    if (fs.existsSync(previousPath)) {
      fs.rmSync(installedAppPath, { recursive: true, force: true });
      fs.renameSync(previousPath, installedAppPath);
    }
    throw error;
  }

  console.log(`已安装 v${sourceMetadata.version}`);
  console.log(`旧版备份：${fs.existsSync(backupPath) ? backupPath : '无旧版可备份'}`);
}

function install() {
  replaceInstalledApp(releaseAppPath, timestamp());
}

function rollback() {
  const backupName = process.argv[3];
  if (!backupName || backupName !== path.basename(backupName) || !backupName.endsWith('.app')) {
    throw new Error('请提供 release:backups 列出的备份目录名');
  }
  const backupPath = path.join(historyDir, backupName);
  if (!fs.existsSync(backupPath)) {
    throw new Error(`未找到备份：${backupName}`);
  }
  replaceInstalledApp(backupPath, `${timestamp()}-before-rollback`);
}

const commands = { build, verify, install, rollback, backups: listBackups };

if (!commands[command]) {
  console.error('用法：node scripts/release.mjs <build|verify|install|backups|rollback> [backup-name]');
  process.exit(1);
}

try {
  commands[command]();
} catch (error) {
  console.error(`发布流程失败：${error.message}`);
  process.exit(1);
}
