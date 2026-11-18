# 设计文档

## 1. 为什么做这个插件

数学建模竞赛的产出质量，八成取决于**约束**而不是**灵感**：

- 图丑 → 因为没人拦着用 `plt.title` 和默认蓝
- 论文像实验日志 → 因为没有"先写数学骨架再嵌图"的硬规则
- 结果对不上 → 因为正文数字没人跟结果 JSON 交叉核
- 被取消资格 → 因为格式违规没人查

这些都能用脚本判定。**能用脚本判的，就不要用 prompt 劝。**

## 2. 架构

```
┌─────────────────────────────────────────┐
│  浏览器半（lib/client.js）               │
│  工作台：七步进度 / 质检红绿灯 / 图表预览 │
└────────────────┬────────────────────────┘
                 │
┌────────────────▼────────────────────────┐
│  宿主半（lib/index.js）                  │
│  · 七步流水线状态机                       │
│  · 27 个质检器调度                        │
│  · 判据文档按步注入 system prompt         │
│  · 模拟评审（10 张表）                    │
└────────────────┬────────────────────────┘
                 │
┌────────────────▼────────────────────────┐
│  tools/  27 个质检器（Python / Shell）    │
│  assets/scripts/  执行器                  │
│  assets/rules/    判据文档                │
│  assets/recipes/  图表配方                │
│  assets/templates/ LaTeX 模板             │
└─────────────────────────────────────────┘
```

## 3. 七步流水线

| # | 步骤 | skill | 主要产出 | 质检器数 |
|---|---|---|---:|
| ① | 赛题分析 | comp-prob-analysis | PROBLEM_ANALYSIS.md | 4 |
| ② | 建模求解 | comp-modeling | MODELING_REPORT.md | 6 |
| ③ | 编程实现 | comp-code | code/ + RESULTS.md | 8 |
| ④ | 数据图 | paper-figure | figures/ | 8 |
| ⑤ | 流程架构图 | paper-figure-html | figures/*.pdf | 6 |
| ⑥ | 竞赛论文 | comp-paper-zh / -en | paper/main.tex | 12 |
| ⑦ | 编译合规 | comp-compile-zh / -en | paper/main.pdf | 5 |

## 4. 质检闸设计

每个质检器遵循同一契约：

```bash
python tools/<checker>.py <workspace> [args]
# 退出码 0 = 通过
# 退出码 1 = 有 CRITICAL（阻断）
# 退出码 2 = 软跳过（如跨问检查在建模阶段不适用）
```

**硬规则进退出码，建议项只打印。** 这是从 Modex 的 `figure_check.sh` 学来的：

> 闸的准确性是"闸能起作用"的前提，不是锦上添花。
> 36 个假 CRITICAL 是【改不掉】的，AI 只有两条路 —— ① 破坏好实践去迎合
> ② 认定闸在喊狼来了，连真违规一起无视。

## 5. 模拟评审

10 张评审表，每张是 `(id, title, label, reviewer, criteria, decisions, positive, defense)`。

**只读**：只出报告（`SIMULATED_REVIEW.md`），不改稿。

**指纹去重**：`fingerprint(form, target, focus, ms)` 不变就返回 `unchanged`，不重复花钱。

**降档规则**：有定位得到的 major 却给了最高档结论 → 降一档并注明。

**防编造引文**：每条 `quote` 都回到原稿里 `locate()`，找不到就标"这句原文在稿件里没找到"。

## 6. 与 Modex 的关系

本插件的判据、质检器、配方、模板来自对 Modex-MH-Agent 的逆向分析，
所有文件均通过 SHA256 与密文索引逐字节核对。

详见 `docs/reverse-notes.md`。
