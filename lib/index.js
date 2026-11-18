/**
 * dsh-mathlab — 数学建模全流程工作台（宿主半）
 *
 * 状态：脚手架。当前只导出元信息与注册表，尚未实现工具。
 */

export const name = '@zws/dsh-mathlab';
export const version = '0.1.0';

/** 七步流水线定义（与 skills/ 下目录一一对应） */
export const PIPELINE = [
  { id: 'prob-analysis',   skill: 'comp-prob-analysis',  label: '赛题分析',     outputs: ['PROBLEM_ANALYSIS.md', 'DATA_FACTS.json', 'DATA_PROFILE.json', 'SUBMISSION_SPEC.json'] },
  { id: 'modeling',        skill: 'comp-modeling',       label: '建模求解',     outputs: ['MODELING_REPORT.md', 'CROSS_PROBLEM_LEDGER.json'] },
  { id: 'coding',          skill: 'comp-code',           label: '编程实现',     outputs: ['code/main.py', 'RESULTS.md', 'CAPABILITY_VERDICT.json'] },
  { id: 'figure',          skill: 'paper-figure',        label: '数据图',       outputs: ['figures/latex_includes.tex'] },
  { id: 'diagram',         skill: 'paper-figure-html',   label: '流程架构图',   outputs: ['figures/latex_includes.tex'] },
  { id: 'paper',           skill: 'comp-paper-zh',       label: '竞赛论文',     outputs: ['paper/main.tex'] },
  { id: 'compile',         skill: 'comp-compile-zh',     label: '编译合规',     outputs: ['paper/main.pdf'] },
];

/** 27 个质检器，按步骤分组 */
export const CHECKERS = {
  'prob-analysis': ['data_profile.py', 'modeling_coverage_check.py', 'count_subproblems.sh', 'paper_source_scope.py'],
  'modeling':      ['logic_audit.py', 'facts_audit.py', 'capability_check.py', 'capability_audit.py', 'md_formula_wrap_check.py', 'cross_problem_check.py'],
  'coding':        ['code_package_check.py', 'results_consistency_check.py', 'leakage_audit.py', 'claim_code_check.py', 'data_ingest_check.py', 'delivery_audit.py', 'compute_checkpoint.py', 'submission_check.py'],
  'figure':        ['figure_check.sh', 'figure_pdf_quality_check.py', 'figure_text_budget.py', 'fig_include_size.py', 'fig_size_consistency_check.py', 'figure_manifest.py', 'figure_narrative_check.py', 'data_fig_vision_check.py'],
  'diagram':       ['drawio_check.py', 'drawio_vision_check.py', 'tikz_check.sh', 'tikz_vision_check.py', 'tikz_structure_check.py', 'tikz_palette_check.py'],
  'paper':         ['writing_check.sh', 'writing_source_check.py', 'ai_tell_check.py', 'human_paper_style_check.py', 'abstract_emphasis_check.py', 'assumption_layout_check.py', 'symbol_layout_check.py', 'bib_authenticity_check.py', 'table_slim.py', 'latex_typography_check.py', 'pdf_page_density_check.py', 'normalize_cjk_quotes.py'],
  'compile':       ['compile_check.sh', 'compile_source_check.py', 'tex_compile_fixes.py', 'precompile_guard.py', 'submission_check.py'],
};

/** 10 张模拟评审表 */
export const REVIEW_FORMS = [
  { id: 'cn_thesis',       label: '学位论文评阅书',       reviewer: '学位论文的评阅专家',       criteria: 7, defense: true  },
  { id: 'cn_journal',      label: '中文期刊审稿意见',     reviewer: '中文核心期刊的外审专家',   criteria: 6, defense: false },
  { id: 'cn_journal_hum',  label: '人文社科期刊审稿意见', reviewer: '人文社科核心期刊的外审专家', criteria: 6, defense: false },
  { id: 'en_journal',      label: 'Reviewer Report',      reviewer: '国际期刊的同行评审人',     criteria: 6, defense: false },
  { id: 'ml_conf',         label: 'ML 会议审稿表',        reviewer: 'ICLR/NeurIPS/ICML PC',     criteria: 5, defense: false },
  { id: 'en_conf',         label: '学术会议审稿表',       reviewer: 'IEEE/Springer PC',         criteria: 5, defense: false },
  { id: 'nature',          label: 'Nature 系列审稿意见',  reviewer: 'Nature 系列审稿人',        criteria: 7, defense: false },
  { id: 'cn_course',       label: '课程论文评分',         reviewer: '任课老师',                 criteria: 6, defense: false },
  { id: 'cn_proposal',     label: '开题报告评议',         reviewer: '开题报告评议小组',         criteria: 6, defense: false },
  { id: 'cn_review',       label: '文献综述评阅',         reviewer: '领域评阅老师',             criteria: 6, defense: false },
];

/** 支持的竞赛模板 */
export const TEMPLATES = [
  'cumcm', 'cumcm_bigdata', 'mathorcup', 'mathorcup_bigdata', 'mcm', 'apmcm',
  'huawei', 'huazhong', 'shuweibei', 'changsanjiao', 'diangongbei',
  'dongsansheng', 'huashubei', 'stats', 'wuyi', 'default',
];

export default {
  name, version, PIPELINE, CHECKERS, REVIEW_FORMS, TEMPLATES,
};
