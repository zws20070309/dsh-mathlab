---
name: mathlab-modeling
description: 建模求解（第二步）—— 为每个子问题选模型、写推导骨架、定假设与符号、给求解方案和验证策略，并发机器可读的逻辑合同与跨问台账。产出 MODELING_REPORT.md / CROSS_PROBLEM_LEDGER.json / LOGIC_CONTRACT_MACHINE。
---

# 建模求解

**这一步不写代码。** 只出方案、推导、假设、符号、求解路线与验证设计。代码是第 3 步的事；
本章若出现可运行脚本、扫参循环、结果数字，都属于越界。推理与建模的质量在这一步定死，
后面再改会连带 `CAPABILITY_VERDICT` 与论文全部返工。

命令在工作区根目录执行；Windows 的 bash 用 `C:\Program Files\Git\bin\bash.exe`。

## 必须产出

| 文件 | 内容 | 机器判定标准 |
|---|---|---|
| `MODELING_REPORT.md` | 逐问：问题类型判断 → 模型选择理由 → 建模思路（含数学表达）→ 求解方法 → 验证策略 → 可视化方案 | 每个 `CAPABILITY_CHECKLIST.json` 的能力项 id 在报告里出现（`modeling_coverage_check.py` 退 0） |
| `CROSS_PROBLEM_LEDGER.json` | 各问关键结论 + 对下游问题的约束/输入 | 结构齐全，`cross_problem_check.py` 不因字段缺失而退 2 |
| `MODELING_REPORT.md` 内的 ```json 块 | `LOGIC_CONTRACT_MACHINE`（外推区间、必入模特征、重复计量、方向/界、等价声明、标定锚点） | `logic_audit.py` 能解析（解析失败是 FAIL，不是"没合同"） |
| （可选）`LOGIC_CONTRACT.json` | 同上合同的独立文件形式 | 放在工作区根；`logic_audit.py` 不传 `--contract` 时会自动找它（优先于 md 块） |

**必须按题型区分 EDA 方案**（模板化扣分的重灾区）：先判断题面参数是**数据集**（大量样本、有分布）
还是**物理常量**（题给的确定值，如 H=200mm、m=3kg）。
- 机理/物理题：**不写描述性统计、不画直方图/箱线图、不提"异常值清洗"**。EDA 聚焦几何关系推导、
  参数物理一致性、量纲检查。
- 数据驱动题：才写分布可视化、缺失/异常处理、相关性、分组对比。

每个子问题的建模段**必须齐五项**（缺一项视为未写完，不是"精简"）：问题类型判断 / 模型选择理由 /
建模思路（含方程或判据）/ 求解方法（算法、离散、参数设定、停止条件）/ 验证策略（指标、交叉验证、
基线对比）+ 可视化方案（图型与用途）。

跳步条件：第 1 步四份产物齐全且 `PROBLEM_ANALYSIS.md` 有自查记录时可跳过重读题面，但**能力项认领
必须重做**（清单可能已改）。

## 执行步骤

1. **读入契约**：`PROBLEM_ANALYSIS.md`（子问题与歧义取舍）、`PROBLEM_FACTS.json`（题面参数权威源）、
   `DATA_PROFILE.json`（真实行列数）、`CAPABILITY_CHECKLIST.json`（必须逐条认领）。缺任一先回第 1 步补。
2. **逐问题定类型**，用下面的决策树（七类：预测 / 评价决策 / 分类聚类 / 优化 / 统计 / 文本 / 仿真）：
   - 预测：多影响因素 → 回归（线性/Ridge/Lasso/XGBoost）；纯时序 → ARIMA/指数平滑/Prophet；
     样本 < 15 → 灰色 GM(1,1)；非线性强 → 随机森林/GBDT；需不确定性 → Bootstrap/MCMC。
   - 评价决策：要主观权重 → AHP；要客观 → 熵权法；方案排序 → TOPSIS（主客观结合常更有说服力）；
     指标模糊 → 模糊综合评价；投入产出效率 → DEA。
   - 分类聚类：有标签 → 随机森林/SVM/决策树/Logistic；无标签 → K-means/层次聚类/DBSCAN。
   - 优化：线性约束 → 线性规划；非线性/组合复杂 → 遗传/模拟退火/网格搜索；多目标冲突 → NSGA-II
     或加权和；序贯决策 → 动态规划。
   - 统计：两变量相关 → Pearson/Spearman；多组比较 → ANOVA/t 检验；特征解释 → SHAP。
   - 文本：情感 → VADER/TextBlob/BERT；主题 → LDA/TF-IDF。
   - 仿真：不确定性/风险 → 蒙特卡洛；空间演化 → 元胞自动机；风险度量 → VaR/CVaR。
   混合题型按主问题定主模型，子问题按需叠加，不要每个子问题都换一套族。
3. **⛔ 按题型读防错手册（不是可选阅读，是必读）**。

   `assets/rules/error_prevention.md`（119 KB）按题型索引，**每类题型的坑完全不同**。
   读完第 1 步判定的题型对应节，再动手写模型：

   | 题型 | 必读节 | 这一节解决什么 |
   |---|---|---|
   | 优化 | §一 + **§九 约束闭环校验** | 不可行解、约束漏项、物理边界缺失 |
   | 微分方程/仿真 | §二 + **§十 量纲/单位/参考系** | 量纲不齐、初始条件与边界条件混淆 |
   | 统计/回归/预测 | §三 + **§十二 数据切分/时间穿越/泄露** | 用未来数据训练、随机种子不固定 |
   | 评价/决策 | §四 | 权重来源不写、指标方向搞反 |
   | 图论/几何/动态规划 | §五/§六/§七 | 图不连通、坐标变换错、状态定义漏维 |
   | 机器学习 | §八 + §十二 | 过拟合无验证、特征泄漏 |
   | 仿真/随机 | §十一 随机性与可复现性 | 结果不可复现、置信区间缺失 |

   若题面存在**机理/物理机制**（受力、传热、流体、接触、临界），再读
   `assets/rules/mechanism_accuracy_addendum.md` 的对应专项（§16.1 连续事件与临界值 /
   §16.2 PDE 与场问题 / §16.3 反问题与可辨识性 / §16.4 最小容量与可靠性 / §16.7 力学平衡）。

   **怎么算"读过"**：在 `MODELING_REPORT.md` 里写一节「防错对照」，逐条列出该题型的高频坑
   与本题的处置（"已避免 / 不适用（原因）/ 存在但已加约束"）。只写"已阅读"不算。

4. **优化题必写物理边界**（最易扣分项）：每个决策变量写出**物理上限与下限**及来源（模型高度、
   材料长度、离地间隙、时间窗）。写法固定为"无约束解为 XX，但违反物理限制 YY，因此引入约束
   `XX ≤ XX_max`，约束下解为 ZZ"。别只给数学极值。

5. **⛔ 量纲与单位一致性**（`error_prevention.md` §十）：每个公式写完自查一遍
   —— 等号两边量纲必须相同；题面给的单位（km/m、小时/秒、万元/元）在代入前统一；
   派生量的单位要能从分子分母推出来。混用单位是"结果差 1000 倍"的最常见原因。

6. **⛔ 约束闭环校验**（`error_prevention.md` §九，所有题型必读）：
   把题面的**硬约束逐条登记**（等式/不等式/整数性/非负/时间窗/容量），写清：
   - 约束原文（`raw_quote`）
   - 数学形式
   - 代码里如何实现（哪个变量、哪个函数）
   - 求解后如何验证（重新代入检查）
   漏一条约束 = 答案不可行 = 直接扣分。这一步的产出进 `CROSS_PROBLEM_LEDGER.json`。

7. **写推导链**：从题意的物理/统计假设出发，给控制方程或判据 → 离散/近似 → 边界条件/初值 → 求解
   → 结果含义。公式用编号展示（`\begin{equation}` 或 Markdown `$$`），符号首次出现即定义。
   推导深度参照 `assets/rules/mechanism_derivation_writing.md`（机理题）与
   `assets/rules/solver_procedure_writing.md` 的"求解四块"（为什么用、实际怎么算、结果怎么来、
   为什么可信）。
8. **写假设与符号**：假设只记"为建模而对现实做的、不确定的简化"，不写参数清单（那是符号表/数据段），
   不写求解器细节。符号表是一份索引：一句引导 + 一张完整表。
9. **写成** `LOGIC_CONTRACT_MACHINE`（MODELING_REPORT.md 里的 ```json 块）。至少给：
   `train_range`（外推判定基准）、`must_features` 与 `observed_model_features`、`no_double_count`、
   `constraints_with_margin`、`equivalence_claims`、`calibration_anchors`。字段名照抄
   `tools/logic_audit.py` 顶部 `_CONTRACT_FORMAT_NOTE`，不要自创键名。
10. **写跨问台账** `CROSS_PROBLEM_LEDGER.json`：每问登记关键结论与它给下游的约束（如 Q1 的峰值区间
    成为 Q2 的可行性上界）。这是"横向对撞"的唯一输入，只传字段不传结论会让各问自洽但全篇矛盾。
11. **逐问写可视化方案**（供第 4 步照做）：趋势→折线+置信带；分布比较→箱线/小提琴/Rain Cloud；
    相关→散点+回归线+r；分类对比→水平条形；参数敏感性→热力图/等高线/带阴影折线；后验→密度+KDE。
    预测类必须有预测图（含区间），分类类必须有混淆矩阵或概率图，敏感性必须有曲线，特征重要性至少一张。
12. **跑闸**（见下），修到 0 或按分类处置；把结论回填 `MODELING_REPORT.md` 末尾"自查记录"。
13. **交接口给第 3 步**：报告里每个子问题写清输入数据、输出量名（要与后面 `figures/*_results.json`
    的顶层键同名）、约束、算法与参数、验收指标。第 3 步不再重新设计模型。

## 质检闸

本步 6 个脚本，参数各异：

| 脚本 | 真实调用 | 退出码要点 |
|---|---|---|
| `logic_audit.py` | **不要传 `--contract`**（这样才会去 `MODELING_REPORT.md` 的 ```json 块里自动发现合同）：`python tools/logic_audit.py --stage code --facts PROBLEM_FACTS.json --figdir figures --codedir code`。若合同放独立文件，则 `--contract LOGIC_CONTRACT.json`（**必须是纯 JSON 文件**） | 0 = 通过（可带 WARN）；1 = 确凿逻辑错（必修）；**2 = 证据不足/无合同（跳过，不阻塞）**。合同写了但解析不了 → FAIL；只有合同齐全且确凿违反才 1。`--contract` 指向 `.md` 会因"不是 JSON 对象"退 2（实测），别这么写 |
| `facts_audit.py` | `python tools/facts_audit.py --stage modeling` | 0 = 通过；1 = 有致命拒绝项；2 = 只有警告。`--stage` 还接受 `prob/code/figure/paper/full`。无 `PROBLEM_FACTS.json` 时 `modeling` 档会退 0 并提示跳过参数保真度 —— **这是"没查"，不是"查过"** |
| `capability_check.py` | `python tools/capability_check.py --checklist CAPABILITY_CHECKLIST.json --analysis PROBLEM_ANALYSIS.md` | 0 = 结构合法；1 = 结构非法/漏拆；2 = 无清单（跳过） |
| `capability_audit.py` | `python tools/capability_audit.py --checklist CAPABILITY_CHECKLIST.json --verdict CAPABILITY_VERDICT.json` | 0 = 全部能力项通过；1 = 有未达标或缺结论；2 = 无清单。`--fast 1` 只看凭证不全。本步 `CAPABILITY_VERDICT.json` 通常还没有 → 期望 2，**第 3 步复跑** |
| `md_formula_wrap_check.py` | `python tools/md_formula_wrap_check.py MODELING_REPORT.md` | 0 = 无裸 LaTeX；1 = 有裸 LaTeX（逐行报）；2 = 读不了文件。只接受**一个**文件参数，多给就 2 |
| `cross_problem_check.py` | `python tools/cross_problem_check.py --ledger CROSS_PROBLEM_LEDGER.json --figdir figures` | 0 = 通过；1 = 检出跨问矛盾（必修）；2 = 无据可查（跳过） |

失败怎么修：
- `logic_audit.py` 退 1：按报错定位到合同条目 —— 外推点超出 `train_range` 太多就补"情景模拟、需现场
  标定"的声明；方向/界不符就修模型或改声明（二者必须一致，不许只改闸能过的那一侧）。
- `logic_audit.py` 提示合同无法解析：把 ```json 块改成标准 JSON（去注释、去尾逗号），不要靠"宽容解析"长期续命。
- `logic_audit.py` 报 `[CHECK_UNAVAILABLE] 指定逻辑合同不可读或不是对象`：你把 `--contract` 指向了
  `.md` 或残缺文件。合同在 `MODELING_REPORT.md` 里时**不要传 `--contract`**，靠自动发现。
- `md_formula_wrap_check.py` 退 1：给裸命令补 `$…$` 或 `$$…$$`；不要把这行塞进代码块绕过。
- `capability_check.py` 退 1：能力项漏拆或字段非法 → 回第 1 步修清单（本步不擅自改契约）。
- `cross_problem_check.py` 退 1：两问结论互相矛盾 → 判定谁错，改结论或在台账明确"适用区间不同"。

不可用怎么办（**不可用 ≠ 通过**）：退出码 2 一律记"本轮不适用/无据可查"并写进自查记录；不得标通过。
`[CHECK_UNAVAILABLE]`/`Traceback`/缺依赖 → 保留报错原文、修环境后只重跑该条。退出码语义以各脚本
自身 docstring/`--help` 为准，不套统一 0/1/2/3，交由 `lib/gates.js` 解释。

## 失败处理

| 分类 | 表现 | 处置 |
|---|---|---|
| 真缺陷 | 能力项未被认领、合同确凿违反、跨问矛盾、裸 LaTeX | 改报告/合同/台账，重跑对应闸 |
| 需补证据 | 参数区间未标定、`train_range` 缺项、验证指标无基线 | 补推导或补数据；补不到就明写"未标定，原因 X"，并在报告中降级该结论的适用范围 |
| 检查不可用 | 退出码 2、缺依赖、解析崩溃 | 保留原文报错，修环境；不得改模型迎合闸，不得把 2 当通过 |

- 模型选型被闸或自审推翻：重写该问整段（类型判断→验证策略），不要只改一句模型名留下不匹配的验证设计。
- 模型本身存疑（假设不成立、数据不支持）：标记为需返回第 1 步，写清缺什么，不要用复杂模型掩盖。

## 禁止

- 禁止写可运行代码、跑代码、给真实结果数字（这一步只有方案与推导；示例数字必须标"示意"）。
- 禁止只写一段"建立模型并求解"式的空话；每个子问题必须露出数学骨架（方程/约束/判据/算法步骤）。
- 禁止用图的数量代替推导（"画了六张图"不是建模）。
- 禁止机理题写描述性统计/直方图/异常值清洗，也禁止数据题不写数据分布与缺失处理。
- 禁止优化题只给数学极值而缺物理上下界；禁止无约束解直接当答案。
- 禁止漏写 `LOGIC_CONTRACT_MACHINE`，或写了却是不合法 JSON。
- 禁止各问独立最优而台账里不登记跨问约束（会造成全篇自相矛盾）。
- 禁止把 `assets/rules/*.md` 的原文大段抄进报告；按"读哪一节"引用。
- 禁止拿退出码 2 当通过，禁止不改输入反复重跑刷码。
