---
name: mathlab-review
description: 模拟评审（第八步）—— 选一张评审表、生成评审任务包、由 Agent 真实阅读稿件后给出结构化意见，再回查引文并渲染只读报告。产出 SIMULATED_REVIEW.md（不改稿）。
---

# 模拟评审

**脚本不产出审稿意见。** `tools/simulated_review.py` 只做六件事：选表、构造评审任务包、算稿件指纹、
校验结构化 JSON、把每条引文逐字回查原稿、按规则降档并渲染报告。**评审内容由 Agent 阅读稿件后给出**，
不许由脚本拼凑、也不许 Agent 不看稿就填。

**只读**：全程不改稿件一个字节。报告写在 `<workspace>/.mathlab/review/`。

命令在工作区根目录执行；Windows 的 bash 用 `C:\Program Files\Git\bin\bash.exe`（本步只用 Python，不依赖 bash）。

## 必须产出

| 路径 | 内容 | 机器判定标准 |
|---|---|---|
| `.mathlab/review/<form>.task.md` | 评审任务包（评审表 + 规则 + 已知事实 + 稿件正文） | prepare 成功生成，内含评审表 id 与稿件 |
| `.mathlab/review/<form>.state.json` | 稿件指纹与 prepare 记录 | 指纹 = `sha256:` 开头 64 位十六进制；稿件未变时后续 prepare 返回 `unchanged` |
| `.mathlab/review/<form>.result.json` | **Agent 阅读稿件后写的结构化结果** | finalize 的 schema 校验通过（`decision` 在表内、`scores` 六个评价项齐全且为 1–5 整数、`issues` 字段完整） |
| `.mathlab/review/SIMULATED_REVIEW.md` | 只读评审报告 | finalize 写出；含结论、评分表、问题清单（带引文定位状态）、优缺点、校验小节 |

跳步条件：稿件指纹未变时 prepare 直接返回 `unchanged` 并复用任务包 —— 这是**允许的跳步**（不重复跑），
但已存在的报告不会自动更新；稿件改了就必须重新 prepare 并重走 Agent 阅读。

## 执行步骤

1. **选表**：`python tools/simulated_review.py --list-forms` 列出 10 张表（`cn_thesis` / `cn_journal` /
   `cn_journal_hum` / `en_journal` / `ml_conf` / `en_conf` / `nature` / `cn_course` / `cn_proposal` /
   `cn_review`）。数学建模竞赛论文走 **`cn_course`（任课老师评分）或 `cn_review`（领域评阅）**；
   学术论文的正式同行评审走 DSH 已装的 `nature-reviewer`，不要用本表冒充；防御性写作治理走
   `anti-defensive-writing`；回复审稿意见走 `nature-response`。表单定义在 `assets/review-forms/forms.json`。
2. **prepare**：`python tools/simulated_review.py --form cn_course --target .`（`--target` 可以是工作区目录，
   也可以是稿件路径如 `paper/main.tex`；`--focus "重点看灵敏度分析"` 会把关注点写进任务包并参与指纹）。
   看输出确认：稿件路径、指纹、任务包路径、已知事实（节数/参考文献/字数/图表数）。
   再次运行同一命令 → 应输出 `unchanged：稿件指纹未变`，不重写任务包。
3. **真实阅读稿件**：读 `.mathlab/review/<form>.task.md`（它已内含稿件正文、评审表评价项、规则、已知事实），
   并**打开原稿**核对上下文（任务包里的正文可能因长度被截断，会明确标注）。
   逐条按评价项给 1–5 分，找出具体问题，每条问题都要**摘一段逐字连续原文**作引文。
4. **写结果 JSON** 到 `.mathlab/review/<form>.result.json`，字段严格照任务包"输出要求"：
   `summary` / `decision`（必须是该表结论选项之一）/ `defense`（仅 `cn_thesis` 评答辩，其余留空串）/
   `scores`（**该表全部评价项 key，1–5 整数**）/ `strengths` / `issues[]`（`severity` ∈ major/minor/nit、
   `aspect` 必须是该表评价项 key、`quote` 逐字 ≤60 字、`location`、`problem`、`suggestion`、`needs_new_data`）/
   `questions` / `integrity[]` / `confidence`。**只写一个 JSON 对象**，不要代码块标记。
5. **finalize**：`python tools/simulated_review.py --form cn_course --target . --result .mathlab/review/cn_course.result.json`
   —— 校验 schema、逐字回查每条引文、按规则降档、渲染报告。按输出核对三件事：
   结论是否被降档、引文定位数（定位 / 空白差异 / **未定位**）、报告路径。
6. **处理未定位引文**：报告里标"**未定位**"的条目意味着稿件里找不到那段逐字原文 —— 唯一的正解是
   **回稿件重抄那段原文**（打开原稿，复制粘贴，不要手打）。`quote` 是必填且不能为空（校验器 `_is_str`
   要求非空），所以"删掉引文"过不了校验；确实无法逐字引用时，改成引一段**你真的能逐字抄到**的原文，
   或把该条降级为 `nit` 并附真实句子。不要靠改报告、删条目或调 `decision` 绕过。
7. **同一稿同一表只评一次**：指纹不变就复用，不要为"再看看"重复 prepare（`--force` 只在稿件确实
   重写后仍要重跑时用）。稿件改动后指纹变，prepare 会自动重建任务包。
8. **把结论交给第 9 步 verify**：报告路径 + 结论 + 未定位条数 + 是否有学术诚信疑点。

## 质检闸

本步只有 1 个脚本（它同时是流程入口与校验器）：

| 脚本 | 真实调用 | 退出码要点 |
|---|---|---|
| `simulated_review.py` | prepare：`python tools/simulated_review.py --form <id> --target <workspace\|稿件>`；finalize：同上加 `--result <json>` | **0** = prepare 成功或 `status=unchanged`，或 finalize 成功且引文全部定位（含仅空白差异）；**1** = 输入错误（找不到稿件、未知评审表、`--result` 文件不存在或不是合法 JSON、缺 `--form`/`--target`）；**2** = 结构化结果校验失败（缺字段、`decision` 不在表内、`scores` 键或取值非法、`issues` 超上限），**不写报告**；**3** = finalize 已完成但存在未定位引文（报告已写出并在该条标注「未定位」，不丢弃） |

`--json` 输出机器可读结构；`--out` 改报告路径；`--fingerprint` 只打印指纹。

判定口径：
- 退 0 **不等于意见质量好** —— 它只说明 "JSON 合法 + 引文都对得上"。意见是否有用由人/`verify` 判断。
- 退 2 是**稿件无关**的问题：结果 JSON 不合规。照报错补字段/改 key，不要改稿。
- 退 3 **不是失败也不是通过**：报告已生成，但有引文未定位，必须回去补抄原文或改写该条。
- 有 major 却给了最高档 → 脚本自动降一档并在报告注明；不要试图绕过（改 `decision` 只会得到降档记录）。

不可用怎么办（**不可用 ≠ 通过**）：`forms.json` 缺失、Python 崩溃、权限错误 → 报 1/异常，保留原文，
修环境后重跑；**不得**手写任务包或手写 `SIMULATED_REVIEW.md` 冒充脚本产出。退出码语义**以该脚本
自身 `--help`/docstring 为准，不套统一 0/1/2/3**（它的 3 表示"报告已写出但有未定位引文"，与
`docs/checker-contract.md` 里的通用说法不同），由 `lib/gates.js` 解释。

## 失败处理

| 分类 | 表现 | 处置 |
|---|---|---|
| 真缺陷（稿件侧） | 报告指出章节缺失、数字与结果冲突、占位符残留 | 转交第 6/9 步修稿；本步不改稿 |
| 需补证据 | 引文未定位、诚信疑点无引文、`integrity` 条目缺定位 | 回稿件重抄该段逐字原文（`quote` 不能为空）；找不到就把该条换成能逐字抄到的真句子 |
| 检查不可用 | 缺 `forms.json`、Python 崩溃、退 1 的输入错误 | 修环境/改对参数后重跑；不得手写报告 |

- 结果 JSON 校验失败（退 2）：按报错补 `scores` 缺项、把 `aspect` 改成该表评价项 key、把分数改成 1–5 整数。
- 选错表：换 `--form` 重新 prepare；不同表的指纹互相独立，不会污染。
- 稿件过长被截断：任务包里会标注"已截断"，必须打开原稿读完整版再下结论，不要只凭截断部分评。

## 禁止

- 禁止由脚本/模板生成审稿意见，或在没读稿件的情况下填写 `summary`/`scores`/`issues`。
- 禁止修改稿件（本步只读）；禁止把诊断报告名、检查项编号、"已通过"状态写进论文正文。
- 禁止编造引文：`quote` 必须是稿件里**逐字连续**的原文，且不能为空（校验器会拦）；抄不到就换一句真能
  逐字抄的原文，不许凑一句"像"的。
- 禁止把"未定位引文"改报告绕过（报告是产物，不是可编辑的结论）。
- 禁止给有 major 问题的稿子最高档结论（脚本会降档，且记录在案）。
- 禁止用本表冒充学术论文的正式同行评审（那是 `nature-reviewer` 的职责范围）。
- 禁止把退出码 0 当作"论文质量已通过"，也禁止把退 3 当通过。
- 禁止在稿件未变时反复 prepare 刷额度（用 `--force` 要有理由）。
