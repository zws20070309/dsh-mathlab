# e2e 反例夹具：paper-untraceable

**这条夹具期望 `rc=2`（只有 ⚠ 警告，不是 ⛔ 拒绝）**，检的是「正文里的数值在权威结果 JSON /
事实表里找不到出处」，也就是无法溯源的数字。

## 怎么跑（一条命令；先复制到临时目录，别原地跑）

```powershell
$ws = "$env:TEMP\fx-paper-untraceable"; Remove-Item $ws -Recurse -Force -ErrorAction SilentlyContinue
Copy-Item <repo>\test\fixtures\e2e\paper-untraceable $ws -Recurse
cd $ws; python <repo>\tools\facts_audit.py --stage paper
```

⛔ **必须在副本里跑**：`facts_audit.py` 会把报告写到 cwd 的 `AUDIT_REPORT.md`
（`tools/facts_audit.py:1819`），原地跑会污染只读夹具。

**期望**：`rc=2`，stdout 含

```
[15] 正文数字溯源（两位以上小数的数，按显示精度在 results / facts 里找）
  ⚠ 正文含 1 个数值需核对推导、单位或来源；未逐字匹配不等于虚构：[87.31]
汇总: 0 项 ⛔ 拒绝 + 1 项 ⚠ 警告  (n_suspicious_numbers=1)
⚠ 仅警告项，可继续但建议复查
```

**实际**（2026-11-19 实测）：`rc=2`，输出与上面逐字一致。

## 为什么是 rc=2 而不是 rc=1

`tools/facts_audit.py:1304-1308` 把"未逐字匹配"记成 `⚠`（警告）而不是 `⛔`（拒绝）——
这是刻意保守：正文四舍五入值不该被误判成编造。所以这一项只在 `run_audit` 汇总时
（`:1825-1827`）以 `rc=2` 表达，**不会阻断**。想让它硬阻断要先解决误报率，不是改夹具。

## 文件构成

| 文件 | 作用 |
|---|---|
| `paper/main.tex` | 正文写「风险估计值为 87.31」 |
| `figures/problem_1_results.json` | 权威值只有 `12.5`，没有 87.31 |

判据出处：`tools/facts_audit.py:1216-1309`（`audit_paper_numbers_traceability`）。

⛔ 这份夹具是**只读**的回归资产：不要修改它以迁就实现。
