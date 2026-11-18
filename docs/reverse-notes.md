# 逆向记录

本插件的判据与工具来自对 `Modex-MH-Agent` 的分析。所有文件均经 SHA256 校验。

## 来源

| 类别 | 数量 | 体积 | 校验 |
|---|---:|---:|---|
| 质检器 + 判据（`_utils`） | 96 | 3.46 MB | 80 个 SHA256 逐字节一致 |
| LaTeX 模板 | 73 | 151.9 MB | — |
| 明文工具集 | 60 | 1.74 MB | — |
| 密文 capsule | 579 | 1036.9 MB | 6 个 catalog Ed25519 验签通过 |

## v3 容器格式

```
offset 0    : b"MODEXSK3\x00"          9 B
offset 9    : u32 BE header_len         4 B
offset 13   : header JSON（明文）
offset 13+n : nonce                    12 B
            : ciphertext        plaintext_size B
last        : GCM tag                  16 B

算法：AES-256-GCM
AAD ：header 原始 JSON 字节
```

header 字段：

```json
{"content_version","edition","format":3,"key_id","key_version":2,
 "plaintext_sha256","plaintext_size","rel","skill_id"}
```

## DEK 不可本地获得

- `encrypt_skills_dir` 同一 master_key 连跑两次，`dek_hex` 完全不同 → DEK 每包随机
- 全盘 52,023 文件扫 `dek_hex` → 0 处有效命中
- `key_id` 6 个 release 全部 1:1，无跨技能复用
- DEK 由服务端 `content/challenge` 用 ECDH+HKDF 包成 envelope 下发

## 已获取路径

通过让 Modex 跑真实工作流，在 `_utils/` 物化窗口期（每步 3～20 分钟）从磁盘直接复制。
`_utils` 在步骤结束后由 `workspace_cleanup` 清除，所以必须实时监控。

## 未获取

| 项 | 体积 | 原因 |
|---|---:|---|
| 7 个 SKILL.md 正文 | 714 KB | 只作为 prompt 注入，不落盘 |
| `academic_writing_en.md` 等 4 个 | 107 KB | 只在美赛 `comp-paper-en` 整步运行时物化 |
| 21 个 `survey_*.py` | ~700 KB | 市调项目专用 |
| 11 个 `humanities-*.md` | ~150 KB | 人文社科专用 |
