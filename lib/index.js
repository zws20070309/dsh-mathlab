/**
 * dsh-mathlab — 数学建模全流程工作台（宿主半）
 *
 * 本文件是**注册表 + 宿主入口**：七步流水线定义、按步分组的质检脚本清单、
 * 模拟评审表清单、竞赛模板清单，以及 cordis 必需的 name / inject / apply。
 *
 * 实际执行能力不在本文件：
 *   · 质检闸     → lib/gates.js    （runGate / runChecker / probeToolchain）
 *   · 模拟评审   → lib/review.js   （prepareReview / finalizeReview）
 *   · 工作台 UI  → lib/client.js   （浏览器半，只读工作区状态）
 *   · 作业说明   → skills/<id>/SKILL.md
 *
 * ⚠️ 本文件里的清单是**权威来源**，测试逐条与磁盘对账：
 *   CHECKERS 的每个脚本名必须在 tools/ 存在；
 *   REVIEW_FORMS 必须与 assets/review-forms/forms.json 的 10 张表一致；
 *   TEMPLATES 必须与 assets/templates/ 的真实目录集合完全相等；
 *   PIPELINE[].skill 必须与 skills/<id>/SKILL.md 的 frontmatter `name` 严格一致。
 */

/** Cordis 插件名。同时是 dsh.client 扫描与 Remote 命名空间的锚点。 */
export const name = '@zws/dsh-mathlab';

/** 插件版本。与 package.json 的 version 必须同步（测试断言两者相等）。 */
export const version = '0.2.0';

/**
 * 宿主依赖。
 *
 * `agentPresets` **不是**必需依赖：没有它时 presetOf 一律返回 undefined，
 * 浏览器半会退回"看 `.mathlab/PLUGIN.json`"的旧判据（tab 仍能用，只是隔离不严）。
 * 不写进 inject 是为了保持"服务缺席不 park fiber"这条（见下）。
 */
export const inject = [];

/**
 * Remote 命名空间名。浏览器侧用 `ctx.get('remote.dshMathlab')` 取到。
 */
const SERVICE_KEY = 'dshMathlab';

/**
 * Gateway 读这个原型标记来发现 Remote 方法（形状见 dsh-nature/lib/index.js:2245-2259）。
 * 参数名从函数源码解析，所以下面方法**不能**用默认值/解构/剩余参数。
 */
const REMOTE_METHODS = '@deepseek-ai/dsh-typert-protocol/remote-methods';

/**
 * 宿主半：回答「这个会话 / 这个插件实例属于哪个预设」。
 *
 * 为什么必须由宿主回答（浏览器端做不到）：
 *   · client 侧只有 8 个 domain（layout / locale / sessions / slots / theme /
 *     timer / uiWorkspace / workspaces），**没有任何 preset 或 skill 信息**；
 *   · `presetForSession(session)` 与 `composedPreset(ctx)` 都是宿主侧 API。
 *
 * 三级探测（按可靠性从高到低，任一条命中即用）：
 *   1. **`composedPreset(ctx)`**：本插件在 `presets/mathlab.patch.yml` 的 plugins
 *      列表里被声明，所以它的实例 ctx 就属于 mathlab 预设。这是最直接的答案。
 *   2. **`session/event` 的 `agent-preset/selected`**：把 (sessionId → presetId)
 *      缓存起来，供「同一个 host 里的其它会话」查询。
 *   3. 都没有 ⇒ 一律返回 undefined，浏览器半走「保守显示」。
 *
 * ⛔ 只读：不缓存对话内容，不改变任何会话状态。
 */
class MathlabService {
  constructor(ctx) {
    this.ctx = ctx;
    /** @type {Map<string, string>} sessionId -> presetId */
    this.presets = new Map();
    /**
     * 本插件实例所属的 preset id（来自 `composedPreset(ctx)`）。
     * undefined = 查不到（老版本 DSH / 服务不可用），此时只能靠事件缓存。
     */
    this.ownPreset = this.#probeOwnPreset();
    /** Gateway 用它把这个服务认成 Remote 命名空间。 */
    this.typertRemote = { service: this, serviceKey: SERVICE_KEY, namespace: SERVICE_KEY };

    try {
      const off = ctx.on('session/event', (session, event) => {
        // ⛔ 只关心 preset 选择事件；其它事件一律忽略
        if (event === null || event === undefined || event.type !== 'agent-preset/selected') return;
        const sid = session?.id;
        const preset = event?.data?.agentPreset;
        if (typeof sid === 'string' && typeof preset === 'string' && preset !== '') {
          this.presets.set(sid, preset);
        }
      });
      // 随 fiber 一起释放，避免热重载后重复订阅
      if (typeof off === 'function') ctx.effect(() => off, 'dsh-mathlab.preset-watch');
    } catch {
      // 没有 session 事件能力不致命：ownPreset + PLUGIN.json 仍能工作
    }
  }

  /**
   * 探测「本插件实例属于哪个预设」。
   *
   * `agentPresets.composedPreset(ctx)` 用 `scopeOf(ctx)` 反查 generation，
   * 返回该 generation 的 `mount.presetId`。本插件被写在 mathlab 的 plugins 里，
   * 所以这个值就是 mathlab。
   *
   * 全过程 try/catch：任何一步不可用都返回 undefined，绝不让构造抛错。
   */
  #probeOwnPreset() {
    try {
      const presets = this.ctx?.get?.('agentPresets');
      if (presets === undefined || presets === null) return undefined;
      if (typeof presets.composedPreset !== 'function') return undefined;
      const id = presets.composedPreset(this.ctx);
      return typeof id === 'string' && id !== '' ? id : undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * 查某个会话用的是哪个预设。
   *
   * 优先答「本实例自己的预设」（最可靠：插件确实被 mathlab 的 plugins 声明过）；
   * 其次查事件缓存。两者都不确定才返回 undefined。
   *
   * @param sessionId 会话 id（浏览器半从 useSessions 拿到的那个）
   * @returns preset id；未知时返回 undefined（浏览器半据此走保守显示）
   */
  presetOf(sessionId) {
    // ① 本实例所属预设：只要本插件是被 mathlab 的 plugins 列表加载的，这就成立
    if (this.ownPreset !== undefined) return this.ownPreset;
    // ② 事件缓存
    if (typeof sessionId !== 'string' || sessionId === '') return undefined;
    return this.presets.get(sessionId);
  }

  /**
   * 这个会话是不是数学建模预设。
   *
   * @param sessionId 会话 id
   * @returns true / false / undefined（未知）
   */
  isMathlab(sessionId) {
    const p = this.presetOf(sessionId);
    if (p === undefined) return undefined;
    return p === 'mathlab';
  }

  /**
   * 诊断信息：浏览器半拿不到预设时可以显示"为什么拿不到"，便于排查。
   *
   * @returns {object} 只读快照
   */
  probe() {
    return {
      ownPreset: this.ownPreset ?? null,
      cachedSessions: this.presets.size,
      hasAgentPresets: Boolean(this.ctx?.get?.('agentPresets')),
    };
  }
}

Object.defineProperty(MathlabService.prototype, REMOTE_METHODS, {
  configurable: true,
  value: {
    version: 1,
    methods: [
      { method: 'presetOf', invocation: { kind: 'direct' } },
      { method: 'isMathlab', invocation: { kind: 'direct' } },
      { method: 'probe', invocation: { kind: 'direct' } },
    ],
  },
});


/**
 * 七步流水线定义。
 *
 * `id`    步骤标识，同时是 `skills/<id>/` 目录名与 `.mathlab/` 下的步名；
 * `skill` **必须**等于 `skills/<id>/SKILL.md` 的 frontmatter `name`
 *         （`skill` 工具按这个名字加载；写旧名 `comp-*` / `paper-*` 会加载不到）；
 * `outputs` 该步的声明的产出（相对工作区根）。浏览器半用它算「产出齐备度」，
 *         测试用它核对与 SKILL.md「必须产出」一致。
 */
/**
 * 第 0 步：开工前需求确认（intake）。
 *
 * 为什么单独做成一步而不是"顺手问一下"：
 * 用户用本预设跑完整套 MathorCup 后发现论文被写成 Word、流程图引擎是猜的、
 * 页数上限是猜的 —— 全部返工。根因是插件替用户拍了一堆板。
 *
 * intake 不是可选项：`prob-analysis` 步的 gate 会检查 `.mathlab/BRIEF.json`
 * 是否存在且字段齐全，缺失就阻断，不让流水线带着"没确认过需求"往下跑。
 */
export const INTAKE = {
  id: 'intake',
  skill: 'mathlab-intake',
  label: '需求确认',
  outputs: ['.mathlab/BRIEF.json'],
  /** 必须问清的六项（与 skills/intake/SKILL.md 的表一一对应） */
  questions: [
    { id: 'competition', label: '竞赛/模板', why: '决定章节骨架、字体字号、匿名要求、参考文献格式' },
    { id: 'paperLanguage', label: '论文语言', why: '影响章节名、术语、摘要规范' },
    { id: 'flowchartEngine', label: '流程图引擎', why: 'DrawIO/TikZ/HTML 三条路线产物形态完全不同' },
    { id: 'maxPages', label: '页数上限', why: '影响内容密度、图数与是否压缩推导' },
    { id: 'existingArtifacts', label: '已有产物', why: '决定哪些步可跳过、跳过前要验什么' },
    { id: 'simulatedReview', label: '是否模拟审稿', why: '多一轮真实成本，用户有权不做' },
  ],
};

export const PIPELINE = [
  { id: 'prob-analysis',   skill: 'mathlab-prob-analysis',  label: '赛题分析',     outputs: ['PROBLEM_ANALYSIS.md', 'DATA_FACTS.json', 'DATA_PROFILE.json', 'SUBMISSION_SPEC.json'] },
  { id: 'modeling',        skill: 'mathlab-modeling',       label: '建模求解',     outputs: ['MODELING_REPORT.md', 'CROSS_PROBLEM_LEDGER.json'] },
  { id: 'coding',          skill: 'mathlab-coding',         label: '编程实现',     outputs: ['code/main.py', 'RESULTS.md', 'CAPABILITY_VERDICT.json'] },
  { id: 'figure',          skill: 'mathlab-figure',         label: '数据图',       outputs: ['figures/latex_includes.tex'] },
  { id: 'diagram',         skill: 'mathlab-diagram',        label: '流程架构图',   outputs: ['figures/latex_includes.tex'] },
  { id: 'paper',           skill: 'mathlab-paper',          label: '竞赛论文',     outputs: ['paper/main.tex'] },
  { id: 'compile',         skill: 'mathlab-compile',        label: '编译合规',     outputs: ['paper/main.pdf'] },
];

/**
 * 可选的两步（不在七步里，但 skills/ 下有完整 SKILL.md）：
 *   review — 模拟审稿（skills/review，name: mathlab-review）
 *   verify — 交付前逐条核对（skills/verify，name: mathlab-verify）
 */
export const OPTIONAL_STEPS = [
  { id: 'review', skill: 'mathlab-review', label: '模拟评审' },
  { id: 'verify', skill: 'mathlab-verify', label: '交付核对' },
];

/**
 * 48 个唯一质检脚本（49 条目；submission_check.py 在 coding 与 compile 各有一个入口，
 * 因为两个入口的 argv 不同：coding 用 `results --root .`，compile 用默认 spec 模式）。
 * 逐条实参、退出码语义与注意事项全部登记在 `lib/gates.js` 的 CHECKER_SPECS 里。
 */
export const CHECKERS = {
  'prob-analysis': ['data_profile.py', 'modeling_coverage_check.py', 'count_subproblems.sh', 'paper_source_scope.py'],
  'modeling':      ['logic_audit.py', 'facts_audit.py', 'capability_check.py', 'capability_audit.py', 'md_formula_wrap_check.py', 'cross_problem_check.py'],
  'coding':        ['code_package_check.py', 'results_consistency_check.py', 'leakage_audit.py', 'claim_code_check.py', 'data_ingest_check.py', 'delivery_audit.py', 'compute_checkpoint.py', 'submission_check.py'],
  'figure':        ['figure_check.sh', 'figure_pdf_quality_check.py', 'figure_text_budget.py', 'fig_include_size.py', 'fig_size_consistency_check.py', 'figure_manifest.py', 'figure_narrative_check.py', 'data_fig_vision_check.py'],
  'diagram':       ['drawio_check.py', 'drawio_vision_check.py', 'tikz_check.sh', 'tikz_vision_check.py', 'tikz_structure_check.py', 'tikz_palette_check.py', 'html_pdf_check.py'],
  'paper':         ['writing_check.sh', 'writing_source_check.py', 'ai_tell_check.py', 'human_paper_style_check.py', 'abstract_emphasis_check.py', 'assumption_layout_check.py', 'symbol_layout_check.py', 'bib_authenticity_check.py', 'table_slim.py', 'latex_typography_check.py', 'pdf_page_density_check.py', 'normalize_cjk_quotes.py', 'orphan_figure_check.py'],
  'compile':       ['compile_check.sh', 'compile_source_check.py', 'tex_compile_fixes.py', 'precompile_guard.py', 'submission_check.py'],
};

/**
 * 10 张模拟评审表的索引（`id` / `criteria` / `defense`）。
 *
 * 权威来源是 `assets/review-forms/forms.json`；本表的 `id` 顺序、`criteria` 条数与
 * `defense` 标记必须与它逐条相等（test/plugin.test.mjs 双向比对）。
 * `label` / `reviewer` 的**全文以 forms.json 为准**，这里只放短名便于 UI 紧凑展示，
 * 因此不做逐字断言 —— 需要全文的地方（评审报告、任务包）一律走 lib/review.js 读 JSON。
 */
export const REVIEW_FORMS = [
  { id: 'cn_thesis',       label: '学位论文评阅书',       reviewer: '学位论文的评阅专家',       criteria: 7, defense: true  },
  { id: 'cn_journal',      label: '中文期刊审稿意见',     reviewer: '中文核心期刊的外审专家',   criteria: 6, defense: false },
  { id: 'cn_journal_hum',  label: '人文社科期刊审稿意见', reviewer: '人文社科核心期刊的外审专家', criteria: 6, defense: false },
  { id: 'en_journal',      label: '英文期刊审稿意见',     reviewer: '国际期刊的同行评审人',     criteria: 6, defense: false },
  { id: 'ml_conf',         label: '机器学习会议审稿表',   reviewer: 'ICLR / NeurIPS / ICML 的程序委员会审稿人', criteria: 5, defense: false },
  { id: 'en_conf',         label: '学术会议审稿表',       reviewer: 'IEEE / Springer 学术会议的程序委员会审稿人', criteria: 5, defense: false },
  { id: 'nature',          label: 'Nature 系列审稿意见',  reviewer: 'Nature 系列期刊的审稿人',  criteria: 7, defense: false },
  { id: 'cn_course',       label: '课程论文评分',         reviewer: '任课老师',                 criteria: 6, defense: false },
  { id: 'cn_proposal',     label: '开题报告评议',         reviewer: '开题报告评议小组的专家',   criteria: 6, defense: false },
  { id: 'cn_review',       label: '文献综述评阅',         reviewer: '熟悉该领域的评阅老师',     criteria: 6, defense: false },
];

/**
 * 16 个竞赛 LaTeX 模板目录。**与 assets/templates/ 的真实目录集合完全相等**
 * （测试做双向差集，缺一个就报名字）。
 */
export const TEMPLATES = [
  'apmcm', 'apmcm_zh', 'changsanjiao', 'cumcm', 'default', 'diangongbei', 'dongsansheng',
  'huashubei', 'huawei', 'huazhong', 'mathorcup', 'mathorcup_bigdata', 'mcm',
  'shuweibei', 'stats', 'wuyi',
];

/**
 * 宿主半：注册 Remote 服务，让浏览器半能问"这个会话是不是 mathlab 预设"。
 *
 * 这是本插件宿主半唯一做的事，理由：
 *   · 浏览器半拿不到 preset（client domain 里没有），必须由宿主回答；
 *   · 但宿主**不碰**质检与七步进度——那些是 `lib/gates.js` 的库函数 + 磁盘事实，
 *     宿主再缓存一份就是第二个真相源。
 *
 * 服务注册失败不致命：`ctx.provide` 抛错时只记日志，浏览器半会退回
 * `.mathlab/PLUGIN.json` 判据（tab 仍能用，只是隔离不严）。
 *
 * @param ctx 所属 Cordis 上下文。
 */
export function apply(ctx) {
  try {
    const service = new MathlabService(ctx);
    ctx.provide(SERVICE_KEY, service);
  } catch (error) {
    // 不 throw：fiber 建立失败会让浏览器半整个不上线（连 tab 都没有）
    try {
      ctx?.logger?.warn?.('[dsh-mathlab] provide %s failed: %s', SERVICE_KEY, error?.message ?? error);
    } catch {
      // 连日志都没有就放弃——但绝不让异常穿出 apply
    }
  }
}

export default {
  name, version, inject, apply,
  PIPELINE, OPTIONAL_STEPS, CHECKERS, REVIEW_FORMS, TEMPLATES,
};
