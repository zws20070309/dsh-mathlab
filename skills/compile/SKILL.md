---
name: mathlab-compile
description: 编译合规（第七步）—— 用 xelatex 多轮真编译出 PDF，过编译后质量闸与提交格式检查，产出 paper/main.pdf 与提交包。
---

# 编译合规

本步的唯一目标：**把当前源码真的编译成可提交的 PDF，并证明它合规**。编译失败=本步未完成，
不许"交源码了事"，也不许拿旧 PDF 充当新编译产物。

命令在工作区根目录执行。**Windows 上必须用 Git Bash**：`C:\Program Files\Git\bin\bash.exe`
（系统默认 `C:\Windows\system32\bash.exe` 是 WSL relay，`compile_check.sh` / `compile_utils.sh` 跑不起来）。

已在本机核验的编译环境事实：
- `xelatex` 可用（MiKTeX，`xelatex --version` 正常）。
- **`latexmk` 可用**：perl 没进系统 PATH，但 **Git 自带**（`C:\Program Files\Git\usr\bin\perl.exe`）。
  `lib/gates.js` 的 `findGitPerl()` 会自动发现它并只给 compile 类 checker 前置 PATH，
  `probeToolchain()` 实测返回 `latexmk:true, perl:true`。**不要看到系统 PATH 没 perl 就断言 latexmk 不可用**——
  先看 `probeToolchain()` 的结果。
- `pdffonts` / `pdfinfo` / `pdftoppm` 随 MiKTeX 提供，可直接用于字体嵌入、页数与逐页出图检查。

**编译路线（固定策略，两条都要过同一套成功判据）**：
1. **优先 `latexmk -xelatex`**（它自动处理轮数、bibtex/biber 与重跑，最省事）；
2. **若 `latexmk` 真跑失败（例如目标机器确实没有 perl），自动回落到显式多轮 `xelatex`**（配 `bibtex`/`biber` 按需），
   不重试 latexmk、不改判定标准。回落不是降级验收：两条路线都必须通过第 4 步同一套成功判据
   （退出码 0、日志无 `! ` 错误、`Output written on main.pdf (N pages)` 的 N > 0、
   `grep -c 'Missing character'` == 0）。
3. **判断 latexmk 是否可用要用退出码，不要用"PATH 上有没有 latexmk"或"stdout 有没有版本串"**：
   实测缺 perl 时 `latexmk -v` 退出码是 **1**、报错在 **stderr**、stdout 为空——三种判据里只有退出码靠得住。

## 必须产出

| 路径 | 内容 | 机器判定标准 |
|---|---|---|
| `paper/main.pdf` | 由**当前**源码编译出的最终 PDF | 非空字节、页数 > 0、`pdfinfo` 可读、mtime 新于所有被引用的 `.tex`/`.bib`/图 PDF |
| `paper/main.log` | xelatex 日志 | 无 `! LaTeX Error`、无 `Undefined control sequence`、无未解析 `??` 引用 |
| `paper/main.pdf` 字体 | 字体已嵌入 | `pdffonts paper/main.pdf` 每行 emb 列为 `yes`（允许系统标准 14 字体例外，需说明） |
| 提交包 | 按题面要求的文件清单打包（PDF 单个文件，或 PDF + 支撑材料） | 文件齐、命名符题面、体积符题面上限 |
| 自查记录 | 编译命令、轮数、页数、闸输出摘要、未完成项 | 写在 `RESULTS.md` 或 `paper/README.md` |

跳步条件：PDF 已存在且 mtime 新于所有源文件与图、`compile_check.sh` 与 `submission_check.py` 有本轮
通过记录 → 可跳过重编；**但源文件一改，之前记录立即失效**，必须重编。

## 执行步骤

1. **核对源树**：`paper/main.tex`、`paper/sections/*.tex`、`paper/references.bib`、`figures/*.pdf` 齐；
   `\input`/`\includegraphics` 指向的文件都存在（`paper_source_scope.py paper` 打印活跃源清单，只列
   `main.tex` 实际 include 的文件，注释掉的与 `verbatim` 里的不算）。

   **模板必须先有 `sections/` 骨架才能编译（真实约束，别误判）**：`assets/templates/` 下的 **16 个模板
   全部不自带 `sections/` 章节文件**。直接用模板的 `main.tex` 编译，xelatex 首条错误必然是
   `! LaTeX Error: File 'sections/1_restatement.tex' not found`（各模板文件名不同，形态一致），并以
   **exit 1** 结束、不产出 PDF。**这不是模板缺陷，不要改 `.cls`、不要加宏包、不要"修"模板** ——
   正确做法是回第 6 步（paper）按该模板 `\input{sections/...}` 的清单生成章节文件，
   再回到本步编译。已实测：按清单造齐干净章节后同一模板 `EXIT=0`、`Output written … (2 pages)`、
   `Missing character` 计数 0 —— 模板本身是好的。**判据**：看到 `File 'sections/…' not found`
   就停在"缺章节骨架"，不要去改模板或动导言区。
2. **编译前预处理**：`bash assets/scripts/compile_utils.sh paper`
   —— 它先给源码拍快照（`.mh/precompile/<时间>/`），再做正文修正（特殊 Unicode、图片路径、图宽、
   表格、附录代码去指纹等），结束时写改动清单 `CHANGES.md`。**这一步会改你的源码**：
   跑完必须读一遍改动清单，确认没有把手调过的图宽/表内容改坏；改错了用
   `python tools/precompile_guard.py restore <snapshot> [文件]` 恢复。
3. **编译（双路线，按上面"编译路线"策略）**，从 `paper/` 目录执行：
   - **路线 A（优先）**：`latexmk -xelatex -interaction=nonstopmode -halt-on-error main.tex`
     —— 由 latexmk 自己决定轮数并处理 bibtex/biber 与重跑；跑完仍按第 4 步判成功。
   - **路线 B（A 因缺 perl/环境原因失败时自动回落，不重复试 A）**：
     `xelatex -interaction=nonstopmode -halt-on-error main.tex` 连跑**至少 3 轮** ——
     第一轮展开宏与生成 `.aux`，第二轮解析交叉引用与 `\ref`/`\cite`，第三轮确认目录/页码/参考文献稳定。
     若日志里仍有 `Rerun to get cross-references right` 或 `Citation … undefined`，继续加轮直到稳定。
     有 bibtex/biber 需求时按模板走：`bibtex main`（或 `biber main`）后再两轮 xelatex。
   - 两条路线**共用同一套成功判据与同一道后续闸**；不许因为走了回落路线就放宽第 4 步任何一项。
4. **判编译成功**：不只看退出码 —— 本机实测：真错误（`! Undefined control sequence`、`! LaTeX Error:
   Environment … undefined`、缺 `.sty`）都返回 **rc=1**，但**缺字形 `Missing character`、overfull box
   这类问题返回 rc=0 且照样出 PDF**（实测 `考`字缺失时 rc=0、PDF 存在、日志 4 条 Missing character）。
   所以三项都要满足才算过：退出码 0、日志无 `! ` 开头的错误、`Output written on main.pdf (N pages)` 的 N > 0；
   另外 `grep -c 'Missing character'` 必须为 0（有就是字体缺字，肉眼看不出但成品是方框）。
   失败时先看日志第一条 `!` 错误的上下文 30 行。
5. **查产物**：
   `pdfinfo paper/main.pdf` 看页数/页面尺寸；`pdffonts paper/main.pdf` 看字体是否 emb=yes；
   文件字节数非 0 且合理（不是 1 KB 空壳）。
6. **逐页视觉检查**：先 `mkdir -p _tmp/pdf-pages`，再
   `pdftoppm -png -r 150 paper/main.pdf _tmp/pdf-pages/page` 出图（**目录必须预先存在**，否则实测
   报 `Could not write image … ; exiting` 且 rc=1），逐页看：
   空白页/缺页/页数异常、标题页眉页脚被裁、表格越界、图与图注重叠、公式压边、参考文献乱码、
   中英文字体是否 fallback 异常、封面/摘要页结构是否保留。没有视觉能力时，**必须写明"未执行视觉检查"
   及原因**，并至少完成页数/尺寸/非空的程序化检查。
7. **格式合规**：跑 `compile_check.sh`（见闸表），并按所选竞赛规则核对硬要求
   （国赛读 `assets/rules/cumcm_2026_format.md`：A4、页边距、页码位置、无目录、正文页数、电子版首页是摘要页、
   文件体积上限；华为杯读 `assets/rules/huawei_cup_paper_contract.md` §5）。
8. **结果文件合规**（需要交结果文件的题）：`python tools/submission_check.py results`。
9. **打包**：按题面要求的清单打包；确认包内不含内部工作文件（`.mh/`、`.mathlab/`、`code/` 里的临时产物、
   `_tmp/`）。附录需收录源程序时核对论文附录是否真的收录了 `code/` 的全部程序
   （`python tools/code_package_check.py --paper`）。
10. **跑闸**（见下）修到 0；把真实命令与输出摘要写进自查记录。
11. **交接口给第 9 步 verify**：给出最终 PDF 路径、页数、编译轮数、闸结论、已知未完成项。

## 质检闸

本步 5 个脚本，参数各异：

| 脚本 | 真实调用 | 退出码要点 |
|---|---|---|
| `compile_check.sh` | `bash tools/compile_check.sh paper`（**参数是 paper 目录**） | 0 = 全部检查通过；1 = 有 FAIL 项；**3 = 有检查不可用**（缺 Python/源解析失败/vbox 检查不可用）。它检查：PDF 存在、引用、溢出、缺字形、目录策略、摘要、参考文献、未用图、图堆叠、`\title` 是否存在 |
| `compile_source_check.py` | `python tools/compile_source_check.py paper` | 0 = 无结构错误；1 = 有（重复 `\label`、`\input` 指向缺失文件等）。它只查活跃源码，不数行数/字节 |
| `tex_compile_fixes.py` | `python tools/tex_compile_fixes.py unicode-ops paper/sections/*.tex` 或 `python tools/tex_compile_fixes.py symbol-longtable <file>` | 0 = 无需改动或已改；非 0 = 出错**不写文件**。它是编译器（由执行器 assets/scripts/ 下的编译预处理脚本调用）不是检查器，别当成闸 |
| `precompile_guard.py` | `python tools/precompile_guard.py snapshot paper` / `report <snapshot>` / `restore <snapshot> [文件]` / `symbols <文件>` / `drop <命令> <文件>` / `widths-record paper` | 子命令各自返回码；`snapshot` 打印快照目录、`report` 写 `CHANGES.md`。它是留痕与恢复工具，不是通过/不通过闸 |
| `submission_check.py` | `python tools/submission_check.py results`（`spec` 模式在第 1 步用） | 0 = 按 `SUBMISSION_SPEC.json` 逐项符合；1 = 有不符项；2 = 无 `SUBMISSION_SPEC.json`，无从核对 |

失败怎么修：
- `! LaTeX Error: File 'x.sty' not found` → 装宏包或换等价宏包；MiKTeX 可先 `mpm --install=<pkg>`。
- `Undefined control sequence` → 拼写/宏包缺失/需 `\usepackage`；不要 `\def` 一个假命令糊过去。
- 图找不到 → 修 `\graphicspath` 或图路径；注意 `figures/figures/` 双层嵌套（`compile_utils.sh` 会修，但要确认）。
- 缺字形（`Missing character`）→ 换字体或换字符（`√`/`×` 替代 `✓`/`✗`），不要留方框。
- 交叉引用 `??` → 加编译轮数或补 `\label`；不是靠删除引用解决。
- 空页/孤立行 → 调浮动体位置或内容，不要靠 `\newpage` 硬凑。

不可用怎么办（**不可用 ≠ 通过**）：`compile_check.sh` 退 3、缺 Python、缺 `pdffonts` 等一律记
"检查未完成"，保留报错原文，修环境后只重跑该条。**编译失败不许换成"提交源码"**：本步的产出定义就是
PDF；真的编不过就报"未完成 + 第一条错误 + 已尝试的修法"，交回第 6 步或报告人。退出码语义以各脚本
docstring 为准，不套统一 0/1/2/3，由 `lib/gates.js` 解释。

## 失败处理

| 分类 | 表现 | 处置 |
|---|---|---|
| 真缺陷 | 编译错误、PDF 空/页数异常、字体未嵌入、缺字形、表格越界、格式硬要求不符、结果文件不符 | 修源码/数据，重新预处理 + 重编 + 重跑闸 |
| **缺章节骨架**（`File 'sections/…' not found`） | 直接用模板 `main.tex` 编译，xelatex 首错即此、exit 1、无 PDF | **不是模板缺陷**：回第 6 步按该模板 `\input{sections/...}` 清单生成章节文件后再编译；**不要改 `.cls`、不要加宏包、不要动导言区** |
| 需补证据 | 视觉检查未做、页数超限未报告、附录未收录源程序、字体例外未说明 | 补检查/补收录/写明；不得静默放过 |
| 检查不可用 | 退出码 3、缺 Python、缺 pdf 工具、latexmk 缺 perl | latexmk 缺 perl 属"路线 A 不可用"→ 自动走路线 B（显式 xelatex）；其余修环境（用 Git Bash）；保留报错；不得标通过 |

复盘要点：**模板自身是可编译的**（实测补齐章节后 EXIT=0、2 页、缺字形 0）。凡是报"模板坏了/宏包冲突"的结论，
先在"源树是否齐（尤其 `sections/`）"这一层排除，不要从 `.cls` 或导言区宏包顺序下手。

- 编译反复失败且短期修不好：保留最后一份**成功**产物并明确标注"源码 X 之后未编译通过"，
  不要用旧 PDF 冒充新产物，也不要改时间戳。
- 预处理把内容改坏：用 `precompile_guard.py restore` 恢复，再手工做同一处修正，不要盲跑第二遍。
- 页数超硬上限：回第 6 步压缩正文（删重复过程、合并表、缩图），**不许缩字号/压边距/删必要论证**。

## 禁止

- 禁止把 `File 'sections/…' not found` 当成模板缺陷去改 `.cls`、加宏包或调换导言区宏包顺序——
  16 个模板都不带 `sections/`，缺章节是本步的正常前置状态，回第 6 步生成章节文件即可。
- 禁止在排查编译失败时先动模板/导言区；先核对源树（`main.tex` 的 `\input` 目标是否都存在）。
- 禁止跳过路线 A 直接凭"本机缺 perl"的先验假定改用 xelatex（先真跑一次 latexmk；本机确实失败才回落）。
- 禁止在 latexmk 失败后反复重试同一条 latexmk 命令刷码；回落一次即可。
- 禁止用系统默认 `bash.exe`（WSL relay）跑本步脚本，必须 Git Bash。
- 禁止只跑一轮就交付；禁止退出码 0 但日志有 `!` 错误还宣称编译通过。
- 禁止"编译失败就交源码"或"交上一版旧 PDF 冒充新产物"，禁止改文件时间戳伪装新鲜。
- 禁止靠缩字号、压页边距、缩行距来满足页数或丰满度要求。
- 禁止留 `??`、`[?]`、方框缺字形、`[VERIFY]` 未处理的文献直接提交。
- 禁止把 `.mh/`、`.mathlab/`、`_tmp/`、临时脚本打进提交包。
- 禁止在没做视觉检查时写"版面检查通过"；未做就写未做及原因。
- 禁止拿退出码 2/3 当通过，或不做改动反复重编刷码。
