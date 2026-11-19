window.__ModuleLoader__.load({
  id: '@zws/dsh-mathlab',
  factory: (require) => {
  var module = { exports: {} }
  var exports = module.exports
  Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })
  const React = require('react')

  // ── 为什么这个文件长这样 ────────────────────────────────────────────────────
  //  1. 所有 client bundle 会被客户端拼成**一个脚本**执行；顶层 `const` 撞名会让
  //     整个拼合脚本（含官方 bundle）起不来。所以文件顶层零绑定，注册必须内联成
  //     一条 `window.__ModuleLoader__.load({...})` 语句（因此首行就是它，不能有文件头注释）。
  //     先例：dsh-copy-session-id/lib/client.js:8-18、dsh-nature/lib/client.js:1-24。
  //  2. 没有构建步骤：`require` 只解析 `react`，不 import 任何 dsh 包
  //     （引 dsh 包会把「引不到 / 引错」变成整页起不来的风险）。
  //  3. 每个槽位注册都包 try/catch：register 抛错会连带炸掉整个 apply()，官方 bundle
  //     跟着一起死；单个入口坏了只该是「这个入口不出现」。
  //
  // ── 挂载面（槽位契约出处：dsh-cordis-client-runner/lib/client.js 的槽位快照）──
  //   conversation.view  kind:list  id=tab key，label=tab 文字（可传 thunk 跟随语言）
  //   main               kind:keyed key 必填且**必须等于** sidebar 入口 id
  //                      （layout 的 LayoutController.selectPanel 按它校验，
  //                        dsh-client-ui-layout/lib/client.js:117-118、462-465）
  //
  // ── 数据来源：只读 `<workspace>/.mathlab/` ─────────────────────────────────
  //   本面板**不跑质检、不写任何文件**。它渲染的是工作区里已经存在的记录：
  //     `.mathlab/state.json`  七步状态 + 每步质检灯（格式见 README）
  //     `.mathlab/review/`     模拟评审的真实产物（<form>.state.json / .result.json / SIMULATED_REVIEW.md）
  //   两条都没有 ⇒ 显示「未开始」。**任何一格都不是猜出来的**：没有记录就是「无记录」，
  //   绝不按「产出文件在不在」推断通过（那会把「写了文档但没跑闸」显示成绿灯）。

  /** 本包 UI 文案的 locale 命名空间（随 slots.register 的 locale 选项绑到组件的 t 上）。 */
  const NS = 'mathlab'
  /** 侧栏入口 id，同时是 main 槽的 key —— 两处必须一致。 */
  const PANEL_ID = 'mathlab-workbench'
  /** `slots.register` 的 registrant 标识（槽位冲突报错里显示「谁占了这个格子」）。 */
  const PACKAGE = '@zws/dsh-mathlab'

  // ── 流水线定义（与 lib/index.js 的 PIPELINE 同序同名；浏览器半拿不到 ESM 导入）──
  // order/label 从 index.js 复制而来。两边不一致时测试会比对（test/plugin.test.mjs）。
  const STEPS = [
    { id: 'prob-analysis', index: 1 },
    { id: 'modeling', index: 2 },
    { id: 'coding', index: 3 },
    { id: 'figure', index: 4 },
    { id: 'diagram', index: 5 },
    { id: 'paper', index: 6 },
    { id: 'compile', index: 7 },
  ]

  // ── 文案 ────────────────────────────────────────────────────────────────────
  // 字典写在 JS 里、apply 时 ctx.locale.register(NS, { zh, en })（官方
  // dsh-nature / dsh-copy-session-id 同款写法）；locale/*.json 只放插件管理器的
  // meta.title / meta.description（由 dsh-app-boot 读取），浏览器半不读 JSON 文件。
  // ⚠️ 两侧 key 必须同一套：test/plugin.test.mjs 会解析本文件的 zh 块，
  //    与 locale/zh.json、locale/en.json 的 key 集合做双向比对。
  const zh = {
    'meta.title': '数学建模',
    'nav': '数学建模',
    'panel.title': '数学建模工作台',
    'panel.subtitle': '七步流水线 · 每步质检灯 · 模拟评审（只读工作区记录）',
    'step.prob-analysis': '赛题分析',
    'step.modeling': '建模求解',
    'step.coding': '编程实现',
    'step.figure': '数据图',
    'step.diagram': '流程架构图',
    'step.paper': '竞赛论文',
    'step.compile': '编译合规',
    'status.notStarted': '未开始',
    'status.pending': '待运行',
    'status.running': '运行中',
    'status.passed': '已通过',
    'status.failed': '未通过',
    'status.unknown': '无法读取',
    'gate.title': '质检灯',
    'gate.empty': '无质检记录',
    'gate.pass': '通过',
    'gate.fail': '未通过',
    'gate.warn': '有警告（已执行，须复查）',
    'gate.skipped': '跳过',
    'gate.unavailable': '不可用',
    'gate.error': '执行出错',
    'gate.unknown': '未知',
    'outputs.title': '声明产出',
    'outputs.missing': '暂无产出记录',
    'review.title': '模拟评审',
    'review.none': '尚未评审',
    'review.prepared': '已建任务包（待出结果）',
    'review.finalized': '已出报告',
    'review.unlocated': '有未定位引文',
    'review.form': '评审表',
    'review.decision': '结论',
    'review.fingerprint': '稿件指纹',
    'review.stale': '稿件在 prepare 之后变过',
    'refresh': '刷新',
    'loading': '读取中…',
    'noSession': '当前没有会话：先在工作区打开一个会话，本面板才知道该读哪个 `.mathlab/`。',
    'notStarted': '本工作区还没有接入数学建模工作台。',
    'notStarted.hint': '接入后这里会显示七步进度与每步质检灯。接入方式见下方三步。',
    'absent.title': '这个工作区还没有接入数学建模工作台。',
    'absent.hint': '接入后这里会显示七步进度、每步质检灯与模拟评审状态。接入只需要一次，之后一直有效。',
    'absent.step1': '第 0 步「需求确认」：先跑 `python tools/doctor_check.py .` 体检环境（缺 xelatex 会直接告诉你）。',
    'absent.step2': '让 Agent 用 ask_user_question 问清六项（竞赛/语言/流程图引擎/页数/已有产物/是否审稿），写入 `.mathlab/BRIEF.json`。',
    'absent.step3': '跑一次闸（或让 Agent 执行 `g.writePluginMarker(".")`）生成 `.mathlab/PLUGIN.json`，本面板即开始显示真实进度。',
    'error.remote': '浏览器端读不到工作区文件服务（remote.workspaceFiles 未就绪），无法读取 `.mathlab/`。',
    'error.read': '读取 `.mathlab/` 失败：{message}',
    'source.state': '状态来源',
    'truncated': '记录超过读取上限，只显示前一部分',
  }
  const en = {
    'meta.title': 'Math Modeling',
    'nav': 'Math Modeling',
    'panel.title': 'Math Modeling Workbench',
    'panel.subtitle': 'Seven-step pipeline · per-step check lights · simulated review (reads workspace records only)',
    'step.prob-analysis': 'Problem Analysis',
    'step.modeling': 'Modeling & Solution',
    'step.coding': 'Programming',
    'step.figure': 'Figures',
    'step.diagram': 'Flow & Architecture Diagrams',
    'step.paper': 'Paper Writing',
    'step.compile': 'Compile & Compliance',
    'status.notStarted': 'Not started',
    'status.pending': 'Pending',
    'status.running': 'Running',
    'status.passed': 'Passed',
    'status.failed': 'Failed',
    'status.unknown': 'Unreadable',
    'gate.title': 'Check lights',
    'gate.empty': 'No check records',
    'gate.pass': 'pass',
    'gate.fail': 'fail',
    'gate.warn': 'warning (ran, needs review)',
    'gate.skipped': 'skipped',
    'gate.unavailable': 'unavailable',
    'gate.error': 'error',
    'gate.unknown': 'unknown',
    'outputs.title': 'Declared outputs',
    'outputs.missing': 'No output records',
    'review.title': 'Simulated review',
    'review.none': 'Not reviewed yet',
    'review.prepared': 'Task pack prepared (no result yet)',
    'review.finalized': 'Report written',
    'review.unlocated': 'Unlocated quotations',
    'review.form': 'Form',
    'review.decision': 'Decision',
    'review.fingerprint': 'Manuscript fingerprint',
    'review.stale': 'Manuscript changed after prepare',
    'refresh': 'Refresh',
    'loading': 'Loading…',
    'noSession': 'No session yet: open a session in a workspace so this panel knows which `.mathlab/` to read.',
    'notStarted': 'This workspace is not wired to the math-modeling workbench yet.',
    'notStarted.hint': 'Once wired, this panel shows the seven-step progress and per-step gate lights. See the three steps below.',
    'absent.title': 'This workspace is not wired to the math-modeling workbench yet.',
    'absent.hint': 'Once wired, this panel shows seven-step progress, per-step gate lights, and simulated-review status. Wiring is one-time.',
    'absent.step1': 'Step 0 (intake): run `python tools/doctor_check.py .` first — it reports a missing xelatex immediately.',
    'absent.step2': 'Have the agent ask the six intake questions (competition / language / flowchart engine / page cap / existing artifacts / review), then write `.mathlab/BRIEF.json`.',
    'absent.step3': 'Run one gate (or have the agent call `g.writePluginMarker(".")`) to create `.mathlab/PLUGIN.json`; this panel then shows real progress.',
    'error.remote': 'The browser half cannot reach the workspace file service (remote.workspaceFiles not ready), so `.mathlab/` cannot be read.',
    'error.read': 'Reading `.mathlab/` failed: {message}',
    'source.state': 'State source',
    'truncated': 'Record exceeded the read cap; only the first part is shown',
  }

  /** `{key}` 插值（官方字典也是这个形状）。 */
  function fmt(text, params) {
    if (typeof text !== 'string') return ''
    if (params === undefined || params === null) return text
    return text.replace(/\{(\w+)\}/g, (match, key) => (params[key] === undefined ? match : String(params[key])))
  }

  /**
   * 取文案：优先框架注入的 `t`（注册时声明了 locale: NS），字典缺键时回退本文件 zh。
   * 官方查找链缺键会**原样返回 key**，页面不能退化成 "gate.pass" 这种字符串。
   */
  function makeText(t) {
    return function text(key, params) {
      let out
      if (typeof t === 'function') {
        try { out = t(key) } catch (error) { out = undefined }
      }
      if (typeof out !== 'string' || out.length === 0 || out === key) out = zh[key]
      if (typeof out !== 'string') out = key
      return fmt(out, params)
    }
  }

  // ── 样式 ────────────────────────────────────────────────────────────────────
  // 用宿主 alias 令牌，主题切换自动翻转。
  const CSS =
    '.mlc-wrap{display:flex;flex-direction:column;gap:16px;padding:20px 24px;height:100%;overflow:auto;' +
    'font:inherit;color:var(--dsw-alias-label-primary,inherit);box-sizing:border-box}' +
    '.mlc-head{display:flex;align-items:flex-start;gap:12px;flex-wrap:wrap}' +
    '.mlc-title{margin:0;font-size:15px;font-weight:600;line-height:1.4}' +
    '.mlc-sub{margin:2px 0 0;font-size:12px;line-height:1.5;color:var(--dsw-alias-label-secondary,#6b7280)}' +
    '.mlc-spacer{flex:1 1 auto}' +
    '.mlc-btn{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 10px;border-radius:8px;' +
    'border:1px solid var(--dsw-alias-border-default,rgba(128,128,128,.28));background:transparent;' +
    'color:inherit;font:inherit;font-size:12px;cursor:pointer;flex:none}' +
    '.mlc-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.12))}' +
    '.mlc-btn:disabled{cursor:not-allowed;opacity:.5}' +
    '.mlc-note{padding:10px 12px;border-radius:10px;font-size:12px;line-height:1.6;' +
    'background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.08));' +
    'color:var(--dsw-alias-label-secondary,#6b7280)}' +
    '.mlc-note code{font-size:11px}' +
    '.mlc-steps{display:flex;flex-direction:column;gap:8px}' +
    '.mlc-step{display:flex;align-items:center;gap:10px;padding:9px 12px;border-radius:10px;' +
    'border:1px solid var(--dsw-alias-border-subtle,rgba(128,128,128,.18));min-width:0}' +
    '.mlc-idx{flex:none;width:20px;height:20px;border-radius:50%;display:flex;align-items:center;' +
    'justify-content:center;font-size:11px;font-variant-numeric:tabular-nums;' +
    'background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.12))}' +
    '.mlc-stepname{flex:none;min-width:6em;font-size:13px}' +
    '.mlc-dot{flex:none;width:8px;height:8px;border-radius:50%;' +
    'background:var(--dsw-alias-label-secondary,#9ca3af)}' +
    '.mlc-dot.mlc-pass{background:var(--dsw-alias-state-success,#1a7f37)}' +
    '.mlc-dot.mlc-fail{background:var(--dsw-alias-state-error,#d1242f)}' +
    '.mlc-dot.mlc-warn{background:var(--dsw-alias-state-warning,#bf8700)}' +
    '.mlc-dot.mlc-idle{background:var(--dsw-alias-label-tertiary,#9ca3af)}' +
    '.mlc-lights{display:flex;flex-wrap:wrap;gap:4px;flex:1 1 auto;min-width:0}' +
    '.mlc-state{flex:none;font-size:11px;color:var(--dsw-alias-label-secondary,#6b7280)}' +
    '.mlc-section{margin:0 0 6px;font-size:12px;font-weight:600}' +
    '.mlc-row{display:flex;gap:8px;align-items:baseline;padding:5px 0;font-size:12px;min-width:0}' +
    '.mlc-k{flex:none;min-width:7em;color:var(--dsw-alias-label-secondary,#6b7280)}' +
    '.mlc-v{min-width:0;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}' +
    '.mlc-glyph{display:block;flex:none}'

  function ensureCss() {
    if (typeof document === 'undefined') return
    if (document.querySelector('style[data-plugin-css="dsh-mathlab"]') !== null) return
    const tag = document.createElement('style')
    tag.dataset.plugin = 'dsh-mathlab'
    tag.dataset.pluginCss = 'dsh-mathlab'
    tag.textContent = CSS;
    // ⛔ 这里的分号是必须的：上一行以标识符 CSS 结尾、下一行以 ( 开头，
    //    少一个分号 JS 会解析成 `tag.textContent = CSS(document.head…)`，
    //    于是 CSS 这个字符串被当函数调用 → 样式静默不生效（try/catch 还会把它吞成一条 warn）。
    (document.head ?? document.documentElement).appendChild(tag)
  }

  // ── 图标 ────────────────────────────────────────────────────────────────────
  /** 侧栏图标：七步的折线 + 刻度（不用 dangerouslySetInnerHTML）。 */
  function PanelIcon(props) {
    const size = typeof props?.size === 'number' && props.size > 0 ? props.size : 18
    return React.createElement(
      'svg',
      {
        className: 'mlc-glyph',
        viewBox: '0 0 24 24',
        width: size,
        height: size,
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.7,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      },
      [
        React.createElement('path', { key: 'axis', d: 'M3.5 20.5V3.5M3.5 20.5h17' }),
        React.createElement('path', { key: 'curve', d: 'M6.5 16.5 10 11.8l3 2.4 4.8-6.7' }),
        React.createElement('circle', { key: 'p1', cx: 10, cy: 11.8, r: 1.15 }),
        React.createElement('circle', { key: 'p2', cx: 17.8, cy: 7.5, r: 1.15 }),
      ],
    )
  }

  // ── 数据读取（只读 .mathlab/） ─────────────────────────────────────────────
  /** `.mathlab/state.json` 的约定格式版本；不认识就只报「无法解读」，不猜。 */
  const STATE_VERSION = 1
  /** 单次读取的行数上限（防超大 state.json 拖死首屏）。 */
  const STATE_LINE_LIMIT = 2000

  /** 取 Remote 命名空间：惰性解析，命名空间没就绪时返回 undefined 而不是抛。 */
  function workspaceFilesOf(ctx) {
    try {
      const direct = ctx?.get === undefined ? undefined : ctx.get('remote.workspaceFiles')
      if (direct !== undefined && direct !== null) return direct
      const remote = ctx?.get === undefined ? undefined : ctx.get('remote')
      const namespace = remote?.workspaceFiles
      return namespace === undefined || namespace === null ? undefined : namespace
    } catch (error) {
      return undefined
    }
  }

  /**
   * 当前主视图会话的 SessionSummary。
   *
   * 官方口径：找 `retainedBy.mainView > 0` 的那一条
   * （`dsh-client-ui-agent-preset/src/client/index.ts:120-124`）。
   *
   * @param sessions `ctx.sessions`（Session Controller 服务；极早期可能还没就绪）
   * @returns summary 或 undefined
   */
  function activeSummary(sessions) {
    try {
      const list = sessions?.list?.getSnapshot?.()
      const byId = list?.byId
      if (byId === undefined || byId === null) return undefined
      for (const id of Object.keys(byId)) {
        const row = byId[id]
        if (row !== undefined && row !== null && (row.retainedBy?.mainView ?? 0) > 0) return row
      }
      return undefined
    } catch (error) {
      return undefined
    }
  }

  /**
   * 当前会话用的是哪个 agent preset —— **会话级事实**。
   *
   * ⛔ 这个值只能来自会话 projection，不能来自「本插件实例属于哪个预设」：
   *    后者是常量（本插件被 mathlab 的 plugins 加载 ⇒ 恒为 'mathlab'），
   *    拿它当会话级答案会让 ptc / nature 会话也长出本 tab。真实事故，见下方 apply 的注释。
   *
   * 读法是官方同款：`session.projectionValues.agentPreset`
   * （`dsh-client-ui-agent-preset/src/client/AgentPresetLabel.tsx:46-49`）。
   *
   * @returns preset id；会话未定 / 字段未投影时 undefined（**不要**当成"不是 mathlab"）
   */
  function activePreset(sessions) {
    const value = activeSummary(sessions)?.projectionValues?.agentPreset
    return typeof value === 'string' && value !== '' ? value : undefined
  }

  /**
   * 主视图持有的会话 id。
   * 口径与官方一致：`retainedBy.mainView > 0` 的那一个
   * （dsh-client-ui-session/lib/client.js:282-290、dsh-client-ui-workspace/lib/client.js:106,260）。
   */
  function currentSessionId(list) {
    if (list === undefined || list === null) return undefined
    const ids = Array.isArray(list.ids) ? list.ids : []
    for (const id of ids) {
      const row = list.byId?.[id]
      if (row !== undefined && (row.retainedBy?.mainView ?? 0) > 0) return id
    }
    return undefined
  }
  /** 会话的工作区根目录（用于标题显示；缺失不影响读 .mathlab/）。 */
  function cwdOf(list, sessionId) {
    const cwd = list?.byId?.[sessionId]?.cwd
    return typeof cwd === 'string' ? cwd : undefined
  }

  /** RemoteResult 拆包：`{ok:true,value}` → value；失败返回 error（不抛）。 */
  function unwrap(result) {
    if (result === undefined || result === null) return { ok: false, error: { code: 'unexpected', message: 'empty result' } }
    if (result.ok === true) return { ok: true, value: result.value }
    const error = result.error ?? {}
    return { ok: false, error: { code: String(error.code ?? 'unknown'), message: String(error.message ?? '') } }
  }
  /** `workspace-file/not-found` = 路径不存在（正常情况，不是故障）。 */
  function isNotFound(error) {
    return error !== undefined && error !== null && /not-found$/u.test(String(error.code ?? ''))
  }

  /**
   * 读一个文件的全部行（受 STATE_LINE_LIMIT 限制）。
   * @returns {Promise<{ok:boolean, text?:string, truncated?:boolean, error?:object}>}
   */
  async function readText(namespace, sessionId, path, signal) {
    try {
      const result = await namespace.read(sessionId, path, { offset: 1, limit: STATE_LINE_LIMIT }, signal)
      const unpacked = unwrap(result)
      if (!unpacked.ok) return { ok: false, error: unpacked.error }
      const page = unpacked.value ?? {}
      return {
        ok: true,
        text: typeof page.text === 'string' ? page.text : '',
        truncated: page.eof === false,
      }
    } catch (error) {
      return { ok: false, error: { code: 'thrown', message: String(error?.message ?? error) } }
    }
  }

  /** 列一个目录的直接子项。不存在 ⇒ ok:false + notFound:true。 */
  async function listDir(namespace, sessionId, path, signal) {
    try {
      const result = await namespace.list(sessionId, path, signal)
      const unpacked = unwrap(result)
      if (!unpacked.ok) return { ok: false, error: unpacked.error, notFound: isNotFound(unpacked.error) }
      const listing = unpacked.value ?? {}
      const entries = Array.isArray(listing.entries) ? listing.entries : []
      return { ok: true, entries: entries.map((e) => ({ name: String(e.name ?? ''), type: String(e.type ?? 'file') })), truncated: listing.truncated === true }
    } catch (error) {
      return { ok: false, error: { code: 'thrown', message: String(error?.message ?? error) }, notFound: false }
    }
  }

  /** 允许的步骤状态与质检灯状态（白名单：state.json 里写了别的值就归 unknown，不猜）。 */
  const STEP_STATUS = new Set(['pending', 'running', 'passed', 'failed', 'unknown'])
  const GATE_STATUS = new Set(['pass', 'fail', 'warn', 'skipped', 'unavailable', 'error', 'unknown'])

  /**
   * 把 `.mathlab/state.json` 的 steps 段规整成内部形状。
   * 任何不认识的字段/取值都降级成 unknown 并保留原文供排错，**绝不推测**。
   */
  function normalizeSteps(raw) {
    const out = new Map()
    if (raw === undefined || raw === null || typeof raw !== 'object' || Array.isArray(raw)) return out
    for (const step of STEPS) {
      const entry = raw[step.id]
      if (entry === undefined || entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue
      const status = STEP_STATUS.has(entry.status) ? entry.status : 'unknown'
      const gate = entry.gate !== undefined && entry.gate !== null && typeof entry.gate === 'object' ? entry.gate : null
      const results = [];
      if (gate !== null && Array.isArray(gate.results)) {
        for (const item of gate.results) {
          if (item === undefined || item === null || typeof item !== 'object') continue
          results.push({
            name: String(item.name ?? item.script ?? '?'),
            status: GATE_STATUS.has(item.status) ? item.status : 'unknown',
            code: typeof item.code === 'number' ? item.code : null,
          })
        }
      }
      out.set(step.id, {
        status,
        pass: gate !== null && gate.pass === true ? true : gate !== null && gate.pass === false ? false : null,
        at: typeof gate?.at === 'string' ? gate.at : (typeof entry.at === 'string' ? entry.at : null),
        results,
        outputs: Array.isArray(entry.outputs) ? entry.outputs.filter((o) => typeof o === 'string') : [],
        rawStatus: typeof entry.status === 'string' ? entry.status : null,
      })
    }
    return out
  }

  /**
   * 把 `.mathlab/review/` 的目录清单 + state.json 规整成评审状态。
   * 只依据真实文件名，不读不存在的东西。
   */
  function normalizeReview(entries, states) {
    const byForm = new Map()
    const touch = (form) => {
      if (!byForm.has(form)) byForm.set(form, { form, prepared: false, resultReady: false, report: false, state: null })
      return byForm.get(form)
    }
    for (const entry of entries) {
      if (entry.type !== 'file') continue
      let m = /^(.+)\.state\.json$/u.exec(entry.name)
      if (m !== null) { touch(m[1]).prepared = true; continue }
      m = /^(.+)\.result\.json$/u.exec(entry.name)
      if (m !== null) { touch(m[1]).resultReady = true; continue }
      if (entry.name === 'SIMULATED_REVIEW.md') {
        for (const item of byForm.values()) item.report = true
      }
    }
    for (const [form, state] of Object.entries(states ?? {})) {
      const row = touch(form)
      if (state !== null && typeof state === 'object') row.state = state
    }
    return [...byForm.values()].sort((a, b) => (a.form < b.form ? -1 : 1))
  }

  /**
   * 一次性读取整个 `.mathlab/` 视图。
   * @returns {Promise<{phase:'ready'|'notStarted'|'noRemote'|'error', steps:Map, review:Array, truncated:boolean, error?:object}>}
   */
  async function loadWorkspaceState(ctx, sessionId, signal) {
    const namespace = workspaceFilesOf(ctx)
    if (namespace === undefined) return { phase: 'noRemote', steps: new Map(), review: [], truncated: false }

    // (0) `.mathlab/PLUGIN.json` —— 本插件的专属标记，**决定 tab 是否显示**
    //
    // 为什么用它当门禁：工作台要"只在数学建模预设下可见"。浏览器半读不到当前预设
    // （client domain 只有 layout/locale/sessions/slots/theme/timer/uiWorkspace/workspaces），
    // 而 PLUGIN.json 只由本插件的 gates 写出 ⇒ pct / nature 等预设的工作区永远没有它。
    //
    // 语义：没有标记 ⇒ phase='absent'，组件返回 null（tab 内容为空，用户看不到本面板）。
    // 这不是错误，是"本插件不负责这个工作区"，所以不要报错文案。
    const marker = await readText(namespace, sessionId, '.mathlab/PLUGIN.json', signal)
    if (!marker.ok) {
      if (isNotFound(marker.error)) {
        return { phase: 'absent', steps: new Map(), review: [], truncated: false }
      }
      // 读失败（非 not-found）也不显示——保守，不误闯别人的工作区
      return { phase: 'absent', steps: new Map(), review: [], truncated: false }
    }

    // (1) .mathlab/state.json —— 七步状态与质检灯的唯一来源
    const stateRead = await readText(namespace, sessionId, '.mathlab/state.json', signal)
    let steps = new Map()
    let stateMissing = false
    let truncated = false
    if (stateRead.ok) {
      truncated = stateRead.truncated === true
      let parsed = null
      try { parsed = JSON.parse(stateRead.text) } catch (error) { parsed = null }
      if (parsed === null || typeof parsed !== 'object') {
        return { phase: 'error', steps: new Map(), review: [], truncated, error: { code: 'bad-json', message: 'state.json 不是合法 JSON' } }
      }
      steps = normalizeSteps(parsed.steps)
      if (typeof parsed.version === 'number' && parsed.version > STATE_VERSION) truncated = true
    } else if (isNotFound(stateRead.error)) {
      stateMissing = true
    } else {
      return { phase: 'error', steps: new Map(), review: [], truncated: false, error: stateRead.error }
    }

    // (2) .mathlab/review/ —— 评审真实产物
    const reviewList = await listDir(namespace, sessionId, '.mathlab/review', signal)
    let review = []
    let reviewMissing = false
    if (reviewList.ok) {
      const states = {}
      for (const entry of reviewList.entries) {
        const m = /^(.+)\.state\.json$/u.exec(entry.name)
        if (m === null) continue
        const read = await readText(namespace, sessionId, `.mathlab/review/${entry.name}`, signal)
        if (!read.ok) continue
        try { states[m[1]] = JSON.parse(read.text) } catch (error) { states[m[1]] = null }
      }
      review = normalizeReview(reviewList.entries, states)
    } else if (reviewList.notFound) {
      reviewMissing = true
    }

    if (stateMissing && (reviewMissing || review.length === 0)) {
      return { phase: 'notStarted', steps: new Map(), review, truncated: false }
    }
    return { phase: 'ready', steps, review, truncated }
  }

  // ── 组件 ────────────────────────────────────────────────────────────────────
  /** 质检灯：一个小圆点，title 带脚本名 + 状态 + 退出码（悬停可核对是哪条闸）。 */
  function GateLight(props) {
    const { light, text } = props
    const cls = 'mlc-dot ' + (light.status === 'pass' ? 'mlc-pass'
      : light.status === 'fail' || light.status === 'error' ? 'mlc-fail'
        : light.status === 'warn' || light.status === 'skipped' || light.status === 'unavailable' ? 'mlc-warn' : 'mlc-idle')
    const label = light.name + ' — ' + text('gate.' + light.status) + (light.code === null ? '' : ' (exit ' + light.code + ')')
    return React.createElement('span', { className: cls, title: label, 'aria-label': label, role: 'img' })
  }

  /** 一步一行：序号 + 名称 + 状态点 + 该步全部质检灯。 */
  function StepRow(props) {
    const { step, record, text } = props
    const status = record === undefined ? 'notStarted' : (record.status === 'passed' ? 'passed'
      : record.status === 'failed' ? 'failed'
        : record.status === 'running' ? 'running'
          : record.status === 'pending' ? 'pending' : 'unknown')
    const dotClass = 'mlc-dot ' + (status === 'passed' ? 'mlc-pass' : status === 'failed' ? 'mlc-fail'
      : status === 'running' ? 'mlc-warn' : 'mlc-idle')
    const lights = record === undefined ? [] : record.results
    const statusText = text('status.' + status)
    return React.createElement('div', { className: 'mlc-step', 'data-step': step.id, 'data-status': status },
      React.createElement('span', { className: 'mlc-idx' }, String(step.index)),
      React.createElement('span', { className: 'mlc-stepname' }, text('step.' + step.id)),
      React.createElement('span', { className: dotClass, title: statusText, role: 'img', 'aria-label': statusText }),
      React.createElement('div', { className: 'mlc-lights', title: lights.length === 0 ? text('gate.empty') : undefined },
        lights.length === 0
          ? React.createElement('span', { className: 'mlc-state' }, text('gate.empty'))
          : lights.map((light, i) => React.createElement(GateLight, { key: step.id + ':' + light.name + ':' + i, light, text })),
      ),
      React.createElement('span', { className: 'mlc-state' }, statusText),
    )
  }

  /** 评审一块：每张表一行（选表 + 结论 + 指纹），报告存在与否单独标。 */
  function ReviewBlock(props) {
    const { rows, text } = props
    if (rows.length === 0) {
      return React.createElement('div', { className: 'mlc-note' }, text('review.none'))
    }
    return React.createElement('div', null,
      rows.map((row) => {
        const state = row.state !== null && typeof row.state === 'object' ? row.state : {}
        const phase = row.report ? 'finalized' : row.prepared ? 'prepared' : 'none'
        return React.createElement('div', { className: 'mlc-row', key: row.form, 'data-form': row.form },
          React.createElement('span', { className: 'mlc-k' }, row.form),
          React.createElement('span', { className: 'mlc-v' },
            text('review.' + phase)
            + (typeof state.decision === 'string' ? ' · ' + text('review.decision') + ': ' + state.decision : '')
            + (typeof state.fingerprint === 'string' ? ' · ' + text('review.fingerprint') + ': ' + state.fingerprint.slice(0, 19) : ''),
          ),
        )
      }),
    )
  }

  /**
   * 主面板工厂：把 apply 的 ctx 用闭包带进组件，组件本身不 import 任何 dsh 包，
   * 也不读任何模块级可变状态。
   *
   * props：main 是 keyed 槽（ownerProps 为空），组件收到的只有标准 props，
   * 其中 `useSessions` 是框架合成的 selector hook（槽位契约 standardProps 列出），
   * `t` 由注册时声明的 locale: NS 合成。
   */
  function createWorkbenchPanel(ctx) {
    return function WorkbenchPanel(props) {
    const safe = props ?? {}
    const text = makeText(safe.t)
    const useSessions = safe.useSessions
    const sessionsSnapshot = typeof useSessions === 'function' ? useSessions((state) => state) : undefined
    const sessionId = currentSessionId(sessionsSnapshot)
    const cwd = cwdOf(sessionsSnapshot, sessionId)

    // 预设隔离**不在这里做**：本组件只在「当前会话是 mathlab 预设」时被注册
    // （见 apply() 的动态 register / dispose）。
    //
    // ⛔ 为什么不能放在组件里：tab 按钮是 ui-conversation 的 `viewTabs()` 独立遍历
    //    注册表生成的（apply.ts:210-222），与 occupant 组件解耦 —— 组件 return null
    //    只清空内容，**按钮仍然在**。早期版本就是这么做的，结果 ptc 会话里也长出了
    //    「数学建模」tab（真实事故）。
    const [state, setState] = React.useState({ phase: 'loading', steps: new Map(), review: [], truncated: false })
    const [nonce, setNonce] = React.useState(0)
    const [busy, setBusy] = React.useState(false)

    React.useEffect(() => {
      if (sessionId === undefined) {
        setState({ phase: 'noSession', steps: new Map(), review: [], truncated: false })
        return undefined
      }
      const controller = typeof AbortController === 'function' ? new AbortController() : undefined
      const signal = controller === undefined ? undefined : controller.signal
      let alive = true
      setBusy(true)
      loadWorkspaceState(ctx, sessionId, signal)
        .then((next) => { if (alive) setState(next) })
        .catch((error) => {
          if (alive) setState({ phase: 'error', steps: new Map(), review: [], truncated: false, error: { code: 'thrown', message: String(error?.message ?? error) } })
        })
        .finally(() => { if (alive) setBusy(false) })
      return () => {
        alive = false
        if (controller !== undefined) controller.abort()
      }
    }, [sessionId, nonce])

    const refresh = React.useCallback(() => { setNonce((n) => n + 1) }, [])

    const header = React.createElement('div', { className: 'mlc-head' },
      React.createElement('div', { style: { minWidth: 0 } },
        React.createElement('h2', { className: 'mlc-title' }, text('panel.title')),
        React.createElement('p', { className: 'mlc-sub' }, text('panel.subtitle')
          + (cwd === undefined ? '' : ' · ' + cwd)),
      ),
      React.createElement('div', { className: 'mlc-spacer' }),
      React.createElement('button', {
        type: 'button',
        className: 'mlc-btn',
        onClick: refresh,
        disabled: busy || sessionId === undefined,
        'data-mathlab-refresh': '',
      }, text('refresh')),
    )

    // 没有 `.mathlab/PLUGIN.json` ⇒ 显示「引导页」而不是空白。
    //
    // ⛔ 这里绝不能 return null：那会让 tab 变成一片空白，用户以为插件坏了
    //    （真实事故：第一次上线就是这么干的，用户看到整页空白）。
    //    正确做法是告诉用户"这个工作区还没接入本插件，怎么接入"。
    if (state.phase === 'absent') {
      return React.createElement('div', { className: 'mlc-wrap' }, header,
        React.createElement('div', { className: 'mlc-note', role: 'status' }, text('absent.title')),
        React.createElement('div', { className: 'mlc-note' }, text('absent.hint')),
        React.createElement('div', { className: 'mlc-note', style: { marginTop: '10px' } },
          React.createElement('ol', { style: { margin: 0, paddingLeft: '20px', lineHeight: '1.9' } },
            React.createElement('li', null, text('absent.step1')),
            React.createElement('li', null, text('absent.step2')),
            React.createElement('li', null, text('absent.step3')),
          )),
      )
    }

    // 非 ready 分支：每种都给出「为什么没有内容」，而不是一个空面板。
    if (state.phase === 'noRemote') {
      return React.createElement('div', { className: 'mlc-wrap' }, header,
        React.createElement('div', { className: 'mlc-note', role: 'status' }, text('error.remote')))
    }
    if (state.phase === 'noSession') {
      return React.createElement('div', { className: 'mlc-wrap' }, header,
        React.createElement('div', { className: 'mlc-note', role: 'status' }, text('noSession')))
    }
    if (state.phase === 'loading') {
      return React.createElement('div', { className: 'mlc-wrap' }, header,
        React.createElement('div', { className: 'mlc-note', role: 'status' }, text('loading')))
    }
    if (state.phase === 'error') {
      const message = state.error === undefined ? '' : String(state.error.code ?? '') + (state.error.message ? ': ' + state.error.message : '')
      return React.createElement('div', { className: 'mlc-wrap' }, header,
        React.createElement('div', { className: 'mlc-note', role: 'status' }, text('error.read', { message })))
    }
    if (state.phase === 'notStarted') {
      return React.createElement('div', { className: 'mlc-wrap' }, header,
        React.createElement('div', { className: 'mlc-note', role: 'status' }, text('notStarted')),
        React.createElement('div', { className: 'mlc-note' }, text('notStarted.hint')),
        React.createElement('div', { className: 'mlc-steps' },
          STEPS.map((step) => React.createElement(StepRow, { key: step.id, step, record: undefined, text }))),
      )
    }

    return React.createElement('div', { className: 'mlc-wrap' }, header,
      state.truncated ? React.createElement('div', { className: 'mlc-note' }, text('truncated')) : null,
      React.createElement('div', { className: 'mlc-steps' },
        STEPS.map((step) => React.createElement(StepRow, { key: step.id, step, record: state.steps.get(step.id), text }))),
      React.createElement('div', null,
        React.createElement('p', { className: 'mlc-section' }, text('review.title')),
        React.createElement(ReviewBlock, { rows: state.review, text })),
    )
    }
  }

  // ── 挂载 ────────────────────────────────────────────────────────────────────
  /** 失败必须看得见（控制台），但绝不允许把异常抛回 apply() 外层。 */
  function warn(scope, error) {
    try { console.warn('[dsh-mathlab] ' + scope + ':', error) } catch (ignored) { /* 控制台没了也不能炸 */ }
  }

  /**
   * 单点槽位隔离：一个 register 抛错只该让「这个入口不出现」，
   * 不许连带炸掉整个 apply()（官方 bundle 会跟着一起死）。
   */
  function safeSlot(ctx, name, register, scope) {
    try {
      ctx.effect(() => register(), PANEL_ID + ':' + scope)
      return true
    } catch (error) {
      warn(scope + ' (' + name + ')', error)
      return false
    }
  }

  function apply(ctx) {
    try {
      ensureCss()
    } catch (error) {
      warn('ensureCss', error)
    }

    const slots = ctx?.slots
    if (slots === undefined || slots === null) return

    const locale = ctx?.locale
    if (locale !== undefined && locale !== null && typeof locale.register === 'function') {
      try {
        ctx.effect(() => locale.register(NS, { zh, en }), PANEL_ID + ': dictionaries')
      } catch (error) {
        warn('locale.register', error)
      }
    }

    const t = typeof locale?.bind === 'function' ? locale.bind(NS) : (key) => key

    // ── 工作台 = 会话内 tab（`conversation.view` 列表槽）────────────────────────
    //
    // 位置要求：跟「对话 / 轨迹 / 上下文 / 编队 / 统计」排在一起，**不是**左侧栏。
    //
    // ⛔ 本 tab 只在「当前会话是 mathlab 预设」时存在 —— **连按钮都不出现**。
    //    实现是**动态注册 / 注销**，依据三条事实：
    //      ① 注册是全局一次的（SlotRegistry 是 Cordis Service 单例，ui-renderer/
    //         registry.ts:122-129），`scope: 'session'` 只表示渲染时需要 Session binding；
    //      ② tab 按钮由 `viewTabs()` 遍历注册表生成（ui-conversation/apply.ts:210-222），
    //         与 occupant 组件解耦 ⇒ 组件 `return null` 只清空内容，藏不掉按钮；
    //      ③ 槽位注册返回 disposer（ui-renderer/registry.ts:741-746），
    //         注销触发 `slots.subscribe('conversation.view', refreshViews)`
    //         （ui-conversation/apply.ts:255-257）⇒ tab 列表实时重算。
    //
    // 判定依据是**会话级** projection（`session.projectionValues.agentPreset`），
    // 不是「本插件实例属于哪个预设」—— 后者恒为 mathlab，会让别的预设也长出 tab。
    //
    // 代价（诚实记录）：会话还没加载、或 projection 尚未下发时 `activePreset()` 是
    //   undefined ⇒ 不注册。所以从点开会话到 tab 出现之间有极短延迟（≠ 之前的空白事故：
    //   那次是「tab 在、内容空」，这次是「tab 稍后出现」，且只在 mathlab 会话发生）。
    //   另外 `slots.subscribe` 是 microtask 批量投递（dsh-client-ui-slots types/index.d.ts:865），
    //   注册/注销到 tab 栏重绘之间有一帧窗口 —— 切换会话时 tab 闪一下属于正常。
    const workbench = createWorkbenchPanel(ctx)
    const sessions = ctx?.sessions

    safeSlot(ctx, 'conversation.view', () => slots.inject('conversation.view', () => {
      /** 当前 occupant 的 disposer；null = 未注册。 */
      let disposePanel = null

      const disposeRegistered = () => {
        const dispose = disposePanel
        disposePanel = null
        if (dispose === null) return
        try {
          dispose()
        } catch (error) {
          warn('dispose conversation.view', error)
        }
      }

      const sync = () => {
        const want = activePreset(sessions) === 'mathlab'
        if (want === (disposePanel !== null)) return
        if (want === false) {
          disposeRegistered()
          return
        }
        try {
          disposePanel = slots.register({
            name: 'conversation.view',
            id: PANEL_ID,
            // order 100：官方 chat / trajectory / stats 都在前面，本插件排在它们之后
            order: 100,
            label: () => t('nav'),
            locale: NS,
            registrant: PACKAGE,
          }, workbench)
        } catch (error) {
          // 注册失败只让这个 tab 不出现，绝不牵连 apply()
          warn('register conversation.view', error)
          disposePanel = null
        }
      }

      sync()

      const list = sessions?.list
      if (list === undefined || list === null || typeof list.subscribe !== 'function') {
        // 拿不到 sessions 服务 ⇒ 不注册（宁可不出现，也不在别的预设里冒出来）
        return disposeRegistered
      }

      let stop = null
      try {
        stop = list.subscribe(sync)
      } catch (error) {
        warn('subscribe sessions.list', error)
      }

      return () => {
        if (stop !== null) {
          try {
            stop()
          } catch (error) {
            warn('unsubscribe sessions.list', error)
          }
          stop = null
        }
        disposeRegistered()
      }
    }), 'panel')
  }

  exports.name = 'dsh-mathlab-client'
  // `sessions` 必需：本 tab 的存在与否取决于「当前会话是哪个预设」，而预设来自
  // 会话 projection（ctx.sessions.list）。缺这个服务时 cordis 会让本插件 park ——
  // 那比"在错的预设里显示 tab"更好。
  exports.inject = ['slots', 'locale', 'sessions']
  exports.apply = apply
  return module.exports
  },
})
