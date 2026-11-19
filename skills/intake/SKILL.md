---
name: mathlab-intake
description: 开工前需求确认（第 0 步）—— 在写任何分析/代码/论文之前，用 ask_user_question 一次性问清影响交付的选择：竞赛模板、论文语言、流程图引擎、页数上限、是否有已有产物、是否要模拟审稿。不做这一步就开工，等于替用户做了一堆他没同意过的决定。
---

# 开工前需求确认（第 0 步）

> ⛔ **这一步不是可选的。** 在产出 `PROBLEM_ANALYSIS.md`、`code/`、`paper/` 之前必须先跑。
> 目的不是"礼貌地问一下"，而是**把会改变交付物的决定权交还用户**。
> 跳过它的后果有先例：用户用本预设跑完整套 MathorCup，论文写成 Word、流程图引擎是猜的、
> 页数上限是猜的——全部返工。

## 必须产出

| 路径 | 内容 | 机器判定标准 |
|---|---|---|
| `<workspace>/.mathlab/BRIEF.json` | 本次任务的选择记录（见下 schema） | 文件存在、JSON 合法、`decidedBy` 非空 |
| `<workspace>/.mathlab/state.json` 的 `intake` 段 | 与 BRIEF 同源的 intake 状态 | `steps.intake.status === 'passed'` |
| 对话里的一条确认摘要 | 把 6 个选择连同一句"如无异议我就按这个开工" | 用户回话后才进入第 1 步 |

BRIEF.json 最小 schema：

```json
{
  "version": 1,
  "competition": "mathorcup_bigdata",
  "paperLanguage": "zh",
  "flowchartEngine": "drawio",
  "maxPages": 30,
  "existingArtifacts": [],
  "simulatedReview": true,
  "decidedBy": "user",
  "decidedAt": "2026-11-19T12:00:00+08:00",
  "notes": ""
}
```

`decidedBy` 取值：`user`（用户明确答过）/ `inferred`（从题面推断且用户已默认同意）/ `default`（用户说"你定"）。
**任何一项都不能为空**；`inferred` 必须在 `notes` 写清推断依据（题面哪一行/文件名）。

## 执行步骤

### 1. 先自己查，不要问能查到的东西

按这个顺序先做只读侦察（**不要问用户"你的题是哪个竞赛"——文件名里通常写着**）：

```bash
# 0) 环境体检（先跑，缺工具的话后面全是空谈）
python tools/doctor_check.py .
#   缺 xelatex → 别急着问"要不要 LaTeX"，先告诉用户必须装 TeX
#   缺 chrome  → 用户想选 html 流程图时当场指出矛盾

# 题面文件
ls user_data/ 2>/dev/null || ls *.pdf *.docx 2>/dev/null
# 题面正文里找竞赛名与编号
grep -olE 'CUMCM|MathorCup|MCM|ICM|华为杯|统计建模|五一|APMCM' user_data/*.txt 2>/dev/null
# 已有产物（决定能不能跳步）
ls -d paper code figures results MODELING_REPORT.md RESULTS.md 2>/dev/null
# 已有格式设定
cat .mathlab/BRIEF.json 2>/dev/null
```

把能推断的都推断出来，**只把推断不出来的拿去问**。

**环境体检的结果会改变选项标注**（不是改变问题本身）：
- 缺 `xelatex` → 先解决编译器，别问了（没它出不了 PDF）
- 缺 `chrome` → 流程图 HTML 选项标注「（本机未装 Chrome，需先安装）」
- 缺 `drawio` → DrawIO 选项标注「（导出需手动操作）」
- 缺 `pdftoppm` → 说明「视觉检查将不可用」

### 2. 一次性问完（用 `ask_user_question`，不要连问多轮）

⛔ **一次把当前该问的全问完**，不要"问一个问题等回答再问下一个"——那会让用户烦、也会漏。

必问项与推荐值（推荐项放第一位）：

| id | 问句 | 选项（推荐在前） | 为什么必须问 |
|---|---|---|---|
| `competition` | 这次按哪个竞赛的格式要求写？ | 从侦察结果推断的那个（推荐）/ 其余常用 / 其他（自填） | 决定章节骨架、字体字号、是否匿名、参考文献格式 |
| `paperLanguage` | 论文正文用中文还是英文？ | 跟竞赛默认（推荐）/ 中文 / 英文 | 影响章节名、术语、摘要规范 |
| `flowchartEngine` | 流程图/技术路线图用哪个引擎画？ | DrawIO（推荐，手改方便）/ TikZ（与公式统一）/ HTML+CSS（排版最自由） | 三条路线产物形态完全不同：DrawIO 可手改、TikZ 与公式一致、HTML 排版自由但字体可能是 Type3 |
| `maxPages` | 论文页数上限？ | 竞赛默认（推荐，写明数值）/ 30 页 / 40 页 / 不限 | 影响内容密度、图数与是否压缩推导 |
| `existingArtifacts` | 工作区里已有可复用的产物吗？ | 无（推荐：从第 1 步开始）/ 有代码 / 有结果 / 有初稿 | 决定哪几步可以跳过、跳过前要验什么 |
| `simulatedReview` | 交稿前要不要跑一次模拟审稿？ | 要（推荐，交稿前一次）/ 不要 / 你自己决定 | 多一轮真实成本（读稿 + 出报告），用户有权选择不做 |

**追问规则**：只有用户回答引出**新的分叉**时才开第二轮（例如选了 HTML → 追问"是否需要黑白线稿风格"）。
否则一轮问完就开工。

### 3. 落盘 BRIEF.json

```bash
mkdir -p .mathlab
# 用 write 工具写 .mathlab/BRIEF.json，字段见上 schema
```

同时更新 `.mathlab/state.json`（若不存在先建）：

```json
{
  "version": 1,
  "steps": {
    "intake": { "status": "passed", "checkedAt": "<ISO8601>", "decidedBy": "user" }
  }
}
```

⛔ **不要手写 `"status":"passed"` 来假装跑过**——`passed` 的前提是 BRIEF.json 真的存在且字段齐全。

### 3.5 让工作台 tab 出现（写 `.mathlab/PLUGIN.json`）

工作台的会话内 tab **只在数学建模预设下显示**，判定依据是 `.mathlab/PLUGIN.json` 是否存在
（浏览器半读不到"当前是哪个预设"，这个文件只由本插件写，其他预设的工作区永远没有它）。

intake 一做完就该让 tab 出现，不必等第一次跑闸：

```bash
# 二选一：
#  a) 跑 intake 步的闸（它会顺带写标记）
#     node -e "import('./lib/gates.js').then(g=>g.runGate('intake', '.', {writeState:true}))"
#  b) 直接写标记（等价，更轻）
node -e "import('./lib/gates.js').then(g=>console.log(g.writePluginMarker('.')))"
```

写完后 `.mathlab/` 下应有 `BRIEF.json` + `PLUGIN.json` 两个文件。
没有 `PLUGIN.json` 时工作台 tab 内容为空（这是刻意保守：宁可不显示，也不要在别的预设里冒出来）。

### 4. 复述并确认，然后才进第 1 步

在对话里回一段**可核对**的摘要（不是"好的我明白了"）：

```
按以下设定开工，如无异议我就从第 1 步（赛题分析）开始：
- 竞赛：MathorCup 大数据（赛道 B）
- 语言：中文
- 流程图引擎：DrawIO（导出 PDF 进论文）
- 页数上限：30
- 已有产物：无，从零开始
- 模拟审稿：交稿前跑一次
```

用户回话后才进入 `skills/prob-analysis/SKILL.md`。

## 质检闸

本步没有独立脚本（它是人与模型的协商，不是机器判据），但**下一道闸会验它**：

- `lib/gates.js` 的 `runGate('prob-analysis')` 会检查 `.mathlab/BRIEF.json` 是否存在且字段齐全；
  缺失 → `needs-input` 型 skip（**阻断**），不会让流水线带着"没确认过需求"继续。

自检（工作区根）：

```bash
python -c "import json,sys; d=json.load(open('.mathlab/BRIEF.json')); \
missing=[k for k in ['competition','paperLanguage','flowchartEngine','maxPages','decidedBy'] if not d.get(k)]; \
print('BRIEF 完整' if not missing else 'BRIEF 缺字段: '+','.join(missing))"
```

## 失败处理

| 情况 | 处置 |
|---|---|
| 用户说"你随便定" / "你看着办" | 用推荐值，`decidedBy: "default"`，并在摘要里**明确列出你替他定了什么**，让他有机会反悔 |
| 用户没回答就贴了题面 | 先按题面推断（`decidedBy: "inferred"`），把推断结果列出来请他确认；**不要不吭声就按推断开工** |
| 题面是图片/扫描件，读不出竞赛名 | 直接问，别猜 |
| 用户中途改主意（例如换成 TikZ） | 更新 BRIEF.json，把受影响的步（diagram 及其之后）标 `stale`，从该步重跑；不要只改 BRIEF 不重跑 |
| 工作区已有 BRIEF.json | 先读它，把当前值与用户新要求对比；**有冲突时以用户本次回答为准**并记录改动 |

## 禁止

- **禁止不问就开工。** 尤其流程图引擎、竞赛模板、页数上限这三项，猜错的返工成本最高。
- **禁止连问多轮。** 一轮问完所有当前能问的；只有新分叉才追问。
- **禁止替用户拍板。** 只有用户明确说"你定"时才可以给默认值，且必须复述出来。
- **禁止把 `decidedBy` 填成 `user` 而实际没问。** 那是伪造决策记录。
- **禁止只问不落盘。** 问完不写 BRIEF.json，下一个会话又得重问一遍。
- **禁止问了却不遵守。** BRIEF 里写 DrawIO，第 5 步却输出 TikZ —— 那是比不问更坏。
