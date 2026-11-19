---
name: mathlab-diagram
description: 流程架构图（第五步）—— 画技术路线图、求解流程图、系统/模型架构图，输出可进论文的矢量图。产出 figures/*.drawio 或 figures/*.tex(TikZ) 及其 PDF。
---

# 流程架构图

本步只画**关系图**：技术路线、求解流程、系统/模型架构、依赖与反馈。**不复刻第 4 步的数据图**
（趋势、分布、误差、对比结果必须由真实代码生成），也不为了"显得专业"硬画一张图——一段正文更清楚
时就不画。

引擎三选一、全篇统一，**不许混用**（选哪个由 intake 的 `flowchartEngine` 决定）：
- **DrawIO**：画布手工可控、导出 PDF 方便，适合节点多、需要反复微调的路线图；
- **TikZ**：适合要与正文一致的数学符号、需要精确锚点/辅助线/角度、要求 PDF 内无损缩放与字体一致；
- **HTML+CSS**：排版最自由（多列/图标/分层/流程箭头用 CSS 就够），适合复杂布局与纯黑白线稿风格。

命令在工作区根目录执行；Windows 的 bash 用 `C:\Program Files\Git\bin\bash.exe`。

### HTML 路线怎么做（引擎 = html 时）

⛔ **不要自己拼 chrome 命令**——有三个坑每次都踩，而且踩了不一定看得出来：
1. 默认按 A4 整页打印 → 图被挤在左上角、留一大片空白，或按 CSS 宽度被裁；
2. 字号不换算 → 按 16cm 设计、13px 字号，插进论文后实际只有约 10.5pt（论文图内字号要 8–9pt）；
3. 字体可能落成 Type 3（部分期刊不收）。

插件给了两个脚本，**按顺序用**：

```bash
# 1) 生成纯黑白线稿骨架（四种版式：flow / pipeline / arch / roadmap）
python tools/new_flowchart.py --type flow --title "问题一求解流程" --out figures/flow_q1.html
#    也支持 --list 看版式；--width-cm 改设计宽度（默认 16，应与论文插图宽度一致）

# 2) 渲染成矢量 PDF（自动量内容高度、注入 @page、检查位图与字体）
python tools/html2figure.py figures/flow_q1.html --width-cm 16
#    输出 figures/flow_q1.pdf；默认高度自适应（量测内容后定页，不多留白也不裁切）
#    加 --strict-font 可把 Type 3 当失败（默认只告警，因为 Type 3 能印只是兼容性差）
```

**HTML 路线的硬约束**：
- **只画原始 HTML**，不许在 HTML 里放 `<img>` / `background-image` / base64 图 —— 那会让 PDF 里出现位图，
  `html2figure.py` 会判 CRITICAL（`PDF 里嵌了 N 个位图`）。图里要图形就用 CSS 边框/伪元素/SVG 内联。
- **设计宽度必须和最终插图宽度一致**（默认 16cm ≈ `\textwidth`）。改宽度要同时改 `--width-cm`，
  模板会按比例换算字号。
- 生成后**必须看一遍渲染结果**（`pdftoppm` 转 PNG 或用视觉检查），确认最后一层/最后一个节点没被裁掉。
- Type 3 字体告警不是失败，但要在产出清单里注明；要规避就把 CSS 的 `font-family` 换成系统已装的 TrueType。
- 产物 `figures/*.html` + `figures/*.pdf` 都要留；**HTML 是源文件**，改图改 HTML 再重渲，不要手改 PDF。

### 与第 4 步 figure 的分界（别踩 `gen_fig*` 这个坑）

`figures/gen_fig_*.py` 是**第 4 步数据图专用前缀**：`figure_check.sh` 用它 glob 出数据图脚本，名字带
`gen_fig` 就等于声明"我是 matplotlib 数据图"，闸会按数据图规则要 `setup_style` + `PALETTE`。
所以本步的产物**不要**叫 `figures/gen_fig_*.py` —— 那样会被判 `missing setup_style` / `no PALETTE`，
明明图没问题却卡住。

本步合法的四种产出形态：
1. `figures/*.drawio`（+ 导出 PDF）—— 节点多、要反复微调时首选；
2. `figures/tikz_*.tex`（+ 编译出的 PDF）—— 要与正文公式统一时首选；
3. **`figures/*.html`（+ `html2figure.py` 渲出的 PDF）**—— 复杂布局/纯黑白线稿时首选；
4. 其他用 Python 生成流程图（graphviz、matplotlib 画方框箭头）：可以写，但**文件名不要以 `gen_fig` 开头**
   （用 `build_flowchart.py`、`render_arch.py`），输出 PDF 放 `figures/`，并在产出清单里注明"这是示意图，非数据图"。

反过来：**数据图不许挪到本步来躲闸**。趋势/分布/误差/对比结果必须回第 4 步用真实数据画。

## 必须产出

| 路径 | 内容 | 机器判定标准 |
|---|---|---|
| `figures/*.drawio` 或 `figures/tikz_*.tex` | 图的源文件（选一种引擎） | DrawIO：`drawio_check.py` 无 CRITICAL；TikZ：`tikz_check.sh` / `tikz_structure_check.py` / `tikz_palette_check.py` 通过 |
| `figures/*.pdf` | 进论文的矢量图 | 非空、可被 LaTeX 引入；视觉审查通过（或明确记为未完成） |
| `figures/latex_includes.tex` | 追加本步图的 `\includegraphics` 记录 | 每张图一条，width/height 经 `fig_include_size.py` 规整 |
| 图的"契约"（写在 `FIGURE_MANIFEST` 或源文件注释） | purpose / topology / reading_direction / node_roles / edge_roles / final_width | 至少 purpose 与 topology 写清才动手 |

跳步条件：源文件未改、PDF 存在、且本轮结构检查与视觉审查都有记录 → 可跳过重画，闸必须重跑。

## 执行步骤

1. **先判断该不该画、画哪种**：读 `assets/rules/tikz_rules.md` §1（引擎选择）与 §2（图契约）。
   数据趋势/分布/对比 → 回第 4 步；写实场景/透视 → 不画示意图；纯文本层级无公式无跨层边 →
   可以就用正文或 DrawIO。
2. **定拓扑再选布局**：linear / hierarchy / parallel / loop / network / geometry / causal / matrix，
   按信息拓扑决定方向与层级，不按论文题型套模板。
3. **列图数据**：从 `MODELING_REPORT.md` 的求解路线里抽节点与边（输入 → 处理 → 模型 → 证据 → 输出），
   每个节点一句话、带角色；每条边标数据流/控制流/依赖/反馈。节点数过多就拆图或折叠子过程。
4. **画**：
   - DrawIO：在 `figures/` 建 `.drawio`，导出 PDF（矢量）。节点文字不写整段话；边标签不与线重叠；
     连线不穿越节点。DrawIO 文件必须以 `<mxfile>`/`<mxGraphModel>` 结构保存（`drawio_check.py` 解析 XML）。
   - TikZ：源文件 `figures/tikz_*.tex`，用语义样式令牌（如 `main`/`sub`/`process`/`decision`）
     集中管颜色，不用一堆互不相关的裸 `xcolor` 值；设文字色用 `text=`，**不要**在 `fill=` 之后裸写颜色名
     （会覆盖填充，图例变纯黑块）。
5. **控制阅读密度**：最终栏宽下最下层文字不小于约 8pt；节点高宽够放字；留白对齐统一；
   分支配文字标签；决策节点出口加条件标注。
6. **落 includegraphics**：写进 `figures/latex_includes.tex`，跑 `fig_include_size.py` 按真实长宽比回填宽度
   （竖长的路线图要收窄，否则通栏后高度撑满整页）。
7. **导出 PNG 并逐张看**：文字溢出、节点重叠、连线穿越、布局松散、箭头歧义；发现问题回源重排，
   不要靠缩小字号解决。有视觉模型可跑 `drawio_vision_check.py` / `tikz_vision_check.py`；没有就自己看并记录方式。
8. **跑闸**（见下），修到 0；把真实输出摘进 `figures/README.md` 的自查记录。
9. **交接口给第 6 步**：给出图与图注建议（这张图解释哪一段的方法/路线）。

## 质检闸

本步 6 个脚本，参数各异：

| 脚本 | 真实调用 | 退出码要点 |
|---|---|---|
| `drawio_check.py` | `python tools/drawio_check.py figures/fig_roadmap.drawio roadmap`（第二参数只能是 `roadmap` / `flow` / `generic`） | 0 = 无 CRITICAL；1 = 有 CRITICAL 必须修后重新导出；**参数缺失、文件不存在、类型未知都打印提示并 `sys.exit(0)`** → 0 不证明查过，要看输出里有没有真跑检查 |
| `drawio_vision_check.py` | `python tools/drawio_vision_check.py figures/fig_roadmap.pdf` | 0 = 通过（明确 PASS 且无问题）；1 = 有具体问题；**2 = 没审成（未配置视觉模型/转换或读图失败/同一版本看满次数）→ 记"视觉审查未完成"，绝不当作通过** |
| `tikz_check.sh` | `bash tools/tikz_check.sh figures/tikz_architecture.tex`（**唯一参数是 tex 文件**） | 0 = 无 CRITICAL；1 = 有 CRITICAL，或找不到可用 Python（`CRITICAL: 未找到可用 Python`）；文件不存在时打印"跳过"并退 0 |
| `tikz_vision_check.py` | `python tools/tikz_vision_check.py figures/fig.png --source figures/fig.pdf` | 同三个看图脚本：0 通过 / 1 有问题 / 2 没审成（不算通过）。同版图按文件内容复上次结论，不重复付费 |
| `tikz_structure_check.py` | `python tools/tikz_structure_check.py figures/tikz_x.tex` | 0 = 无 ERROR（可能有需人工看的软警告）；1 = 有高置信度 ERROR（极可能让成品不可读）；参数缺失/文件不存在退 1。它是源码级闸，不是审美裁判 |
| `tikz_palette_check.py` | `python tools/tikz_palette_check.py figures/tikz_x.tex` | 0 = 颜色经语义令牌集中管理；1 = 用一堆无关裸 xcolor 值绕过语义样式。**它不规定色相/饱和度**，黑白、单色、领域色都可以 |

失败怎么修：
- `drawio_check.py` CRITICAL：缺三栏表头/箭头数不足/结构不成图 → 补结构，重新导出 PDF。
- `tikz_check.sh` CRITICAL：裸颜色名覆盖填充、缺语义样式、节点文字溢出 → 改源码重编译。
- `tikz_structure_check.py` ERROR：常见是节点文字过长、缺锚点导致的连线穿节点 → 拆节点/短标签/改锚点。
- 视觉审查 1：按报的具体问题重画该处；不要整图推倒重来。

不可用怎么办（**不可用 ≠ 通过**）：视觉类脚本的 2、缺视觉模型、PDF→PNG 转换失败，一律记
"视觉审查未完成"并写原因，**不许说"视觉检查通过"**；`[CHECK_UNAVAILABLE]` 保留原文，修环境后只重跑该条。
退出码语义以各脚本 docstring 为准，不套统一 0/1/2/3，由 `lib/gates.js` 解释。注意
`drawio_check.py` 在参数不全/文件缺失时退 0，**必须看 stdout 才能判断真的检查了**。

## 失败处理

| 分类 | 表现 | 处置 |
|---|---|---|
| 真缺陷 | 结构 CRITICAL、文字溢出、节点重叠、连线穿越、语义色被绕过 | 回源重排，重新导出、重跑闸 |
| **命名归类错误（上一手留下的）** | 第 4 步报 `CRITICAL gen_fig_xxx.py: missing setup_style()`，而那个脚本其实是流程图（只 import pandas / 输出 HTML / 无 matplotlib） | 接收该脚本：改名去掉 `gen_fig` 前缀（如 `build_flowchart.py`），按本步规范登记为"示意图，非数据图"，再回第 4 步复跑 `figure_check.sh` 确认 rc 归零 |
| 需补证据 | 视觉审查未做、图与正文方法不对应、缺图契约 | 补看图 / 补 purpose 与 topology / 补正文引用 |
| 检查不可用 | 退出码 2、缺视觉模型、PDF 转换失败、缺 Python | 修环境，保留报错；不得把未审标成通过 |

- 图导出失败：先查 DrawIO 导出参数 / TikZ 编译日志，再查字体；不许改成截图位图凑数。
- 无论如何都画不清（节点太多、信息密度过高）：拆成两张图或降级为表，并在正文说明；不要靠缩小字号。
- 同一 CRITICAL 反复出现：报告"脚本 + 源码 + 判据出处"，不要无改动重跑。

## 禁止

- 禁止复刻第 4 步已产出的数据图（趋势/分布/误差/对比），也禁止用示意图代替真实计算结果。
- 禁止把本步的流程图/架构图/示意图脚本命名成 `figures/gen_fig_*.py` —— 那是数据图专用前缀，
  会被 `figure_check.sh` 按数据图规则判 `missing setup_style` / `no PALETTE`（见上文分界）。
- 禁止靠给示意图加 `setup_style`/`PALETTE` 样板或注释来冒充数据图过关；也禁止把真数据图挪到本步躲闸。
- 禁止 DrawIO 与 TikZ 在同一篇论文里混用。
- 禁止图内写整段解释文字或讲解卡片拼贴；节点一句话，解释进正文。
- 禁止仅靠颜色传递语义（灰度打印后必须仍可区分）。
- 禁止把文字色裸写成颜色名紧跟 `fill=`（会把填充刷成纯色块）。
- 禁止用缩小字号/压扁节点来"过"视觉检查。
- 禁止把视觉审查的退出码 2 或 `drawio_check.py` 的参数缺失退 0 当作已通过。
- 禁止把 `assets/rules/tikz_rules.md` 大段抄进本步产物；按节引用。
