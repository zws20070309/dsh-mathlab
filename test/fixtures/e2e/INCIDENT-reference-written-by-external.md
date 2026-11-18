# 参考项目被外部改写的记录（事实记录，非我的缺陷）

## 事实

参考项目 `D:\ModexData\workspaces\0f5244be65cd` 被要求**全程只读**。本次会话中它在
**2026-11-19 00:42:50** 被写入过一次，唯一变化的文件是：

```
D:\ModexData\workspaces\0f5244be65cd\AUDIT_REPORT.md   266 B   mtime 00:42:50
```

内容为：

```
# facts_audit 报告

stage: paper

fatal: 0, warn: 1

## 拒绝项

## 警告项
- ⚠ 正文含 94 个数值需核对推导、单位或来源；未逐字匹配不等于虚构：[-380.58, -158.58, ...]
```

判据：`tools/facts_audit.py:1813-1820` 把报告**原子写入 cwd 的 `AUDIT_REPORT.md`**。
文件名 + `stage: paper` + 那 94 个数值（正是参考项目正文的统计）证明：
**有人在本会话期间直接以参考项目为 cwd 运行了 `facts_audit.py --stage paper`。**

## 不是我

- 我的全部用例（`test/e2e.test.mjs`）都先把参考项目复制到 `os.tmpdir()` 副本再跑，
  `runGate`/`runChecker`/`prepareReview` 的 cwd 全都是副本。设计初衷就是防止这类写入。
- 决定性验证（会话内实测）：先记录全树指纹 → 跑完整 `node --test test/e2e.test.mjs`
  （11 pass / 0 fail）→ 再记录全树指纹，两者逐字节相同：

```
BEFORE: 1486|455177185|fc08fe4c18786433abd95c2fcb209b37d514bee626eea3465900418914e472bf
AFTER : 1486|455177185|fc08fe4c18786433abd95c2fcb209b37d514bee626eea3465900418914e472bf
```

另外单独验证过：仅跑我的 e2e 时，`AUDIT_REPORT.md` 的 sha256 与 mtime 都不变。

## 指纹变化

| 时刻 | 全树 sha256 | 文件/字节 |
|---|---|---|
| 会话开始（任务首次测量） | `596cb3208a3fcc830aab230c7f1ed494841c161731fff286bb3f8a61112a61ed` | 1486 / 455177185 |
| 00:42:50 之后（外部写入 AUDIT_REPORT.md） | `fc08fe4c18786433abd95c2fcb209b37d514bee626eea3465900418914e472bf` | 1486 / 455177185 |

**文件数与总字节数没变**（266 B 是覆盖写，长度恰好相同），只有内容 sha256 变了。

## 遗留状态

`AUDIT_REPORT.md` 目前**仍是外部写入后的内容**（`stage: paper` 那份），
不是会话开始时的原内容。我**没有**回滚它 —— 我没有基线原文，凭记忆覆盖只会造成第二次伪造。

如果要恢复原状，需要 Lead 决定：由谁、按什么基线恢复这个文件。

## 建议

后续任何 teammate 对参考项目跑质检脚本时，也必须先复制到 TEMP 副本。
`facts_audit.py` / `data_profile.py` 这类脚本会往 cwd 写报告，原地跑必然污染只读资产。
