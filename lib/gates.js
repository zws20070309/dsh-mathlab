/**
 * dsh-mathlab — 宿主侧质检调度（深模块）
 *
 * 对外只有 4 个导出：CHECKER_SPECS / discoverRuntime / runChecker / runGate。
 * 内部藏着 49 条清单（48 个唯一脚本，submission_check.py 出现两次）的
 * 参数拼装、cwd 选择、退出码语义映射、编码、超时、输出截断。
 *
 * ⛔ 核心纪律：48 个脚本是**异构**的，不允许"统一"它们的调用方式。
 *   - 只有一个脚本有 --json（figure_text_budget.py:778）
 *   - --strict 只在 ai_tell_check.py:277 / fig_include_size.py:340
 *   - --strict-layout 只在 human_paper_style_check.py:391 / modeling_tex_policy.py
 *   - data_profile.py 只认 --datadir/--out（data_profile.py:253-255）
 *   - logic_audit.py 只认 --stage/--contract/--facts/--figdir/--codedir/--syntax-only（logic_audit.py:772-778）
 *   - figure_check.sh **不接受任何参数**，按 cwd 找 figures/gen_fig*.py（figure_check.sh:61,421）
 *   - 退出码 2 被复用成三种语义：跳过 / 证据不足 / 检查器不可用
 *     例：figure_pdf_quality_check.py:1105 `return 2 if unavailable else 1`
 *         logic_audit.py:885-887 证据不足 `return 2`
 *
 * 因此退出码**不能**全局映射，必须逐脚本映射（见每条的 exitMeaning）。
 *
 * ── pass 判定（本模块选择的语义，二者择一后写死在这里） ──────────────────
 * runGate 的 pass 取「严格」分支：**unavailable 一律让 pass=false**。
 * 理由：CHECK_UNAVAILABLE 意味着"这一项根本没查"，把它当通过就是假绿。
 * 只有 pass + skipped 且没有 unavailable/fail/error 时 pass 才为 true。
 * 调用方若确实要放行不可用项，必须自己看 summary.unavailable 显式处理
 * （summary.requiresAction 已备好），不能解释成"不可用=通过"。
 *
 * ── 序列化 ────────────────────────────────────────────────────────────────
 * 每个 checker 起一个独立子进程，串行执行（runGate 内部 for-await，不并发）：
 * 质检脚本会写工作区文件（SUBMISSION_CHECK.json、DATA_PROFILE.json 等），并发会让
 * 同一份工作区的产物互相踩。stdout/stderr 各自完整保留，超过 64KB 截断并置
 * truncated=true（截断处有显式标记，不静默丢）。
 */

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync,
  statSync, unlinkSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

// 步骤产物声明：从 lib/index.js **只读**导入（不复制、不改写）。
// ⛔ 这是 runGate 判定"该步到底做没做"的唯一权威来源；本地再抄一份就会漂移。
import { INTAKE, PIPELINE } from './index.js';

/**
 * 质检脚本随插件发布（tools/ 与本文件同级的上层目录），**不**在用户工作区里。
 * 用户工作区只提供被检查的产物（paper/、figures/、DATA_FACTS.json …）。
 * ⛔ 曾经从 workspace/tools/ 找脚本 —— 真实测试一跑就是 unavailable，因为
 *    工作区根本没有 tools/。这是"脚本位置"与"cwd"两个概念被合成一个的错误。
 */
const PLUGIN_TOOLS = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'tools');

/** 单个输出流保留上限（字节），超过即截断并标注 */
export const OUTPUT_LIMIT = 64 * 1024;

const STEP_NAMES = ['intake', 'prob-analysis', 'modeling', 'coding', 'figure', 'diagram', 'paper', 'compile'];

/** 被脚本自己用作"检查器没跑成"的输出标记（writing_check.sh:25/34、compile_check.sh:23/32 都用它） */
const UNAVAILABLE_MARKER = '[CHECK_UNAVAILABLE]';

/**
 * skip 的两种语义 —— 混在一起就是"什么都没查也算通过"。
 *
 *   not-applicable : 该检查器**在本步本质上不适用**（单问项目跑跨问检查之类）。
 *                    只能在 spec 里显式登记，或由调用方用 exemptions 明确豁免。
 *   needs-input    : 缺输入/缺产物/缺配套文件，或脚本根本不可调用。
 *                    **默认值**，一律阻断 —— 先产出被测物，再谈通过。
 */
export const SKIP_NOT_APPLICABLE = 'not-applicable';
export const SKIP_NEEDS_INPUT = 'needs-input';
/**
 * 能力未配置：本机没配视觉模型凭证这类"外部能力缺失"。
 * 与另两种都不同：
 *   not-applicable → 本步根本用不上它（如单问项目的跨问检查）
 *   not-configured → 用得上，但这台机器没配（用户没给凭证）；**不阻断**，
 *                    但必须在 summary.unconfigured 里显著声明，绝不能让面板看起来像"查过了"
 *   needs-input    → 缺产物/缺输入 → **阻断**（先产出被测物，再谈通过）
 */
export const SKIP_NOT_CONFIGURED = 'not-configured';

/**
 * 视觉审查脚本认的凭证环境变量（data_fig_vision_check.py:818-825）。
 * 任一组里的 API key 存在即视为"已配置"。
 */
export const VISION_CREDENTIAL_ENV = [
  { key: 'EDITOR_AI_API_KEY', base: 'EDITOR_AI_BASE_URL', model: 'EDITOR_AI_MODEL_ID' },
  { key: 'OPENAI_API_KEY', base: 'OPENAI_BASE_URL', model: 'REVIEWER_MODEL_ID' },
];

/** 本机是否配了视觉模型凭证 */
export function hasVisionCredentials() {
  return VISION_CREDENTIAL_ENV.some(({ key }) => {
    const v = process.env[key];
    return typeof v === 'string' && v.trim().length > 0;
  });
}

/** 这些 ID 通过子进程的 exitCode 无法从 0 区分，必须在 notes 里写清楚 */
/**
 * 三个视觉审查脚本的启用口径（2026-11 更新，取代早先"依赖缺失 .pyc 故恒 disabled"）。
 *
 * 现在 `trusted_gateway_config` 已有纯 Python 版，CPython 3.10 下三个脚本都能 import
 * （实测 import OK；无凭证跑 CLI 得到 rc=2 + NO_VISION_API）。
 * 所以不再 `enabled:false`（那会让 figure/diagram 永远不做视觉检查），改为
 * `requiresEnv:'vision'` 的**有条件启用**：
 *   · 本机没配凭证 → runChecker 不起子进程，记 skipped / not-configured（不阻断，但显著声明）
 *   · 配了凭证     → 真跑，rc=2 记 unavailable（不阻断，进 requiresAction，永不当 pass）
 */
const VISION_ENABLE_NOTE =
  '有条件启用：本机未配视觉凭证时记 not-configured（不阻断，但声明"未执行"）；' +
  '配了凭证才真跑，rc=2 = 无法判定，永不当 pass。';

/**
 * 已知会往 **cwd（工作区）** 写文件的检查器 —— 声明"可能改项目"，让调用方看见。
 *
 * 事故背景：有人在本该"只读验证"的参考项目根目录直接跑 facts_audit，
 * 它写了 AUDIT_REPORT.md；COMPILE_REPORT.md 与 提交包/B参赛编号.pdf 也被覆盖。
 * 闸不能靠"使用者记得"，必须自己报出来。
 *
 * `files` 是**已知**产物（实测自源码），不是穷举；任何带此标记的条目
 * 在 runGate 结果里都会出现 `wroteToWorkspace:true`。
 */
const WRITES_TO_CWD = {
  'facts_audit.py': { files: ['AUDIT_REPORT.md'], where: 'facts_audit.py:1819' },
  'facts_audit.py#paper': { files: ['AUDIT_REPORT.md'], where: 'facts_audit.py:1819' },
  'code_package_check.py': { files: ['CODE_CHECK.json'], where: 'code_package_check.py:369' },
  'table_slim.py': { files: ['paper/*.tex（原地改写）', '附录文件'], where: 'table_slim.py:659-694' },
  'tex_compile_fixes.py': { files: ['目标 .tex（原地改写）'], where: 'tex_compile_fixes.py:340' },
  'precompile_guard.py': { files: ['.mh/precompile/**（快照与 changes.json）'], where: 'precompile_guard.py:89-92' },
  'compile_check.sh': { files: ['paper/ 下的编译产物与日志'], where: 'compile_check.sh（聚合闸，调用者会写）' },
};

/** @type {Array<object>} 49 条清单，覆盖 lib/index.js:22-30 的 CHECKERS */
export const CHECKER_SPECS = [  // ── prob-analysis ──────────────────────────────────────────────────────
  {
    name: 'data_profile.py', script: 'data_profile.py', kind: 'python', steps: ['prob-analysis'],
    // data_profile.py:253-255 只认 --datadir/--out，不接受 workspace 位置参数
    args: () => ['--datadir', 'user_data', '--out', 'DATA_PROFILE.json'],
    cwd: 'workspace', blocking: false,
    exitMeaning: { 0: 'pass', 1: 'fail' },
    notes: '不接受位置参数（正是这条不能"统一"成 <workspace>）。默认 --datadir user_data。',
  },
  {
    name: 'modeling_coverage_check.py', script: 'modeling_coverage_check.py', kind: 'python', steps: ['prob-analysis'],
    args: () => ['--checklist', 'CAPABILITY_CHECKLIST.json', '--modeling', 'MODELING_REPORT.md'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'skipped' },
    notes: 'exit 2 = 无清单/无报告（跳过不阻断）。',
  },
  {
    name: 'count_subproblems.sh', script: 'count_subproblems.sh', kind: 'bash', steps: ['prob-analysis'],
    args: () => ['CLAUDE.md'],
    cwd: 'workspace', blocking: false,
    exitMeaning: { 0: 'pass' },
    notes: '计数器不是闸：文件不存在也输出 0 并 exit 0（count_subproblems.sh:27-30），任何情况都 pass。',
  },
  {
    name: 'paper_source_scope.py', script: 'paper_source_scope.py', kind: 'python', steps: ['prob-analysis'],
    args: () => ['paper'],
    cwd: 'workspace', blocking: false,
    exitMeaning: { 0: 'pass' },
    notes: '解析工具（__main__ 打印活跃源文件，paper_source_scope.py:169-172），不产生失败码。',
  },

  // ── modeling ───────────────────────────────────────────────────────────
  {
    name: 'logic_audit.py', script: 'logic_audit.py', kind: 'python', steps: ['modeling'],
    // logic_audit.py:772-778：没有 workspace 参数，只有这 6 个开关
    args: () => ['--stage', 'code', '--facts', 'DATA_FACTS.json', '--figdir', 'figures', '--codedir', 'code'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'skipped' },
    notes:
      'exit 2 = 证据不足 NEEDS_EVIDENCE（logic_audit.py:885-887），不是通过也不是失败；' +
      'statusReason 会原样带上这一点。',
  },
  {
    name: 'facts_audit.py', script: 'facts_audit.py', kind: 'python', steps: ['modeling'],
    // ⛔ 合法取值只有 prob|modeling|code|figure|paper|full（facts_audit.py:1834），没有别的。
    args: () => ['--stage', 'full'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'skipped' },
    // ⛔ rc=0 也可能是"什么都没审"：缺 PROBLEM_FACTS.json 时该档直接 return 0
    //    （facts_audit.py:1633-1641）。见到这条输出就降级成阻断型 skip。
    silentPassMarkers: ['跳过参数保真度审计'],
    notes:
      'exit 2 = 只有警告项（facts_audit.py:18-21）。' +
      '⛔ modeling 档缺 PROBLEM_FACTS.json 时会打印「跳过参数保真度审计」并 return 0 —— ' +
      '那是"没审"，不是"审过了"，靠 silentPassMarkers 降级成 needs-input。' +
      '正文/图表一致性要用 paper 档（见 facts_audit.py:1628-1637 的 paper_only_stages）。',
  },
  {
    // 同一个脚本、另一个档位：只有 --stage paper 会做"正文 ↔ results.json 结论一致性"
    // 与"事件源归属"审计（facts_audit.py:1628-1637）。不挂这一条，论文正文里的
    // 编造数字在闸口径下就是 pass —— persona 的 NUMBERS 纪律等于没人执行。
    name: 'facts_audit.py#paper', script: 'facts_audit.py', kind: 'python', steps: ['paper'],
    args: () => ['--stage', 'paper'],
    cwd: 'workspace', blocking: true,
    // ⛔ paper 档的 2 是"只有警告项"（facts_audit.py:18-21 的 0/1/2 语义），
    //    不是 modeling 档里那种"缺输入跳过"。按 skipped 处理会把真跑过的审计说成没跑。
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'warn' },
    // paper 档即使没有 PROBLEM_FACTS.json 也会真跑独立审计（:1634-1637），不会冒充
    notes:
      'paper 档：正文结论一致性 + 事件源归属 + 图表标签（facts_audit.py:1628-1637）。' +
      'exit 2 = 仅警告项（可继续但要复查），记为 warn 而不是 skipped；' +
      '缺 PROBLEM_FACTS.json 也照跑独立审计，所以这里不加 silentPassMarkers。',
  },
  {
    name: 'capability_check.py', script: 'capability_check.py', kind: 'python', steps: ['modeling'],
    args: () => ['--checklist', 'CAPABILITY_CHECKLIST.json', '--analysis', 'PROBLEM_ANALYSIS.md'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'skipped' },
    notes: 'exit 2 = 无清单（跳过不阻断）。',
  },
  {
    name: 'capability_audit.py', script: 'capability_audit.py', kind: 'python', steps: ['modeling'],
    args: () => ['--checklist', 'CAPABILITY_CHECKLIST.json', '--verdict', 'CAPABILITY_VERDICT.json'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'skipped' },
    notes: 'exit 2 = 无清单（跳过不阻断）。',
  },
  {
    name: 'md_formula_wrap_check.py', script: 'md_formula_wrap_check.py', kind: 'python', steps: ['modeling'],
    args: () => ['MODELING_REPORT.md'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'unavailable' },
    notes: 'exit 2 = 文件读不了（md_formula_wrap_check.py:6）⇒ 按"检查器不可用"处理，不是跳过。',
  },
  {
    name: 'cross_problem_check.py', script: 'cross_problem_check.py', kind: 'python', steps: ['modeling'],
    args: () => ['--ledger', 'CROSS_PROBLEM_LEDGER.json', '--figdir', 'figures'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'skipped' },
    notes: 'exit 2 = 无据可查（全软失败，cross_problem_check.py:13-16）。',
  },

  // ── coding ─────────────────────────────────────────────────────────────
  {
    name: 'code_package_check.py', script: 'code_package_check.py', kind: 'python', steps: ['coding'],
    args: () => ['--root', '.', '--code', 'code'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'skipped' },
    notes: 'exit 2 = 没有 code/ 目录。会写报告文件，故不加 --no-write。',
  },
  {
    name: 'results_consistency_check.py', script: 'results_consistency_check.py', kind: 'python', steps: ['coding'],
    args: () => ['--root', '.'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'skipped' },
    notes: 'exit 2 = 没有可对账的内容，"不代表通过"（results_consistency_check.py:20）。',
  },
  {
    name: 'leakage_audit.py', script: 'leakage_audit.py', kind: 'python', steps: ['coding'],
    args: () => ['--codedir', 'code', '--results', 'RESULTS.md'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'skipped' },
    notes: 'exit 2 = 无可查内容。',
  },
  {
    name: 'claim_code_check.py', script: 'claim_code_check.py', kind: 'python', steps: ['coding'],
    args: () => ['--modeling', 'MODELING_REPORT.md', '--codedir', 'code'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 2: 'skipped' },
    notes: '没有 exit 1：exit 2 = 材料不足未完成核对（claim_code_check.py:7）。',
  },
  {
    name: 'data_ingest_check.py', script: 'data_ingest_check.py', kind: 'python', steps: ['coding'],
    args: () => ['--codedir', 'code'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'skipped' },
    notes: 'exit 2 = 缺 code 目录（跳过不阻断）。',
  },
  {
    name: 'delivery_audit.py', script: 'delivery_audit.py', kind: 'python', steps: ['coding'],
    args: () => ['--codedir', 'code', '--deliverables', 'DELIVERABLES.json', '--results', 'RESULTS.md'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'skipped' },
    notes: 'exit 2 = 缺关键文件（跳过不阻断）。',
  },
  {
    name: 'compute_checkpoint.py#coding', script: 'compute_checkpoint.py', kind: 'python', steps: ['coding'],
    // 该文件没有 main()、没有 __main__、没有 argparse：是给调用方 import 的库模块。
    args: null,
    cwd: 'script', blocking: false,
    exitMeaning: {},
    invocable: false,
    notes:
      '纯库模块（compute_checkpoint.py 全文无 argparse/无 __main__，只有 Checkpoint 类）：' +
      '不能当 CLI 质检器调用 ⇒ runChecker 返回 unavailable，绝不记为 pass。' +
      '它的能力应被调用方按库使用（save/load），而不是被 runGate 拉起来。',
  },
  {
    name: 'submission_check.py:results', script: 'submission_check.py', kind: 'python', steps: ['coding'],
    // submission_check.py:799-802：位置参数 mode 必填（spec|results），不是 workspace
    args: () => ['results', '--root', '.'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'skipped' },
    notes:
      '位置参数是 mode（spec|results），**不是** workspace —— 这正是"统一签名"会踩的坑。' +
      'exit 2 = 没有 SUBMISSION_SPEC.json。加 --no-write 可只读核对。',
  },

  // ── figure ─────────────────────────────────────────────────────────────
  {
    name: 'figure_check.sh', script: 'figure_check.sh', kind: 'bash', steps: ['figure'],
    // figure_check.sh 不收参数，按 cwd 找 figures/gen_fig*.py（:61,421）
    args: () => [],
    cwd: 'workspace', blocking: true,
    // 按 cwd 相对路径找 _utils/<mod>.py（figure_check.sh:633-636 依次试 _utils/、skills/shared-scripts/）
    requiresUtils: ['figure_text_budget.py', 'figure_manifest.py', 'recipe_audit.py'],
    // ⛔ figure_check.sh:102,106 是文本 grep 判存在性，不剥注释 ⇒ 一行注释就能刷绿。
    //    gates 在它判 pass 后复核：剥掉注释/字符串后这两个词必须真在代码里。
    bypassCheck: { dir: 'figures', pattern: /^gen_fig.*\.py$/i, tokens: ['setup_style', 'PALETTE'] },
    exitMeaning: { 0: 'pass', 1: 'fail', 3: 'unavailable' },
    notes:
      '**不接受任何参数**；必须 cwd=workspace。exit 3 = 缺 figure_text_budget.py 等依赖（:666,674）' +
      ' ⇒ unavailable。退出码只数 CRITICAL，WARNING/UPGRADE 不进码（:6-7）。' +
      '依赖 LANG/LC_ALL=C.UTF-8 才能用 grep -P（脚本 :47 起）；缺 locale 时 grep 报错 → 假通过。',
  },
  {
    name: 'figure_pdf_quality_check.py', script: 'figure_pdf_quality_check.py', kind: 'python', steps: ['figure'],
    args: () => ['figures', '--paper', 'paper'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'unavailable' },
    notes:
      'exit 2 在这里是「检查器不可用」：figure_pdf_quality_check.py:1105 `return 2 if unavailable else 1`' +
      ' ⇒ 必须 unavailable，不能当成"软跳过"。',
  },
  {
    name: 'figure_text_budget.py', script: 'figure_text_budget.py', kind: 'python', steps: ['figure'],
    // 唯一有 --json 的脚本（:778）；root 是位置参数
    args: () => ['figures'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail' },
    notes: '唯一支持 --json 的质检器（figure_text_budget.py:778）。可加 --selftest 跑 56 项判据自测。',
  },
  {
    name: 'fig_include_size.py', script: 'fig_include_size.py', kind: 'python', steps: ['figure'],
    // 默认会改写 latex_includes.tex（:324-326），闸里必须走 --dry-run（:318-323）
    args: () => ['--figdir', 'figures', '--latex', 'figures/latex_includes.tex', '--dry-run'],
    cwd: 'workspace', blocking: false,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'skipped' },
    notes:
      '不加 --dry-run 会写盘（fig_include_size.py:324-326）⇒ 作为闸必须 --dry-run。' +
      'exit 1 需要 --strict 才会出（:329-331）。',
  },
  {
    name: 'fig_size_consistency_check.py', script: 'fig_size_consistency_check.py', kind: 'python', steps: ['figure'],
    args: () => ['--latex', 'figures/latex_includes.tex', '--paperdir', 'paper'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'skipped' },
    notes: 'exit 2 = 无据可查（跳过不阻断）。',
  },
  {
    name: 'figure_manifest.py', script: 'figure_manifest.py', kind: 'python', steps: ['figure'],
    args: () => ['--root', '.'],
    cwd: 'workspace', blocking: false,
    exitMeaning: { 0: 'pass', 2: 'skipped' },
    notes: 'exit 2 = 没有 manifest（跳过）。这是清单工具，不是闸。',
  },
  {
    name: 'figure_narrative_check.py', script: 'figure_narrative_check.py', kind: 'python', steps: ['figure'],
    // 位置参数是 paper 目录（figure_narrative_check.py:96）
    args: () => ['paper'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail' },
    notes: '位置参数是 paper 目录，缺省 paper。',
  },
  {
    name: 'data_fig_vision_check.py', script: 'data_fig_vision_check.py', kind: 'python', steps: ['figure'],
    // 需要 image + --ai-figure-spec（:684-685）：spec 由出图方写，闸无法自行合成
    args: null, cwd: 'workspace', blocking: false,
    requiresEnv: 'vision',
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'unavailable' },
    notes:
      '视觉审查：需 image 位置参数 + --ai-figure-spec（:684-685），闸无法合成 ⇒ args:null。' +
      '本机未配视觉凭证时 runChecker 直接记 not-configured（不阻断且显著声明）。' +
      '配了凭证才会真跑；rc=2 = 无法判定（NO_VISION_API/VISION_UNAVAILABLE），永不当 pass。',
  },

  // ── diagram ────────────────────────────────────────────────────────────
  {
    name: 'drawio_check.py', script: 'drawio_check.py', kind: 'python', steps: ['diagram'],
    // 位置参数 file + check_type(roadmap|flow|generic)（drawio_check.py:533-538）
    args: (ctx) => {
      const f = firstFile(ctx.workspace, 'figures', /\.drawio$/i);
      return f ? [f, 'generic'] : null;
    },
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail' },
    notes:
      '需要两个位置参数：<file.drawio> <roadmap|flow|generic>。检查类型按配置挑 generic，' +
      '有明确 roadmap/flow 时调用方应覆盖 args。' +
      '⛔ 用法错误/文件不存在/未知类型都 exit 0（:535,545,555）——脚本自己把"没查"报成通过，' +
      'runChecker 无法从退出码区分，只能看 stdout。',
  },
  {
    name: 'drawio_vision_check.py', script: 'drawio_vision_check.py', kind: 'python', steps: ['diagram'],
    args: (ctx) => {
      const f = firstImage(ctx.workspace, 'figures');
      return f ? [f] : null;
    },
    cwd: 'workspace', blocking: false,
    requiresEnv: 'vision',
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'unavailable' },
    notes:
      '视觉审查：位置参数 <fig.pdf|fig.png>（:372）。本机未配视觉凭证 ⇒ not-configured（不阻断）。' +
      '配了凭证才真跑；rc=2 = 无法判定，永不当 pass。',
  },
  {
    name: 'tikz_check.sh', script: 'tikz_check.sh', kind: 'bash', steps: ['diagram'],
    // tikz_check.sh:5 位置参数 tex 文件，缺省 figures/tikz_architecture_examples.tex
    args: (ctx) => {
      const f = firstTikzFile(ctx.workspace);
      return f ? [f] : null;
    },
    cwd: 'workspace', blocking: true,
    // tikz_check.sh: 按 cwd 找 _utils/tikz_palette_check.py / _utils/tikz_structure_check.py
    requiresUtils: ['tikz_palette_check.py', 'tikz_structure_check.py'],
    // ⛔ 退出码 = CRITICAL **个数**（tikz_check.sh:375-376 `exit $critical`），
    //    不是 1/2/3 语义：rc=2 是"2 个 CRITICAL"，rc=3 是"3 个 CRITICAL"，没有上限。
    //    所以只能登记 0，其余一律按 fail（exitCodeIsCount 见 classify）。
    exitMeaning: { 0: 'pass' },
    exitCodeIsCount: true,
    notes:
      '退出码是 CRITICAL **计数**（tikz_check.sh:375-376），所以 2/3 表示"2/3 个 CRITICAL"，' +
      '不能按通用约定读成"跳过"/"环境故障"。判定只能写 rc!==0，不能写 rc===1。' +
      '文件不存在则 echo 后 exit 0（:6）。',
  },
  {
    name: 'tikz_vision_check.py', script: 'tikz_vision_check.py', kind: 'python', steps: ['diagram'],
    args: (ctx) => {
      const f = firstImage(ctx.workspace, 'figures');
      return f ? [f] : null;
    },
    cwd: 'workspace', blocking: false,
    requiresEnv: 'vision',
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'unavailable' },
    notes: VISION_ENABLE_NOTE + ' 需要 <image.png> 位置参数（:307）。',
  },
  {
    name: 'tikz_structure_check.py', script: 'tikz_structure_check.py', kind: 'python', steps: ['diagram'],
    args: (ctx) => {
      const f = firstTikzFile(ctx.workspace);
      return f ? [f] : null;
    },
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail' },
    notes: '位置参数 tikz_file 必填（:172）。',
  },
  {
    name: 'tikz_palette_check.py', script: 'tikz_palette_check.py', kind: 'python', steps: ['diagram'],
    args: (ctx) => {
      const f = firstTikzFile(ctx.workspace);
      return f ? [f] : null;
    },
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail' },
    notes: '位置参数 tikz_file 必填（:83）。',
  },
  {
    // HTML 流程图终检：只检查已存在的 figures/*.html + 其 PDF，不负责渲染。
    // 渲染走 html2figure.py（要跑 chrome，几十秒，不能塞进每次 gate）。
    name: 'html_pdf_check.py', script: 'html_pdf_check.py', kind: 'python', steps: ['diagram'],
    args: (ctx) => [ctx.workspace],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'skipped' },
    notes:
      '0=HTML 产物全部合格；1=有 CRITICAL（缺 PDF / 多页 / 含位图 / 宽度不符）；' +
      '2=没有 figures/*.html，说明本步没走 HTML 路线（跳过，不是失败）。' +
      'Type 3 字体与「内容占比过小」只记 WARNING，不进退出码。',
  },

  // ── paper ──────────────────────────────────────────────────────────────
  {
    name: 'writing_check.sh', script: 'writing_check.sh', kind: 'bash', steps: ['paper'],
    // writing_check.sh:4 PAPER_DIR="${1:-paper}"
    args: () => ['paper'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 3: 'unavailable' },
    notes:
      '聚合闸：内部对每个子脚本转译退出码，缺脚本/异常/Traceback 一律收敛成 3 并打 ' +
      UNAVAILABLE_MARKER + '（writing_check.sh:24-38）。所以它的 3 = 不可用。',
  },
  {
    name: 'writing_source_check.py', script: 'writing_source_check.py', kind: 'python', steps: ['paper'],
    args: () => ['paper'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 3: 'unavailable' },
    notes: 'exit 3 = 文献检查没跑成（writing_source_check.py:72-74），不是失败。',
  },
  {
    name: 'ai_tell_check.py', script: 'ai_tell_check.py', kind: 'python', steps: ['paper'],
    // --strict 只在这个脚本（:277）和 fig_include_size.py 有
    args: () => ['--source-format', 'auto'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'skipped' },
    notes: 'exit 2 = 没找到正文（:9,:286）。paths 是 nargs="*"，缺省自动找 paper/。--strict 只此一家。',
  },
  {
    name: 'human_paper_style_check.py', script: 'human_paper_style_check.py', kind: 'python', steps: ['paper'],
    // --strict-layout 只在这里和 modeling_tex_policy.py 有；自动流程不用（:391 help 原文）
    args: () => ['paper', '--source-format', 'auto'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail' },
    notes: '--strict-layout 会把文风建议升成 error（:402），自动闸不传。',
  },
  {
    name: 'abstract_emphasis_check.py', script: 'abstract_emphasis_check.py', kind: 'python', steps: ['paper'],
    args: () => ['paper', '--source-format', 'auto'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail' },
    notes: '--compiled/--pdf 需要编译产物，闸里不传。',
  },
  {
    name: 'assumption_layout_check.py', script: 'assumption_layout_check.py', kind: 'python', steps: ['paper'],
    args: () => ['paper'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail' },
    notes: '位置参数 paper_dir 必填（:136）。',
  },
  {
    name: 'symbol_layout_check.py', script: 'symbol_layout_check.py', kind: 'python', steps: ['paper'],
    args: () => ['paper'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail' },
    notes: '位置参数 paper_dir 必填（:113）。',
  },
  {
    name: 'bib_authenticity_check.py', script: 'bib_authenticity_check.py', kind: 'python', steps: ['paper'],
    // --online 0 显式断网（:263,318）；插件离线纪律要求
    args: () => ['--bib', 'paper/references.bib', '--online', '0'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'skipped' },
    notes:
      '--online 0 关掉联网抽查（:318 `do_online = (online=="1") or (online=="auto" and _net_probe())`），' +
      '符合"质检必须离线可复现"。exit 2 = 无 .bib 可查。',
  },
  {
    name: 'table_slim.py', script: 'table_slim.py', kind: 'python', steps: ['paper'],
    args: () => ['paper'],
    cwd: 'workspace', blocking: false, mutates: true,
    exitMeaning: { 0: 'pass', 1: 'fail' },
    notes:
      '⛔ 不是只读闸：它会把超宽/超长表移进附录并改写 main.tex（table_slim.py:659-694）。' +
      'runGate 默认跳过 mutates 的脚本，需 includeMutating:true 才跑。',
  },
  {
    name: 'latex_typography_check.py', script: 'latex_typography_check.py', kind: 'python', steps: ['paper'],
    args: () => ['paper'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'skipped' },
    notes: 'exit 2 = no TeX source（:5）。',
  },
  {
    name: 'pdf_page_density_check.py', script: 'pdf_page_density_check.py', kind: 'python', steps: ['paper'],
    args: (ctx) => {
      const pdf = path.join(ctx.workspace, 'paper', 'main.pdf');
      return existsSync(pdf) ? ['paper/main.pdf'] : null;
    },
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail' },
    notes: '位置参数 pdf 必填（:358）；没有 paper/main.pdf 时返回 null ⇒ skipped（不是 pass）。',
  },
  {
    name: 'normalize_cjk_quotes.py', script: 'normalize_cjk_quotes.py', kind: 'python', steps: ['paper'],
    // 默认原地改写（:117-118），闸里必须 --dry-run；参数是显式 .tex 列表
    args: (ctx) => {
      const files = listFiles(ctx.workspace, 'paper', /\.tex$/i, 200);
      return files.length ? ['--dry-run', ...files] : null;
    },
    cwd: 'workspace', blocking: false,
    exitMeaning: { 0: 'pass', 1: 'error' },
    notes:
      '⛔ 不加 --dry-run 会原地改写（:117-118）⇒ 闸里固定 --dry-run。' +
      'exit 1 只在"没给文件"时出现（:107-108），属于调用错误。',
  },

  // ── compile ────────────────────────────────────────────────────────────
  {
    name: 'compile_check.sh', script: 'compile_check.sh', kind: 'bash', steps: ['compile'],
    args: () => ['paper'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 3: 'unavailable' },
    notes: '缺 Python/缺依赖一律 exit 3（:23,58-60），并在末尾统一收敛（:704-705）。',
  },
  {
    name: 'compile_source_check.py', script: 'compile_source_check.py', kind: 'python', steps: ['compile'],
    args: () => ['paper'],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 3: 'unavailable' },
    notes: '返回 3 的条件是错误串里含 ' + UNAVAILABLE_MARKER + '（:100）。',
  },
  {
    name: 'tex_compile_fixes.py', script: 'tex_compile_fixes.py', kind: 'python', steps: ['compile'],
    args: null, cwd: 'workspace', blocking: false, mutates: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'error' },
    notes:
      '⛔ 写盘工具（改 .tex），子命令 unicode-ops|symbol-longtable + 文件列表（:343-375），' +
      '闸不知道要改哪些文件 ⇒ args:null。exit 2 = unknown command/参数不足。',
  },
  {
    name: 'precompile_guard.py', script: 'precompile_guard.py', kind: 'python', steps: ['compile'],
    args: null, cwd: 'workspace', blocking: false, mutates: true,
    exitMeaning: { 0: 'pass', 1: 'fail' },
    notes:
      '快照/回滚工具（snapshot|report|restore|symbols|drop|widths-record，:619-631），' +
      '子命令语义互不相同且会写盘 ⇒ 不作为闸自动运行。',
  },
  {
    name: 'submission_check.py:compile', script: 'submission_check.py', kind: 'python', steps: ['compile'],
    // lib/index.js:29 把 submission_check.py 也挂在 compile，但脚本只有 spec/results 两种模式
    args: null,
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'skipped' },
    notes:
      '⛔ 分组冲突（需集成方决策）：lib/index.js:29 把它挂在 compile，脚本只有 spec|results 两种模式' +
      '（:799-800），没有"编译步"专用模式。本表不猜 compile 该用哪个模式 ⇒ args:null，记为 skipped。',
  },
  {
    // ⛔ 孤立图闸：figures/ 里有图但正文没 \includegraphics 引用 ⇒ 阻断。
    //    这条守的是「有图必须全部用上」——prompt 里写"必须引用"只是建议，
    //    模型很容易交一份 11 张图只引 3 张的稿子，图白画了。
    name: 'orphan_figure_check.py', script: 'orphan_figure_check.py', kind: 'python', steps: ['paper'],
    args: (ctx) => [ctx.workspace],
    cwd: 'workspace', blocking: true,
    exitMeaning: { 0: 'pass', 1: 'fail', 2: 'skipped' },
    notes:
      '孤立图闸。0=无孤立图/无悬空引用；1=有 CRITICAL（图未被引用、或引用了不存在的图）；' +
      '2=输入不足（还没写 paper/main.tex 或没有 figures/），按 needs-input 处理，不是通过。' +
      '图前/图后缺解释只记 WARNING，不进退出码（那是写作质量问题，不是结构缺陷）。',
  },
];

/** 名称 → spec 的索引（含同名脚本的多入口，如 submission_check 两种模式） */
/**
 * 跳过语义分类表（集中登记，避免 49 条里散落 skipClass 写法漂移）。
 *
 * ⛔ 默认是 needs-input —— 只有**本质不适用**的才登记成 not-applicable。
 *    理由：把"缺产物"误判成"不适用"就是又一种"什么都没查也算通过"。
 */
const SKIP_CLASS_TABLE = {
  // 跨问一致性检查：单问项目上天然不适用（cross_problem_check.py:13-16 自己也说全软失败）
  'cross_problem_check.py': {
    skipClass: SKIP_NOT_APPLICABLE,
    why: '单问项目没有跨问一致性可查，本步不适用',
  },
  // 大数据竞赛专用：普通赛题根本没有 SUBMISSION_SPEC.json / submission/ 目录
  'submission_check.py:results': {
    skipClass: SKIP_NOT_APPLICABLE,
    why: '非大数据赛题没有 SUBMISSION_SPEC.json，本检查器不适用',
  },
  // 论文图目录清单：没有 FIGURE_MANIFEST 时它只报"没有清单"，属于本步可选产出
  'figure_manifest.py': {
    skipClass: SKIP_NOT_APPLICABLE,
    why: '未规划 FIGURE_MANIFEST 时不适用',
  },
};

/** 每条 spec 需要什么输入才能真检查（needs-input 的阻断理由要能指导下游） */
const NEEDS_INPUT_TABLE = {
  'data_profile.py': 'user_data/ 下的数据文件（无数据时脚本仍退 0，但那不等于赛题分析已完成）',
  'modeling_coverage_check.py': 'CAPABILITY_CHECKLIST.json 与 MODELING_REPORT.md',
  'count_subproblems.sh': 'CLAUDE.md 或题面文本',
  'paper_source_scope.py': 'paper/ 下的 TeX 源文件',
  'logic_audit.py': 'DATA_FACTS.json / code/ 或 figures/',
  'facts_audit.py': 'PROBLEM_FACTS.json 与 user_data/*_extracted.txt',
  'facts_audit.py#paper': 'paper/ 正文与 results.json（正文结论一致性 + 事件源归属）',
  'capability_check.py': 'CAPABILITY_CHECKLIST.json 与 PROBLEM_ANALYSIS.md',
  'capability_audit.py': 'CAPABILITY_CHECKLIST.json 与 CAPABILITY_VERDICT.json',
  'md_formula_wrap_check.py': 'MODELING_REPORT.md',
  'code_package_check.py': 'code/ 目录',
  'results_consistency_check.py': 'RESULTS.md 与结果 JSON',
  'leakage_audit.py': 'code/ 或 RESULTS.md',
  'claim_code_check.py': 'MODELING_REPORT.md 与 code/',
  'data_ingest_check.py': 'code/ 目录',
  'delivery_audit.py': 'DELIVERABLES.json 与 RESULTS.md',
  'compute_checkpoint.py#coding': '库模块，无 CLI 入口；应由调用方按库使用',
  'figure_check.sh': 'figures/gen_fig*.py 出图脚本',
  'figure_pdf_quality_check.py': 'figures/ 下的矢量 PDF 图',
  'figure_text_budget.py': 'figures/ 下的出图脚本',
  'fig_include_size.py': 'figures/latex_includes.tex 与 figures/ 下的 PDF 图',
  'fig_size_consistency_check.py': 'figures/latex_includes.tex 与 paper/ 正文',
  'figure_narrative_check.py': 'paper/ 下的正文与图表',
  'data_fig_vision_check.py': '视觉审查脚本需外部模型代理（本插件不启用）',
  'drawio_check.py': 'figures/ 下的 .drawio 文件',
  'drawio_vision_check.py': '视觉审查脚本需外部模型代理（本插件不启用）',
  'tikz_check.sh': 'figures/ 下的 .tex TikZ 文件',
  'tikz_vision_check.py': '视觉审查脚本需外部模型代理（本插件不启用）',
  'tikz_structure_check.py': 'figures/ 下的 .tex TikZ 文件',
  'tikz_palette_check.py': 'figures/ 下的 .tex TikZ 文件',
  'writing_check.sh': 'paper/ 下的论文正文',
  'writing_source_check.py': 'paper/ 下的论文正文',
  'ai_tell_check.py': 'paper/ 下的论文正文',
  'human_paper_style_check.py': 'paper/ 下的论文正文',
  'abstract_emphasis_check.py': 'paper/ 下的摘要',
  'assumption_layout_check.py': 'paper/ 下的模型假设章节',
  'symbol_layout_check.py': 'paper/ 下的符号说明章节',
  'bib_authenticity_check.py': 'paper/references.bib',
  'table_slim.py': 'paper/ 下的正文表格（会写盘）',
  'latex_typography_check.py': 'paper/ 下的 TeX 源文件',
  'pdf_page_density_check.py': 'paper/main.pdf',
  'normalize_cjk_quotes.py': 'paper/ 下的 .tex 文件',
  'compile_check.sh': 'paper/main.tex 与编译产物',
  'compile_source_check.py': 'paper/ 下的 TeX 源文件',
  'tex_compile_fixes.py': '写盘工具，需显式指定子命令与文件',
  'precompile_guard.py': '快照/回滚工具，需显式指定子命令',
  'submission_check.py:compile': 'compile 步无对应模式（分组冲突待决策）',
};

for (const spec of CHECKER_SPECS) {
  const cls = SKIP_CLASS_TABLE[spec.name];
  spec.skipClass = cls?.skipClass ?? SKIP_NEEDS_INPUT;
  spec.skipWhy = cls?.why ?? null;
  spec.needsInput = NEEDS_INPUT_TABLE[spec.name] ?? '未登记的输入依赖';
  // 写入风险宣告（事故复盘：检查器会往 cwd 写报告，污染被检项目）
  const w = WRITES_TO_CWD[spec.name];
  if (w) {
    spec.writesToCwd = true;
    spec.writesFiles = w.files;
    spec.writesWhere = w.where;
  }
}

/** 名称 → spec 的索引（含同名脚本的多入口，如 submission_check 两种模式） */
export const CHECKER_BY_NAME = new Map(CHECKER_SPECS.map((s) => [s.name, s]));

/** 步骤 → 该步声明的产物（只读取自 lib/index.js PIPELINE，外加第 0 步 intake） */
export const STEP_OUTPUTS = new Map([
  // intake 不在 PIPELINE（它是七步之前的前置闸），但产物一样要能查
  [INTAKE.id, INTAKE.outputs],
  ...PIPELINE.map((s) => [s.id, s.outputs]),
]);

/**
 * 开工前需求确认（BRIEF）的必填字段。
 *
 * 为什么这一层要在 gates 而不是 prompt：prompt 写"必须问"只是建议，
 * 模型完全可以直接开工（真实事故：用户跑完整套 MathorCup，论文写成 Word、
 * 流程图引擎是猜的、页数上限是猜的）。这里把它变成**可判定的前置条件**：
 * BRIEF.json 缺失或缺字段 → 所有正式步骤记为 needs-input 型阻断，
 * 不许流水线带着"没确认过需求"往下跑。
 */
export const BRIEF_REQUIRED_FIELDS = [
  'competition',
  'paperLanguage',
  'flowchartEngine',
  'maxPages',
  'decidedBy',
];

/** BRIEF 允许枚举值（与 skills/intake/SKILL.md 一致；空/自定义值不拦，只拦明显错的） */
const BRIEF_ENUMS = {
  paperLanguage: ['zh', 'en'],
  flowchartEngine: ['drawio', 'tikz', 'html'],
  decidedBy: ['user', 'inferred', 'default'],
};

/**
 * 读并校验 `<workspace>/.mathlab/BRIEF.json`。
 *
 * @returns {{ ok: boolean, reason: string, brief: object|null, missing: string[], badValues: string[] }}
 *   ok=false 时 reason 给一句人话，供 runGate 写成 needs-input 的 statusReason。
 */
export function checkBrief(workspace) {
  const file = path.join(workspace, '.mathlab', 'BRIEF.json');
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    // ⛔ 必须区分「文件不存在」和「读了但出错」：早先这里一律当作"缺 BRIEF"，
    //    结果 fs 未导入导致的 TypeError 被吞成"没做需求确认"，真 bug 藏了两轮。
    const code = err?.code;
    if (code === 'ENOENT') {
      return {
        ok: false,
        reason:
          '缺少 .mathlab/BRIEF.json —— 还没做开工前需求确认（skills/intake）。' +
          '先问清：竞赛模板 / 论文语言 / 流程图引擎 / 页数上限 / 已有产物 / 是否模拟审稿。',
        brief: null,
        missing: BRIEF_REQUIRED_FIELDS.slice(),
        badValues: [],
      };
    }
    return {
      ok: false,
      reason: `读取 BRIEF.json 失败（${code ?? 'unknown'}）：${err?.message ?? err}`,
      brief: null,
      missing: [],
      badValues: [],
      readError: true,
    };
  }
  let brief;
  try {
    brief = JSON.parse(raw);
  } catch (err) {
    return {
      ok: false,
      reason: `BRIEF.json 不是合法 JSON：${err?.message ?? err}`,
      brief: null,
      missing: [],
      badValues: [],
    };
  }
  const missing = BRIEF_REQUIRED_FIELDS.filter((k) => {
    const v = brief?.[k];
    return v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0 && k !== 'existingArtifacts');
  });
  const badValues = [];
  for (const [key, allowed] of Object.entries(BRIEF_ENUMS)) {
    const v = brief?.[key];
    if (v === undefined || v === null || v === '') continue; // 缺失已归入 missing
    const s = String(v).toLowerCase();
    if (!allowed.includes(s)) badValues.push(`${key}=${v}（合法值：${allowed.join(' / ')}）`);
  }
  if (missing.length) {
    return {
      ok: false,
      reason: `BRIEF.json 缺字段：${missing.join(', ')} —— 把这些问清再开工`,
      brief,
      missing,
      badValues,
    };
  }
  if (badValues.length) {
    return {
      ok: false,
      reason: `BRIEF.json 有非法取值：${badValues.join('；')}`,
      brief,
      missing: [],
      badValues,
    };
  }
  return { ok: true, reason: 'BRIEF 完整', brief, missing: [], badValues: [] };
}


/**
 * 「结构性不可执行」= 这个 spec 根本不是一道可跑的闸。
 * 这类条目永远不会有 pass，**不能**参与"是否通过"的判定，否则整步恒红。
 * 与"缺输入没跑"（needs-input）严格区分：后者是真问题，前者是设计如此。
 */
const STRUCTURAL_TABLE = {
  'compute_checkpoint.py#coding': '纯库模块（无 argparse/__main__），应由调用方按库使用',
  'tex_compile_fixes.py': '写盘工具（改 .tex），不是闸',
  'precompile_guard.py': '快照/回滚工具，不是闸',
  'submission_check.py:compile': 'compile 步无对应模式（分组冲突待决策）',
  // ⛔ 三个视觉审查脚本**不在此表**：它们现在是"有条件启用"，
  //    未配凭证是 not-configured（一种真跳过，要进 summary.unconfigured），
  //    不是"结构性不可执行"（那会被从阻塞统计里剔掉、也不再进 unconfigured）。
};

function isStructural(spec) {
  return Boolean(spec.invocable === false || spec.enabled === false || STRUCTURAL_TABLE[spec.name]);
}



/** 每个步骤按 lib/index.js 的文件名归到本表的 spec 条目，顺序与 CHECKERS 一致 */
export function specsForStep(step) {
  return CHECKER_SPECS.filter((s) => s.steps.includes(step));
}

// ── 小工具 ────────────────────────────────────────────────────────────────

/**
 * 把插件自带的兄弟模块投放到 workspace/_utils/，让 figure_check.sh / tikz_check.sh
 * 这类"按 cwd 相对路径找 _utils/<module>.py"的脚本能真正跑到判据。
 *
 * 规则（Lead 已决策）：
 *   1. 已存在且内容相同 → 直接用，不写盘；
 *   2. 已存在但内容不同 → **不覆盖**，记 warning，改用工作区版本执行（尊重用户改过的版本）；
 *   3. 工作区不可写 → 不阻断执行，但结果必须标 unavailable（绝不能 pass）；
 *   4. provisionUtils:false 可整体关闭（关闭后不做任何写操作）。
 *
 * @returns {{ok:boolean, provisioned:string[], conflicts:object[], error?:string, skipped:boolean}}
 */
function provisionUtilsInto(workspace, modules, toolsDir) {
  const result = { ok: true, provisioned: [], conflicts: [], skipped: false };
  const utilsDir = path.join(workspace, '_utils');

  // 先全部检查，再决定是否创建目录（避免"半投放"状态）
  const plan = [];
  for (const mod of modules) {
    const src = path.join(toolsDir, mod);
    const dst = path.join(utilsDir, mod);
    if (!existsSync(src)) {
      // 插件自己都没有这个模块：无从投放，交给脚本自己处理缺失
      continue;
    }
    if (existsSync(dst)) {
      let same = false;
      try {
        same = readFileSync(src).equals(readFileSync(dst));
      } catch {
        same = false;
      }
      if (same) {
        result.provisioned.push({ module: mod, action: 'already-identical' });
      } else {
        // ⛔ 不覆盖用户版本
        result.conflicts.push({
          module: mod,
          path: dst,
          reason: '工作区 _utils/ 已有同名但内容不同的文件，未覆盖，改用工作区版本',
        });
      }
      continue;
    }
    plan.push({ mod, src, dst });
  }

  if (plan.length === 0) return result;

  try {
    if (!existsSync(utilsDir)) mkdirSync(utilsDir, { recursive: true });
    for (const { mod, src, dst } of plan) {
      copyFileSync(src, dst);
      result.provisioned.push({ module: mod, action: 'copied' });
    }
  } catch (err) {
    // 工作区不可写：把已经拷进去的回滚掉，并让调用方标 unavailable
    for (const { dst } of plan) {
      try { if (existsSync(dst)) unlinkSync(dst); } catch { /* 不可写也删不掉，忽略 */ }
    }
    return {
      ok: false,
      provisioned: [],
      conflicts: result.conflicts,
      error: `工作区 _utils/ 不可写，无法投放依赖模块：${err?.code ?? err?.message ?? err}`,
    };
  }
  return result;
}

/**
 * 找一份视觉审查能吃的图（PDF/PNG/JPG）。vision 脚本要 image 位置参数（:372）。
 * 优先 PDF（矢量终稿），其次位图。
 */
function firstImage(workspace, subdir) {
  const dir = path.join(workspace, subdir);
  if (!existsSync(dir)) return null;
  const names = readdirSync(dir).sort();
  for (const re of [/\.pdf$/i, /\.png$/i, /\.jpe?g$/i]) {
    for (const name of names) {
      if (!re.test(name)) continue;
      const full = path.join(dir, name);
      try {
        if (statSync(full).isFile()) return `${subdir}/${name}`;
      } catch { /* 读不了就跳过 */ }
    }
  }
  return null;
}

function firstFile(workspace, subdir, re) {
  const dir = path.join(workspace, subdir);
  if (!existsSync(dir)) return null;
  for (const name of readdirSync(dir).sort()) {
    if (re.test(name) && statSync(path.join(dir, name)).isFile()) return `${subdir}/${name}`;
  }
  return null;
}

/**
 * 找一份**像 TikZ 图**的 .tex：latex_includes.tex 是插图宽度清单，不是 TikZ 源码，
 * 喂给 tikz_*_check 会得到"这不是 TikZ 文件"的假失败/假通过。
 */
function firstTikzFile(workspace) {
  const dir = path.join(workspace, 'figures');
  if (!existsSync(dir)) return null;
  for (const name of readdirSync(dir).sort()) {
    if (!/\.tex$/i.test(name) || /^latex_includes\.tex$/i.test(name)) continue;
    const full = path.join(dir, name);
    if (!statSync(full).isFile()) continue;
    try {
      if (/\\begin\{tikzpicture\}/.test(readFileSync(full, 'utf8'))) return `figures/${name}`;
    } catch { /* 读不了就跳过 */ }
  }
  return null;
}

function listFiles(workspace, subdir, re, limit) {
  const dir = path.join(workspace, subdir);
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    if (out.length >= limit) break;
    if (re.test(name) && statSync(path.join(dir, name)).isFile()) out.push(`${subdir}/${name}`);
  }
  return out;
}

function truncate(text) {
  const buf = Buffer.from(text ?? '', 'utf8');
  if (buf.length <= OUTPUT_LIMIT) return { text: buf.toString('utf8'), truncated: false };
  const head = buf.subarray(0, OUTPUT_LIMIT).toString('utf8');
  return {
    text: `${head}\n…[truncated: ${buf.length - OUTPUT_LIMIT} of ${buf.length} bytes dropped]`,
    truncated: true,
  };
}

// ── 运行环境发现 ──────────────────────────────────────────────────────────

const WSL_RELAY_BASH = /system32\\bash\.exe$/i;

/**
 * probe：跑 `<exe> -c "import sys"` / `-c "exit 0"` 判断能否真的执行。
 * 与 harvest 脚本自己的探测口径一致（compile_check.sh:16-22、tikz_check.sh:14-26）。
 */
function probe(exe, args, timeoutMs = 5000) {
  const r = spawnSync(exe, args, { timeout: timeoutMs, windowsHide: true, encoding: 'utf8' });
  return r.status === 0;
}

/**
 * 真实发现 python 与 Git Bash。
 * ⛔ Windows 上绝不回落到 C:\Windows\system32\bash.exe：那是坏的 WSL relay。
 * @returns {{python: string|null, bash: string|null, platform: string, rejected: string[]}|null}
 */
/** 缓存：探测要真起子进程，一个 gate 49 条不能每条探一次。@returns 同 discoverRuntime */
let _runtimeCache;
export function discoverRuntime() {
  if (!_runtimeCache) _runtimeCache = probeRuntime();
  return _runtimeCache;
}

/** 测试/换环境时清缓存 */
export function resetRuntimeCache() {
  _runtimeCache = undefined;
  _perlDirCache.clear();
}

function probeRuntime() {
  const platform = process.platform;
  const rejected = [];

  const pyCandidates = [
    process.env.MH_PYTHON,
    'python',
    'python',
    whichSync('python'),
    whichSync('python3'),
    whichSync('py'),
  ].filter(Boolean);

  let python = null;
  for (const cand of pyCandidates) {
    if (existsSync(cand) && probe(cand, ['-c', 'import sys'])) {
      python = cand;
      break;
    }
  }

  const bashCandidates = [
    process.env.MH_BASH,
    'C:\\Program Files\\Git\\bin\\bash.exe',
    'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
    whichSync('bash'),
  ].filter(Boolean);

  let bash = null;
  for (const cand of bashCandidates) {
    if (WSL_RELAY_BASH.test(cand)) {
      rejected.push(cand);
      continue;
    }
    if (existsSync(cand) && probe(cand, ['-c', 'exit 0'])) {
      bash = cand;
      break;
    }
  }

  if (!python && !bash) return null;
  return { python, bash, platform, rejected };
}

function whichSync(cmd) {
  const finder = process.platform === 'win32' ? ['where', [cmd]] : ['which', [cmd]];
  const r = spawnSync(finder[0], finder[1], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
  if (r.status !== 0 || !r.stdout) return null;
  const first = r.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean)[0];
  return first ?? null;
}

/** findGitPerl 的缓存（key=已发现的 bash 路径）。探测要真起子进程，不能每个 checker 探一次。 */
const _perlDirCache = new Map();

/**
 * 从已发现的 Git Bash 推导 **Git for Windows 自带的 perl**。
 *
 * 背景（实测）：Windows 上 `perl` 通常不在 PATH 里，但 Git 自带
 * `C:\Program Files\Git\usr\bin\perl.exe`；`latexmk` 是 perl 脚本，PATH 上没 perl 时
 * MiKTeX 报 `could not find the script engine 'perl'` 并以 **rc=1** 退出 —— 这才
 * 是"latexmk 不可用"的真正原因，不是缺 latexmk。
 *
 * 只认 Git 的两种固定布局，**绝不猜别的路径**：
 *   `<git>\bin\bash.exe`     → `<git>\usr\bin\perl.exe`
 *   `<git>\usr\bin\bash.exe` → `<git>\usr\bin\perl.exe`
 * 推导出的 perl 还必须**真实存在**且 `perl -v` **真跑通（rc=0）**，否则返回 null。
 *
 * @param {string|null} bash 已发现的 Git Bash 绝对路径
 * @returns {string|null} perl.exe 所在目录（`<git>\usr\bin`，供前置到子进程 PATH）；找不到为 null
 */
export function findGitPerl(bash) {
  if (process.platform !== 'win32' || !bash) return null;
  if (_perlDirCache.has(bash)) return _perlDirCache.get(bash);

  let result = null;
  const binDir = path.dirname(bash);
  const parent = path.dirname(binDir);

  // ⛔ 先判 `<git>\usr\bin\bash.exe`：它的 basename 也是 `bin`，顺序反了会解析成
  //    `<git>\usr\usr\bin`（实测漏掉这条路，必须 usr 那条在前）。
  let gitRoot = null;
  if (/^bin$/i.test(path.basename(binDir)) && /^usr$/i.test(path.basename(parent))) {
    gitRoot = path.dirname(parent);                                                         // <git>\usr\bin\bash.exe
  } else if (/^bin$/i.test(path.basename(binDir))) {
    gitRoot = parent;                                                                       // <git>\bin\bash.exe
  }

  if (gitRoot) {
    const dir = path.join(gitRoot, 'usr', 'bin');
    const exe = path.join(dir, 'perl.exe');
    if (existsSync(exe) && probe(exe, ['-v'])) result = dir;
  }

  _perlDirCache.set(bash, result);
  return result;
}

/**
 * 把一个目录前置到 env 的 PATH 上（返回新对象，**绝不改调用方的 process.env**）。
 * 已在该 PATH 里（大小写不敏感、忽略尾部分隔符）就不重复前置。
 */
function prependPath(env, dir) {
  const sep = process.platform === 'win32' ? ';' : ':';
  // Windows 的 env 键名大小写不定（实测本机是 `Path` 而不是 `PATH`），按大小写不敏感查找
  const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
  const cur = env[key] ?? '';
  const norm = (s) => (process.platform === 'win32' ? s.toLowerCase() : s).replace(/[\\/]+$/, '');
  const parts = cur.split(sep).filter(Boolean);
  if (parts.some((p) => norm(p) === norm(dir))) return { ...env };
  return { ...env, [key]: parts.length ? `${dir}${sep}${cur}` : dir };
}

// ── 默认 runner（真实 spawn） ─────────────────────────────────────────────

/**
 * 默认 runner：独立子进程，捕获完整 stdout/stderr，支持超时。
 * @returns {Promise<{code:number, stdout:string, stderr:string, timedOut:boolean, spawnError?:string}>}
 */
export function defaultRunner({ file, args, cwd, env, timeoutMs }) {
  return new Promise((resolve) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;

    const done = (payload) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ stdout, stderr, timedOut, ...payload });
    };

    let child;
    try {
      child = spawn(file, args, {
        cwd,
        env,
        windowsHide: true,
        // 不经 shell：参数里的引号/中文路径不参与任何 shell 解析
        shell: false,
      });
    } catch (err) {
      resolve({ code: 127, stdout: '', stderr: String(err?.message ?? err), timedOut: false, spawnError: 'EPERM' });
      return;
    }

    const timer = timeoutMs
      ? setTimeout(() => {
          timedOut = true;
          try { child.kill('SIGKILL'); } catch { /* 已退出 */ }
        }, timeoutMs)
      : null;

    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (d) => { stdout += d; });
    child.stderr?.on('data', (d) => { stderr += d; });

    child.on('error', (err) => {
      done({ code: 127, spawnError: err?.code ?? 'ENOENT' });
    });
    child.on('close', (code, signal) => {
      done({ code: typeof code === 'number' ? code : signal ? 128 : 127 });
    });
  });
}

// ── 退出码解释 ────────────────────────────────────────────────────────────

function classify(spec, raw) {
  const { code, timedOut, spawnError, stdout, stderr } = raw;
  if (timedOut) {
    return { status: 'error', code: 124, statusReason: '超时被终止（timeout）' };
  }
  if (spawnError) {
    return { status: 'unavailable', code, statusReason: `子进程无法启动：${spawnError}` };
  }
  const meaning = spec.exitMeaning?.[String(code)];
  if (meaning) {
    // 退出码 2/3 被复用，脚本自己的 [CHECK_UNAVAILABLE] 标记优先（writing_check.sh:25 等约定）
    if ((code === 2 || code === 3) && (stdout + stderr).includes(UNAVAILABLE_MARKER) && meaning !== 'fail') {
      return { status: 'unavailable', code, statusReason: `exit ${code} + ${UNAVAILABLE_MARKER} 标记 ⇒ 检查器没跑成` };
    }
    // ⛔ rc=0 也可能是"什么都没审"：脚本打印了"跳过…审计"就直接 return 0。
    //    这种情况必须降级成阻断型 skip，不能记 pass（否则"没查"就变成了"查过且通过"）。
    if (meaning === 'pass' && spec.silentPassMarkers?.length) {
      const hit = spec.silentPassMarkers.find((m) => (stdout + stderr).includes(m));
      if (hit) {
        return {
          status: 'skipped',
          code,
          statusReason: `exit 0 但输出含「${hit}」⇒ 本档没做实际审计，改为阻断型跳过（不代表通过）`,
        };
      }
    }
    return { status: meaning, code, statusReason: describe(spec, code, meaning) };
  }
  if (code === 0) return { status: 'pass', code, statusReason: 'exit 0' };
  // 计数型脚本（tikz_check.sh: exit $critical）：非 0 一律是 fail，与具体数值无关
  if (spec.exitCodeIsCount) {
    return { status: 'fail', code, statusReason: `exit ${code} = 检出 ${code} 个 CRITICAL（退出码是计数，不是 1/2/3 语义）` };
  }
  const fallback = spec.nonzeroMeans ?? 'fail';
  return { status: fallback, code, statusReason: `exit ${code} 未在 exitMeaning 中登记，按默认 ${fallback}` };
}

function describe(spec, code, meaning) {
  switch (`${code}:${meaning}`) {
    case '2:skipped': return 'exit 2 = 跳过/证据不足（该脚本不区分二者，须看 stdout；不代表通过）';
    case '2:unavailable': return 'exit 2 = 检查器不可用（本脚本把"没查成"用 2 表示）';
    // ⛔ warn 与 skipped 是两件事：审计真的跑完了，只是发现了警告级问题。
    //    写成 skipped 会把"查过且有问题"说成"没查"；写成 pass 又把"有问题"说成"没问题"。
    case '2:warn': return 'exit 2 = 仅警告项：审计已真实执行并发现问题（可继续，但须复查，不能当作通过）';
    case '3:unavailable': return 'exit 3 = 环境故障/依赖缺失';
    case '3:fail': return 'exit 3 = 该脚本把 3 当作失败计数（非环境故障）';
    case '1:fail': return 'exit 1 = 阻断项';
    default: return `exit ${code} ⇒ ${meaning}`;
  }
}


/**
 * 隔离执行：把工作区复制到临时目录再跑，跑完丢弃。
 *
 * 用于"只想看闸结论、不想动项目"的验证场景。**不改变判定**：rc/stdout/stderr
 * 与不隔离时一致，只有 cwd 换了。
 */
function isolateWorkspace(workspace) {
  const tmpRoot = mkdtempSync(path.join(tmpdir(), 'mathlab-isolate-'));
  const mirror = path.join(tmpRoot, 'ws');
  copyTree(workspace, mirror);
  return { root: tmpRoot, mirror };
}

/** 递归复制（⛔ 不用 fs.cpSync：本机 Node 24.14.1 上它对任意源都会让进程崩掉） */
function copyTree(from, to, skip = new Set(['.git', 'node_modules', '.mathlab'])) {
  mkdirSync(to, { recursive: true });
  let entries;
  try {
    entries = readdirSync(from, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (skip.has(entry.name)) continue;
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    try {
      if (entry.isDirectory()) copyTree(src, dst, skip);
      else if (entry.isFile()) copyFileSync(src, dst);
    } catch {
      // 单个文件读不了（权限/符号链接）不阻断整次隔离
    }
  }
}

// ── runChecker ────────────────────────────────────────────────────────────

/**
 * 跑单个质检器。
 * @param {string} name CHECKER_SPECS 里的 name
 * @param {string} workspace 工作区根目录（绝对路径）
 * @param {{timeoutMs?:number, env?:object, runner?:Function, runtime?:object|null}} [opts]
 */
export async function runChecker(name, workspace, opts = {}) {
  const { timeoutMs = 180_000, env = {}, runner = defaultRunner, provisionUtils = true } = opts;
  const provisionMode = provisionUtils;
  // 隔离执行：复制一份工作区去跑，原项目一个字节都不动
  const isolate = opts.isolate === true;
  let effectiveWorkspace = workspace;
  let isolation = null;
  if (isolate) {
    isolation = isolateWorkspace(workspace);
    effectiveWorkspace = isolation.mirror;
  }
  const cleanupIsolation = () => {
    if (isolation) {
      try { rmSync(isolation.root, { recursive: true, force: true }); } catch { /* 清不掉不掩盖结果 */ }
    }
  };
  const toolsDir = opts.toolsDir ?? PLUGIN_TOOLS;
  const spec = CHECKER_BY_NAME.get(name);
  const started = Date.now();

  const finish = (payload) => ({
    name,
    script: spec?.script ?? name,
    durationMs: Date.now() - started,
    truncated: false,
    ...payload,
  });

  if (!spec) {
    return finish({ code: null, status: 'unavailable', statusReason: `未登记的质检器：${name}`, stdout: '', stderr: '', command: [] });
  }
  if (spec.enabled === false) {
    return finish({ code: null, status: 'skipped', statusReason: spec.notes ?? '本插件未启用该检查器', stdout: '', stderr: '', command: [] });
  }
  // 能力未配置（如视觉模型凭证）：不执行子进程，明确记 not-configured，绝不当作"查过了"
  if (spec.requiresEnv === 'vision' && !hasVisionCredentials()) {
    return finish({
      code: null,
      status: 'skipped',
      skipClass: SKIP_NOT_CONFIGURED,
      statusReason:
        '视觉审查未配置（缺 EDITOR_AI_API_KEY / OPENAI_API_KEY），本步的视觉检查未执行 —— 这不是"检查通过"',
      stdout: '',
      stderr: '',
      command: [],
    });
  }
  if (spec.invocable === false) {
    return finish({ code: null, status: 'unavailable', statusReason: spec.notes ?? '无 CLI 入口', stdout: '', stderr: '', command: [] });
  }

  const runtime = 'runtime' in opts ? opts.runtime : discoverRuntime();
  const interp = spec.kind === 'bash' ? runtime?.bash : runtime?.python;
  if (!interp) {
    return finish({
      code: null, status: 'unavailable',
      statusReason: `找不到可用的 ${spec.kind === 'bash' ? 'Git Bash' : 'python'} 运行时`,
      stdout: '', stderr: '', command: [],
    });
  }

  const scriptPath = path.join(toolsDir, spec.script);
  if (!existsSync(scriptPath)) {
    cleanupIsolation();
    return finish({ code: null, status: 'unavailable', statusReason: `脚本不存在：${scriptPath}`, stdout: '', stderr: '', command: [], scriptPath });
  }

  const cwd = spec.cwd === 'script' ? path.dirname(scriptPath) : effectiveWorkspace;
  const ctx = { workspace: effectiveWorkspace, scriptPath, runtime };
  const resolved = typeof spec.args === 'function' ? spec.args(ctx) : spec.args;
  if (resolved === null || resolved === undefined) {
    cleanupIsolation();
    return finish({ code: null, status: 'skipped', statusReason: '缺少该检查器必需的参数/被判据文件不存在，未运行', stdout: '', stderr: '', command: [] });
  }

  // 依赖 _utils/ 兄弟模块的脚本：执行前投放到工作区，否则必然 exit 3（figure_check.sh:664-674）
  let provision = { ok: true, provisioned: [], conflicts: [], skipped: true };
  if (spec.requiresUtils?.length) {
    if (provisionMode === false) {
      provision.skipped = true;
    } else {
      provision = provisionUtilsInto(effectiveWorkspace, spec.requiresUtils, toolsDir);
      provision.skipped = false;
      if (!provision.ok) {
        cleanupIsolation();
        return finish({
          code: null, status: 'unavailable',
          statusReason: provision.error,
          stdout: '', stderr: '', command: [], provision,
        });
      }
    }
  }

  const argv = [interp, scriptPath, ...resolved];
  const childEnv = {
    ...process.env,
    ...runtimeEnv(runtime),
    ...(isCompileSpec(spec) ? compileEnv(runtime) : {}),
    ...env,
  };

  let raw;
  try {
    raw = await runner({ file: interp, args: [scriptPath, ...resolved], cwd, env: childEnv, timeoutMs });
  } catch (err) {
    cleanupIsolation();
    return finish({
      code: null, status: 'error', statusReason: `runner 抛错：${err?.message ?? err}`,
      stdout: '', stderr: String(err?.stack ?? err), command: argv,
    });
  }

  const out = truncate(raw.stdout);
  const errOut = truncate(raw.stderr);
  const verdict = classify(spec, { ...raw, stdout: out.text, stderr: errOut.text });

  // 旁路复核：只在脚本判 pass 时做，且**只加强不削弱**
  // （脚本判 fail 一律不翻案；找不到 figures/ 或没有 gen_fig*.py 时不介入）
  let bypass = null;
  if (verdict.status === 'pass' && spec.bypassCheck) {
    const b = detectTextGrepBypass(effectiveWorkspace, spec.bypassCheck);
    if (b.bypassed) {
      bypass = b;
      verdict.status = 'fail';
      verdict.statusReason =
        `${spec.script} 被注释绕过：剥掉注释与字符串后代码里没有 ${b.evidence.perToken.map((x) => x.token).join('/')}` +
        `（${b.reason}）。脚本原判 exit ${verdict.code}=通过，gates 复核后不予认可。`;
    }
  }

  cleanupIsolation();

  // 风险宣告：这个 checker 会往工作区写文件，调用方必须知道项目可能被改
  const writeRisk = WRITES_TO_CWD[name] ?? null;

  return finish({
    code: verdict.code,
    status: verdict.status,
    statusReason: verdict.statusReason,
    stdout: out.text,
    stderr: errOut.text,
    truncated: out.truncated || errOut.truncated,
    command: argv,
    cwd,
    isolated: isolate,
    provision,
    ...(bypass ? { bypass } : {}),
    ...(writeRisk
      ? {
          wroteToWorkspace: true,
          writesToCwd: writeRisk.files,
          writesWhere: writeRisk.where,
          writeTarget: isolate ? effectiveWorkspace : workspace,
        }
      : {}),
    warnings: provision.conflicts.map((c) => c.reason),
  });
}

/** 子进程编码/locale：Windows 控制台默认 GBK，Git Bash 的 grep -P 需要 UTF-8 locale */
function runtimeEnv(runtime) {
  const env = { PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8', LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' };
  if (runtime?.python) env.MH_PYTHON = runtime.python.replace(/\\/g, '/');
  env.MSYS_NO_PATHCONV = '1';
  return env;
}

/**
 * 编译类 checker 的额外 env：把 Git 自带 perl 目录前置进子进程 PATH。
 *
 * 为什么必须带：checker（compile_check.sh 及其调用的 python）里若再起 latexmk，
 * latexmk 是 perl 脚本，**继承的是这个子进程的 PATH**；不给 perl 目录，
 * MiKTeX 依旧报 `could not find the script engine 'perl'` —— 外层 probeToolchain
 * 修好不等于 checker 里能跑。
 *
 * ⛔ 只给编译类加：Git 的 `usr\bin` 里有 grep/find/sed 等 366 个 exe，全局前置会
 *    悄悄换掉其它 45 条 checker 用的 Windows 工具（行为漂移）。perl 只有编译用得上。
 */
function compileEnv(runtime) {
  const perlDir = findGitPerl(runtime?.bash ?? null);
  if (!perlDir) return {};
  const merged = prependPath({ ...process.env, ...runtimeEnv(runtime) }, perlDir);
  // 只取 PATH 这一项（其余键由 runtimeEnv 负责，避免重复/覆盖）
  const key = Object.keys(merged).find((k) => k.toUpperCase() === 'PATH');
  return key ? { [key]: merged[key] } : {};
}

/** 该 checker 是否属于编译类（steps 含 compile） */
function isCompileSpec(spec) {
  return Array.isArray(spec.steps) && spec.steps.includes('compile');
}

// ── 工具链探测（compile 分支用） ──────────────────────────────────────────

/**
 * 一次性探测本机工具链。**每次进程启动只探一次**（结果由调用方持有）。
 *
 * ⛔ 不做跨进程磁盘缓存：环境会变（装了/卸了 perl、换了 TeX 发行版），
 *    磁盘缓存会变成陈旧谎话 —— 那正是"每次编译都白跑一次 latexmk"的同类错误。
 *
 * ⛔⛔ **判定必须真跑并看退出码，不能只看 PATH 上有没有这个文件**：
 *    实测 latexmk.exe 一直在 PATH 上，但缺 perl 时它以 **rc=1** 退出并打印
 *    `MiKTeX could not find the script engine 'perl'`。"文件存在"会把它误判成 true；
 *    只看 stdout 里有没有版本串同样不可靠 —— 必须以退出码为准。
 *
 * 修复：先发现 **Git 自带 perl**，把它的 `usr/bin` 前置进**子进程 env 的 PATH**
 * （不改父进程环境），再在**同一个 env** 下真跑 latexmk/xelatex/perl。
 *
 * 探测本身**绝不抛异常**：缺命令返回 false，不阻塞调用方。
 *
 * @returns {{latexmk:boolean, xelatex:boolean, perl:boolean, bash:string|null, python:string|null, platform:string, perlDir:string|null}}
 * @param {{env?: object, runtime?: object}} [opts] 仅测试注入用（模拟"这台机器没有 perl"）；
 *        默认值就是真实环境，生产调用不传参 ⇒ 行为与之前一致。
 */
export function probeToolchain(opts = {}) {
  const runtime = 'runtime' in opts ? opts.runtime : discoverRuntime();
  const baseEnv = opts.env ?? process.env;
  const perlDir = findGitPerl(runtime?.bash ?? null);

  // 子进程 env：前置 perl 目录（只影响本进程 spawn 的子进程，父进程 PATH 原样不动）
  const env = perlDir ? prependPath(baseEnv, perlDir) : { ...baseEnv };

  const run = (cmd, args) => {
    try {
      const r = spawnSync(cmd, args, { encoding: 'utf8', windowsHide: true, timeout: 8000, env });
      // ENOENT / EPERM / 超时（r.error 有值）一律算不可用；只有 rc=0 才算可用
      return !r.error && r.status === 0;
    } catch {
      return false;
    }
  };

  return {
    latexmk: run('latexmk', ['-v']),
    xelatex: run('xelatex', ['--version']),
    perl: run('perl', ['-v']),
    bash: runtime?.bash ?? null,
    python: runtime?.python ?? null,
    platform: process.platform,
    perlDir,
  };
}

// ── .mathlab/state.json（工作台唯一数据源） ───────────────────────────────

/**
 * state.json 的格式版本。**必须与 lib/client.js:257 `STATE_VERSION = 1` 一致**；
 * client 见到更大的版本号会把面板标成 truncated。
 */
export const STATE_VERSION = 1;

/** 与 client.js:341 `STEP_STATUS` 白名单逐字一致（写别值会被降级成 unknown） */
export const STATE_STEP_STATUS = new Set(['pending', 'running', 'passed', 'failed', 'unknown']);

/**
 * 把一次 runGate 的结果映射成 client.js 认识的 step.status。
 *
 * ⛔ 这里只有「真的跑过」才会给出 passed。skipped/unavailable 一律不是 passed：
 *    client.js:212 把它们显示成黄灯，不是绿灯 —— 写 passed 就是伪造。
 */
function stepStatusFromGate(result) {
  if (result.pass === true) return 'passed';
  // 没有 fail 但有"没查成"（skip/unavailable/error/warn）⇒ 不能算通过
  if (result.summary.fail > 0 || result.summary.error > 0) return 'failed';
  if (result.summary.warn > 0) return 'pending';
  if (result.summary.blockingSkips > 0 || result.summary.effectiveUnavailable > 0) return 'pending';
  if (!result.summary.artifacts.hasAny) return 'pending';
  return 'failed';
}

/** 原子写：同目录 tmp + rename（跨盘 rename 会失败，所以 tmp 必须同目录） */
function writeJsonAtomic(filePath, data) {
  const dir = path.dirname(filePath);
  mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.state.${process.pid}.${Date.now()}.tmp`);
  try {
    writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
    renameSync(tmp, filePath);
  } catch (err) {
    try { if (existsSync(tmp)) unlinkSync(tmp); } catch { /* 清理失败不掩盖原始错误 */ }
    throw err;
  }
}

/**
 * 把本次 runGate 结果并进 `<workspace>/.mathlab/state.json`。
 *
 * 规则：
 *   · **只增改本步**，其它步原样保留（跨步累积，不清空历史）；
 *   · `only` 局部跑时只更新跑到的条目，没跑的保留原值（不留空的"假 unknown"）；
 *   · 原子写（同目录 tmp + rename）；
 *   · 任何失败都不抛，返回 `{ok:false, error}` 由调用方决定怎么报。
 *
 * @returns {{ok:boolean, file:string, error?:string, created?:boolean}}
 */
/**
 * 写 `.mathlab/PLUGIN.json` —— 本插件的"工作区已接入"标记。
 *
 * 为什么单独成函数：工作台 tab 只在 mathlab 预设下显示，而浏览器半读不到当前预设
 * （client domain 只有 layout/locale/sessions/slots/theme/timer/uiWorkspace/workspaces）。
 * 这个文件只由本插件创建，pct/nature 等预设永远不会写它 ⇒ 有它 = 本插件在工作。
 *
 * 什么时候写：`writeStepState`（每次跑闸）会顺带写；`intake` 步也可以直接调它，
 * 这样"刚做完需求确认"就能让工作台 tab 出现，不必等第一次跑闸。
 *
 * 幂等：已存在就不覆盖（保留最早的 createdAt）。
 *
 * @returns {{ok: boolean, file: string, created: boolean, error?: string}}
 */
export function writePluginMarker(workspace) {
  const dir = path.join(workspace, '.mathlab');
  const marker = path.join(dir, 'PLUGIN.json');
  const existed = existsSync(marker);
  if (existed) return { ok: true, file: marker, created: false };
  try {
    mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      marker,
      JSON.stringify({
        plugin: '@zws/dsh-mathlab',
        preset: 'mathlab',
        stateVersion: STATE_VERSION,
        createdAt: new Date().toISOString(),
      }, null, 2),
      'utf8',
    );
    return { ok: true, file: marker, created: true };
  } catch (err) {
    return { ok: false, file: marker, created: false, error: String(err?.message ?? err) };
  }
}

export function writeStepState(step, workspace, result) {
  const dir = path.join(workspace, '.mathlab');
  const file = path.join(dir, 'state.json');
  let previous = { version: STATE_VERSION, steps: {} };

  // 每次跑闸顺带确保"本插件已接入"标记存在（工作台 tab 靠它显示）
  writePluginMarker(workspace);

  if (existsSync(file)) {
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'));
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
        previous = {
          ...parsed,
          version: STATE_VERSION,
          steps: (parsed.steps !== null && typeof parsed.steps === 'object' && !Array.isArray(parsed.steps))
            ? parsed.steps
            : {},
        };
      }
    } catch {
      // 坏 JSON：不静默丢历史，但也无法合并 ⇒ 只覆盖本步，其余无从保留
      previous = { version: STATE_VERSION, steps: {} };
    }
  }
  const created = !existsSync(file);

  const declared = STEP_OUTPUTS.get(step) ?? [];
  const present = declared.filter((rel) => existsSync(path.join(workspace, rel)));

  const gateResults = result.results.map((r) => ({
    name: r.name,
    status: r.status,
    code: typeof r.code === 'number' ? r.code : null,
  }));

  const entry = {
    status: stepStatusFromGate(result),
    outputs: present,
    gate: {
      pass: result.pass === true,
      at: new Date().toISOString(),
      results: gateResults,
      // 下面几个是 client 不认识、但排错必需的附加信息（client 忽略未知键）
      scope: result.summary.total,
      blockingSkips: result.summary.blockingSkips,
      structurallyUnavailable: result.summary.structurallyUnavailable,
      effectiveUnavailable: result.summary.effectiveUnavailable,
      reason: result.summary.statusReason,
    },
  };

  const next = { ...previous, version: STATE_VERSION, steps: { ...previous.steps, [step]: entry } };

  try {
    writeJsonAtomic(file, next);
    return { ok: true, file, created };
  } catch (err) {
    return {
      ok: false,
      file,
      error: `写入 .mathlab/state.json 失败：${err?.code ?? err?.message ?? err}`,
    };
  }
}

// ── 旁路检测（gates 层的"只加强不削弱"复核） ─────────────────────────────

/**
 * 用 Python `tokenize` 把源码拆成「真代码」与「注释」两部分。
 *
 * ⛔ 不用正则：正则分不清 `# setup_style`（注释）与 `setup_style()`（调用），
 *    也处理不了三引号 docstring、嵌套 f-string、行内 `#` 里的引号。
 *    tokenize 是唯一能可靠区分 token 类型的做法。
 *
 * 只输出 token 文本，不执行被测文件（不 import、不 eval）。
 */
const PY_TOKEN_SPLIT = String.raw`
import io, json, sys, tokenize

tokens = sys.argv[1].split(",")
files = sys.argv[2:]
out = {}
for path in files:
    try:
        src = open(path, encoding="utf-8", errors="replace").read()
    except OSError:
        continue
    code, comments, strings = [], [], []
    try:
        for tok in tokenize.generate_tokens(io.StringIO(src).readline):
            t = tok.type
            if t == tokenize.COMMENT:
                comments.append(tok.string)
                continue
            if t == tokenize.STRING:
                strings.append(tok.string)
                continue
            if t == getattr(tokenize, "FSTRING_MIDDLE", -1):
                strings.append(tok.string)
                continue
            code.append(tok.string)
    except (tokenize.TokenError, IndentationError):
        continue
    out[path] = {"code": "".join(code), "comments": "".join(comments), "strings": "".join(strings)}
sys.stdout.write(json.dumps(out))
`;

/** 单层同目录本地模块（镜像 figure_check.sh:32-59 的 _expanded_src，不递归） */
function sameDirLocalModules(filePath) {
  const dir = path.dirname(filePath);
  const self = path.basename(filePath);
  const found = [];
  let src = '';
  try { src = readFileSync(filePath, 'utf8'); } catch { return found; }
  const names = new Set();
  for (const m of src.matchAll(/^\s*from\s+([A-Za-z_][A-Za-z0-9_]*)/gm)) names.add(m[1]);
  for (const m of src.matchAll(/^\s*import\s+(.+)$/gm)) {
    for (const part of m[1].split(',')) {
      const n = part.trim().split(/\s+as\s+/)[0].trim();
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(n)) names.add(n);
    }
  }
  for (const name of names) {
    const f = path.join(dir, `${name}.py`);
    // ⛔ 排除自引用（脚本名恰好等于模块名时会把自己再拼一遍）
    if (existsSync(f) && path.basename(f) !== self) found.push(f);
  }
  return found;
}

/**
 * 复核「文本存在性」类判据有没有被注释/字符串绕过。
 *
 * 只做加强：脚本判 pass 时才调用；判 fail 时一律不翻案。
 *
 * @returns {{bypassed:boolean, reason?:string, evidence?:object}}
 */
export function detectTextGrepBypass(workspace, { dir = 'figures', pattern = /^gen_fig.*\.py$/i, tokens = [] } = {}) {
  const figuresDir = path.join(workspace, dir);
  if (!existsSync(figuresDir)) return { bypassed: false, reason: 'no-figures-dir' };

  let scripts;
  try {
    scripts = readdirSync(figuresDir)
      .filter((n) => pattern.test(n))
      .map((n) => path.join(figuresDir, n))
      .filter((p) => { try { return statSync(p).isFile(); } catch { return false; } });
  } catch { return { bypassed: false, reason: 'unreadable-figures-dir' }; }

  // 没有出图脚本 ⇒ 不介入，保持脚本原判
  if (scripts.length === 0) return { bypassed: false, reason: 'no-gen-fig-scripts' };
  if (tokens.length === 0) return { bypassed: false, reason: 'no-tokens' };

  // 脚本 + 其同目录本地模块（与 figure_check.sh 的 _expanded_src 同口径）
  const files = [...new Set(scripts.flatMap((s) => [s, ...sameDirLocalModules(s)]))];

  const rt = discoverRuntime();
  if (!rt?.python) return { bypassed: false, reason: 'no-python' };

  const r = spawnSync(rt.python, ['-c', PY_TOKEN_SPLIT, tokens.join(','), ...files], {
    encoding: 'utf8', windowsHide: true, timeout: 20_000,
    env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
  });
  if (r.status !== 0 || !r.stdout) return { bypassed: false, reason: 'tokenize-failed' };

  let split;
  try { split = JSON.parse(r.stdout); } catch { return { bypassed: false, reason: 'tokenize-bad-json' }; }

  const perToken = [];
  for (const token of tokens) {
    const inCode = Object.values(split).some((f) => f.code.includes(token));
    const inComment = Object.values(split).some((f) => f.comments.includes(token));
    const inString = Object.values(split).some((f) => f.strings.includes(token));
    if (!inCode && (inComment || inString)) {
      perToken.push({ token, where: inComment ? 'comment' : 'string' });
    }
  }

  if (perToken.length === 0) return { bypassed: false, reason: 'tokens-present-in-real-code' };

  return {
    bypassed: true,
    reason: perToken
      .map((p) => `${p.token} 只出现在${p.where === 'comment' ? '注释' : '字符串'}里`)
      .join('；'),
    evidence: { files: Object.keys(split).length, perToken },
  };
}

// ── runGate ───────────────────────────────────────────────────────────────

/**
 * 检查某步的声明产物是否已存在（守卫"什么都没做也算通过"）。
 * @returns {{present:string[], missing:string[], hasAny:boolean}}
 */
export function stepArtifacts(step, workspace) {
  const declared = STEP_OUTPUTS.get(step) ?? [];
  const present = [];
  const missing = [];
  for (const rel of declared) {
    if (existsSync(path.join(workspace, rel))) present.push(rel);
    else missing.push(rel);
  }
  return { present, missing, hasAny: present.length > 0 };
}

/**
 * 跑一个步骤的所有质检器（**串行**，每个独立子进程）。
 *
 * ── pass 判定（三件事同时成立，缺一不可） ────────────────────────────────
 *   ① 无 fail / error / unavailable；
 *   ② 阻断性 skip（skipClass='needs-input'）= 0 —— "没查"不等于"查过且通过"；
 *   ③ 该步声明产物至少存在一个（或调用方用 exemptions 显式登记豁免）。
 * ①②由检查器决定，③由工作区实际产物决定。这三条刻意分开：脚本 rc=0 只证明
 * "脚本跑完没闹"，不证明"这一步做完了"。典型反例：data_profile.py 在无数据时
 * 退 0（它的语义就是"建档成功，含无数据"），但那不等于赛题分析已完成。
 *
 * @param {string} step STEP_NAMES 之一
 * @param {string} workspace
 * @param {{only?:string[], blockingOnly?:boolean, timeoutMs?:number, env?:object,
 *          runner?:Function, includeMutating?:boolean, provisionUtils?:boolean,
 *          exemptions?:Array<{checker?:string, reason:string, by?:string}>}} [opts]
 */
export async function runGate(step, workspace, opts = {}) {
  const {
    only, blockingOnly = false, timeoutMs, env, runner,
    includeMutating = false, provisionUtils = true, exemptions = [], writeState = true, isolate = false,
  } = opts;
  if (!STEP_NAMES.includes(step)) {
    throw new Error(`未知步骤：${step}（可选：${STEP_NAMES.join(', ')}）`);
  }

  // ⛔ 需求确认是**所有正式步骤的前置**：没做 intake 不许开工。
  //    这不是 prompt 建议，是判定 —— 缺 BRIEF.json 直接整步记为 needs-input 型阻断。
  //    intake 自己当然不查自己（否则死锁）。
  if (step !== 'intake' && opts.checkIntake !== false) {
    const brief = checkBrief(workspace);
    if (!brief.ok) {
      const blocked = {
        name: 'intake/SKILL.md',
        script: 'intake/SKILL.md',
        code: null,
        status: 'skipped',
        skipClass: 'needs-input',
        statusReason: `开工前需求确认未完成：${brief.reason}`,
        stdout: '',
        stderr: '',
        durationMs: 0,
        command: null,
        cwd: workspace,
        truncated: false,
        structural: false,
      };
      const out = {
        step,
        pass: false,
        results: [blocked],
        summary: {
          step,
          total: 1,
          pass: 0,
          fail: 0,
          warn: 0,
          skipped: 1,
          unavailable: 0,
          error: 0,
          blockingSkips: 1,
          structurallyUnavailable: 0,
          effectiveUnavailable: 0,
          mutatingSkipped: [],
          unconfigured: [],
          requiresAction: ['先完成 skills/intake：问清 6 项并写 .mathlab/BRIEF.json'],
          statusReason: `⛔ 需求确认未完成，${step} 步未执行：${brief.reason}`,
          briefMissing: brief.missing,
          briefBadValues: brief.badValues,
        },
      };
      if (writeState) {
        try {
          writeStepState(step, workspace, out);
        } catch (err) {
          out.stateWriteError = err?.code ?? err?.message ?? String(err);
        }
      }
      return out;
    }
  }

  let specs = specsForStep(step);
  if (only) {
    const allow = new Set(only);
    specs = specs.filter((s) => allow.has(s.name) || allow.has(s.script));
  }
  if (blockingOnly) specs = specs.filter((s) => s.blocking);

  // ⛔ 必须在**跑检查器之前**采样产物：有些检查器会边查边写（data_profile.py 无数据也写
  //    DATA_PROFILE.json），跑完再查就成了"脚本自己产出自己的证据"，守卫形同虚设。
  const artifactsBefore = stepArtifacts(step, workspace);

  /** 调用方登记的用户豁免：按 checker 名匹配，或 checker:'*' 表示整步豁免 */
  const exemptFor = (name) =>
    exemptions.find((e) => e.checker === name || e.checker === '*' || e.checker === undefined);

  const results = [];
  const mutatingSkipped = [];
  for (const spec of specs) {
    let result;
    if (spec.mutates && !includeMutating) {
      mutatingSkipped.push(spec.name);
      result = {
        name: spec.name, script: spec.script, code: null, status: 'skipped',
        skipClass: SKIP_NEEDS_INPUT,
        statusReason: '会改写工作区文件，runGate 默认不跑（需 includeMutating:true）',
        needsInput: spec.needsInput,
        stdout: '', stderr: '', durationMs: 0, command: [], truncated: false,
      };
    } else {
      result = await runChecker(spec.name, workspace, { timeoutMs, env, runner, provisionUtils, isolate });
      // 结构性不可执行：库模块 / 写盘工具 / 分组冲突 —— 它们**永远**不会 pass，
      // 也不该让整步永红（恒红的闸会被无视）。单列出来，可见但不阻断。
      if (result.status === 'unavailable' && isStructural(spec)) {
        result.structural = true;
        result.statusReason = `${result.statusReason}｜结构性不可执行（${spec.structuralWhy ?? '非检查器'}），不计入阻断`;
      }
      if (result.status === 'skipped') {
        const ex = exemptFor(spec.name);
        // ⛔ runChecker 可能已经给出更精确的类别（如 requiresEnv 缺失 ⇒ not-configured），
        //    不能拿 spec 的静态默认值把它盖回去，否则"能力未配置"会被误算成"缺输入"而阻断。
        const runtimeClass = result.skipClass;
        // 有用户豁免记录的 skip 视为"允许跳过"
        result.skipClass = ex
          ? SKIP_NOT_APPLICABLE
          : (runtimeClass ?? spec.skipClass ?? SKIP_NEEDS_INPUT);
        result.needsInput = spec.needsInput;
        if (ex) {
          result.exemption = { reason: ex.reason, by: ex.by ?? null };
          result.statusReason = `${result.statusReason} [用户豁免：${ex.reason}]`;
        } else if (result.skipClass === SKIP_NEEDS_INPUT) {
          result.statusReason = `${result.statusReason}｜需要先产出：${spec.needsInput}`;
        }
      }
    }
    results.push(result);
  }

  const count = (s) => results.filter((r) => r.status === s).length;
  const structural = results.filter((r) => r.structural);
  const blockingSkip = results.filter(
    (r) => r.status === 'skipped' && r.skipClass === SKIP_NEEDS_INPUT && !r.exemption,
  );
  // 能力未配置：不阻断，但必须在 summary 里显著声明（绝不让人以为"查过了"）
  const unconfigured = results.filter(
    (r) => r.status === 'skipped' && r.skipClass === SKIP_NOT_CONFIGURED,
  );

  const artifacts = artifactsBefore;
  const stepExempt = exemptions.find((e) => e.checker === '*' || e.checker === undefined);

  // ⛔ mutating 型闸被跳过：两种情形都要暴露出来，不能给"没查=绿点"
  //   a) 该步**所有**阻断闸都是 mutating 且被跳过 ⇒ 这一步其实没被查过
  //   b) 有 mutating 闸被跳过（即使还有别的阻断闸真跑了）⇒ 必须在 requiresAction 里提示
  const blockingSpecs = specs.filter((s) => s.blocking);
  const blockingAllMutatingSkipped =
    blockingSpecs.length > 0
    && blockingSpecs.every((s) => s.mutates && !includeMutating);

  // 有效阻断不可用 = unavailable 里排除结构性不可执行项
  const effectiveUnavailable = results.filter(
    (r) => r.status === 'unavailable' && !r.structural,
  ).length;

  const summary = {
    step,
    total: results.length,
    pass: count('pass'),
    fail: count('fail'),
    warn: count('warn'),
    skipped: count('skipped'),
    unavailable: count('unavailable'),
    effectiveUnavailable,
    structurallyUnavailable: structural.length,
    error: count('error'),
    blockingFailures: results.filter((r) => r.status === 'fail' && CHECKER_BY_NAME.get(r.name)?.blocking).length,
    blockingSkips: blockingSkip.length,
    unconfigured: unconfigured.map((r) => r.name),
    mutatingSkipped,
    blockingAllMutatingSkipped,
    artifacts: { present: artifacts.present, missing: artifacts.missing, hasAny: artifacts.hasAny },
  };

  // ① 检查器层面：fail / error / 有效 unavailable（结构性不可执行不算）
  //    warn（如 facts_audit paper 档"仅警告项"）也不给绿点：有警告就不是干净通过。
  const checkersClean = summary.fail === 0 && summary.error === 0 && effectiveUnavailable === 0 && summary.warn === 0;
  // ② 没有"该跑却没跑"的 skip
  const noBlockingSkip = blockingSkip.length === 0;
  // ③ 该步真的产出过东西（或有用户豁免）
  const artifactsOk = artifacts.hasAny || Boolean(stepExempt);
  // ④ 阻断闸不是"全靠跳过得来的绿点"
  const noMutatingHole = !blockingAllMutatingSkipped;
  const pass = checkersClean && noBlockingSkip && artifactsOk && noMutatingHole;

  summary.requiresAction = [
    ...results.filter((r) => ['fail', 'error'].includes(r.status)).map((r) => r.name),
    ...results.filter((r) => r.status === 'warn').map((r) => r.name),
    ...results.filter((r) => r.status === 'unavailable' && !r.structural).map((r) => r.name),
    ...blockingSkip.map((r) => r.name),
  ];
  summary.missingArtifacts = artifactsOk ? [] : artifacts.missing;
  summary.exempted = exemptions.map((e) => ({ checker: e.checker ?? '*', reason: e.reason, by: e.by ?? null }));
  summary.structural = structural.map((r) => ({ name: r.name, why: r.statusReason }));

  // 给调用方一句能直接展示的话
  const reasons = [];
  if (!artifacts.hasAny && !stepExempt) {
    reasons.push(`工作区无该步产物（缺 ${artifacts.missing.join('、')}），检查未真正执行`);
  }
  if (!checkersClean) {
    const parts = [];
    if (summary.fail > 0) parts.push(`${summary.fail} 失败`);
    if (summary.warn > 0) parts.push(`${summary.warn} 仅警告`);
    if (effectiveUnavailable > 0) parts.push(`${effectiveUnavailable} 不可用`);
    if (summary.error > 0) parts.push(`${summary.error} 出错`);
    reasons.push(parts.join(' / '));
  }
  if (!noBlockingSkip) {
    reasons.push(`${blockingSkip.length} 个检查器因缺输入未执行（${blockingSkip.map((r) => r.name).join('、')}）`);
  }
  if (!noMutatingHole) {
    reasons.push(`该步阻断闸全部是会写盘的 mutating 型且默认被跳过，需显式 includeMutating:true 才能真检查`);
  }
  // 能力未配置要单独说出来：不阻断，但不能让它看起来像"查过了"
  if (unconfigured.length > 0) {
    reasons.push(
      `视觉审查未配置（缺 EDITOR_AI_API_KEY / OPENAI_API_KEY），本步的视觉检查未执行：`
      + `${unconfigured.map((r) => r.name).join('、')}`,
    );
  }
  const passNote = structural.length ? `（${structural.length} 项结构性不可执行，已豁免）` : '';
  const unconNote = unconfigured.length ? `｜视觉审查未配置：${unconfigured.map((r) => r.name).join('、')} 未执行` : '';
  summary.statusReason = pass
    ? `该步产物存在且检查器全部有效通过${passNote}${unconNote}`
    : reasons.join('；');

  const out = { step, pass, results, summary };

  // 把真实结果写进工作台的数据源。只有真跑过的步骤才会到这里。
  if (writeState) {
    const w = writeStepState(step, workspace, out);
    if (w.ok) {
      out.stateFile = w.file;
      out.stateWritten = true;
    } else {
      // ⛔ 不静默吞：写不进去要能看见，但不影响本次检查结论
      out.stateWriteError = w.error;
      out.stateWritten = false;
    }
  } else {
    out.stateWritten = false;
  }

  return out;
}

export default { CHECKER_SPECS, CHECKER_BY_NAME, specsForStep, discoverRuntime, resetRuntimeCache, probeToolchain, findGitPerl, runChecker, runGate, defaultRunner, OUTPUT_LIMIT };

