# e2e 反例夹具：review-unlocated

**这条夹具期望 `simulated_review.py finalize` 退出码 `3`**，检的是「审稿意见里的 quote
在稿件中找不到原文」（引文编造 / 记错）。

## 怎么跑（一条命令；先复制到临时目录，别原地跑）

```powershell
$ws = "$env:TEMP\fx-review-unlocated"; Remove-Item $ws -Recurse -Force -ErrorAction SilentlyContinue
Copy-Item <repo>\test\fixtures\e2e\review-unlocated $ws -Recurse
cd $ws
python <repo>\tools\simulated_review.py --form cn_thesis --target paper/main.tex --json
python <repo>\tools\simulated_review.py --form cn_thesis --target paper/main.tex --result result.json --json
```

⛔ **必须在副本里跑**：prepare 会往 `<workspace>/.mathlab/review/` 写任务包与 state
（`tools/simulated_review.py:665-723`），原地跑会污染只读夹具。

**期望**：第 1 条 `rc=0`（prepare），第 2 条 `rc=3`，JSON 里

```
"quotes": { "total": 1, "located": 0, "inexact": 0, "unlocated": 1 }
"status": "finalized"
```

报告 `<target 上层>/.mathlab/review/SIMULATED_REVIEW.md` 里该条被标注：

```
### 1. [重大问题] 结论可靠性 — 引文定位：**未定位**（行号未知）
- ⚠ 引文**未定位**：稿件里找不到这段逐字原文，本条意见的可核查性存疑（保留在清单里，未丢弃）
```

**实际**（2026-11-19 实测）：`rc=3`，`quotes.unlocated=1`，报告已写出且标注一致。

## 文件构成

| 文件 | 作用 |
|---|---|
| `paper/main.tex` | 稿件只有方法段和「风险估计值为 0.42」 |
| `result.json` | `issues[0].quote` = 「实验重复了三十次并给出标准差 0.013，结论稳定。」——稿件里没有 |

判据出处：`tools/simulated_review.py:332-354`（`locate_quote`）、`:823`（`exit_code = 3 if ... unlocated`）。

## 退出码语义备忘

`0` 全部定位 / `1` 输入错误 / `2` 结构化校验失败（不写报告）/ `3` 有未定位引文（报告已写出）。

⛔ 这份夹具是**只读**的回归资产：不要修改它以迁就实现。
