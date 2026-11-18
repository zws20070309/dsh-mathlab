# assets/rules/

14 份判据文档，全部是给人看的 Markdown。**14 份 / 318,439 B**，SHA256 与 harvest 源逐字节一致（`MANIFEST.sha256`，0 处不一致）。

「规则」的认定口径：`_utils/` 下 24 个 `.md` 里，扣掉 5 个编号配方
（`figure_recipes_*.md`）与 5 个图表参考文档（`figure_style_guide.md`、`figure_exemplars.md`、
`mcm_ai_figures.md`、`FIGURE_QUICK_REF.md`）后剩下的 14 个 —— 与 harvest 的 `_runtime_manifest`
清单一致，不是凑数。

## 清单（按字节降序）

| 文件 | 字节 | 首行标题 |
|---|---:|---|
| `error_prevention.md` | 119,522 | 建模阶段防错手册（按题型索引） |
| `writing_rules.md` | 61,888 | Shared Writing Rules |
| `modeling_paper_contract.md` | 24,030 | 数学建模竞赛论文：自适应章节与完整论证规范 |
| `mechanism_accuracy_addendum.md` | 22,594 | 机理与优化答案准确性补充（保留原防错手册） |
| `tikz_rules.md` | 21,723 | TikZ 学术图生成规则：语义驱动、自适应布局、可验证成品 |
| `competition_paper_rules.md` | 11,189 | 竞赛论文写作规则（从 writing_rules.md 迁出） |
| `abstract_writing_contract.md` | 9,749 | 竞赛论文摘要统一规范 |
| `ai_disclosure_rules.md` | 9,363 | AI 工具使用声明与独立支撑材料（CUMCM 2026） |
| `human_competition_paper_style.md` | 9,149 | 数学建模竞赛论文的人类作者写作规范 |
| `quality_gate_contract.md` | 8,108 | Evidence-based quality checks and bounded repair |
| `solver_procedure_writing.md` | 7,673 | 竞赛论文的算法求解过程写作规范 |
| `huawei_cup_paper_contract.md` | 5,310 | "华为杯"中国研究生数学建模竞赛论文契约 |
| `mechanism_derivation_writing.md` | 5,134 | 机理题：从题意到方程，再到可信解 |
| `cumcm_2026_format.md` | 3,007 | CUMCM 2026 格式基线 |

## 这些文档与质检器的对应关系（不是每份都有对应脚本）

有对应脚本：`writing_rules.md` / `competition_paper_rules.md` → `tools/writing_check.sh` 一族；
`ai_disclosure_rules.md` → `assets/scripts/build_ai_disclosure.py`；
`quality_gate_contract.md` → 退出码语义（0 通过 / 1 阻断 / 2 无据 / 3 检查不可用）；
`tikz_rules.md` → `tools/tikz_check.sh` + `tikz_structure_check.py` + `tikz_palette_check.py`。

纯人读、无脚本强制：`error_prevention.md`、`mechanism_accuracy_addendum.md`、
`mechanism_derivation_writing.md`、`solver_procedure_writing.md`、`huawei_cup_paper_contract.md`、
`cumcm_2026_format.md`、`modeling_paper_contract.md`、`abstract_writing_contract.md`、
`human_competition_paper_style.md`（后者只被 `tools/human_paper_style_check.py` 部分覆盖）。

## 校验

```bash
cd assets/rules && sha256sum -c MANIFEST.sha256       # 实测 14 行全 ": OK"
```
