---
name: mathlab-figure
description: 数据图（第四步）—— 用 plot_utils 的统一风格把已落盘的结果画成矢量图，过图表代码闸与 PDF 印刷质量闸。产出 figures/*.pdf 与 figures/latex_includes.tex。
---

# 数据图

只有**数据图**（结果由第 3 步算好并落盘）属于本步。流程/架构图是第 5 步，不要在这里画。
判据、配方都在仓库里，先"去读哪一节"再动手，不要凭审美创作。

命令在工作区根目录执行；Windows 的 bash 用 `C:\Program Files\Git\bin\bash.exe`（系统默认 `bash.exe` 是
WSL relay，跑不了 `figure_check.sh`）。`figure_check.sh` **不接受参数**，靠当前目录找图。

## 必须产出

| 路径 | 内容 | 机器判定标准 |
|---|---|---|
| `figures/gen_fig_*.py` | **数据图**出图脚本，命名必须是 `gen_fig` 前缀（闸按此 glob 找脚本）；非数据图脚本不许用这个前缀，见下节 | 每个脚本含 `setup_style` 调用、引用 `PALETTE`、无 `plt.title` |
| `figures/*.pdf` | 正文用的矢量图 | PDF 可解析、字号/边界/对比度过 `figure_pdf_quality_check.py` |
| `figures/*.png`（可选） | 视觉审查与 Word 交付用位图 | 与 PDF 同源同版 |
| `figures/latex_includes.tex` | 每张图的 `\includegraphics` 片段（width/height 由脚本算） | 每张被正文引用的图都有一条记录 |
| `figures/*_results.json` | 制图所用的数据来自第 3 步，不重算 | 与 `RESULTS.md` 一致 |

图与正文的关系：图内**不放整图标题**，标题只由 LaTeX `\caption` 管；面板标签用 `ax.set_title('(a)…')`
是合法的。图内只放轴标签、刻度、图例、面板标号与极少量必要短锚点；成句说明写进正文。

### `gen_fig*` 是"我是数据图"的声明（命名分界）

`figures/gen_fig_*.py` 这个前缀不是随便起的：`figure_check.sh` 用它 glob 出本步要检查的脚本，
**名字带 `gen_fig` 就等于向闸声明"这是 matplotlib 数据图"**，闸随即按数据图规则查
（`setup_style` / `PALETTE` / 无 `plt.title` / 配色 / 布局）。

由此得出两条硬分界：

| 这类图 | 该走哪一步 | 该叫什么名、产出什么 |
|---|---|---|
| **数据图**（趋势/分布/误差/对比，数据来自第 3 步落盘结果） | 第 4 步 figure | `figures/gen_fig_*.py`，必须真含 `setup_style` + `PALETTE` + `save_fig` |
| **流程图 / 架构图 / 技术路线图** | 第 5 步 diagram | `.drawio` 或 `.tikz`/`.tex`（见 `skills/diagram/SKILL.md`） |
| **用 Python 画的示意图/框图**（graphviz、matplotlib 画方框箭头等，非数据图） | 归 diagram 步（或正文），**不属于本步** | 文件名**不要以 `gen_fig` 开头**（如 `build_flowchart.py`），输出仍可放 `figures/`，并在产出清单里注明"这是示意图，非数据图" |

**遇到 `missing setup_style` 时先判归类，再判缺陷**：如果报错的那个 `gen_fig_*.py` 本就不是数据图
（只 import pandas、输出 HTML、全文没有 matplotlib），那是**命名归类错误，不是图缺陷** ——
按上表改名并移到正确的步，**不要**给它硬塞一套 matplotlib 样板去迎合闸。反过来，真正的数据图
不许为了逃避检查而改名躲开 `gen_fig*`。

**不要给非数据图脚本加注释冒充 `setup_style`/`PALETTE`**：闸已具备旁路/剥注释检测，注释里写这些
字样不会让它通过，只会把"命名错放"变成"有意欺骗检查"。正确出路是改名归类，不是伪装。

跳步条件：某张图的 PDF 已存在、源脚本未改、且 `figure_pdf_quality_check.py --only <该图>` 与
`figure_check.sh` 都有本轮通过记录 → 可跳过重画，但闸必须重跑。

## 执行步骤

1. **先定清单**：从 `PROBLEM_ANALYSIS.md` / `MODELING_REPORT.md` 的 `FIGURE_MANIFEST`
   区块读出"数据图"部分（`python tools/figure_manifest.py` 列出应画图名，`--drawio` 列的是第 5 步的
   流程/架构图）。清单与建模报告的可视化方案必须对得上，缺图或超编都要说明。
2. **选配方**：按图型查下表，去 `assets/recipes/` 里读**对应编号章节**，抄结构改数据，
   **不要自创风格**（5 个配方文件共 109 个编号章节，都是真实比赛/期刊验证过的版式）。

   ### 竞赛高频图型 → 配方编号索引

   | 你要画什么 | 去哪找 | 章节 |
   |---|---|---|
   | **收敛曲线**（优化/迭代类必画） | `figure_recipes_competition.md` | §1 |
   | **灵敏度/Tornado**（灵敏度分析必画） | `figure_recipes_competition.md` | §2 |
   | **Pareto 前沿**（多目标优化必画） | `figure_recipes_competition.md` | §3 |
   | **预测值 vs 实际值 + 残差分布**（预测题必画） | `figure_recipes_competition.md` | §4 |
   | **雷达图**（多方案/多指标对比） | `figure_recipes_competition.md` | §5 |
   | **3D 曲面**（目标函数地形） | `figure_recipes_competition.md` | §6 |
   | **中国省份地图**（含地理数据时） | `figure_recipes_competition.md` | §7 |
   | **残差诊断四合一**（回归题必画） | `figure_recipes_competition.md` | §8 |
   | 分组/堆叠柱状图 | `figure_recipes_basic.md` | §1 / §2 |
   | 折线（渐变填充+极值标注） | `figure_recipes_basic.md` | §3 |
   | 散点 + KDE 等高线 + 边际密度 | `figure_recipes_basic.md` | §4 |
   | 热力图（聚类树+下三角遮罩） | `figure_recipes_basic.md` | §5 |
   | 环形图 / 面积图 | `figure_recipes_basic.md` | §6 / §8 |
   | **Rain Cloud**（分布对比，替代箱线图） | `figure_recipes_basic.md` §7 或 `academic.md` §7 | — |
   | 棒棒糖 / 哑铃 / 斜率 / 凹凸图 | `figure_recipes_advanced.md` | §1–§4 |
   | 桑基图 / 瀑布图 | `figure_recipes_advanced.md` | §5 / §6 |
   | **SHAP 特征重要性**（机器学习题必画） | `figure_recipes_advanced.md` | §7 |
   | Bland-Altman 一致性 | `figure_recipes_advanced.md` | §8 |
   | 消融实验柱状图 / 训练曲线 | `figure_recipes_academic.md` | §1 / §2 |
   | t-SNE / UMAP 降维 | `figure_recipes_academic.md` | §3 |
   | 注意力热力图 / 超参灵敏度 | `figure_recipes_academic.md` | §4 / §6 |
   | 损失地形 3D | `figure_recipes_academic.md` | §8 |
   | Forest Plot / DID / Event Study / Placebo | `figure_recipes_empirical.md` | §1–§4 |
   | 相关性热力图 / 双轴时序 / 残差诊断 | `figure_recipes_empirical.md` | §5 / §7 / §8 |

   **查配方的两种方式**：
   ```bash
   # 方式一：按编号标题搜（推荐，先看目录）
   grep -n '^## ' assets/recipes/figure_recipes_competition.md
   # 方式二：用脚本按主题查
   python assets/scripts/get_recipe.py --list
   python assets/scripts/get_recipe.py <recipe-slug>
   ```
   查到后**读那一节的完整代码**再动手，不要只看标题就开始写。

   ### 可直接运行的成品模板（`assets/scripts/templates/`）

   除配方文档外，这里还有 **11 个可直接跑的成品脚本**（每个 6–16 KB，实际跑通、出 PDF+PNG+SVG）。
   配方文档教你**版式**，这些模板给你**能跑的实现**——复杂图型优先用模板改数据，不要从零写：

   | 脚本 | 画什么 | 什么时候用 |
   |---|---|---|
   | `make_prediction_marginal_grid.py` | 预测值-实际值 + 边际分布网格 | **预测题主力图**（比单张散点信息量大） |
   | `make_cv_roc_ci.py` | ROC 曲线 + 置信区间 | 分类题评估 |
   | `make_multiclass_shap_combo.py` | 多分类 SHAP 组合图 | 机器学习题特征解释 |
   | `make_paired_raincloud.py` | 配对 Rain Cloud | 两组/配对样本分布对比（替代箱线图） |
   | `make_grouped_corr_split_violin.py` | 分组相关性 + 分半小提琴 | 分组数据的关系分析 |
   | `make_grouped_circular_heatmap.py` | 分组环形热力图 | 多组多维对比 |
   | `make_correlation_pairgrid.py` | 相关性配对网格 | 多变量相关性总览 |
   | `make_taylor_diagram.py` | Taylor 图 | 多模型精度对比（气象/预测类经典） |
   | `make_rf_tpe_surface.py` | 随机森林 + TPE 超参响应面 | 超参调优可视化 |
   | `make_nature_chord_diagram.py` | 弦图 | 流向/流量关系（Nature 风格） |
   | `make_urban_park_cooling_combo.py` | 多面板组合图 | 综合结果展示（示例域可替换） |

   **怎么用**：
   ```bash
   # 1) 先看它长什么样（每个脚本自带示例数据，直接跑就出图）
   cd assets/scripts/templates && python make_prediction_marginal_grid.py
   # 输出在 assets/scripts/outputs/（已 gitignore，不会污染仓库）

   # 2) 复制到自己工作区，替换数据段
   cp assets/scripts/templates/make_prediction_marginal_grid.py figures/gen_fig_q1.py
   # 3) 改成项目数据 + 补 setup_style/PALETTE（模板本身是自包含风格，但本插件要求统一调色板）
   ```

   ⛔ **注意两条**：
   - 模板默认输出 `outputs/` 下的 PNG+PDF+SVG 三份；进论文的只用 PDF，PNG/SVG 可删。
   - 模板自带一套配色，**本插件要求统一用 `PALETTE`** —— 复制后把颜色改成 `PALETTE[n]` 并调
     `setup_style()`，否则 `figure_check.sh` 会报硬编码颜色。
   - 模板文件名不要直接改成 `gen_fig_*`（那是数据图脚本前缀，会被闸按数据图规则检查）；
     先改完配色与数据引用，确认符合规范后再改名。

   ### 禁止图内写说明文字（这条进闸）

   图里只准标**数值**或**短锚点标签**（如 `8188.06`、`45%`、`最优解`、`肘部 k=8`）。
   成句的说明、结论、口径（"因此最优取 8 个点"、"样本仅 530 条说明高估"）**一律写进正文**。
   `figure_text_budget.py` 会判违规；轴标签/图例可以 >5 汉字，但不许有句号分号。

3. **统一风格**：每个脚本开头
   `from plot_utils import setup_style, save_fig, PALETTE`（`assets/scripts/plot_utils.py`），
   调 `setup_style()`；颜色一律 `PALETTE[n]` / `COLORS['up'/'down'/'highlight']`；
   收尾 `save_fig(fig, "figures/fig_q1_xxx")`（不带扩展名时自动存 PDF）。
   **不要再设 `font.family`**（会打掉中文回退字体，符号变方框）。
4. **画图并落盘**：数据一律从第 3 步的 `figures/*_results.json` 或 `user_data/` 读，禁止在图脚本里
   重算或硬编码结果数字。多面板共享图例用 `consolidate_shared_legends`；不确定性用 `uncertainty_band`；
   带文字的热力图用 `draw_vector_heatmap`（保证矢量与对比度）。
5. **轴留白**：给 `xlim`/`ylim` 留 padding（如 `ax.set_xlim(-0.12, 1.12)`），数据不许贴边；刻度范围
   窄时显式设 `set_xlim`，别让 matplotlib 给出无意义刻度。坐标轴必须有量名与单位。
6. **布局**：`constrained_layout`/`compressed` 与 `tight_layout`/`subplots_adjust` 只能二选一（混用是 CRITICAL）；
   `figsize` 偏大时用 `set_paper_placement` 声明最终插入宽度，避免整体缩小后字号过小。
7. **每图落一条 includegraphics**：写进 `figures/latex_includes.tex`，再跑 `fig_include_size.py` 按真实
   长宽比与文字密度回填 width/height（竖长的流程图收窄、横图放宽），不要所有图一刀切通栏。
8. **视觉自检**：把 PDF 渲染成 PNG，逐张看轴标签是否截断、图例是否压数据、刻度是否重叠、有无大片空白。
   有视觉模型可用时跑 `data_fig_vision_check.py`；没有就**自己看图**并在 `RESULTS.md` 记明方式，
   不许写"视觉检查通过"而没看。
9. **跑闸**（见下），修到 0；把真实输出摘要写进 `RESULTS.md`/`figures/README.md` 的自查记录。
10. **交接口给第 6 步**：给出 `latex_includes.tex` 与图注建议（一句话说清"这张图证明什么"），
    论文步不重新调尺寸。

## 质检闸

本步 8 个脚本，参数各异：

| 脚本 | 真实调用 | 退出码要点 |
|---|---|---|
| `figure_check.sh` | `cd <工作区根> && bash tools/figure_check.sh`（**不接受任何参数**；按 cwd 找 `figures/gen_fig*.py`） | 0 = 无 CRITICAL（WARNING/UPGRADE 不阻断）；1 = 有 CRITICAL；**3 = 有检查不可用**（例如缺 `figure_text_budget.py`、缺 Python）→ 不算通过。它内部还会调 `figure_text_budget.py figures`，找不到该脚本按 `[CHECK_UNAVAILABLE]` 处理并以 3 退出；该配套脚本由宿主 `lib/gates.js` 负责投放到 `_utils/`，处置见「失败处理」的宿主约定 |
| `figure_pdf_quality_check.py` | `python tools/figure_pdf_quality_check.py figures --paper paper`（可加 `--only fig_q1`、`--referenced-only`） | 0 = 可确定的检查通过；1 = 确定缺陷；**2 = 检查条件不可用（unavailable，可能同时含缺陷）**。docstring 明确：`None`/不可用绝不等于通过 |
| `figure_text_budget.py` | `python tools/figure_text_budget.py figures`；要机器读加 `--json`（**唯一支持 `--json` 的图脚本**） | 0 = 无超长图内文字；1 = 有违规；其他非 1 的非零多为脚本异常。`--selftest` 是它自己的判据自测（56 项），**当前版本实测 55 PASS / 1 FAIL**（`$\varphi_B$=1.5%` 那条短锚点判据放行了应判违规的样本）→ 自测未全过期间，它的判定结论只能当"提示"，不能单独作为图已合格的证据；判它是否该信，先跑 `PYTHONIOENCODING=utf-8 python tools/figure_text_budget.py --selftest`（Windows 控制台默认 GBK，不设该变量会 UnicodeEncodeError 而非真实结果） |
| `fig_include_size.py` | `python tools/fig_include_size.py --figdir figures --latex figures/latex_includes.tex` | 0 = 尺寸已规整；1 = `--strict` 下逻辑框图需回源重排；**2 = 缺 latex_includes.tex 或图目录（跳过不阻塞）** |
| `fig_size_consistency_check.py` | `python tools/fig_size_consistency_check.py --latex figures/latex_includes.tex --paperdir paper` | 0 = 一致；1 = 正文擅自改了图的 width/height；2 = 无据可查（跳过） |
| `figure_manifest.py` | `python tools/figure_manifest.py`（流程/架构图加 `--drawio`） | 0 = 找到 manifest（列表可能为空）；2 = 没有 manifest。**它只列图名，不判完成** |
| `figure_narrative_check.py` | `python tools/figure_narrative_check.py paper`（**参数是 paper 目录**） | 0 = 图表后有实质文字；1 = 有浮动体直接插入无解释。本步图还没进正文，通常在论文步才有效 |
| `data_fig_vision_check.py` | `python tools/data_fig_vision_check.py figures/fig_q1.png --source figures/fig_q1.pdf` | 0 = 通过；1 = 有影响阅读的硬伤；**2 = 没审成（未配置视觉模型/读图失败/调用失败）→ 记为"视觉审查未完成"，绝不当作通过**，也不要反复手动重试 |

关于 `figure_check.sh` 的**真实行为**（不要按想象写规则）：
- 它 `grep -nE 'plt.title|\.suptitle'`，**不剥注释、不剥字符串**：注释里写 `plt.title` 也会报 CRITICAL；
  所以 `figures/gen_fig*.py` 的注释、docstring、字符串里都不要出现这个词（把这条规则讲给人听、
  而不是写进脚本）。
- `ax.set_title` 显式豁免（多子图面板标签是合法写法）。
- 存在性检查（`setup_style`/`PALETTE`/`save_fig`）会展开 `figures/` 同目录的一层本地模块，
  样板抽到 `figures/_figcommon.py` 是允许的。
- `RdYlGn`、`RdBu`/`RdBu_r`、`#1f77b4` 默认蓝、`dark_background` 都是 CRITICAL；硬编码颜色 > 2 处是 CRITICAL，
  ≤ 2 处只给 INFO。
- **它必然返回 3 的一种情形**：它按 `_utils/figure_text_budget.py` →
  `skills/shared-scripts/figure_text_budget.py` → `../skills/shared-scripts/figure_text_budget.py`
  三处找配套检查脚本，**三处都没有就固定退 3**（本机实测：工作区无 `_utils/` 时 `rc=3`，补上
  `_utils/figure_text_budget.py` 后同一份合法脚本 `rc=0`）。该配套脚本的投放由**宿主 `lib/gates.js` 负责**
  （详见「失败处理」的宿主约定）；执行者不必也不得手工造这个 `_utils/` 目录去把码刷绿。
  **`rc=3` 不等于图有问题，也不等于通过**。

失败怎么修：CRITICAL 逐条按提示改（删整图标题、换 `PALETTE`、拆布局系统、去掉红绿灯配色）；
`figure_pdf_quality_check.py` 报字号过小 → 减面板/加宽/合并图例，不要缩字号过闸；
报文字边界冲突 → 用 GridSpec 专用行放图例/色条，而不是把字调小。

不可用怎么办（**不可用 ≠ 通过**）：`figure_check.sh` 的 3、`figure_pdf_quality_check.py` 的 2、
`data_fig_vision_check.py` 的 2 一律记"检查未完成/视觉审查未完成"，保留报错原文，**按宿主结论走**
（见「失败处理」的宿主约定），修好后**只重跑该条**；不要为了让码变 0 去删图、改无关脚本或伪造 `_utils/`。
退出码语义以各脚本 docstring 为准，不套统一 0/1/2/3，由 `lib/gates.js` 解释。

## 失败处理

| 分类 | 表现 | 处置 |
|---|---|---|
| 真缺陷 | `plt.title`、默认蓝、RdYlGn、轴标签截断、图例压数据、数据贴边、字号过小 | 改脚本重画，重跑闸 |
| **命名归类错误** | `CRITICAL gen_fig_xxx.py: missing setup_style()` / `no PALETTE`，而该脚本**本就不是数据图**（只 import pandas、输出 HTML、全文无 matplotlib/plt） | **改名 + 归位，不要给它加 matplotlib 样板**：①改成不以 `gen_fig` 开头的名字（如 `build_flowchart.py`）②按内容移到第 5 步 diagram（或正文）③在该步产出清单注明"示意图，非数据图"④重跑 `figure_check.sh` 复验 |
| 需补证据 | 视觉审查未做、图与结论不对应、缺 `figure_manifest` 规划 | 补看图/补正文说明/回建模补 manifest；不补就明标"视觉未审" |
| 检查不可用 | 退出码 2、视觉模型/`pdffonts` 不可用 | 修环境；不得删图、不得改数据 |

反向也别搞错：**真正的数据图**报 `missing setup_style` 就是真缺陷，按真缺陷修（补 `setup_style()` 与
`PALETTE`），**不许**用改名躲开 `gen_fig*` 让闸看不到它 —— 那是把缺陷藏起来，不是修好它。

### `figure_check.sh` 退 3 的处置（宿主约定，不由执行者自行抉择）

配套检查脚本 `figure_text_budget.py` 的投放由**宿主（`lib/gates.js`）统一负责**，执行者按下面这条约定理解与配合，不要自己另立方案：

1. **投放**：`gates.js` 在调用 `figure_check.sh` 之前，自动把插件自带的 `figure_text_budget.py` 等兄弟模块
   投放到工作区 `_utils/` 下，然后再执行闸 —— 这就是本步退 3 的**正规解法**，正常的建模工作区不该因为这个原因退 3。
2. **已存在且内容不同**：不覆盖工作区现有文件，记一条 **warning** 后继续（尊重用户已有内容）。
3. **工作区不可写**：记 **unavailable**，**绝不记 pass**。
4. **执行者该做的**：看到 `rc=3` + `[CHECK_UNAVAILABLE]` 就当作"本步检查未完成"记录下来，把原始 stdout/stderr
   留档，然后**按宿主结论走**（等 gates 恢复/投放，或由宿主判 unavailable）；**不要**为了把码刷成 0 去手工
   伪造 `_utils/` 内容、改脚本名或改判据 —— 伪造出的绿是假绿，会让后面的图缺陷全部漏过闸。
5. `rc=3` 既不是"图有问题"，也不是"图已合格"：它只说明这条检查没跑成。

- PDF 生成失败或空白：先查字体与后端，再查 `save_fig` 路径；不许改用标题、降低精度糊过去。
- 图与数字对不上：回第 3 步重跑该问，不在图脚本里改数。
- 反复触发同一 CRITICAL：报告"脚本 + 输入 + 该条判据出处"，不要无改动重跑刷码。

## 禁止

- 禁止在任何 `.py`（含注释、docstring、字符串）里出现 `plt.title` / `suptitle` 字样；整图标题只走 LaTeX caption。
- 禁止 matplotlib 默认蓝 `#1f77b4`、`RdYlGn`、`RdBu`/`RdBu_r`、`dark_background`，以及不接 `PALETTE` 的彩色硬编码。
- 禁止数据贴坐标轴（顶天立地）；必须有 padding 的 `xlim`/`ylim`，轴必须有量名与单位。
- 禁止重设 `font.family`（会打掉中文回退字体）。
- 禁止在图脚本里重算结果或硬编码结果数字（数据来自第 3 步落盘文件）。
- 禁止同图混用 `constrained_layout` 与 `tight_layout`/`subplots_adjust`。
- 禁止把整段说明写成 `fig.text`/`ax.text` 长句（进正文），也禁止用图的数量代替分析。
- 禁止用位图 PDF/截图充当矢量图；LaTeX 用 PDF，Word 才用 PNG。
- 禁止把 `figure_check.sh` 的 3、`figure_pdf_quality_check.py` 的 2、视觉审查的 2 当通过。
- 禁止手工伪造 `_utils/` 下的配套检查脚本（或改脚本名、改判据）去把 `figure_check.sh` 的 rc 刷成 0
  —— 配套脚本的投放是宿主 `lib/gates.js` 的职责（见「失败处理」宿主约定）。
- 禁止在本步画流程/架构图（那是第 5 步，且不得复刻数据图）。
- 禁止让流程图/架构图/示意图脚本占用 `figures/gen_fig_*.py` 命名 —— 名字带 `gen_fig` 就是声明自己是
  数据图，闸会按数据图规则查它（见「`gen_fig*` 是"我是数据图"的声明」）。
- 禁止给非数据图脚本加注释/docstring 冒充 `setup_style`/`PALETTE` 去骗过闸（闸有剥注释旁路检测）。
- 禁止把真正的数据图改名躲开 `gen_fig*` glob 来逃避检查（那是隐藏缺陷，不是修好缺陷）。
