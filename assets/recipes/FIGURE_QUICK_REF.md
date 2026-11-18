# Figure Quick Reference (auto-extracted)
Read this BEFORE writing any figure script.

<selection_priority>
### Selection priority: match data shape, not visual novelty

Choose the figure type that best communicates your data, not the fanciest one available. The decision order is:

1. **First check the "By data shape" table below** — match your data characteristics to the recommended figure type
2. **If multiple options fit**, prefer the one your target audience (competition judges, reviewers) will instantly understand
3. **Use advanced recipes** (Lollipop, Dumbbell, Waterfall, SHAP, etc.) when they genuinely add information that basic charts cannot show — e.g., Waterfall shows incremental contribution, SHAP shows feature direction
4. **Use basic recipes** (grouped bar, line, scatter) when they are the clearest way to present the data — a well-made grouped bar chart is better than a confusing Bump chart

A paper needs visual variety — mix basic and advanced charts. A paper with ALL advanced charts looks like it's trying too hard. A paper with ALL bar charts looks monotonous. Balance is key.

Repeated comparable experiments may reuse the same chart type and encoding. Do not force a new chart type merely to satisfy a quota; vary layout only when the scientific relationship warrants it.
</selection_priority>

### By data shape

| Data characteristic | Best figure type | Recipes file | Avoid |
|---|---|---|---|
| ≤3 methods × 1-2 metrics | Three-line table | — | Any chart — too few data points for a meaningful figure |
| 4+ methods × 1 metric | Lollipop Chart or Grouped Bar | advanced #1, basic #1 | — |
| A vs B (2 methods, multiple metrics) | Dumbbell Chart | advanced #2 | heatmap — 2 rows looks like a traffic light |
| A vs B vs C (3-5 methods, multiple metrics) | Grouped Bar Chart or Radar chart | basic #1, competition #5 | — |
| Methods × Metrics matrix (≤5×5) | Method Comparison Heatmap or Grouped Bar | advanced #16, basic #1 | — |
| Methods × Metrics (show trends across metrics) | Parallel Coordinates | advanced #17 | multiple separate charts |
| Methods × Metrics matrix (>5×5) | Heatmap with values | basic #5 | — |
| Methods × Datasets ranking | Bump Chart or Grouped Bar | advanced #4, basic #1 | — |
| Before/after comparison | Dumbbell Chart or Grouped Bar | advanced #2, basic #1 | — |
| Before/after (paired samples) | Paired Dot Plot | advanced #22 | grouped bar (hides individual variation) |
| Relative to baseline (±%) | Diverging Bar Chart | advanced #20 | grouped bar (doesn't show direction clearly) |
| Two-group mirror comparison | Back-to-Back Bar Chart | advanced #21 | — |
| Multi-model statistical comparison | Taylor Diagram | advanced #19 | separate RMSE/R²/StdDev bar charts |
| Distribution comparison (5-15 groups) | Ridgeline Plot | advanced #23 | multiple histograms (wastes space) |
| Distribution comparison (2-4 groups × categories) | Grouped Violin Plot | advanced #24 | box plot (hides distribution shape) |
| Module contribution (ablation) | Waterfall Chart | advanced #6 | bar chart |
| Time series (1-3 lines) | Line plot with CI band | basic #3 | — |
| Time series (4+ lines) | Small multiples (subplot grid) | basic #12 | spaghetti plot |
| Distribution (1 group) | Violin + strip | basic #11 | histogram |
| Distribution (2-5 groups) | Rain Cloud Plot | academic #4 | box plot |
| Proportion/composition | Donut Chart or Stacked Area | basic #6, #8 | pie chart |
| Correlation matrix | Heatmap + dendrogram | advanced #14 | plain heatmap |
| 2D scatter + relationship | Scatter + regression + R² | basic #4 | — |
| 2D joint distribution (large N) | Hexbin + marginal histograms | competition #24 | plain scatter (overplotting) |
| 2D joint distribution (small N, clusters) | KDE contour + marginal density | competition #25 | plain scatter |
| 2D relationship + distribution | Scatter + regression + marginal density | competition #26 | scatter without marginals |
| High-dim features | t-SNE/UMAP scatter | academic #2 | — |
| 3D clustering results (3 features) | 3D scatter + centroids | competition #27 | 2D scatter (loses dimension) |
| Multi-criteria evaluation | Radar chart | competition #5 | — |
| Feature importance | SHAP Summary Plot | advanced #7 | horizontal bar |
| Classification result | Confusion matrix | competition #10 | — |
| Binary classifier comparison | ROC + AUC | competition #11 | — |
| Probability reliability | Calibration Plot | advanced #11 | — |
| Sensitivity (single-param sweep, rank drivers) | Tornado Chart (barh sorted by range) | competition #2 | grouped bar (loses ranking) |
| Throughput/flow loss per stage | Sankey Diagram | advanced #5 | stacked bar (hides chain) |
| Two-factor response / error propagation | 3D Surface + projected contour | competition #6 | heatmap (loses magnitude) |

### By problem domain (competition)

| Problem type | Recommended figures | Recipes |
|---|---|---|
| Optimization (GA/PSO/SA) | Convergence curve + 3D surface + Pareto front | comp #1, #6, #3 |
| Scheduling/routing | Gantt chart + Network path | comp #15, #16 |
| Classification/clustering | Confusion matrix + ROC + 3D cluster scatter | comp #10, #11, #13 |
| Regression/prediction | Prediction vs Actual with CI band + Error Rain Cloud + Multi-step decay + Model accuracy heatmap | empirical #12, #14, #16, #13 |
| Sensitivity analysis | Tornado chart + Contour + 3D surface | comp #2, #14, #6 |
| Spatial data | China province choropleth + Spatiotemporal matrix | comp #7, #18 |
| Multi-objective | 2D Pareto + 3D Pareto surface | comp #3, #19 |
| Factor decomposition | Waterfall chart | comp #20, advanced #6 |

### By problem domain (academic/empirical)

| Paper type | Recommended figures | Recipes |
|---|---|---|
| DID/causal inference | Parallel trends + Event study + Placebo | empirical #2, #3, #4 |
| Regression analysis | Forest plot + Heterogeneity forest + Marginal effects | empirical #1, #10, #15 |
| Prediction/forecasting | Prediction with CI band + Error Rain Cloud + Multi-step decay + Model heatmap | empirical #12, #14, #16, #13 |
| Deep learning | Training curves + Attention map + t-SNE | academic #3, #6, #2 |
| Model comparison | Grouped Bar + Method Comparison Heatmap + Radar | basic #1, advanced #16, comp #5 |
| Hyperparameter tuning | Sensitivity grid + 3D loss landscape | academic #7, #8 |
| Meta-analysis | Forest plot + Funnel plot | empirical #1, advanced #12 |
| Survival analysis | Kaplan-Meier curve | advanced #9 |
| Genomics/omics | Volcano plot + Cluster heatmap | advanced #10, #14 |
| Method agreement | Bland-Altman plot | advanced #8 |

### Anti-patterns (check before generating — but use judgment)

Not every "upgrade" is appropriate. Check this table, but choose based on clarity for your audience.

| ❌ If you were going to use... | ✅ Consider this instead | Why | When to upgrade |
|---|---|---|---|
| Single-metric bar chart for ranking | Lollipop Chart | Less visual noise for pure ranking | When showing 5+ items ranked by one metric |
| Horizontal bar for feature importance | SHAP Summary Plot | Shows direction + magnitude | When you have SHAP values available |
| Bar chart for ablation | Waterfall Chart | Shows incremental contribution | Always — waterfall is strictly better for ablation |
| Bar chart for before/after (2 groups) | Dumbbell Chart | Shows direction and magnitude of change | When comparing exactly 2 conditions |
| Plain box plot | Rain Cloud Plot | Distribution shape + box stats + raw data | When sample size > 20 and distribution shape matters |
| Pie chart | Donut Chart | More modern, less visual distortion | Always |
| Plain heatmap | Heatmap + dendrogram | Adds clustering structure | When row/column ordering matters |
| Stacked bar (non-temporal) | Sankey Diagram | Shows flow direction | When data represents flow/routing |
| RdYlGn colormap | coolwarm or YlOrRd | Red-yellow-green = traffic light | Always |

**Keep using grouped bar chart when:**
- Comparing 3-5 methods across 2-5 metrics (this is what grouped bar charts are designed for)
- Your audience is competition judges or non-specialist reviewers who expect familiar chart types
- The data has clear, discrete categories on the x-axis
- You already have too many advanced charts in the paper and need visual variety

**Keep using line chart when:**
- Showing trends over time or continuous x-axis
- Comparing convergence curves or training progress
</figure_selection_guide>
### ⛔ 颜色使用通用规则

**数据颜色**（柱子、线条、散点等）：必须用 `PALETTE[i]` 或 `PALETTE_LIGHT[i]`，不要硬编码 hex 颜色。
**语义颜色**（上升/下降/中性等）：用 `COLORS['up']`、`COLORS['down']`、`COLORS['neutral']`，不要硬编码 `#27ae60` 或 `#e74c3c`。
**辅助颜色**（必要网格线/文字/语义标注框）：用 `COLORS['grid']`、`COLORS['text']`、`COLORS['bg_box']`；无信息作用的装饰不添加。
**渐变起点**：用 `_lighten(PALETTE[0], 0.6)` 而不是硬编码 `#b0c4de`。

这样切换配色方案（journal/soft/npg/colorblind）时，所有颜色自动跟随。

配方代码中的硬编码颜色是历史遗留，写新代码时用上述变量替代。

### ★★ 图表质量跃升清单（想让图"专业耐看"，先过这 6 条——建议而非强制）

同一套 `setup_style()` 下，图的档次差别几乎全来自下面 6 条，而**不是**图内文字多少。经对 94 张真实竞赛图的逐图核对，高分图与平庸图的差距集中在这里。**按题目实际需要挑用，不要为凑指标硬加**：

1. **只合并需要同步比较的 panel**：共享样本、尺度或论证链的 2–4 个 panel 可以并陈（如“主结果 + 残差诊断”）；没有直接比较关系的内容应拆图。按论文最终宽度检查，任一 panel 需要缩字、堆图例或塞解释句才能放下时就拆开。单 panel 并不低级，信息边界清楚比数量多更重要。
2. **判据可视化——把"该不该越界"画出来**：有阈值/上限/约束/合格线时，画一条 `axhline`/`axvline`（虚线 + 线旁短标签），让读者直接看到"实测离限还有多远"。这是"有判据"和"只有一堆曲线"的分水岭。
3. **表达不确定性**：有多次重复/置信区间/误差范围时，用 `fill_between` 画置信带或 `errorbar` 画误差棒，不要只画一条均值线。一条光溜的线读者无法判断可信度。
4. **图型跟着数据形态走，别一律折线柱状**：三维响应面用 `plot_surface`、分布形态用小提琴/Rain Cloud、密集散点用 `hexbin`、流向用桑基、排序驱动因子用 Tornado（见上方决策表）。**只会 plot/bar/scatter 是平庸图最明显的信号。**
5. **色彩层次用派生色**：同族深浅用 `_lighten(PALETTE[i], 0.5)` 做填充/次要元素，主色留给主体。比"每条线换一个色相"更高级、更像期刊图。
6. **图层次序 `zorder`**：网格/参考带在底（`zorder=0-1`）、数据在中（`2-3`）、标注在顶（`4+`）。不设 zorder 时数据可能被网格线或填充压住。

**配套的两条工程习惯**（能明显减少返工）：
- **共用引导模块**：图多于 5 张时，建一个 `figures/_figbase.py` 放公共内容——JSON 载入、指标口径函数（如 `rel_err`/`acc90`，**与建模阶段口径一致**避免各图各算导致论文数字打架）、`log_floor(vals)` 函数（对数轴零值地板：真值为 0 时用它占位并单独标注，**禁止静默丢点**；⛔ 地板要**按各图真实数据下界现算**（最小正值的 1/10），**别写死 `1e-18` 这类极小常量**——会把对数轴撑到 6+ 个数量级、图边一大片空白；也别用写死的 EPS 把很小的真实正值当 0，只有真正的 0 进地板，详见技法 11）、中文缺字替换（雅黑缺 `⛔✔⚠ν̈` 等字符，PDF 里会渲染成空白方框，统一过一个 `cn()` 函数替换）。各 `gen_fig_*.py` 统一 `from _figbase import ...`，避免几十份脚本重复样板。
- **每个脚本写文件级 docstring**：开头用三引号写明「本图讲什么 + 每个 panel 是什么 + 数据来源哪个 JSON + 关键数值」。这不是形式主义——写的过程会迫使你先想清楚"这张图要让读者看到什么"，是"先想再画"和"边画边凑"的分界。有余力时连版式一起写（如"原生宽 8.2in，正文按 0.98\textwidth 引用 → 缩放约 0.75，最小字号上页 ≥6pt"），能提前避免"缩到页面上字看不清"。

⛔⛔ **和下面「图内文字最小化」的关系（别搞反）**：减的是解释性文字，不是数据证据。信息由适合本题的 panel、判据线、置信带，以及图前后的正文解读承载；简短 caption 只负责说明图是什么。不要为了少字删掉论证所需的数据层，也不要把无关层包装成“信息密度”。

### ⛔ 工程卫生（保证"图是可信的工程产物"）
- **数值/常数从真实来源读**：坐标、阈值、统计量、每个 bar 的高度应来自计算结果或数据文件（如 `results.json`、`df`），不要在绘图脚本里凭空写死来路不明的数字。图里的每个数字都要对得上正文。
- **连续 colormap 优先走 PALETTE 派生**：需要连续色阶时（热力图、3D surface、密度图），优先 `LinearSegmentedColormap.from_list(..., [_lighten(PALETTE[0],0.7), PALETTE[0]])`；少用硬编码 `cmap='viridis'/'YlOrRd'`（与随机配色不同步），`jet` 有感知误导不要用。
- **异量纲隔离，别强行同轴**：单位/量级差异大的量（如"时间 s"和"百分比 %"）不要塞进同一个 Y 轴。用双轴 `ax.twinx()`（各自标注单位）或拆成上下 panel。同轴混画不同量纲会让读者误判相对大小。
- **图能独立复现**：脚本从数据到 `save_fig` 一条龙跑通，不依赖手动改数或某次交互状态；交付前顺手清掉调试残留（`plt.show()`、被注释掉的整段旧画法）。

### 柱状图（Bar Chart）
