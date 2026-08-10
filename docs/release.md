# 本地测试发布与回滚

本流程只用于当前 Mac 的本地测试。它使用临时签名，不可替代 Developer ID 签名和 Apple 公证。

## 生成与验证

1. 执行 `npm run version:release` 递增补丁版本。
2. 执行 `npm run release:build` 构建、临时签名并校验应用包。
3. 执行 `npm run release:verify` 再次核验签名、主程序哈希与 `.env` 排除状态。

生成的应用位于 `release/mac-arm64/反馈助手.app`。不要向其他用户分发这个临时签名包。

## 安装与回滚

1. 先完全退出“反馈助手”。
2. 执行 `npm run release:install`。
3. 旧应用会先复制到 `~/Library/Application Support/feedback-assistant/release-history/`，再替换“应用程序”中的版本。
4. 执行 `npm run release:backups` 查看可用备份。
5. 执行 `npm run release:rollback -- <备份目录名>` 恢复指定备份。

如果终端没有“应用程序”目录的写入权限，请在 Finder 中手动替换应用；不要删除 `release-history` 中的备份。

## 正式对外发布

完成 Apple Developer Program 注册后，使用 Developer ID Application 证书、Hardened Runtime、时间戳和 `notarytool` 公证 DMG。只有公证通过并装订票据后的安装包才能对外发布。
