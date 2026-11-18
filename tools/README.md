# tools/

27 个质检器，从 Modex 逆向提取（SHA256 与密文索引逐字节一致）。

按步骤分组见 `lib/index.js` 的 `CHECKERS`。

## 待迁入

### 赛题分析
- `data_profile.py` (18,752 B)
- `modeling_coverage_check.py` (4,534 B)
- `count_subproblems.sh` (4,779 B)
- `paper_source_scope.py` (7,216 B)

### 建模求解
- `logic_audit.py` (45,694 B)
- `facts_audit.py` (84,223 B)
- `capability_check.py` (18,738 B)
- `capability_audit.py` (11,180 B)
- `md_formula_wrap_check.py` (2,817 B)
- `cross_problem_check.py` (13,441 B)

### 编程实现
- `code_package_check.py` (19,337 B)
- `results_consistency_check.py` (14,628 B)
- `leakage_audit.py` (10,810 B)
- `claim_code_check.py` (10,725 B)
- `data_ingest_check.py` (10,170 B)
- `delivery_audit.py` (9,045 B)
- `compute_checkpoint.py` (5,884 B)
- `submission_check.py` (41,632 B)

### 数据图
- `figure_check.sh` (42,790 B) ← 21 条硬规则
- `figure_pdf_quality_check.py` (55,362 B)
- `figure_text_budget.py` (44,782 B)
- `fig_include_size.py` (16,547 B)
- `fig_size_consistency_check.py` (5,901 B)
- `figure_manifest.py` (5,459 B)
- `figure_narrative_check.py` (4,577 B)
- `data_fig_vision_check.py` (49,286 B)

### 流程架构图
- `drawio_check.py` (28,104 B)
- `drawio_vision_check.py` (20,149 B)
- `tikz_check.sh` (19,419 B)
- `tikz_vision_check.py` (14,829 B)
- `tikz_structure_check.py` (7,190 B)
- `tikz_palette_check.py` (3,471 B)

### 竞赛论文
- `writing_check.sh` (2,605 B)
- `writing_source_check.py` (3,702 B)
- `ai_tell_check.py` (18,913 B)
- `human_paper_style_check.py` (20,065 B)
- `abstract_emphasis_check.py` (55,037 B)
- `assumption_layout_check.py` (6,494 B)
- `symbol_layout_check.py` (4,764 B)
- `bib_authenticity_check.py` (15,655 B)
- `table_slim.py` (32,470 B)
- `latex_typography_check.py` (5,796 B)
- `pdf_page_density_check.py` (17,265 B)
- `normalize_cjk_quotes.py` (5,028 B)

### 编译合规
- `compile_check.sh` (38,253 B)
- `compile_source_check.py` (5,112 B)
- `tex_compile_fixes.py` (14,100 B)
- `precompile_guard.py` (28,036 B)
