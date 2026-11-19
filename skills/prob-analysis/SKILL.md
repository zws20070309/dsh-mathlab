---
name: mathlab-prob-analysis
description: 赛题分析（第一步）—— 拆题：数清题面明确编号的子问题、把题面数字登记成可审计台账、给数据建档、把交付规格写成机读契约。产出 PROBLEM_ANALYSIS.md / DATA_FACTS.json / DATA_PROFILE.json / SUBMISSION_SPEC.json。
---

# 赛题分析

全链第一个契约环节。这一步产出的四份文件是后面六步的唯一事实源：建模按子问题数铺章、代码按
`PROBLEM_FACTS.json` 取参数、图表按 manifest 数图、论文按 `SUBMISSION_SPEC.json` 交结果文件。
**口径一步错，后面全歪**，所以本步的闸全部是"对账"型，不接受"我觉得是三个问题"。

所有命令都在**工作区根目录**执行，路径为该工作区的相对路径。Windows 上的 bash 一律用
`C:\Program Files\Git\bin\bash.exe`（系统默认 `bash.exe` 是 WSL relay，不能用）。

## 必须产出

| 文件 | 内容 | 机器判定标准 |
|---|---|---|
| `PROBLEM_ANALYSIS.md` | 题面重述、子问题清单、每问要什么/给什么、可用数据源、评分关注点 | 每个子问题必须是**标题行**（`## 问题一` / `### 问题2` / `## Problem 3`），`count_subproblems.sh` 数出的个数 == 题面明确编号的问题个数 |
| `DATA_FACTS.json` | 题面出现过的所有数字：含义、单位、出现位置、原文摘抄 | 每个数字都能在题面 OCR/原文里找到；派生量写明来源公式 |
| `PROBLEM_FACTS.json` | 与 `DATA_FACTS.json` 同内容（见下方说明） | 文件存在且 JSON 可解析 |
| `DATA_PROFILE.json` | 每个数据文件的行数/列名/缺失率/sha256（Excel 逐 sheet） | 由 `data_profile.py` 生成，不是手写 |
| `SUBMISSION_SPEC.json` | 要交什么结果文件、列名、每 key 行数、值域、`raw_quote` | **本步先写；`spec` 模式的校验属第 3 步编程实现**（`submission_check.py` 在 `lib/index.js` 里归 coding 与 compile 两步），本步只要求结构自洽且每条附题面原句 |
| `CAPABILITY_CHECKLIST.json` | 每个子问题拆成可判定的能力项（`judge`: machine/semantic） | **本步先写；结构校验属第 2 步建模求解**（`capability_check.py` 归 modeling 步），本步要求每条能力项都指明 `subproblem` 与判定方式 |

**为什么 `PROBLEM_FACTS.json` 和 `DATA_FACTS.json` 都要有**：流水线声明的是 `DATA_FACTS.json`，
但第 2 步的 `facts_audit.py` 硬编码读 `PROBLEM_FACTS.json`（源码 `Path('PROBLEM_FACTS.json')`）。
两份同内容、同 sha256，改动必须同时改；不要只留一份然后声称"建模步会自己找"。

跳步条件：本步无前序步骤，**不可跳过**。同一赛题重跑时，若 `PROBLEM_FACTS.json` 的
`_meta.source_files[].sha256` 与当前题面文件一致，可复用已登记数字，但仍要重跑闸。

## 执行步骤

1. **收齐输入**：题面正文、附件（`user_data/`）、竞赛名称与模板、是否有 OCR 文本
   （`user_data/*_extracted.txt`）。缺题面就停下要，不要凭记忆补题。

2. **⛔ 先判题型，再拆子问题**（这一步决定后面所有防错条款该读哪一段）。

   题型判定不是给论文贴标签，而是**决定你要读 `assets/rules/error_prevention.md` 的哪几节**
   —— 那份 119 KB 手册按题型索引，每类题型的坑完全不同（优化题怕不可行解，
   统计题怕数据泄露，微分方程怕量纲不齐）。

   把每个子问题归到下面之一（可多标签，但要写主类型）：

   | 题型 | 典型问法 | 必须先读的防错节 |
   |---|---|---|
   | 优化（规划/调度/选址/路径/装箱） | 求最小成本、最优方案、如何安排 | §一 + §9 约束闭环 |
   | 微分方程/动力学/物理仿真 | 演化规律、受力、传热、种群 | §二 + §十 量纲 |
   | 统计/回归/预测 | 预测未来值、影响因素、相关性 | §三 + §十二 数据泄露 |
   | 评价/决策（AHP/TOPSIS/熵权/DEA） | 排序、打分、选方案 | §四 |
   | 图论/网络流/路径 | 最短路径、连通性、流量 | §五 |
   | 几何/空间优化/布局 | 覆盖、选址、装下最多 | §六 |
   | 动态规划/博弈/排队 | 多阶段决策、对抗、等待时间 | §七 |
   | 数据挖掘/机器学习 | 分类、聚类、特征重要性 | §八 + §十二 |
   | 仿真/随机 | 蒙特卡洛、情景推演 | §十一 可复现性 |

   写进 `PROBLEM_ANALYSIS.md` 的「题型判定」小节，格式：
   ```
   | 子问题 | 题型 | 判定依据（题面原句） | 要读的防错节 |
   ```
   **判定依据必须引题面原句**——不能凭"感觉像优化题"。

   判错题型是后面所有返工的源头：把"评价题"当"优化题"会去求极值，
   把"预测题"当"回归题"会漏掉时间切分导致数据泄露。

3. **数子问题，只用题面明确编号的顶层问题**。`问题一/问题二`、`问题1`、`Problem 1`、`Q1` 都算；
   正文里"针对问题一……"不算。题面只有一个大问题但含多个并列小问时，写成**一个小节下的编号子问**，
   不要为了凑数把"数据预处理"升格成问题三。数完立刻用 `count_subproblems.sh` 核对，不要凭感觉。
4. **处理歧义**：题面含糊处至少写出**两种解释**，选定一种并写明依据（题面原文、数据形态、评分
   惯例），另一种记在 `PROBLEM_ANALYSIS.md` 的"歧义与取舍"小节。不要静默选一种。
   读到 `error_prevention.md` 的相应题型节后，把里面点名的"常见误读"逐条对照题面，
   命中就写进歧义表——那份手册列的误读是真实比赛踩过的坑。
5. **登记题面数字**：逐个抄进 `DATA_FACTS.json`，字段含 `value` / `unit` / `raw_quote` /
   `source_file` / `role`（常量、上界、下界、初值）。派生量给 `formula` 与 `inputs`。
   参数密集（题面参数 ≥ 20 个）时这一步不能省。
6. **给数据建档**：把数据放进 `user_data/`，跑 `data_profile.py` 生成 `DATA_PROFILE.json`。
   不要手写行数；Excel 多 sheet 必须逐 sheet 记（脚本已按 `sheet_name=None` 读全表）。
7. **写交付规格** `SUBMISSION_SPEC.json`：题面要求交哪些结果文件、列名、编码、每 key 行数、
   值域约束，每一项都附 `raw_quote`（题面原句）。没要求交文件的题目写 `result_files: []` 并在
   `PROBLEM_ANALYSIS.md` 说明"本题交付物为论文本身"。
8. **拆能力清单** `CAPABILITY_CHECKLIST.json`：每个子问题至少一条能力项，`judge` 为 `machine`
   的必须给 `required_output` 与 `machine_check`；`semantic` 的给可判定的 `criterion` 文字。
9. **跑闸**，按"质检闸"逐条执行，记下真实输出。修到 0 或按失败分类处置。
10. **回填**：把闸的真实结论（哪些过、哪些跳过及原因）写进 `PROBLEM_ANALYSIS.md` 末尾的
   "自查记录"小节，供后续步骤读，不要求后续步骤重跑。

## 质检闸

本步 4 个脚本（`lib/index.js` 里归本步的全部就是这 4 个）。参数各异，照下表原样调用：

| 脚本 | 真实调用 | 退出码要点 |
|---|---|---|
| `data_profile.py` | `python tools/data_profile.py --datadir user_data --out DATA_PROFILE.json` | 0 = 建档成功（**无数据文件也是 0**，别当"有数据"）；1 = 有文件全部读取失败。无 `--json`、无 `--strict` |
| `count_subproblems.sh` | `bash tools/count_subproblems.sh PROBLEM_ANALYSIS.md`；`--ids` 版本打印编号 | 恒为 0（文件不存在打印 `0` 也退 0）。**它只输出数字，通过与否要你比对题面**，不要拿 rc 当结论 |
| `modeling_coverage_check.py` | `python tools/modeling_coverage_check.py --checklist CAPABILITY_CHECKLIST.json --modeling MODELING_REPORT.md` | 0 = 每条能力项被认领；1 = 有未认领（阻断）；2 = 无清单/无报告（跳过）。**本步通常得 2**（`MODELING_REPORT.md` 还不存在），2 只是"本轮不适用"，要在第 2 步复跑 |
| `paper_source_scope.py` | `python tools/paper_source_scope.py paper` | 0；打印 TeX 活跃源文件清单（每行一个）。**它是解析库兼小工具，不是判定闸**：空输出 + 0 不代表质检通过，只代表 `paper/` 里还没有 `main.tex`/`sections/*.tex` |

失败怎么修：
- `data_profile.py` 退 1：逐个文件看报错，多为编码或损坏的 xlsx；修数据或转换编码后重跑，不要手写 `DATA_PROFILE.json` 绕过。
- `count_subproblems.sh` 数字对不上题面：改 `PROBLEM_ANALYSIS.md` 的**标题层**（正文提及不算），供给下游的口径以它为唯一权威。
- `modeling_coverage_check.py` 退 1：能力项 id 在建模报告里找不到 —— 到第 2 步补认领，或在本步精简能力清单（拆得过细会产生"必须认领"的假项）。
- `paper_source_scope.py` 报错：多为 `paper/` 不存在，属正常早期状态。

不可用时怎么办（**不可用 ≠ 通过**）：
- 退出码 2 一律视为"本轮不适用/无据可查"，写进自查记录，**不得记为已通过**，并在本步结束前把
  能补的输入补齐再决定是否放行。
- `[CHECK_UNAVAILABLE]`、`Traceback`、缺依赖（如 openpyxl/PyMuPDF）→ 保留产物与报错原文，
  修环境（装依赖、换可用 Python）后只重跑该条；`MH_PYTHON` 可指定解释器。
- 退出码语义以各脚本自身 `--help`/源码 docstring 为准，不要套统一 0/1/2/3；调度器 `lib/gates.js` 负责解释。

## 失败处理

三类分开记，处置不同：

| 分类 | 表现 | 处置 |
|---|---|---|
| 真缺陷 | 子问题数与题面不符、`SUBMISSION_SPEC.json` 缺 `raw_quote`、能力项漏拆子问题 | 改产物，重跑对应闸 |
| 需补证据 | 题面数字找不到原文出处、数据文件读不出 | 回题面/原始附件补证；补不到就在 `PROBLEM_ANALYSIS.md` 明写"未知，原因 X"，**不许编** |
| 检查不可用 | 缺依赖、解析崩溃、退出码 2 | 修环境或记录"本轮不适用"，保留报错原文；不得改产物迎合，不得标通过 |

- 题面本身有错（要求自相矛盾、数据缺列）：写进"歧义与取舍"，选一种可行解释继续，并在论文
  正文与 `verify` 阶段都标注该取舍。不要停下来等；影响交付时才升级为需人工确认。
- 反复修不过同一个闸：停下报告"脚本行为 + 输入 + 报错"，不要连续无改动重跑刷码。

## 禁止

- 禁止把正文里提到的"问题一"计成子问题，或按竞赛习惯硬凑三问/四问。子问题数只由题面明确编号决定。
- 禁止手写 `DATA_PROFILE.json`（行数/缺失率必须由脚本探测），也禁止用"我在上下文里记得行数"替代该文件。
- 禁止编造题面参数、单位、值域；查不到就标"未知"并写原因。
- 禁止把派生量（时间步长、归一化系数）与题面给定常量混在同一张表里而不标 `formula`/`inputs`。
- 禁止在 `CAPABILITY_CHECKLIST.json` 里给机器判不了的东西标 `machine`（会让下游假装通过）。
- 禁止只产 `DATA_FACTS.json` 而不产 `PROBLEM_FACTS.json`（第 2 步闸读后者）。
- 禁止拿退出码 2 或 `[CHECK_UNAVAILABLE]` 当通过；也禁止不改输入反复重跑刷退出码。
