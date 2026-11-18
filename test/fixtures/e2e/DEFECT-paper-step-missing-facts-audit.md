# 第二条 paper 反例：闸口径下的假通过（实测复现）

**这条目录不是夹具，是一条缺陷（P1）的可复现实验记录。** 它锁住的是
「同一份"编造数字"稿件，直跑 `--stage paper` 是 `rc=1`，但闸（`runChecker`/`runGate` 口径）
报 `rc=0 status=pass`」。

## 复现命令（一条，直接可跑）

```powershell
cd <repo>
node --test test/e2e.test.mjs
# 只看这一条：
node --test --test-name-pattern="paper 反例 C" test/e2e.test.mjs
```

**期望（缺陷修复后）**：闸口径下也应当 `rc=1 / status=fail`。
**实际（2026-11-19）**：闸口径 `rc=0 / status=pass`，同一份夹具直跑 `--stage paper` 是 `rc=1`。

## 根因（两处，缺一不可）

1. `lib/gates.js:123-127` 给 `facts_audit.py` 注册的是
   `steps: ['modeling']` + `args: () => ['--stage', 'full']`
   —— **paper 步的 12 条检查器里根本没有 `facts_audit.py`**，正文审计从未在 paper 步跑过。
2. `tools/facts_audit.py:1633-1641`：`PROBLEM_FACTS.json` 不存在且 stage 不属于
   `paper/figure` 时直接 `return 0`。`--stage full` 正好落在这个早退分支上。

两处叠加 ⇒ 正文编造数字/事件流不符在任何 gate 下都不会变红。

## 证据（实测输出）

闸口径（`runChecker('facts_audit.py', <夹具副本>)`）：

```
code=0 status=pass
⚠ PROBLEM_FACTS.json 不存在，跳过参数保真度审计
```

同一份夹具直跑 `--stage paper`：

```
rc=1
⛔ 正文陈述 "拦截…45" 与事件流不符：verb_to_sources 映射 ('radar',) 的实际事件数 = 2
```

夹具本体见 `../paper-fabricated/`（只读）。

⛔ 归属是 **`lib/gates.js` 写域**（Lead 已派给 builder-gates）。测试侧只在
`test/e2e.test.mjs` 的「paper 反例 C」里锁住当前行为，不在这里改实现。
