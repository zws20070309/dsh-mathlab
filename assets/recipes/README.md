# assets/recipes/

**5 个编号配方文件**，共 109 个 `## N.` 章节；外加 4 个不计入「配方」的参考文档。
9 个文件 / 643,822 B，SHA256 与 harvest 源逐字节一致（`MANIFEST.sha256`，0 处不一致）。

## 一、编号配方（5 个文件 / 109 章 / 441,168 B）

| 文件 | 章节数 | 编号范围 | 字节 | 首行标题 |
|---|---:|---|---:|---|
| `figure_recipes_basic.md` | 12 | 1–12 | 44,751 | 通用基础图表 — 高级美化代码范例（升级版） |
| `figure_recipes_advanced.md` | 35 | 1–35 | 165,828 | Advanced Figure Recipes — Clean Academic Edition |
| `figure_recipes_competition.md` | 29 | 1–29 | 101,306 | 数学建模竞赛 专用图表代码范例 |
| `figure_recipes_empirical.md` | 21 | 1–21 | 82,054 | 实证/计量经济学 图表代码范例（SCI 出版质量） |
| `figure_recipes_academic.md` | 12 | 1–12 | 47,229 | AI/CS 学术论文 — 高级图表代码范例 |

章节计数口径：`^## \d+\.` 的行数（每个文件编号从 1 连续到上表上限，已逐个核对首尾）。

取单章用 `assets/scripts/get_recipe.py`：

```bash
python get_recipe.py basic 8          # 实测 rc=0，输出 73 行（## 8. 面积图…）
python get_recipe.py advanced 1
python get_recipe.py competition 16
```

`get_recipe.py:30` 的搜索路径是 `_utils/` → 脚本同目录 → `skills/shared-scripts/`，
所以部署时把它和这 5 个 `.md` 放在同一目录（`_utils/`）即可命中；当前 `assets/recipes/`
与 `assets/scripts/` 分居两处时，必须把 `.md` 一并放进 `_utils/` 才能取到（见
`assets/scripts/README.md`「部署布局」）。

## 二、参考文档（4 个 / 202,654 B，不计入 109 章）

| 文件 | 字节 | 内容 | 是否被脚本引用 |
|---|---:|---|---|
| `figure_style_guide.md` | 91,793 | 科研图表风格指南（配色、字号、留白） | 无脚本引用（人读） |
| `mcm_ai_figures.md` | 54,161 | 美赛图规程：总览图 + 流程/原理图 + 机制示意图 + 背景图（5 个 `## ` 章节，非编号） | 无脚本引用（人读） |
| `figure_exemplars.md` | 42,454 | 优秀论文图表分布范例 | 无脚本引用（人读） |
| `FIGURE_QUICK_REF.md` | 14,246 | 速查表（自动抽取） | 无脚本引用（人读） |

引用这三份文档的只有 `figure_check.sh:531`、`plot_utils.py:3289`、`stats_coherence_check.py:698`，
且都是**注释/提示文本**，不是文件读取 —— 缺这 4 个文件不会让任何质检器失败。

## 三、为什么是 5 而不是历史 README 的 6

旧 README 把 `figure_style_guide.md` 当成了第 6 套配方。该文件没有 `## N.` 编号章节
（`grep -c '^## [0-9]\+\.' figure_style_guide.md` = 0），是风格说明而非可直接取用的配方，
因此登记为参考文档。按编号章节计，配方就是 5 个文件 / 109 章。

## 校验

```bash
cd assets/recipes && sha256sum -c MANIFEST.sha256     # 实测 9 行全 ": OK"
# 章节数复核
grep -c '^## [0-9]\+\.' figure_recipes_*.md            # 12/35/29/21/12 = 109
```
