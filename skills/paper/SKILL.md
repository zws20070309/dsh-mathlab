---
name: mathlab-paper
description: 竞赛论文（第六步）—— 按所选竞赛模板的正文骨架写摘要、逐问正文、灵敏度、评价与附录，正文数字全部来自 RESULTS.md。产出 paper/main.tex 与 paper/sections/*.tex。
---

# 竞赛论文

这一步是"把已经做出来的东西讲清楚"，不是重新建模、不是重新算数。**推导先于装饰**：先写控制方程、
离散、边界条件、求解与检验，再安放图表；图的张数不能替代推导。

命令在工作区根目录执行；Windows 的 bash 用 `C:\Program Files\Git\bin\bash.exe`。

## 必须产出

> ⛔ **本步的交付物只能是 LaTeX。** `paper/main.tex` + 编译出的 `paper/main.pdf` 是唯一论文形态。
> 产出 `.docx` / `.doc` / Word 当作论文交付 = **失败**，不是替代方案。用户要 Word 时直说本插件产出 LaTeX，
> 让他选"继续出 LaTeX"或"换预设走 Word 链路"，**不许静默改成 Word**。

| 路径 | 内容 | 机器判定标准 |
|---|---|---|
| `paper/main.tex` | 主文件：模板 preamble + `\begin{document}` + 各 section 的 `\input`/`\include` | 存在、能解析；`\input` 的章节文件都存在 |
| `paper/sections/*.tex` | 逐章正文（题述、分析、假设、符号、数据/EDA、逐问建模与求解、灵敏度与检验、评价与推广、参考文献、附录） | 每章有一级标题；顺序与所选模板骨架一致 |
| `paper/references.bib` | 参考文献库（无 DOI 的条目须标 `[VERIFY]` 或给出可核实标识） | `bib_authenticity_check.py` 无 HARD FAIL；正文 `\cite` 都能对应真实条目 |
| `paper/AI_USAGE_DECLARATION`（或模板规定的位置） | 若使用过 AI 工具，按规则写正文声明并另生成详情文件 | 格式服从 `assets/rules/ai_disclosure_rules.md` |
| `figures/latex_includes.tex` | 由第 4/5 步生成，本步只引用不改尺寸 | `fig_size_consistency_check.py` 不报"被改" |
| — | **所有图必须被正文引用** | `figures/` 里每张最终图都能在 `main.tex`（或其 include 的 section）里找到对应 `\includegraphics`；数量一致（见下「孤立图阻断」） |

### ⛔ 孤立图阻断（交稿前必查）

`figures/` 里有图、正文没引用 = **阻断，不许交稿**。这不是建议，是判据：

1. 列出 `figures/` 下所有最终图（`.pdf`；`.png` 只允许作为 Word 路线的残留，本插件不用）。
2. 在 `paper/main.tex` 与所有被 include 的 section 里收集 `\includegraphics{...}` 的目标。
3. 两份清单的**差集必须为空**：
   - 有图未引用 → 阻断，回正文补引用与解释；
   - 引用了不存在的图 → 阻断，编译会失败，回第 4/5 步补图。
4. 每张被引用的图，**图前**要有一句"为什么看这张图/要看什么"，**图后**要有一段"从图里读出什么"。只贴图不解释、或连续几张图挤在一起无文字，同样阻断。
5. 同一张图被引用两次不算新图；多子图（`subfigure`）按一张图计。

自检命令（工作区根执行，Git Bash）：

```bash
# 图形清单 vs 引用清单，两个文件都应为空
ls figures/*.pdf 2>/dev/null | xargs -n1 basename | sed 's/\.pdf$//' | sort > /tmp/figs.txt
grep -rhoE '\\includegraphics(\[[^]]*\])?\{[^}]+\}' paper/ \
  | sed -E 's/.*\{(.*)\}/\1/' | xargs -n1 basename 2>/dev/null | sed 's/\.pdf$//' | sort -u > /tmp/used.txt
echo "=== 有图未引用（必须为空）==="; comm -23 /tmp/figs.txt /tmp/used.txt
echo "=== 引用但不存在的图（必须为空）==="; comm -13 /tmp/figs.txt /tmp/used.txt
```

**封面**：本插件不提供封面模板。用户提供封面图片时，按图复刻版式、字段与字体，编译为第 1 页；
未提供时向用户索取，**不得自行编写封面**。正文严格遵循所选竞赛模板的章节骨架，但**不得 include 模板
目录下的封面文件（cover/title）**——`\begin{document}` 之后第一段必须是封面复刻代码或 `\maketitle`。


### 各竞赛模板的**真实**章节文件清单（从 `assets/templates/` 磁盘实测，不是猜的）

⛔ **必须按所选模板的真实文件名建 `sections/`**——`main.tex` 里的 `\input{sections/xxx}` 已经写死，
文件名对不上就编译失败。下面是从每个模板的 `main.tex` 实际引用的 `\input` 清单读出来的：

| 模板 | sections 文件（按 `main.tex` 的 `\input` 顺序） |
|---|---|
| `cumcm`（国赛） | `1_restatement` `2_analysis` `3_assumptions` `4_symbols` `5_problem1` `6_problem2` `7_problem3` `8_sensitivity` `9_evaluation` `A_code` |
| `huazhong`（华中杯） | 同 cumcm（10 个） |
| `mathorcup` / `mathorcup_bigdata` | `1_restatement` `2_analysis` `3_assumptions` `4_symbols` `5_problem1` `6_problem2` `7_problem3` `8_evaluation` `A_code` |
| `changsanjiao` / `diangongbei` / `huashubei` / `wuyi` | 同 mathorcup（9 个，无 sensitivity） |
| `apmcm_zh` | `1_restatement` … `7_problem3` `8_sensitivity` `9_evaluation` `A_code`（10 个） |
| `huawei`（华为杯） | `1_restatement` … `9_evaluation`（**10 个但附录在 `appendix/A_code`**，不在 `sections/`） |
| `default`（通用水赛） | `1_restatement` `2_analysis` `3_assumptions` `4_symbols` `5_problem1` `6_problem2` `7_problem3` `8_sensitivity` `9_evaluation` `A_code` |
| `mcm`（美赛/英文） | `1_introduction` `2_assumptions` `3_model_design` `4_solution` `5_sensitivity` `6_strengths_weaknesses` `7_conclusions` `A_code` |
| `apmcm`（亚太/英文） | 同 mcm（8 个） |
| `stats`（统计建模） | `1_introduction` `2_method` `3_data` `4_analysis` `5_results` `6_conclusion` |
| `dongsansheng`（东三省） | `abstract` + `1_restatement` … `8_evaluation` `A_code`（**有独立 abstract 文件**） |
| `shuweibei`（数维杯） | `Abstract` `Introduction` `Appendices1`（在**模板根目录**，不在 `sections/`） |

**子问题数不是 3 个怎么办**：把多出来的问题插在 `7_problem3` 之后、`8_sensitivity`/`8_evaluation` 之前，
命名 `7_problem3` → `8_problem4` → …，并**同步改 `main.tex` 的 `\input` 顺序**。
少一个子问题就删掉对应 `\input` 行 + 不建那个文件，**不要留空文件骗编译**。

章节语义（按竞赛模板与实际子问题数调整，**不硬凑三问**）：
封面 → 摘要+关键词 → 问题重述 → 问题分析 → 模型假设 → 符号说明 → 数据预处理与 EDA →
各问模型的建立与求解 → 灵敏度分析与模型检验 → 模型的评价与推广 → 参考文献 → 附录（代码）。
合并还是拆章按依赖关系决定：相邻问题共用一套机理/数据链时可合并，独立模型必须分开命名（见
`assets/rules/modeling_paper_contract.md` §2）。

**摘要写法**读 `assets/rules/abstract_writing_contract.md`；
**竞赛特有的格式硬要求**读 `assets/rules/competition_paper_rules.md`（摘要/版面/假设/符号/封面的竞赛口径）；
**图文交错与 LaTeX 约束**读 `assets/rules/writing_rules.md`（图前图后各要一段解释、LaTeX 排版禁忌、
摘要页数与版面要求）。这三份是 paper 步的必读，不是可选项。

跳步条件：某章已有正文、且其数字来源（`RESULTS.md` 行号）未变、`writing_check.sh` 有本轮通过记录 →
可跳过重写该章；闸必须在本步结束时整体重跑一次。

## 执行步骤

1. **确认模板与骨架**：题面指定竞赛 → 查 `assets/templates/` 对应目录（实际 16 个目录，含 `default`），
   按上表建 `sections/`。模板的 `sections/` 已有**占位骨架**（标题+占位正文），可以复制过来再逐章替换，
   但**必须替换掉占位文字**（`verity`/`verify` 步会把占位符判为硬错误）。格式硬要求读
   `assets/rules/cumcm_2026_format.md`（国赛）或 `assets/rules/huawei_cup_paper_contract.md`（华为杯）。
2. **建 `paper/main.tex`**：preamble 只放模板要求的宏包与字体；`\begin{document}` 后先封面（用户图复刻或
   `\maketitle`），再 `\input{sections/...}` 逐章。**不要写 `\tableofcontents`**（国赛禁止目录）。
3. **摘要最后写，且必须自洽**：开头 1–2 句交代场景与总体思路；**每问独占一段并以"针对问题一/二…"开头**；
   每段回答：解决什么问题、用什么具名方法、得到什么数值结果及误差/对比/检验结论；结尾段可选。
   写法与加粗纪律读 `assets/rules/abstract_writing_contract.md`（加粗只标核心方法/最终数值/关键结论，
   导航词不加粗；字数与丰满度是写作建议，不是硬指标）。
4. **逐章写正文**：每问按"问题分析 → 模型建立（方程/约束/假设）→ 求解（算法四块：为什么用、实际怎么算、
   结果怎么来、为什么可信）→ 结果与检验 → 图表解读"组织。求解过程写本题的符号与真实参数，不贴整页
   通用伪代码（读 `assets/rules/solver_procedure_writing.md` §二）。机理题读
   `assets/rules/mechanism_derivation_writing.md`。
5. **所有数字来自 RESULTS.md**：正文每个数值标注来源（`RESULTS.md` 的哪条 / `figures/*_results.json` 的哪个键）。
   查不到的写 `AUTHOR_INPUT_NEEDED + 原因`，**不许估**。四舍五入与单位必须与台账一致。
6. **嵌图嵌表**：图用 `\includegraphics` 引用 `figures/` 下的 PDF，尺寸**照 `latex_includes.tex` 的取值**，
   不要擅自改大（竖长图会被撑满整页）。图表前后必须有实质解释（这张图证明了什么），不是"如图所示"。
   宽表/长表用 `table_slim.py` 瘦身，完整表进附录。
7. **假设与符号各归其位**：假设只写"为建模做的、不确定的现实简化"，不写参数表与求解器描述；符号说明是
   "一句引导 + 一张完整表"，表后不接长段正文（`assumption_layout_check.py` / `symbol_layout_check.py` 会查）。
8. **文风**：只对读者说话。不写"本文档""流水线""质检""口径""闸""产物"等内部工程语汇，不自我否定、
   不写实验流水账（读 `assets/rules/human_competition_paper_style.md` §1、§7）。
9. **AI 使用声明**：按 `assets/rules/ai_disclosure_rules.md` 的唯一执行方式写；模型、日期、用途只能来自
   用户确认的真实记录，禁止随机补写；AI 工具不得混入学术参考文献。
10. **跑闸**（见下）修到 0；把真实输出摘要写进 `RESULTS.md` 或 `paper/README.md` 的自查记录。
11. **交接口给第 7 步**：产出可编译的源树（`main.tex` + `sections/` + `references.bib` + `figures/`），
    第 7 步只做编译合规与格式收尾，不再重写内容。

## 质检闸

本步 12 个脚本，参数各异：

| 脚本 | 真实调用 | 退出码要点 |
|---|---|---|
| `writing_check.sh` | `bash tools/writing_check.sh paper`（可选第二参数 `--supplemental`：只跑编译闸没覆盖的项） | 0 = 通过；1 = 有 FAIL 项；**3 = 有检查不可用**（缺子脚本/Python/崩溃）。它依次调 `writing_source_check.py`、`figure_narrative_check.py`、`modeling_tex_policy.py check`、`assumption_layout_check.py`、`symbol_layout_check.py`、`abstract_emphasis_check.py`、`human_paper_style_check.py`、`ai_tell_check.py`；输出 `[CHECK_UNAVAILABLE] … do not rewrite the paper for a tool error` 表示工具问题而非稿件缺陷 |
| `writing_source_check.py` | `python tools/writing_source_check.py paper`（**唯一参数是 paper 目录**） | 0 = 无结构性错误；1 = 有 FAIL；3 = 文献检查未完成（`[CHECK_UNAVAILABLE]`）。无活跃 TeX 源时打印 INFO 并退 0（= 没查） |
| `ai_tell_check.py` | `python tools/ai_tell_check.py --source-format latex`（可给具体文件；`--strict` 把空话套话也计入失败） | 0 = 无阻断项（可有措辞建议）；1 = 流程状态残留或 `--strict` 下未过；**2 = 没找到正文（跳过，不是通过）** |
| `human_paper_style_check.py` | `python tools/human_paper_style_check.py paper --source-format latex` | 0 = 无高置信度缺陷（可能有 WARN）；`--strict-layout` 才把文风建议算进失败（自动流程不用） |
| `abstract_emphasis_check.py` | `python tools/abstract_emphasis_check.py paper --source-format latex`；要看真实分页加 `--compiled --pdf paper/main.pdf` | 0 = 摘要关键检查通过（加粗/字数偏差仅 WARN）；1 = 内容或最终产物检查未通过（含"未定位到摘要""疑似占位摘要"） |
| `assumption_layout_check.py` | `python tools/assumption_layout_check.py paper` | 0 = 假设节是"面向论文的简洁陈述"；1 = 写成了参数清单/求解描述/结果段落 |
| `symbol_layout_check.py` | `python tools/symbol_layout_check.py paper` | 0 = 一句引导 + 完整符号表；1 = 表后残留约束正文/过渡段 |
| `bib_authenticity_check.py` | `python tools/bib_authenticity_check.py --bib paper/references.bib`（`--online auto|0|1`、`--sample N`） | 0 = 通过（可能 WARN）；1 = HARD FAIL（检索留档对不上 / DOI 确证 404）；**2 = 无 .bib 可查（跳过）**。无 DOI 本身不是失败 |
| `table_slim.py` | `python tools/table_slim.py paper`（**参数是 paper 目录**，会原地改写并往附录追加完整表） | 无标准退出码契约；改动后必须重跑 `writing_check.sh` 复核，别把它当"过闸工具" |
| `latex_typography_check.py` | `python tools/latex_typography_check.py paper` | 0 = 通过；1 = 发布阻断项（误用下划线、CJK 字体替换）；**2 = 没有 TeX 源** |
| `pdf_page_density_check.py` | `python tools/pdf_page_density_check.py paper/main.pdf`（**参数是 PDF**，编译后才有效；竞赛论文不加 `--academic`） | 0 = 无近乎空白的正文页；**1 = 有仅一行孤立文字的空页，或缺 PDF**（实测缺 PDF 也是 1，不是 2）。它属 compile 步名单，本步只在 PDF 已存在时借用来提前发现空页 |
| `normalize_cjk_quotes.py` | `python tools/normalize_cjk_quotes.py paper/sections/*.tex`（先 `--dry-run` 看，再真跑） | 0；无参数退 1 并打印用法。它只规范中文正文的直引号，不动代码/数学/命令 |

失败怎么修：判"是稿件问题还是工具问题"是第一件事——`[CHECK_UNAVAILABLE]`/Traceback 属工具，修环境；
FAIL 项按定位改内容（摘要缺某问就补段、加粗缺就补真实重点、假设写成参数表就拆到符号/数据段）。
`ai_tell_check.py` 报内部语汇 → 换成读者语言，不是删句子。

不可用怎么办（**不可用 ≠ 通过**）：退出码 2/3 一律记"本轮不适用/检查未完成"，不得标通过；
不得为了清空 WARN 另写临时正则脚本重复设门；同一份未改动文件不重复跑同一检查。退出码语义以各脚本
docstring 为准，不套统一 0/1/2/3，由 `lib/gates.js` 解释。

## 失败处理

| 分类 | 表现 | 处置 |
|---|---|---|
| 真缺陷 | 章节缺失/顺序错、占位符残留、数字与 RESULTS 冲突、图片路径不存在、摘要未定位、引用条目不存在 | 改正文/补条目，重跑闸 |
| 需补证据 | 某数值查不到出处、文献无 DOI 也未标 `[VERIFY]`、图表后解释不足 | 回 `RESULTS.md`/检索留档补证；补不到就写 `AUTHOR_INPUT_NEEDED` 并说明 |
| 检查不可用 | 退出码 3、`[CHECK_UNAVAILABLE]`、缺 Python/子脚本、视觉工具缺失 | 修环境后只重跑该条；不得改稿迎合工具错误 |

- 内容与建模结论冲突：回第 2/3 步定性，写清冲突点；**不许在摘要里把矛盾说圆**。
- 章节结构必须动（题面子问题数变了）：回第 1 步确认问题数，再重排章节，不要留两套标题。
- 反复修不过：报告"脚本 + 定位 + 判据出处"，不要无改动重跑刷码。

## 禁止

- 禁止 include 模板目录下的封面文件（cover/title）；没有用户封面图时禁止自行编一个。
- 禁止写 `\tableofcontents`/图目录/表目录（国赛明确禁止）。
- 禁止编造任何数值、实验、文献；查不到就写 `AUTHOR_INPUT_NEEDED` + 原因。
- **⛔ 禁止把论文写成 Word / `.docx` / `.doc`。** 本插件只产出 LaTeX（`paper/main.tex` → `paper/main.pdf`）。
  用户要 Word 时直说本插件产出 LaTeX，让他选"继续 LaTeX"或"换预设走 Word 链路"，**不许静默改格式**。
- **⛔ 禁止让 `figures/` 里有图未被引用。** 有图未引用 = 阻断，交稿前必须 `orphan_figure_check.py` 退出码 0。
- **⛔ 禁止用 `.png` 当进 LaTeX 的图。** 矢量 PDF 优先；`\includegraphics{figures/xxx.pdf}`。PNG 只用于
  Word 路线（本插件不走那条路），或确实必须位图时（照片/热力图栅格）在报告里写明理由。
- 禁止把内部工程语汇（质检、闸、口径、流水线、产物、prompt、TODO、PLACEHOLDER、待补充）写进正文。
- 禁止只报数不解释、只贴图不分析、用图的张数替代推导。
- 禁止擅自改图的 width/height（照 `latex_includes.tex`）。
- 禁止把假设节写成参数清单，或把符号表写成第二篇建模正文。
- 禁止防御性写作（自我否定、实验流水账、"本文不足之处"式自审）；依 `assets/rules/human_competition_paper_style.md` §1。
- 禁止把 AI 工具塞进学术参考文献；声明格式不许自创。
- 禁止拿退出码 2/3 当通过，或大段抄袭判据原文而不按节引用。
