---
name: mathlab-coding
description: 编程实现（第三步）—— 把建模报告落成能一键重跑的代码，真实跑出每个数字并存盘，产出结果与能力验收台账。产出 code/main.py、code/README.md、RESULTS.md、CAPABILITY_VERDICT.json。
---

# 编程实现

这一步的核心纪律只有一条：**每个写进 RESULTS.md 和论文的数字，都必须来自一次真实运行并落盘的文件。**
没有落盘数字就是没算；"预计""约""按模型应为"一律不许进台账。

命令在工作区根目录执行；Windows 的 bash 用 `C:\Program Files\Git\bin\bash.exe`。

## 必须产出

| 文件 | 内容 | 机器判定标准 |
|---|---|---|
| `code/main.py` | 一键运行入口：读 `user_data/` → 逐问求解 → 写 `figures/*_results.json` | 存在且能通过语法解析（`code_package_check.py` 不报该项） |
| `code/README.md` | 运行环境、依赖安装、运行命令、输出位置 | 含环境/依赖、`main.py` 运行命令、输出目录三要素 |
| `code/requirements.txt` | 代码 import 的第三方库都在里面 | 无遗漏的第三方 import |
| `code/*.py` | 分模块实现 | 每个 `.py` 语法可解析；无本机绝对路径；不 import `_utils/` 内部模块 |
| `RESULTS.md` | 逐问真实结果（带单位）、关键指标、对比/检验、含 `RESULTS_KEYS` 块登记 `文件::路径 = 值` | 数字与 JSON 一致（`results_consistency_check.py` 不报矛盾） |
| `figures/all_results.json` 或 `figures/problem_N_results.json` | 各问顶层数值键（供 `logic_audit.py` / `results_consistency_check.py` 读） | JSON 可解析，键名与建模报告的输出量名一致 |
| `CAPABILITY_VERDICT.json` | 每个能力项 id 的结论 `PASS` + `evidence`（`file:line` 或产物路径） | `capability_audit.py` 退 0（无缺结论、无 FAIL） |
| `DELIVERABLES.json` | 声称交付的产物清单（可选但强烈建议，`delivery_audit.py` 用它核对"声称 vs 实际"） | 每条 `path` 真实存在且非空 |

**`compute_checkpoint.py` 是库不是 CLI**：它没有 `argparse`、没有 `__main__`，提供
`CaseCheckpoint(workspace, key, dependencies=..., parameters=...)` 的 `load(validate)` / `save(data, validate)`
接口，用于把某问的解按输入指纹存到 `代码工作区/.mh/compute-checkpoints/`，依赖或参数变了自动失效
（源码 `compute_checkpoint.py:92`）。**直接 `python tools/compute_checkpoint.py` 什么都不会发生**，不要写在命令里冒充检查。

跳步条件：某问已有落盘结果，且 `data_profile.py` 记的数据 sha256 与代码依赖的输入指纹一致、
`results_consistency_check.py` 已通过 → 可跳过该问重算，但必须重跑闸并在 `RESULTS.md` 记"复用原因 + 指纹"。

## 执行步骤

0. **⛔ 先读第 1 步判定的题型对应防错节**（不是可选，是必读）。

   本步的坑和建模步不同：建模怕模型选错，编码怕**实现细节悄悄改变结果**。
   `assets/rules/error_prevention.md` 里这几节直接对应代码阶段：

   | 节 | 管什么 | 典型症状 |
   |---|---|---|
   | **§十 量纲/单位/参考系** | 单位混用、坐标变换错 | 结果差 1000 倍（km 当 m）、角度弧度混用 |
   | **§十一 随机性与可复现性** | 种子、并行、浮点 | 重跑结果不一样、无法复现 |
   | **§十二 数据切分/时间穿越/泄露** | 训练集泄漏未来信息 | 预测精度虚高、上线就崩 |
   | **§九 约束闭环校验** | 优化题约束未落实 | 解的不可行、约束漏项 |
   | **§十三 求解器收敛性误判** | 把"没收敛"当"已收敛" | 迭代上限到了仍报成功、梯度爆炸当收敛 |

   编码完成后逐条自查，把结论写进 `RESULTS.md` 的「防错自查」小节。

1. **读入契约**：`MODELING_REPORT.md`（每问的输入/输出量名/算法/参数/验收指标）、
   `PROBLEM_FACTS.json`（题面常量）、`DATA_PROFILE.json`（真实行列数、sheet 数）、
   `CAPABILITY_CHECKLIST.json`（每条能力项的 `required_output`）。
2. **搭骨架**：`code/main.py` 作为唯一入口，内部按问分模块。参数密集题从 `PROBLEM_FACTS.json`
   自动展开生成 `code/params.py`，**不许在代码里裸写题面数字**（`facts_audit.py` 会比对裸数字集合）。
3. **数据处理留痕**：读 Excel 必须显式 `sheet_name=`（不写就是只读首表，`data_ingest_check.py`
   判 HARD FAIL）；截断（`nrows=`、`[:N]`、`sample()`）必须同时在代码注释与 `RESULTS.md` 声明为抽样，
   否则 `delivery_audit.py` 判"暗中抽样冒充全量"。
4. **⛔ 单位在入口统一**（`error_prevention.md` §十）：数据读进来第一件事是**把单位统一到一套**，
   并在 `code/params.py` 或数据加载函数里写清"原始单位 → 内部单位"的换算。
   不要在公式里零散乘 1000 —— 那是漏改的高发区。派生量的单位要能从公式推出来。
5. **⛔ 随机性必须可复现**（`error_prevention.md` §十一）：所有随机过程设种子并写进 `RESULTS.md`
   （`code_package_check.py` 会把"用了随机性没固定种子"列为提醒）。重跑两次得到同一结果再做结论。
   并行/多线程任务的归约顺序会影响浮点结果——要么固定线程数，要么给容差。
6. **⛔ 时间序列必须按时间切分**（`error_prevention.md` §十二）：训练/验证/测试**按时间先后**切，
   不许随机打乱（随机打乱 = 用未来数据训练 = 精度虚高）。特征工程里任何用到"未来信息"的
   统计量（全期均值/全期标准化/目标编码）都是泄露，必须在训练集内计算再应用到验证集。
7. **真实跑**：前台跑完，等退出。**禁止用后台任务模式（`run_in_background`）提前收工**——后台起跑就
   去写结论，是本步最典型的假交付。跑完确认 `figures/*_results.json` 已落盘且时间戳新于代码。
8. **⛔ 收敛性要看真实证据**（`error_prevention.md` §十三）：优化/迭代类必须记录
   **迭代次数、终止原因、最终梯度/残差、约束违反量**。只看"程序没报错"不等于收敛。
   达到迭代上限而停 = 未收敛，必须在 `RESULTS.md` 写明并说明影响。
9. **写结果台账** `RESULTS.md`：每问给结论、关键数值、单位、误差/对比指标、检验结论；末尾
   `RESULTS_KEYS` 块按 `文件::路径 = 值` 登记，供 `results_consistency_check.py` 对账。用
   `python tools/results_consistency_check.py --emit problem_1_results.json::summary.total` 从 JSON
   取真实值再贴，不要手抄。
10. **防标签泄漏**：若用了弱标签/伪标签/公式生成标签，必须显式声明"生成标签的特征未进入评估"，并在
    `RESULTS.md` 写出去泄漏举证（去泄漏/holdout/嵌套 CV/独立测试集）。高分（auc/accuracy/f1 ≥ 0.99）
    会被 `leakage_audit.py` 要求举证，举证缺失是"待补证据"，不是通过。
11. **填能力验收** `CAPABILITY_VERDICT.json`：逐条给 `verdict: PASS` 与 `evidence`（`code/x.py:40-88` 这样的
    定位 + 产物路径），`note` 写抽检方式。**不许整份 copy 建模报告的空话**；语义项由你读代码后判，
    但判"PASS"必须有可点开的证据。
12. **跑闸**（见下），修到 0；把真实输出摘要写进 `RESULTS.md` 末尾"自查记录"。
13. **交接口给第 4 步**：告知每张图的源数据在哪个 JSON 的哪个键、每问结果表的文件名，第 4 步不再重算。

## 质检闸

本步 8 个脚本，参数各异：

| 脚本 | 真实调用 | 退出码要点 |
|---|---|---|
| `code_package_check.py` | `python tools/code_package_check.py --code code`；核论文附录时加 `--paper` | 0 = 通过；1 = 有必修项（缺入口 `code/main.py`、`code/README.md`、`code/requirements.txt`、绝对路径、import `_utils`、语法错）；2 = 没有 `code/` 目录（跳过） |
| `results_consistency_check.py` | `python tools/results_consistency_check.py`；取值用 `--emit 文件::路径…` | 0 = 未见矛盾；1 = 有矛盾（必修）；**2 = 没有可对账的内容（不代表通过）** |
| `leakage_audit.py` | `python tools/leakage_audit.py --codedir code --results RESULTS.md` | 0 = 静态扫描无待补项（**不证明无泄漏**）；1 = 缺说明，待补证据；2 = 无可查内容 |
| `claim_code_check.py` | `python tools/claim_code_check.py --modeling MODELING_REPORT.md --codedir code` | **0 = 检索完成（可能仍有待核实项）**；2 = 材料不足未完成核对。它是定位辅助，不是语义证明 |
| `data_ingest_check.py` | `python tools/data_ingest_check.py --codedir code` | 0 = 无 HARD FAIL（可能有 WARN）；1 = `read_excel` 未写 `sheet_name=`（阻断）；2 = 无 `code/` 目录 |
| `delivery_audit.py` | `python tools/delivery_audit.py --codedir code --deliverables DELIVERABLES.json --results RESULTS.md` | 0 = 通过；1 = 声称有产物但缺失/为空，或暗中抽样无声明；2 = 缺关键文件（跳过） |
| `compute_checkpoint.py` | **不调用 CLI**；在代码里 `from compute_checkpoint import CaseCheckpoint` | 无退出码契约。它不是检查，别放进闸清单冒充核对 |
| `submission_check.py` | `python tools/submission_check.py results` | 0 = 按 `SUBMISSION_SPEC.json` 逐项符合；1 = 有不符项；2 = 无 `SUBMISSION_SPEC.json` 无从核对 |

失败怎么修：
- `code_package_check.py` 退 1：缺文件就补；绝对路径改相对；import `_utils` 的改成项目内模块；
  语法错就地修。
- `results_consistency_check.py` 退 1：先让 JSON 与 JSON 一致（重算汇总），再用 `--emit` 重新生成
  `RESULTS_KEYS` 覆盖 `RESULTS.md`；不要手改数字让闸闭嘴。
- `data_ingest_check.py` 退 1：给每个 `read_excel` 补 `sheet_name=`（读全部就用 `sheet_name=None`）。
- `delivery_audit.py` 退 1：删除不存在的声称，或在 `RESULTS.md` 写清抽样声明。
- `submission_check.py` 退 1：按报错逐列核对结果文件（列名、行数、值域、编码），不满足就改代码重跑。
- `capability_audit.py` 退 1：补结论或补齐证据；不许把未做的能力标 PASS。

不可用怎么办（**不可用 ≠ 通过**）：退出码 2 记"本轮不适用/无据可查"，不得标通过；
`[CHECK_UNAVAILABLE]`/`Traceback`/缺依赖（openpyxl、pandas、PyMuPDF）→ 保留报错、修环境后只重跑该条。
退出码语义以各脚本 docstring/`--help` 为准，不套统一 0/1/2/3，交由 `lib/gates.js` 解释。

## 失败处理

| 分类 | 表现 | 处置 |
|---|---|---|
| 真缺陷 | `main.py` 跑不起来、结果文件缺失、正文数字与 JSON 矛盾、只读首表、暗中抽样 | 改代码重跑，重生成 RESULTS.md |
| 需补证据 | 高分无去泄漏举证、方法关键词检不到、派生数字不在 JSON 里 | 补运行证据（另跑对照/留出集/敏感性）；补不到就降级结论表述并在 `RESULTS.md` 写明 |
| 检查不可用 | 退出码 2、缺依赖、崩溃 | 修环境；保留报错原文；不得改文案迎合闸 |

- 代码跑不通且短期修不好：把失败的输入、命令、报错原样记进 `RESULTS.md`，标该问"未完成"，不要用
  估算值填坑，也不要把它标 PASS。
- 结果与建模预期冲突：先判是代码错、模型错还是预期错，写清判断依据；需要改模型就回第 2 步，不要
  在代码里偷偷加拟合系数。
- 长跑（> 45s）：拆小或使用工作流提供的后台作业机制，但**必须等到真实完成回执**再继续，
  不许"起跑即收工"。

## 禁止

- 禁止凭空写数字：任何进入 `RESULTS.md`/论文/图的数值必须来自本次落盘的 `figures/*_results.json`。
- 禁止用 `run_in_background` 起跑后不等待就宣布完成，或用上一次的旧 JSON 冒充本次结果。
- 禁止在代码里硬编码题面参数（应从 `PROBLEM_FACTS.json`/`code/params.py` 取）。
- 禁止 `read_excel` 不写 `sheet_name`；禁止抽样不声明。
- 禁止把 `compute_checkpoint.py` 当 CLI 调用，也禁止用它冒充"计算已核对"。
- 禁止在没有去泄漏举证的情况下把 auc/accuracy/f1 等 ≥ 0.99 的高分当结论。
- 禁止改写 `SUBMISSION_SPEC.json` 去迎合 `submission_check.py`（那是第 1 步的契约）。
- 禁止提交本机绝对路径、`_utils/` 内部依赖、未固定种子的随机结果。
- 禁止拿退出码 2 或 `claim_code_check.py` 的 0 当"方法已证实"。
