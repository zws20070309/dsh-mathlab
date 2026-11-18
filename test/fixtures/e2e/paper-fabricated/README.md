# e2e 反例夹具：paper-fabricated

**这条夹具期望 `rc=1`（HARD FAIL）**，检的是「正文里的数字和权威结果 JSON 的事件流对不上」，
也就是写稿步骤凭变量名脑补/编造数字。

## 怎么跑（一条命令；先复制到临时目录，别原地跑）

```powershell
$ws = "$env:TEMP\fx-paper-fabricated"; Remove-Item $ws -Recurse -Force -ErrorAction SilentlyContinue
Copy-Item <repo>\test\fixtures\e2e\paper-fabricated $ws -Recurse
cd $ws; python <repo>\tools\facts_audit.py --stage paper
```

⛔ **必须在副本里跑**：`facts_audit.py` 会把报告写到 cwd 的 `AUDIT_REPORT.md`
（`tools/facts_audit.py:1819`），原地跑会污染只读夹具。

**期望**：`rc=1`，stdout 含

```
[14] 事件源归属（防写稿脑补：正文陈述 ↔ events ↔ verb_to_sources）
  ⛔ 正文陈述 "拦截…45" 与事件流不符：verb_to_sources 映射 ('radar',) 的实际事件数 = 2
汇总: 1 项 ⛔ 拒绝 + 1 项 ⚠ 警告
⛔ 存在 fatal 项，不允许进入下一步
```

**实际**（2026-11-19 实测）：`rc=1`，输出与上面逐字一致。

## 为什么必须用 `--stage paper`

`--stage full`（或 modeling/code/prob）在缺 `PROBLEM_FACTS.json` 时会走
`tools/facts_audit.py:1638-1641` 的早退分支，直接 `return 0`：

```
⚠ PROBLEM_FACTS.json 不存在，跳过参数保真度审计
```

即 **同一份"编造数字"夹具在 `--stage full` 下 rc=0（假通过）**。
`lib/gates.js:123-127` 目前给 `facts_audit.py` 注册的正是 `['--stage','full']` 且只挂 modeling 步，
所以这条缺陷在闸口径下是绿的。测试 `test/e2e.test.mjs` 的「paper 反例 C」把这两面都锁住了。

## 文件构成

| 文件 | 作用 |
|---|---|
| `paper/main.tex` | 正文写「共拦截 45 次」 |
| `results.json` | `events` 里只有 2 条 `source=radar`；`verb_to_sources = {"拦截": ["radar"]}` |

判据出处：`tools/facts_audit.py:1312-1382`（`audit_event_source_attribution`）。

⛔ 这份夹具是**只读**的回归资产：不要修改它以迁就实现。
