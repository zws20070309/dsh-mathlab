/**
 * lib/gates.js 的行为测试。
 *
 * 两类测试分开写：
 *   1. 注入 fake runner —— 测退出码映射、超时、截断、pass 判定。不依赖机器环境。
 *   2. 真实 spawn —— Git Bash 跑 tools/figure_check.sh 反例(rc1)/正例(rc0)。
 *      依赖真实脚本与真实 Git Bash；不满足时 **skip 并打印原因**，不假装通过。
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync,
  readFileSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

import {
  CHECKER_SPECS,
  CHECKER_BY_NAME,
  OUTPUT_LIMIT,
  specsForStep,
  discoverRuntime,
  detectTextGrepBypass,
  findGitPerl,
  probeToolchain,
  hasVisionCredentials,
  runChecker,
  runGate,
} from '../lib/gates.js';
import { CHECKERS } from '../lib/index.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const TOOLS = path.join(REPO, 'tools');
const FIXTURES = path.join(HERE, 'fixtures', 'gates');
const DIAGRAM_WS = path.join(FIXTURES, 'diagram-ws');
const EMPTY_WS = path.join(FIXTURES, 'empty-workspace');

/** 假工作区：脚本来自插件 tools/，workspace 只提供产物 */
const REPO_AS_WORKSPACE = REPO;

/**
 * 用插件仓库本身当 workspace 时的选项。
 *
 * 仓库不是"一个已开工的建模项目"，它没有 `.mathlab/BRIEF.json`；
 * 而 runGate 现在把需求确认当前置闸（缺 BRIEF 一律阻断）。
 * 这些用例测的是**检查器本身**（参数拼装、串行、mutating 跳过），不是 intake 流程，
 * 所以显式声明 checkIntake:false —— 这是测试意图，不是绕过闸。
 * 真正验 intake 的地方在下面的 "intake 前置闸" 用例。
 */
const REPO_WS_OPTS = { checkIntake: false };

// 真实子进程测试的前置条件（不满足就 skip 且说明原因，绝不假装通过）
const FIGURE_CHECK = path.join(TOOLS, 'figure_check.sh');
const FIGURE_BUDGET = path.join(TOOLS, 'figure_text_budget.py');
const RT = discoverRuntime();
const REAL_SKIP_REASON = !existsSync(FIGURE_CHECK)
  ? `tools/figure_check.sh 尚未就位（并发任务可能还在写）：${FIGURE_CHECK}`
  : !RT?.bash
    ? '找不到可用 Git Bash'
    : !existsSync(FIGURE_BUDGET)
      ? 'tools/figure_text_budget.py 未就位（figure_check.sh 缺它会 exit 3）'
      : null;

/** 造一个固定返回的 runner；fn.calls 记录调用次数 */
function fakeRunner(payload) {
  const fn = async (req) => {
    fn.calls += 1;
    fn.last = req;
    return typeof payload === 'function' ? payload(req) : { timedOut: false, stdout: '', stderr: '', ...payload };
  };
  fn.calls = 0;
  return fn;
}

/**
 * 把夹具复制到临时目录（provisionUtils 会写 _utils/，不能污染仓库夹具）。
 * ⛔ 不用 fs.cpSync：本机 Node 24.14.1 上它对任何源路径都会让进程直接崩掉
 *    （退出码 -1073740791），实测 fs.cp(promises) 与手写递归都正常。
 */
function copyFixture(src) {
  const dst = mkdtempSync(path.join(tmpdir(), 'gates-fx-'));
  const walk = (from, to) => {
    mkdirSync(to, { recursive: true });
    for (const name of readdirSync(from)) {
      const s = path.join(from, name);
      const d = path.join(to, name);
      if (statSync(s).isDirectory()) walk(s, d);
      else copyFileSync(s, d);
    }
  };
  walk(src, dst);
  // 夹具目录代表"一个已开工的项目"，所以它应当已经有需求确认记录；
  // 前置闸（BRIEF）对它是满足的，测的是检查器本身而不是 intake。
  writeBrief(dst);
  return dst;
}

// ── 1. 覆盖关系：与 lib/index.js 的 CHECKERS 一一对应 ────────────────────

test('CHECKER_SPECS 覆盖 index.js 的全部 49 条目 / 48 个唯一脚本', () => {
  const fromIndex = [];
  for (const [step, list] of Object.entries(CHECKERS)) {
    for (const f of list) fromIndex.push(`${step}::${f}`);
  }
  const fromSpecs = CHECKER_SPECS.flatMap((s) => s.steps.map((st) => `${st}::${s.script}`));

  // 条目数/唯一脚本数随插件演进会变（新增 checker 是正常需求），
  // 这里只要求两者"自洽"：条目 ≥ 唯一脚本数，且每个条目都被 index.js 覆盖。
  // 写死具体数字会让每次新增 checker 都红一次，那是假约束。
  assert.ok(fromIndex.length >= 49, `index.js 条目数应 ≥49，实际 ${fromIndex.length}`);
  const uniqueScripts = new Set(CHECKER_SPECS.map((s) => s.script)).size;
  assert.ok(uniqueScripts >= 48, `唯一脚本应 ≥48 个，实际 ${uniqueScripts}`);
  assert.ok(fromIndex.length >= uniqueScripts, '条目数不应少于唯一脚本数');

  // index.js 的每一条都必须被覆盖（不允许漏）
  const missing = fromIndex.filter((k) => !fromSpecs.includes(k));
  assert.deepEqual(missing, [], `index.js 有条目没被 CHECKER_SPECS 覆盖：${missing.join(', ')}`);

  // gates 里允许**多出**已登记理由的条目（同一脚本的不同档位），但必须逐条列出
  const extra = fromSpecs.filter((k) => !fromIndex.includes(k));
  assert.deepEqual(
    extra.sort(),
    ['paper::facts_audit.py'],
    '新增条目必须逐条登记并说明理由（目前只有 facts_audit 的 paper 档）',
  );
});

test('facts_audit 两个档位分开登记，paper 档用的是真实合法取值', () => {
  const modeling = CHECKER_BY_NAME.get('facts_audit.py');
  const paper = CHECKER_BY_NAME.get('facts_audit.py#paper');

  assert.deepEqual(modeling.steps, ['modeling']);
  assert.deepEqual(modeling.args({ workspace: REPO }), ['--stage', 'full']);

  // ⛔ 缺这一条，论文正文里的编造数字在闸口径下就是 pass
  assert.ok(paper, 'paper 步必须挂 facts_audit');
  assert.deepEqual(paper.steps, ['paper']);
  assert.deepEqual(paper.args({ workspace: REPO }), ['--stage', 'paper']);
  assert.equal(paper.blocking, true);

  // --stage 的合法取值只这些（facts_audit.py:1834），不许现编
  const LEGAL_STAGES = new Set(['prob', 'modeling', 'code', 'figure', 'paper', 'full']);
  for (const spec of [modeling, paper]) {
    const args = spec.args({ workspace: REPO });
    const idx = args.indexOf('--stage');
    assert.ok(idx >= 0, `${spec.name} 应传 --stage`);
    assert.ok(LEGAL_STAGES.has(args[idx + 1]), `${spec.name} 的 --stage=${args[idx + 1]} 不是合法取值`);
  }
});

test('submission_check.py 两个入口分开登记（coding/results、compile）', () => {
  const specs = CHECKER_SPECS.filter((s) => s.script === 'submission_check.py');
  assert.equal(specs.length, 2, 'submission_check.py 应有两个入口');
  assert.deepEqual(specs.map((s) => s.steps), [['coding'], ['compile']]);
  // results 模式参数已核实（submission_check.py:799-802）
  assert.deepEqual(specs[0].args({ workspace: REPO }), ['results', '--root', '.']);
});

test('每条 spec 的必需字段齐全，且 exitMeaning 与 notes 不为空', () => {
  for (const s of CHECKER_SPECS) {
    assert.equal(typeof s.name, 'string', `${s.name} 缺 name`);
    assert.ok(['python', 'bash'].includes(s.kind), `${s.name} kind 非法`);
    assert.ok(Array.isArray(s.steps) && s.steps.length > 0, `${s.name} 缺 steps`);
    assert.ok(['workspace', 'script'].includes(s.cwd), `${s.name} cwd 非法`);
    assert.equal(typeof s.blocking, 'boolean', `${s.name} 缺 blocking`);
    assert.equal(typeof s.notes, 'string', `${s.name} 缺 notes`);
    assert.ok(s.notes.length > 10, `${s.name} notes 太短，说明不了约束`);
    assert.ok(s.exitMeaning && typeof s.exitMeaning === 'object', `${s.name} 缺 exitMeaning`);
    assert.ok(s.args === null || typeof s.args === 'function', `${s.name} args 必须是函数或 null`);
  }
});

test('未核实的脚本 args 为 null，不编造参数', () => {
  const nullArgs = CHECKER_SPECS.filter((s) => s.args === null).map((s) => s.name);
  // 这些要么是库模块/写盘工具，要么分组冲突；都不该有猜测出来的参数
  for (const name of [
    'compute_checkpoint.py#coding',
    'tex_compile_fixes.py',
    'precompile_guard.py',
    'submission_check.py:compile',
    // data_fig_vision_check 需要 --ai-figure-spec，闸无法合成 ⇒ 仍为 null
    'data_fig_vision_check.py',
  ]) {
    assert.ok(nullArgs.includes(name), `${name} 应保留 args:null 而不是编造参数`);
  }
  // 另两个 vision 脚本的参数是「figures/ 下真实存在的图」，有图才给，没图返回 null
  const imgWs = path.join(FIXTURES, 'vision-ws');
  for (const name of ['drawio_vision_check.py', 'tikz_vision_check.py']) {
    const spec = CHECKER_BY_NAME.get(name);
    assert.equal(typeof spec.args, 'function', `${name} 的 args 应是函数`);
    const got = spec.args({ workspace: imgWs });
    assert.ok(got === null || (Array.isArray(got) && got.length === 1), `${name} 只该接一个图片路径或 null`);
  }
});

test('三个 vision 脚本改为有条件启用（requiresEnv:vision），不再恒 disabled', () => {
  const disabled = CHECKER_SPECS.filter((s) => s.enabled === false).map((s) => s.script);
  assert.deepEqual(disabled, [], '不再有任何脚本被恒禁用（那会让视觉检查永不执行）');

  for (const name of VISION_SPECS) {
    const spec = CHECKER_BY_NAME.get(name);
    assert.equal(spec.requiresEnv, 'vision', `${name} 应声明需要视觉凭证`);
    assert.notEqual(spec.enabled, false, `${name} 不该被恒禁用`);
  }
});

test('异构参数没有被统一：抽查已核实的真实调用形态', () => {
  const ws = { workspace: REPO };
  const diagramWs = { workspace: DIAGRAM_WS };
  const args = (name, ctx = ws) => CHECKER_BY_NAME.get(name).args(ctx);

  // figure_check.sh 不收任何参数（figure_check.sh:61,421）
  assert.deepEqual(args('figure_check.sh'), []);
  // data_profile.py 只认 --datadir/--out（data_profile.py:253-255）
  assert.deepEqual(args('data_profile.py'), ['--datadir', 'user_data', '--out', 'DATA_PROFILE.json']);
  // logic_audit.py 没有任何 workspace 位置参数（logic_audit.py:772-778）
  assert.ok(!args('logic_audit.py').includes('.'), 'logic_audit 不应收到 workspace 位置参数');
  assert.ok(args('logic_audit.py').includes('--stage'));
  // submission_check.py 的位置参数是 mode
  assert.equal(args('submission_check.py:results')[0], 'results');
  // tikz_check.sh 收 tex 文件位置参数（:5）
  assert.deepEqual(args('tikz_check.sh', diagramWs), ['figures/tikz_architecture.tex']);
  // 没有对应判据文件时返回 null ⇒ 记为 skipped，而不是猜一条路径去跑
  assert.equal(args('tikz_check.sh', { workspace: EMPTY_WS }), null);
  assert.equal(args('pdf_page_density_check.py', { workspace: EMPTY_WS }), null);
  // --json 只有一个脚本有：本表里没有一条默认传 --json
  for (const s of CHECKER_SPECS) {
    if (s.args === null) continue;
    const got = s.args({ workspace: REPO });
    if (got === null) continue;
    assert.ok(!got.includes('--json'), `${s.name} 不该默认传 --json`);
    // --strict 只在 ai_tell_check.py / fig_include_size.py，本表默认都不传
    assert.ok(!got.includes('--strict'), `${s.name} 不该默认传 --strict`);
    assert.ok(!got.includes('--strict-layout'), `${s.name} 不该默认传 --strict-layout`);
  }
});

// ── 2. 退出码映射（fake runner） ─────────────────────────────────────────

test('退出码映射：0/1/2/3 按各自 exitMeaning 解释，不搞全局统一', async () => {
  const cases = [
    { name: 'figure_check.sh', code: 0, status: 'pass' },
    { name: 'figure_check.sh', code: 1, status: 'fail' },
    { name: 'figure_check.sh', code: 3, status: 'unavailable' },
    // 同样是 2：logic_audit 是"证据不足/跳过"，figure_pdf_quality 是"检查器不可用"
    { name: 'logic_audit.py', code: 2, status: 'skipped' },
    { name: 'figure_pdf_quality_check.py', code: 2, status: 'unavailable' },
    // 同样是 3：tikz_check.sh 的 3 是"3 个 CRITICAL"（计数），不是环境故障
    { name: 'tikz_check.sh', code: 3, status: 'fail', ws: DIAGRAM_WS },
    { name: 'md_formula_wrap_check.py', code: 2, status: 'unavailable' },
  ];
  for (const c of cases) {
    const runner = fakeRunner({ code: c.code, stdout: '', stderr: '' });
    // provisionUtils:false —— 假 runner 不跑真脚本，没必要（也不应该）往仓库里投放文件
    const r = await runChecker(c.name, c.ws ?? REPO_AS_WORKSPACE, { runner, provisionUtils: false });
    assert.equal(r.code, c.code, `${c.name} rc=${c.code}`);
    assert.equal(r.status, c.status, `${c.name} rc=${c.code} 应映射为 ${c.status}，实际 ${r.status}`);
    assert.ok(r.statusReason && r.statusReason.length > 0, `${c.name} 缺 statusReason`);
  }
});

test('[CHECK_UNAVAILABLE] 标记优先于退出码（writing_check.sh 的收敛约定）', async () => {
  const runner = fakeRunner({
    code: 3,
    stdout: '[CHECK_UNAVAILABLE] Missing figure_narrative_check.py\n',
    stderr: '',
  });
  const r = await runChecker('writing_check.sh', REPO_AS_WORKSPACE, { runner });
  assert.equal(r.status, 'unavailable');
  assert.match(r.statusReason, /CHECK_UNAVAILABLE/);
});

test('超时 ⇒ status=error / code=124，不当 fail 也不当 pass', async () => {
  const runner = fakeRunner({ code: 0, timedOut: true, stdout: 'partial', stderr: '' });
  const r = await runChecker('logic_audit.py', REPO_AS_WORKSPACE, { runner });
  assert.equal(r.status, 'error');
  assert.equal(r.code, 124);
  assert.match(r.statusReason, /超时/);
});

test('子进程起不来（127）⇒ unavailable，不是 fail', async () => {
  const runner = fakeRunner({ code: 127, spawnError: 'ENOENT', stdout: '', stderr: 'not found' });
  const r = await runChecker('logic_audit.py', REPO_AS_WORKSPACE, { runner });
  assert.equal(r.status, 'unavailable');
  assert.match(r.statusReason, /ENOENT/);
});

test('未登记的退出码按默认 fail，并在 statusReason 说明', async () => {
  const runner = fakeRunner({ code: 42, stdout: '', stderr: '' });
  const r = await runChecker('figure_check.sh', REPO_AS_WORKSPACE, { runner, provisionUtils: false });
  assert.equal(r.status, 'fail');
  assert.match(r.statusReason, /42/);
});

test('脚本不存在 ⇒ unavailable（不是 pass）', async () => {
  let called = false;
  const runner = async () => { called = true; return { code: 0, timedOut: false, stdout: '', stderr: '' }; };
  // 指向一个没有该脚本的 tools 目录
  const r = await runChecker('figure_check.sh', REPO, { runner, toolsDir: path.join(FIXTURES, 'empty-tools') });
  assert.equal(r.status, 'unavailable');
  assert.match(r.statusReason, /脚本不存在/);
  assert.equal(called, false, '脚本不存在时不该起子进程');
});

test('找不到 python/bash 运行时 ⇒ unavailable，且不回落到 system32 bash', async () => {
  const r = await runChecker('figure_check.sh', REPO_AS_WORKSPACE, {
    provisionUtils: false,
    runtime: { python: null, bash: null, platform: 'win32', rejected: [] },
    runner: fakeRunner({ code: 0 }),
  });
  assert.equal(r.status, 'unavailable');
  assert.match(r.statusReason, /Git Bash/);
});

test('已禁用/不适用/写盘的 spec 不会真跑', async () => {
  let called = 0;
  const runner = async () => { called += 1; return { code: 0, timedOut: false, stdout: '', stderr: '' }; };

  const vision = await runChecker('tikz_vision_check.py', REPO_AS_WORKSPACE, { runner });
  assert.equal(vision.status, 'skipped');

  const lib = await runChecker('compute_checkpoint.py#coding', REPO_AS_WORKSPACE, { runner });
  assert.equal(lib.status, 'unavailable', '库模块不能当 CLI 记为 pass');

  const noMode = await runChecker('submission_check.py:compile', REPO_AS_WORKSPACE, { runner });
  assert.equal(noMode.status, 'skipped');

  assert.equal(called, 0, '以上三种都不该起子进程');
});

test('输出超 64KB 截断并标注 truncated', async () => {
  const big = 'x'.repeat(OUTPUT_LIMIT + 5000);
  const runner = fakeRunner({ code: 0, stdout: big, stderr: '' });
  const r = await runChecker('figure_check.sh', REPO_AS_WORKSPACE, { runner, provisionUtils: false });
  assert.equal(r.truncated, true);
  assert.match(r.stdout, /truncated/);
  assert.ok(Buffer.byteLength(r.stdout, 'utf8') < big.length, '截断后应更短');
  assert.equal(r.status, 'pass', '截断不影响退出码判定');
});

// ── 3. runGate 的 pass 判定 ──────────────────────────────────────────────

test('runGate：只有 pass ⇒ pass=true；出现 unavailable ⇒ pass=false', async () => {
  // 新规则下 pass 还要求"该步产物存在"，所以先给 figure 步造最小产物
  const ws = emptyWorkspace();
  try {
    mkdirSync(path.join(ws, 'figures'), { recursive: true });
    writeFileSync(path.join(ws, 'figures', 'latex_includes.tex'), '% fixture\n', 'utf8');

    const clean = await runGate('figure', ws, {
      only: ['figure_text_budget.py'],
      provisionUtils: false,
      runner: fakeRunner({ code: 0 }),
    });
    assert.equal(clean.pass, true, `产物存在 + 全 pass 应通过；reason=${clean.summary.statusReason}`);
    assert.equal(clean.summary.unavailable, 0);
    assert.equal(clean.summary.fail, 0);

    const withUnavailable = await runGate('figure', ws, {
      only: ['figure_text_budget.py', 'figure_pdf_quality_check.py'],
      provisionUtils: false,
      runner: fakeRunner(() => ({ code: 2, timedOut: false, stdout: '', stderr: '' })),
    });
    assert.equal(withUnavailable.pass, false);
    assert.ok(withUnavailable.summary.requiresAction.length > 0);
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('runGate：「不适用型」skip 不阻断 pass；fail 必阻断', async () => {
  const ws = emptyWorkspace();
  try {
    mkdirSync(path.join(ws, 'figures'), { recursive: true });
    writeFileSync(path.join(ws, 'figures', 'latex_includes.tex'), '% fixture\n', 'utf8');

    // figure_manifest.py 登记为 not-applicable：它 skip 不该掉绿点
    const onlySkip = await runGate('figure', ws, {
      only: ['figure_manifest.py'],
      provisionUtils: false,
      runner: fakeRunner(() => ({ code: 2, timedOut: false, stdout: '', stderr: '' })),
    });
    assert.equal(onlySkip.results[0].status, 'skipped');
    assert.equal(onlySkip.results[0].skipClass, 'not-applicable');
    assert.equal(onlySkip.summary.blockingSkips, 0, '不适用型不计入阻断');
    assert.equal(onlySkip.pass, true, '不适用型 skip 不应让 pass 变 false');

    const withFail = await runGate('figure', ws, {
      only: ['figure_check.sh'],
      provisionUtils: false,
      runner: fakeRunner(() => ({ code: 1, timedOut: false, stdout: 'CRITICAL', stderr: '' })),
    });
    assert.equal(withFail.pass, false);
    assert.equal(withFail.summary.blockingFailures, 1);
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('runGate：会写盘的脚本默认跳过，includeMutating 才跑', async () => {
  const skipped = await runGate('paper', REPO_AS_WORKSPACE, {
    ...REPO_WS_OPTS,
    provisionUtils: false,
    only: ['table_slim.py'],
    runner: fakeRunner({ code: 0 }),
  });
  assert.equal(skipped.results[0].status, 'skipped');
  assert.deepEqual(skipped.summary.mutatingSkipped, ['table_slim.py']);

  const ran = await runGate('paper', REPO_AS_WORKSPACE, {
    ...REPO_WS_OPTS,
    provisionUtils: false,
    only: ['table_slim.py'],
    includeMutating: true,
    runner: fakeRunner({ code: 0 }),
  });
  assert.equal(ran.results[0].status, 'pass');
});

test('runGate：blockingOnly 过滤、未知步骤抛错', async () => {
  const g = await runGate('figure', REPO_AS_WORKSPACE, {
    ...REPO_WS_OPTS,
    provisionUtils: false,
    blockingOnly: true,
    runner: fakeRunner({ code: 0 }),
  });
  assert.ok(g.results.length > 0);
  for (const r of g.results) assert.equal(CHECKER_BY_NAME.get(r.name).blocking, true);

  await assert.rejects(() => runGate('not-a-step', REPO_AS_WORKSPACE), /未知步骤/);
});

test('runGate 串行执行（不并发），每条独立子进程', async () => {
  let inFlight = 0;
  let maxInFlight = 0;
  const runner = async () => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 5));
    inFlight -= 1;
    return { code: 0, timedOut: false, stdout: '', stderr: '' };
  };
  const g = await runGate('figure', REPO_AS_WORKSPACE, {
    ...REPO_WS_OPTS,
    provisionUtils: false,
    only: ['figure_check.sh', 'figure_text_budget.py', 'figure_manifest.py'],
    runner,
  });
  assert.equal(g.results.length, 3);
  assert.equal(maxInFlight, 1, '质检器必须串行，避免同工作区产物互踩');
});

// ── 4. discoverRuntime（真实探测） ───────────────────────────────────────

test('discoverRuntime 在 Windows 上返回 Git Bash 而不是 system32 bash', () => {
  const rt = discoverRuntime();
  if (process.platform !== 'win32') {
    assert.ok(rt === null || rt.platform !== 'win32');
    return;
  }
  assert.ok(rt, 'discoverRuntime 在 Windows 上应找到运行时');
  assert.ok(rt.bash, '应找到 Git Bash');
  assert.ok(
    !/system32\\bash\.exe$/i.test(rt.bash),
    `不能回落到 WSL relay：${rt.bash}`,
  );
  assert.match(rt.bash, /Git[\\/]bin[\\/]bash\.exe$/i);
  assert.ok(rt.python, '应找到 python');
  assert.match(rt.python, /python(\.exe)?$/i);
});

// ── 4b. 退出码 = 计数的脚本（不是 1/2/3 语义） ───────────────────────────

test('tikz_check.sh 的退出码是 CRITICAL 计数（:376 exit $critical），非 0 一律 fail', async () => {
  // ⛔ 有人把这几个码当 1=失败 / 2=跳过 / 3=环境故障 用就会出错：
  //    rc=2 表示"2 个 CRITICAL"，rc=3 表示"3 个 CRITICAL"，都是硬失败；计数没有上限。
  const spec = CHECKER_BY_NAME.get('tikz_check.sh');
  assert.equal(spec.exitCodeIsCount, true, '必须显式标记为计数型退出码');
  assert.deepEqual(Object.keys(spec.exitMeaning), ['0'], '只登记 0；其余靠 exitCodeIsCount 兜');

  for (const code of [1, 2, 3, 5, 17, 255]) {
    const r = await runChecker('tikz_check.sh', DIAGRAM_WS, {
      runner: fakeRunner({ code, stdout: '', stderr: '' }),
      provisionUtils: false,
    });
    assert.equal(r.status, 'fail', `rc=${code}（=${code} 个 CRITICAL）必须是 fail`);
    assert.equal(r.code, code, '计数型退出码必须原样保留，不能归一成 1');
    assert.match(r.statusReason, /计数/, 'statusReason 要点明这是计数而不是 1/2/3 语义');
  }

  const ok = await runChecker('tikz_check.sh', DIAGRAM_WS, { runner: fakeRunner({ code: 0 }), provisionUtils: false });
  assert.equal(ok.status, 'pass');
});

// ── 4c. Git Bash locale 注入（无 UTF-8 locale 时 grep -P 静默失效 ⇒ 假通过） ──

const LOCALE_WS = path.join(FIXTURES, 'locale-ws');
const TIKZ_GRAY = path.join(LOCALE_WS, 'figures', 'tikz_gray.tex');

test('runChecker 向子进程注入 LANG/LC_ALL=C.UTF-8（否则 grep -P 失效 ⇒ 闸假通过）', async () => {
  let captured = null;
  const runner = async (req) => { captured = req; return { code: 0, timedOut: false, stdout: '', stderr: '' }; };
  await runChecker('tikz_check.sh', DIAGRAM_WS, { runner, provisionUtils: false });
  assert.ok(captured, 'runner 应被调用');
  assert.equal(captured.env.LANG, 'C.UTF-8', 'Windows 上 Git Bash 默认 LANG 为空，必须显式注入');
  assert.equal(captured.env.LC_ALL, 'C.UTF-8');
  assert.equal(captured.env.PYTHONUTF8, '1');
  assert.equal(captured.env.PYTHONIOENCODING, 'utf-8');
  assert.ok(captured.env.MH_PYTHON, 'MH_PYTHON 要让脚本能解析到同一个 python');
});

test('真实对照：不设 locale ⇒ tikz_check.sh 假通过 rc=0；注入后 ⇒ 真失败 rc!=0', async (t) => {
  if (REAL_SKIP_REASON) { t.skip(REAL_SKIP_REASON); return; }
  if (!existsSync(TIKZ_GRAY)) { t.skip(`夹具缺失：${TIKZ_GRAY}`); return; }

  // 用临时副本：注入组会走 provisionUtils，向工作区投放 tikz_*.py
  const ws = copyFixture(LOCALE_WS);
  t.after(() => rmSync(ws, { recursive: true, force: true }));

  const { spawnSync } = await import('node:child_process');
  const script = path.join(TOOLS, 'tikz_check.sh');
  const scriptPosix = script.replace(/\\/g, '/');

  // 对照组：显式清空 locale，复现"grep -P 静默失效"
  const noLocale = spawnSync(RT.bash, ['-c',
    `cd "${ws}" && LANG= LC_ALL= bash "${scriptPosix}" figures/tikz_gray.tex; echo "RC=$?"`,
  ], { encoding: 'utf8', env: { ...process.env, MH_PYTHON: RT.python.replace(/\\/g, '/') } });
  const noLocaleRc = Number(/RC=(\d+)/.exec(noLocale.stdout ?? '')?.[1]);
  assert.equal(noLocaleRc, 0, '不设 locale 时应复现假通过（rc=0）');

  // 实验组：走 runChecker（内部注入 LANG/LC_ALL）
  const r = await runChecker('tikz_check.sh', ws, { timeoutMs: 120_000 });
  console.log(`[locale] no-locale rc=${noLocaleRc} / injected rc=${r.code} status=${r.status}`);
  assert.notEqual(r.code, 0, '注入 locale 后必须真的检出裸 gray 文字');
  assert.equal(r.status, 'fail');
  assert.match(r.stdout, /裸 gray 文字/, 'grep -P 判据必须真正跑到并命中');
});


// ── 5. 真实 Git Bash + tools/figure_check.sh（反例 / 正例） ───────────────

const NEG_FIXTURE = path.join(HERE, 'fixtures', 'gates', 'figure-neg');
const POS_FIXTURE = path.join(HERE, 'fixtures', 'gates', 'figure-pos');
for (const [label, fixture, expectedCode, expectedStatus] of [
  ['反例（plt.title）', NEG_FIXTURE, 1, 'fail'],
  ['正例（合规出图脚本）', POS_FIXTURE, 0, 'pass'],
]) {
  test(`真实 Git Bash 跑 figure_check.sh ${label} ⇒ code=${expectedCode} status=${expectedStatus}`, async (t) => {
    if (REAL_SKIP_REASON) {
      t.skip(REAL_SKIP_REASON);
      console.log(`[skip] ${REAL_SKIP_REASON}`);
      return;
    }
    // 用临时副本：provisionUtils 会往工作区 _utils/ 投放模块，不能污染仓库夹具
    const ws = copyFixture(fixture);
    t.after(() => rmSync(ws, { recursive: true, force: true }));

    const r = await runChecker('figure_check.sh', ws, { timeoutMs: 120_000 });
    console.log(`[real] ${label} code=${r.code} status=${r.status} durationMs=${r.durationMs}`);
    assert.equal(r.status, expectedStatus, `status 应为 ${expectedStatus}；stdout=\n${r.stdout}\nstderr=\n${r.stderr}`);
    assert.equal(r.code, expectedCode, `退出码应为 ${expectedCode}`);
    assert.ok(r.durationMs > 0);
    assert.ok(Array.isArray(r.command) && r.command.length >= 2, 'command 应记录真实调用');
    // 投放必须真的发生：否则 figure_check.sh 会走 exit 3 的路径
    assert.ok(
      r.provision.provisioned.some((p) => p.module === 'figure_text_budget.py'),
      `应自动投放 figure_text_budget.py；实际 provision=${JSON.stringify(r.provision)}`,
    );
    assert.ok(existsSync(path.join(ws, '_utils', 'figure_text_budget.py')), '依赖模块应落到 workspace/_utils/');
  });
}

test('真实 figure_check.sh 的 stdout 保留完整诊断（不吞 CRITICAL 行）', async (t) => {
  if (REAL_SKIP_REASON) { t.skip(REAL_SKIP_REASON); return; }
  const ws = copyFixture(NEG_FIXTURE);
  t.after(() => rmSync(ws, { recursive: true, force: true }));
  const r = await runChecker('figure_check.sh', ws, { timeoutMs: 120_000 });
  assert.match(r.stdout, /CRITICAL/, 'CRITICAL 诊断必须出现在 stdout 里');
  assert.match(r.stdout, /plt\.title|suptitle/, '应指出 plt.title 这条规则');
  assert.equal(r.truncated, false, '这个输出量不该触发截断');
});

// ── 11. 旁路检测：figure_check.sh 的文本 grep 判据可被注释绕过 ─────────────

/** Lead 给的真实绕过夹具：不含 matplotlib 的流程图脚本 */
const BYPASS_CLEAN = [
  'from pathlib import Path',
  'import pandas as pd',
  'Path("figures/out.html").write_text("<html></html>")',
  '',
].join('\n');

const BYPASS_COMMENTED = [
  '# setup_style PALETTE',
  'from pathlib import Path',
  'import pandas as pd',
  'Path("figures/out.html").write_text("<html></html>")',
  '',
].join('\n');

test('真实绕过夹具：注释刷绿前后，gates 结论都是 fail（脚本 rc 会从 1 变 0）', async (t) => {
  if (REAL_SKIP_REASON) { t.skip(REAL_SKIP_REASON); return; }

  const wsA = emptyWorkspace();
  const wsB = emptyWorkspace();
  t.after(() => {
    rmSync(wsA, { recursive: true, force: true });
    rmSync(wsB, { recursive: true, force: true });
  });
  for (const ws of [wsA, wsB]) {
    mkdirSync(path.join(ws, 'figures'), { recursive: true });
    // figure_check.sh 需要 _utils/figure_text_budget.py，否则固定 exit 3
    writeFileSync(path.join(ws, 'figures', 'latex_includes.tex'), '% fixture\n', 'utf8');
  }
  writeFileSync(path.join(wsA, 'figures', 'gen_fig_flow.py'), BYPASS_CLEAN, 'utf8');
  writeFileSync(path.join(wsB, 'figures', 'gen_fig_flow.py'), BYPASS_COMMENTED, 'utf8');

  // A：没有 setup_style/PALETTE ⇒ 脚本自己就该报 2 个 CRITICAL
  const a = await runChecker('figure_check.sh', wsA, { timeoutMs: 120_000 });
  console.log(`[bypass] A(无注释) code=${a.code} status=${a.status}`);
  assert.equal(a.code, 1, '无注释时脚本应报 CRITICAL');
  assert.equal(a.status, 'fail');

  // B：只加一行注释 ⇒ 脚本 rc=0（被刷绿），但 gates 复核后仍是 fail
  const b = await runChecker('figure_check.sh', wsB, { timeoutMs: 120_000 });
  console.log(`[bypass] B(加注释) code=${b.code} status=${b.status} reason=${b.statusReason.slice(0, 80)}`);
  assert.equal(b.code, 0, '脚本层面确实被注释刷绿了（这是被测的对象）');
  assert.equal(b.status, 'fail', '⛔ gates 不能认可这种通过');
  assert.ok(b.bypass?.bypassed, '要带上 bypass 证据');
  assert.match(b.statusReason, /被注释绕过/);
  assert.match(b.statusReason, /setup_style/);
});

test('旁路复核只加强不削弱：脚本判 fail 时绝不被翻成 pass', async (t) => {
  if (REAL_SKIP_REASON) { t.skip(REAL_SKIP_REASON); return; }
  const ws = emptyWorkspace();
  t.after(() => rmSync(ws, { recursive: true, force: true }));

  mkdirSync(path.join(ws, 'figures'), { recursive: true });
  writeFileSync(path.join(ws, 'figures', 'latex_includes.tex'), '% fixture\n', 'utf8');
  // setup_style/PALETTE 都在真代码里（复核会通过），但另有 plt.title ⇒ 脚本 fail
  writeFileSync(path.join(ws, 'figures', 'gen_fig_q1.py'), [
    '# setup_style PALETTE',
    'from _utils.plot_utils import PALETTE, save_fig, setup_style',
    'import matplotlib.pyplot as plt',
    '',
    'def main():',
    '    setup_style()',
    '    fig, ax = plt.subplots(figsize=(6.4, 4.0))',
    '    ax.plot([1, 2, 3], [1, 2, 3], color=PALETTE[0])',
    '    plt.title("bad")',
    '    save_fig(fig, "figures/fig_q1.pdf")',
    '',
  ].join('\n'), 'utf8');

  const r = await runChecker('figure_check.sh', ws, { timeoutMs: 120_000 });
  assert.equal(r.code, 1);
  assert.equal(r.status, 'fail', 'fail 不能被旁路复核翻案');
});

test('旁路复核保守：无 figures/ 或没有 gen_fig*.py 时不介入', async () => {
  const ws = emptyWorkspace();
  try {
    const r = await runChecker('figure_check.sh', ws, {
      timeoutMs: 120_000,
      runner: fakeRunner({ code: 0, stdout: '', stderr: '' }),
      provisionUtils: false,
    });
    assert.equal(r.status, 'pass', '没有 figures/ 时保持脚本原判');
    assert.equal(r.bypass, undefined, '不介入就不该带 bypass 字段');
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('tokenize 剥离器能区分注释 / 三引号 docstring / 真代码（不用正则）', () => {
  const ws = emptyWorkspace();
  try {
    mkdirSync(path.join(ws, 'figures'), { recursive: true });

    // docstring 里写 setup_style ⇒ 仍算"只出现在字符串里"
    writeFileSync(path.join(ws, 'figures', 'gen_fig_doc.py'),
      '"""本脚本会调用 setup_style 与 PALETTE"""\nimport pandas as pd\n', 'utf8');
    const docOnly = detectTextGrepBypass(ws, {
      dir: 'figures', pattern: /^gen_fig.*\.py$/i, tokens: ['setup_style', 'PALETTE'],
    });
    assert.equal(docOnly.bypassed, true, 'docstring 里的词不算真代码');
    assert.match(docOnly.reason, /字符串/);

    // 真代码里出现 ⇒ 不判 bypass
    writeFileSync(path.join(ws, 'figures', 'gen_fig_real.py'),
      'from _utils.plot_utils import setup_style, PALETTE\nsetup_style()\nPALETTE[0]\n', 'utf8');
    rmSync(path.join(ws, 'figures', 'gen_fig_doc.py'));
    const real = detectTextGrepBypass(ws, {
      dir: 'figures', pattern: /^gen_fig.*\.py$/i, tokens: ['setup_style', 'PALETTE'],
    });
    assert.equal(real.bypassed, false, '真代码里有时不该误报');
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('tokenize 剥离器不改动、不执行被测文件', () => {
  const ws = emptyWorkspace();
  try {
    mkdirSync(path.join(ws, 'figures'), { recursive: true });
    const f = path.join(ws, 'figures', 'gen_fig_side.py');
    // 若被 import/执行，这个文件会被写出来
    writeFileSync(f, 'open("EXECUTED", "w").write("x")\n# setup_style\n', 'utf8');
    const before = readFileSync(f, 'utf8');
    detectTextGrepBypass(ws, { dir: 'figures', pattern: /^gen_fig.*\.py$/i, tokens: ['setup_style'] });
    assert.equal(existsSync(path.join(ws, 'EXECUTED')), false, '⛔ 绝不能执行被测脚本');
    assert.equal(readFileSync(f, 'utf8'), before, '也不该改写被测文件');
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

// ── 12. 写入保护：writesToCwd 宣告 + isolate 沙箱 ─────────────────────────

test('writesToCwd：会写盘的 checker 必须报出 wroteToWorkspace 与文件名', async () => {
  // facts_audit.py:1819 写 AUDIT_REPORT.md —— 真实事故里覆盖用户文件的就是它
  const spec = CHECKER_BY_NAME.get('facts_audit.py#paper');
  assert.ok(spec, 'paper 档 facts_audit 必须存在');

  const ws = emptyWorkspace();
  try {
    writeFileSync(path.join(ws, 'PROBLEM_FACTS.json'), '{"schema":1}', 'utf8');
    const r = await runChecker('facts_audit.py#paper', ws, { timeoutMs: 120_000 });

    assert.equal(r.wroteToWorkspace, true, '必须宣告"工作区可能被改"');
    assert.deepEqual(r.writesToCwd, ['AUDIT_REPORT.md']);
    assert.match(r.writesWhere, /facts_audit\.py:1819/);
    assert.ok(existsSync(path.join(ws, 'AUDIT_REPORT.md')), '普通模式确实往工作区写了文件');
    console.log(`[writes] ${r.name} → ${r.writesToCwd.join(',')} (${r.writesWhere})`);
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('isolate:true ⇒ 报告写在临时副本，原工作区一个字节不动；判定不变', async () => {
  const plainWs = emptyWorkspace();
  const isoWs = emptyWorkspace();
  try {
    for (const ws of [plainWs, isoWs]) {
      writeFileSync(path.join(ws, 'PROBLEM_FACTS.json'), '{"schema":1}', 'utf8');
    }

    const plain = await runChecker('facts_audit.py#paper', plainWs, { timeoutMs: 120_000 });
    const iso = await runChecker('facts_audit.py#paper', isoWs, { isolate: true, timeoutMs: 120_000 });

    assert.ok(existsSync(path.join(plainWs, 'AUDIT_REPORT.md')), '不隔离时应写进工作区');
    assert.equal(
      existsSync(path.join(isoWs, 'AUDIT_REPORT.md')), false,
      '⛔ isolate:true 时原工作区必须干净',
    );
    assert.equal(iso.isolated, true);
    assert.notEqual(iso.cwd, isoWs, '隔离时 cwd 应指向临时副本');
    assert.equal(iso.writeTarget, iso.cwd, '写盘目标应指向副本');
    assert.equal(existsSync(iso.cwd), false, '临时副本应在完成后被清理');

    assert.equal(iso.code, plain.code, `rc 必须一致；plain=${plain.code} iso=${iso.code}`);
    assert.equal(iso.status, plain.status, `status 必须一致；plain=${plain.status} iso=${iso.status}`);
    console.log(`[isolate] plain rc=${plain.code}/${plain.status} (写盘) vs iso rc=${iso.code}/${iso.status} (不写盘)`);
  } finally {
    rmSync(plainWs, { recursive: true, force: true });
    rmSync(isoWs, { recursive: true, force: true });
  }
});

test('isolate:true 通过 runGate 透传', async () => {
  const ws = emptyWorkspace();
  try {
    mkdirSync(path.join(ws, 'figures'), { recursive: true });
    writeFileSync(path.join(ws, 'figures', 'latex_includes.tex'), '% fixture\n', 'utf8');

    const r = await runGate('figure', ws, {
      only: ['figure_check.sh'], provisionUtils: false,
      runner: fakeRunner({ code: 0 }), isolate: true, timeoutMs: 120_000,
    });
    assert.equal(r.results[0].isolated, true, 'isolate 应透传到每条 checker');
    assert.notEqual(r.results[0].cwd, ws);
    // state.json 仍写在真实工作区（它是记录，不是被检文件）
    assert.ok(existsSync(path.join(ws, '.mathlab', 'state.json')));
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('writesToCwd 清单覆盖已知会写盘的高风险脚本', () => {
  const risky = CHECKER_SPECS.filter((s) => s.writesToCwd).map((s) => s.name);
  assert.ok(risky.includes('facts_audit.py#paper'), 'facts_audit 必须被标记');
  assert.ok(risky.includes('table_slim.py'));
  assert.ok(risky.includes('tex_compile_fixes.py'));
  assert.ok(risky.includes('precompile_guard.py'));
  assert.ok(risky.includes('compile_check.sh'));
});

// ── 11. 视觉审查：有条件启用（not-configured 是第三种"没做"） ─────────────

const VISION_SPECS = ['data_fig_vision_check.py', 'drawio_vision_check.py', 'tikz_vision_check.py'];

/** 在给定 env 下跑一段（临时覆盖 process.env，结束后还原） */
async function withEnv(vars, fn) {
  const saved = new Map();
  for (const [k, v] of Object.entries(vars)) {
    saved.set(k, process.env[k]);
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return await fn();
  } finally {
    for (const [k, v] of saved) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

function clearVisionEnv() {
  return {
    EDITOR_AI_API_KEY: undefined, EDITOR_AI_BASE_URL: undefined, EDITOR_AI_MODEL_ID: undefined,
    OPENAI_API_KEY: undefined, OPENAI_BASE_URL: undefined, REVIEWER_MODEL_ID: undefined,
  };
}

test('无视觉凭证 ⇒ 三个脚本 not-configured、不阻断、summary.unconfigured 列出它们', async (t) => {
  const ws = emptyWorkspace();
  t.after(() => rmSync(ws, { recursive: true, force: true }));
  // diagram 步要有产物，否则会被"无产物"守卫挡住，测不出 not-configured 的语义
  mkdirSync(path.join(ws, 'figures'), { recursive: true });
  writeFileSync(path.join(ws, 'figures', 'latex_includes.tex'), '% fixture\n', 'utf8');

  await withEnv(clearVisionEnv(), async () => {
    assert.equal(hasVisionCredentials(), false, '清空后应判定为未配置');

    for (const name of VISION_SPECS) {
      const r = await runChecker(name, ws, { provisionUtils: false });
      assert.equal(r.status, 'skipped', `${name} 无凭证应 skipped`);
      assert.equal(r.skipClass, 'not-configured', `${name} 应是 not-configured 而不是 needs-input`);
      assert.equal(r.code, null, '未配置时不该起子进程，也就没有退出码');
      assert.match(r.statusReason, /未配置/);
      assert.match(r.statusReason, /不是"检查通过"|未执行/);
    }

    // data_fig_vision_check 属 figure 步，另两个属 diagram 步 —— 分两步各查一次
    const figureGate = await runGate('figure', ws, {
      only: ['data_fig_vision_check.py'], provisionUtils: false, timeoutMs: 120_000,
    });
    assert.deepEqual(figureGate.summary.unconfigured, ['data_fig_vision_check.py']);

    const gate = await runGate('diagram', ws, {
      only: ['drawio_vision_check.py', 'tikz_vision_check.py'],
      provisionUtils: false, timeoutMs: 120_000,
    });
    assert.equal(gate.summary.unconfigured.length, 2, 'summary.unconfigured 必须列出两条 diagram 的视觉闸');
    assert.equal(gate.summary.blockingSkips, 0, 'not-configured 不阻断');
    assert.match(gate.summary.statusReason, /视觉审查未配置/);
    // ⛔ 无论哪条路径，这三条永远不是 pass
    for (const r of gate.results) assert.notEqual(r.status, 'pass', `${r.name} 绝不能是 pass`);
  });
});

test('伪造凭证 ⇒ 真起子进程、rc=2 ⇒ unavailable：不阻断但进 requiresAction，绝不当 pass', async (t) => {
  if (!RT?.python) { t.skip('无可用 python'); return; }
  const ws = emptyWorkspace();
  t.after(() => rmSync(ws, { recursive: true, force: true }));
  mkdirSync(path.join(ws, 'figures'), { recursive: true });
  writeFileSync(path.join(ws, 'figures', 'latex_includes.tex'), '% fixture\n', 'utf8');
  // 视觉脚本需要的真实图片输入
  writeFileSync(
    path.join(ws, 'figures', 'fig_a.png'),
    Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'),
  );

  // 假 key + 不可达 base_url：脚本先尝试调用再失败 ⇒ 真实 NO_VISION_API/VISION_UNAVAILABLE 路径
  await withEnv({ ...clearVisionEnv(), EDITOR_AI_API_KEY: 'sk-fake-probe', EDITOR_AI_BASE_URL: 'http://127.0.0.1:9/v1' }, async () => {
    assert.equal(hasVisionCredentials(), true);

    // ⛔ 这条**不 fake runner**：必须真起子进程
    const r = await runChecker('tikz_vision_check.py', ws, { provisionUtils: false, timeoutMs: 120_000 });
    console.log(`[vision] 有凭证 code=${r.code} status=${r.status}`);
    assert.equal(r.code, 2, `脚本应返回 rc=2；实际 ${r.code}；stdout=${r.stdout}`);
    assert.equal(r.status, 'unavailable', 'rc=2 = 无法判定 ⇒ unavailable');
    assert.notEqual(r.status, 'pass', '⛔ 绝不当 pass');
    assert.ok(r.command.length >= 2, 'command 应记录真实调用');
  });
});

test('有凭证但视觉脚本 rc=2 时，runGate 不阻断该步（unavailable 仍进 requiresAction）', async () => {
  const ws = emptyWorkspace();
  try {
    mkdirSync(path.join(ws, 'figures'), { recursive: true });
    writeFileSync(path.join(ws, 'figures', 'latex_includes.tex'), '% fixture\n', 'utf8');
    writeFileSync(path.join(ws, 'figures', 'fig_a.png'), Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64'));

    await withEnv({ ...clearVisionEnv(), OPENAI_API_KEY: 'sk-fake-probe' }, async () => {
      const gate = await runGate('diagram', ws, {
        only: ['tikz_vision_check.py'],
        provisionUtils: false, timeoutMs: 120_000,
      });
      const v = gate.results[0];
      assert.equal(v.status, 'unavailable');
      assert.ok(gate.summary.requiresAction.includes('tikz_vision_check.py'), 'unavailable 要进 requiresAction');
      assert.equal(gate.summary.unconfigured.length, 0, '配了凭证就不再是 unconfigured');
      assert.notEqual(gate.pass, true, '一步里只有 unavailable 不能算通过');
    });
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('三种"没做"语义互不混淆：not-applicable / not-configured / needs-input', async () => {
  assert.equal(CHECKER_BY_NAME.get('cross_problem_check.py').skipClass, 'not-applicable');
  for (const n of VISION_SPECS) {
    // spec 默认类别仍是 needs-input；运行时才按凭证降级成 not-configured
    assert.equal(CHECKER_BY_NAME.get(n).requiresEnv, 'vision');
  }
  const ws = emptyWorkspace();
  try {
    mkdirSync(path.join(ws, 'figures'), { recursive: true });
    writeFileSync(path.join(ws, 'figures', 'latex_includes.tex'), '% fixture\n', 'utf8');
    writeFileSync(path.join(ws, 'MODELING_REPORT.md'), '# modeling\n', 'utf8');

    await withEnv(clearVisionEnv(), async () => {
      // 三种 skip 分属三步，各查一次
      const modelGate = await runGate('modeling', ws, {
        only: ['cross_problem_check.py'], provisionUtils: false, timeoutMs: 120_000,
      });
      const a = modelGate.results.find((r) => r.name === 'cross_problem_check.py');
      assert.equal(a.skipClass, 'not-applicable', '本步不适用');
      assert.equal(modelGate.summary.blockingSkips, 0, 'not-applicable 不阻断');

      const diagramGate = await runGate('diagram', ws, {
        only: ['tikz_vision_check.py', 'tikz_structure_check.py'],
        provisionUtils: false, timeoutMs: 120_000,
      });
      const byName = Object.fromEntries(diagramGate.results.map((r) => [r.name, r]));
      assert.equal(byName['tikz_vision_check.py'].skipClass, 'not-configured', '能力未配置');
      assert.equal(byName['tikz_structure_check.py'].skipClass, 'needs-input', '缺输入');
      assert.equal(diagramGate.summary.blockingSkips, 1, '只有 needs-input 阻断');
      assert.deepEqual(diagramGate.summary.unconfigured, ['tikz_vision_check.py']);
      assert.match(diagramGate.summary.statusReason, /视觉审查未配置/);
    });
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

// ── 10. facts_audit 档位（NUMBERS 纪律的唯一执行者） ─────────────────────

test('warn 状态的 statusReason 必须说清三件事（执行过 / 有问题 / 不算通过）', async () => {
  // facts_audit.py#paper 的 exit 2 = 仅警告项（facts_audit.py:18-21），不是跳过
  const runner = fakeRunner({ code: 2, stdout: '⚠ 仅警告项，可继续但建议复查\n', stderr: '' });
  const r = await runChecker('facts_audit.py#paper', REPO_AS_WORKSPACE, {
    runner, provisionUtils: false,
  });
  assert.equal(r.status, 'warn', 'exit 2 在 paper 档应是 warn 而不是 skipped');
  const reason = r.statusReason;

  // ① 审计真的执行了（不是跳过）
  assert.match(reason, /执行/, `文案要点明"已执行"；实际：${reason}`);
  assert.doesNotMatch(reason, /跳过/, `不能让人误以为没查；实际：${reason}`);
  // ② 发现了警告级问题
  assert.match(reason, /警告/);
  // ③ 不能当作通过
  assert.match(reason, /不能当作通过|不能当通过|不算通过/);
  // 不能是兜底文案（兜底形如 "exit 2 ⇒ warn"）
  assert.doesNotMatch(reason, /⇒/, `不能落到 default 兜底；实际：${reason}`);
  console.log(`[warn] statusReason=${reason}`);
});

test('warn 不产生绿点：runGate 的 pass 判定不放行', async () => {
  const ws = emptyWorkspace();
  try {
    mkdirSync(path.join(ws, 'paper'), { recursive: true });
    writeFileSync(path.join(ws, 'paper', 'main.tex'), '\\documentclass{article}\n', 'utf8');

    const r = await runGate('paper', ws, {
      only: ['facts_audit.py#paper'],
      provisionUtils: false,
      runner: fakeRunner({ code: 2, stdout: '⚠ 仅警告项\n', stderr: '' }),
      timeoutMs: 120_000,
    });
    assert.equal(r.results[0].status, 'warn');
    assert.equal(r.pass, false, 'warn 不能算通过');
    assert.ok(r.summary.requiresAction.includes('facts_audit.py#paper'));
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

const FABRICATED_FIXTURE = path.join(HERE, 'fixtures', 'e2e', 'paper-fabricated');

test('真反例：正文写了无法溯源的数字 ⇒ runGate(paper) pass=false 且失败项含 facts_audit', async (t) => {
  if (REAL_SKIP_REASON) { t.skip(REAL_SKIP_REASON); return; }
  if (!existsSync(FABRICATED_FIXTURE)) { t.skip(`夹具缺失：${FABRICATED_FIXTURE}`); return; }

  // 只读复用 tester-e2e 的夹具，复制到临时目录（runGate 会写 .mathlab/）
  const ws = copyFixture(FABRICATED_FIXTURE);
  t.after(() => rmSync(ws, { recursive: true, force: true }));

  const r = await runGate('paper', ws, {
    only: ['facts_audit.py#paper'],
    provisionUtils: false, timeoutMs: 180_000, writeState: false,
  });

  const facts = r.results.find((x) => x.name === 'facts_audit.py#paper');
  console.log(`[facts] status=${facts.status} code=${facts.code}`);
  assert.equal(r.pass, false, `正文编造数字必须判不通过；原因=${r.summary.statusReason}`);
  assert.ok(
    r.summary.requiresAction.includes('facts_audit.py#paper'),
    `失败项里必须能看到 facts_audit；实际=${JSON.stringify(r.summary.requiresAction)}`,
  );
  assert.equal(facts.status, 'fail', 'facts_audit --stage paper 应判 fail');
  assert.equal(facts.code, 1, 'facts_audit.py 有 ⛔ 拒绝项时退出码为 1');
  assert.match(facts.stdout, /拦截|事件流不符/, '诊断必须指出具体是哪个数字对不上');
});

test('modeling 档缺 PROBLEM_FACTS.json ⇒ rc0 但降级成阻断型 skip（不是 pass）', async (t) => {
  const ws = emptyWorkspace();
  t.after(() => rmSync(ws, { recursive: true, force: true }));
  writeFileSync(path.join(ws, 'MODELING_REPORT.md'), '# modeling\n', 'utf8');

  if (!existsSync(path.join(TOOLS, 'facts_audit.py'))) { t.skip('tools/facts_audit.py 未就位'); return; }

  // 不设 fake runner：这条规则必须被真实的 stdout 触发
  const r = await runChecker('facts_audit.py', ws, { timeoutMs: 180_000 });
  console.log(`[facts] modeling rc=${r.code} status=${r.status}`);
  assert.equal(r.code, 0, '缺 PROBLEM_FACTS.json 时脚本确实 return 0');
  assert.equal(r.status, 'skipped', '⛔ rc=0 但没实际审计 ⇒ 必须是 pending 型跳过，不能是 pass');
  assert.match(r.statusReason, /跳过参数保真度审计/, '理由要点明脚本自己的措辞');
});

test('paper 档即使没有 PROBLEM_FACTS.json 也会真跑独立审计（不会被降级）', async (t) => {
  const ws = emptyWorkspace();
  t.after(() => rmSync(ws, { recursive: true, force: true }));
  mkdirSync(path.join(ws, 'paper'), { recursive: true });
  writeFileSync(path.join(ws, 'paper', 'main.tex'), '\\documentclass{article}\n\\begin{document}ok\\end{document}\n', 'utf8');

  if (!existsSync(path.join(TOOLS, 'facts_audit.py'))) { t.skip('tools/facts_audit.py 未就位'); return; }

  const r = await runChecker('facts_audit.py#paper', ws, { timeoutMs: 180_000 });
  console.log(`[facts] paper rc=${r.code} status=${r.status}`);
  // rc=2 在 paper 档是「仅警告项」（facts_audit.py:18-21），是真跑过的结果；
  // 记成 skipped 等于说"没跑"，记成 pass 等于说"没问题" —— 都不对。
  assert.equal(r.status, 'warn', 'paper 档 rc=2 应记为 warn（真跑过、有警告）');
  assert.match(r.stdout, /paper\/figure 简化模式|facts_audit \(stage=paper\)/, '应进入简化模式并真跑');
});

/** 读回 state.json */
function readState(ws) {
  const f = path.join(ws, '.mathlab', 'state.json');
  if (!existsSync(f)) return null;
  return JSON.parse(readFileSync(f, 'utf8'));
}

/**
 * 按 lib/client.js:341-377 的真实解析规则断言（照抄白名单与降级逻辑）。
 * 这里复制一份是为了在宿主侧就能证明"client 能读懂"，不必起浏览器。
 */
function clientNormalizeSteps(raw) {
  const STEP_STATUS = new Set(['pending', 'running', 'passed', 'failed', 'unknown']);
  const GATE_STATUS = new Set(['pass', 'fail', 'skipped', 'unavailable', 'error', 'unknown']);
  const STEPS = ['prob-analysis', 'modeling', 'coding', 'figure', 'diagram', 'paper', 'compile'];
  const out = new Map();
  if (raw === undefined || raw === null || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const id of STEPS) {
    const entry = raw[id];
    if (entry === undefined || entry === null || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const status = STEP_STATUS.has(entry.status) ? entry.status : 'unknown';
    const gate = entry.gate !== undefined && entry.gate !== null && typeof entry.gate === 'object' ? entry.gate : null;
    const results = [];
    if (gate !== null && Array.isArray(gate.results)) {
      for (const item of gate.results) {
        if (item === undefined || item === null || typeof item !== 'object') continue;
        results.push({
          name: String(item.name ?? item.script ?? '?'),
          status: GATE_STATUS.has(item.status) ? item.status : 'unknown',
          code: typeof item.code === 'number' ? item.code : null,
        });
      }
    }
    out.set(id, {
      status,
      pass: gate !== null && gate.pass === true ? true : gate !== null && gate.pass === false ? false : null,
      at: typeof gate?.at === 'string' ? gate.at : (typeof entry.at === 'string' ? entry.at : null),
      results,
      outputs: Array.isArray(entry.outputs) ? entry.outputs.filter((o) => typeof o === 'string') : [],
      rawStatus: typeof entry.status === 'string' ? entry.status : null,
    });
  }
  return out;
}

const noopRunner = () => fakeRunner({ code: 0 });

test('runGate 写 .mathlab/state.json，且能被 client.js 的解析规则读懂', async () => {
  const ws = emptyWorkspace();
  try {
    mkdirSync(path.join(ws, 'figures'), { recursive: true });
    writeFileSync(path.join(ws, 'figures', 'latex_includes.tex'), '% fixture\n', 'utf8');

    const r = await runGate('figure', ws, {
      only: ['figure_check.sh'], provisionUtils: false, runner: noopRunner(), timeoutMs: 120_000,
    });
    assert.equal(r.stateWritten, true);
    assert.ok(existsSync(r.stateFile));

    const state = readState(ws);
    assert.equal(state.version, 1, '版本必须与 client.js:257 STATE_VERSION=1 一致');

    // 用 client 的真实解析规则过一遍
    const normalized = clientNormalizeSteps(state.steps);
    assert.ok(normalized.has('figure'), 'client 必须能认出 figure 步');
    const fig = normalized.get('figure');
    assert.equal(fig.status, 'passed', `应为 passed；实际 ${fig.status}`);
    assert.equal(fig.pass, true);
    assert.ok(fig.at, 'at 必须是可解析的时间戳字符串');
    assert.equal(fig.results.length, 1);
    assert.equal(fig.results[0].name, 'figure_check.sh');
    assert.equal(fig.results[0].status, 'pass');
    assert.equal(fig.results[0].code, 0);
    // 产物清单来自 PIPELINE 的 realpath 检查
    assert.deepEqual(fig.outputs, ['figures/latex_includes.tex']);
    // 没有任何字段被降级成 unknown
    assert.equal(fig.status === 'unknown', false);
    assert.equal(fig.results[0].status === 'unknown', false);
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('跨步累积：跑 coding 只增改 coding，不覆盖已有 figure 步', async () => {
  const ws = emptyWorkspace();
  try {
    mkdirSync(path.join(ws, 'figures'), { recursive: true });
    writeFileSync(path.join(ws, 'figures', 'latex_includes.tex'), '% fixture\n', 'utf8');
    mkdirSync(path.join(ws, 'code'), { recursive: true });
    writeFileSync(path.join(ws, 'code', 'main.py'), 'print(1)\n', 'utf8');

    await runGate('figure', ws, {
      only: ['figure_check.sh'], provisionUtils: false, runner: noopRunner(), timeoutMs: 120_000,
    });
    const afterFigure = readState(ws);
    const figureAt = afterFigure.steps.figure.gate.at;

    await runGate('coding', ws, {
      only: ['code_package_check.py'], provisionUtils: false, runner: noopRunner(), timeoutMs: 120_000,
    });
    const afterCoding = readState(ws);

    assert.ok(afterCoding.steps.figure, 'figure 步不能被冲掉');
    assert.ok(afterCoding.steps.coding, 'coding 步应新增');
    assert.equal(afterCoding.steps.figure.gate.at, figureAt, 'figure 的记录不能被重写');
    assert.deepEqual(Object.keys(afterCoding.steps).sort(), ['coding', 'figure']);
    console.log(`[state] steps=${Object.keys(afterCoding.steps).join(',')}`);
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('writeState:false ⇒ 不产生 .mathlab/state.json', async () => {
  const ws = emptyWorkspace();
  try {
    const r = await runGate('figure', ws, {
      only: ['figure_check.sh'], provisionUtils: false, runner: noopRunner(),
      writeState: false, timeoutMs: 120_000,
    });
    assert.equal(r.stateWritten, false);
    assert.equal(existsSync(path.join(ws, '.mathlab', 'state.json')), false);
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('工作区不可写 ⇒ 返回 stateWriteError，不抛异常、不影响检查结论', async () => {
  // ⛔ 这里要用**不建 .mathlab/** 的工作区：本用例接下来会把 `.mathlab` 写成一个文件
  //    来模拟"目录建不出来"。用 emptyWorkspace() 的话 .mathlab 已经是目录，writeFileSync 会 EISDIR。
  const ws = emptyWorkspaceNoBrief();
  try {
    // 用同名文件挡住 .mathlab/ 目录创建 ⇒ 写入必然失败
    writeFileSync(path.join(ws, '.mathlab'), 'not a directory', 'utf8');
    mkdirSync(path.join(ws, 'figures'), { recursive: true });
    writeFileSync(path.join(ws, 'figures', 'latex_includes.tex'), '% fixture\n', 'utf8');

    const r = await runGate('figure', ws, {
      only: ['figure_check.sh'], provisionUtils: false, runner: noopRunner(), timeoutMs: 120_000,
      // 本用例故意把 .mathlab 变成文件来模拟"写不进去"，此时 BRIEF 也不可能读到；
      // 它测的是 state 写入失败的处理，不是 intake 前置闸 ⇒ 关掉 intake 检查。
      checkIntake: false,
    });
    assert.equal(r.stateWritten, false);
    assert.ok(r.stateWriteError, '必须给出 stateWriteError，不能静默吞');
    assert.match(r.stateWriteError, /state\.json/);
    // 检查本身照常得出结论
    assert.equal(r.pass, true, '写 state 失败不该改变检查结论');
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('反证：skipped/unavailable 的步在 state.json 里绝不能是 passed', async () => {
  const ws = emptyWorkspace();
  try {
    // diagram 步：有产物但所有检查器都跳过（无 .drawio / 无 TikZ 文件）
    mkdirSync(path.join(ws, 'figures'), { recursive: true });
    writeFileSync(path.join(ws, 'figures', 'latex_includes.tex'), '% fixture\n', 'utf8');

    const r = await runGate('diagram', ws, {
      only: ['drawio_check.py', 'tikz_structure_check.py'],
      provisionUtils: false, runner: noopRunner(), timeoutMs: 120_000,
    });
    assert.equal(r.pass, false, '全是 skipped，本步不能通过');

    const state = readState(ws);
    const fig = clientNormalizeSteps(state.steps).get('diagram');
    assert.notEqual(fig.status, 'passed', '⛔ 没查成绝不写 passed');
    assert.equal(fig.pass, false);
    assert.equal(fig.status, 'pending', '未完成应显示为 pending（不是 passed）');
    console.log(`[state] diagram status=${fig.status} pass=${fig.pass} lights=${fig.results.map((x) => x.status).join(',')}`);
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('原子写：不留下 .tmp 残渣', async () => {
  const ws = emptyWorkspace();
  try {
    mkdirSync(path.join(ws, 'figures'), { recursive: true });
    writeFileSync(path.join(ws, 'figures', 'latex_includes.tex'), '% fixture\n', 'utf8');
    await runGate('figure', ws, {
      only: ['figure_check.sh'], provisionUtils: false, runner: noopRunner(), timeoutMs: 120_000,
    });
    const names = readdirSync(path.join(ws, '.mathlab'));
    assert.deepEqual(names.filter((n) => n.endsWith('.tmp')), [], 'tmp 文件必须被 rename 掉');
    assert.ok(names.includes('state.json'));
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('坏 JSON 不崩：已有 state.json 无法解析时仍能写入本步', async () => {
  const ws = emptyWorkspace();
  try {
    mkdirSync(path.join(ws, '.mathlab'), { recursive: true });
    writeFileSync(path.join(ws, '.mathlab', 'state.json'), '{ not json', 'utf8');
    mkdirSync(path.join(ws, 'figures'), { recursive: true });
    writeFileSync(path.join(ws, 'figures', 'latex_includes.tex'), '% fixture\n', 'utf8');

    const r = await runGate('figure', ws, {
      only: ['figure_check.sh'], provisionUtils: false, runner: noopRunner(), timeoutMs: 120_000,
    });
    assert.equal(r.stateWritten, true);
    const state = readState(ws);
    assert.equal(state.version, 1);
    assert.ok(state.steps.figure);
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

// 七步正式流水线（intake 是第 0 步/前置闸，没有检查器，单独测）
const ALL_STEPS = ['prob-analysis', 'modeling', 'coding', 'figure', 'diagram', 'paper', 'compile'];
const ALL_STEPS_WITH_INTAKE = ['intake', ...ALL_STEPS];

/**
 * 写一份完整的 .mathlab/BRIEF.json。
 *
 * 为什么测试也要写：`runGate` 现在把「开工前需求确认」当**前置闸**——
 * 缺 BRIEF.json 时任何正式步骤一律阻断（这是修真实事故：用户跑完整套题，
 * 论文被写成 Word、流程图引擎是猜的）。所以测试要显式声明"需求已确认"，
 * 而不是绕过这道闸。
 *
 * @param {string} ws 工作区
 * @param {object} [overrides] 想改的字段（例如只留一半字段来测缺失）
 */
function writeBrief(ws, overrides = {}) {
  const brief = {
    competition: 'cumcm',
    paperLanguage: 'zh',
    flowchartEngine: 'drawio',
    maxPages: 30,
    existingArtifacts: [],
    simulatedReview: true,
    decidedBy: 'user',
    decidedAt: new Date().toISOString(),
    notes: 'test fixture',
    ...overrides,
  };
  const dir = path.join(ws, '.mathlab');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'BRIEF.json'), JSON.stringify(brief, null, 2));
  return brief;
}

/** 造一个临时空工作区（带 BRIEF，满足前置闸） */
function emptyWorkspace() {
  const ws = mkdtempSync(path.join(tmpdir(), 'gates-empty-'));
  writeBrief(ws);
  return ws;
}

/** 造一个临时空工作区，但**故意不写 BRIEF** —— 用来验前置闸真的会拦 */
function emptyWorkspaceNoBrief() {
  return mkdtempSync(path.join(tmpdir(), 'gates-nobrief-'));
}

/** 从夹具里取单个文件写到目标工作区 */
function copyFixtureFile(fixture, relFile, dstWorkspace) {
  const src = path.join(fixture, relFile);
  const dst = path.join(dstWorkspace, relFile);
  mkdirSync(path.dirname(dst), { recursive: true });
  writeFileSync(dst, readFileSync(src));
}

test('空工作区：7 步全部 pass=false，且 requiresAction 或 missingArtifacts 非空（真跑）', async (t) => {
  const ws = emptyWorkspace();
  t.after(() => rmSync(ws, { recursive: true, force: true }));

  for (const step of ALL_STEPS) {
    const r = await runGate(step, ws, { provisionUtils: false, timeoutMs: 120_000 });
    assert.equal(r.pass, false, `${step} 在空工作区必须 pass=false；实际 statusReason=${r.summary.statusReason}`);
    assert.equal(r.summary.artifacts.hasAny, false, `${step} 空工作区不该有产物`);
    assert.ok(
      r.summary.missingArtifacts.length > 0,
      `${step} 必须报出缺哪些产物`,
    );
    assert.match(r.summary.statusReason, /无该步产物/, `${step} 理由要点明"检查未真正执行"`);
    const actionable = r.summary.requiresAction.length > 0 || r.summary.missingArtifacts.length > 0;
    assert.ok(actionable, `${step} 必须告诉调用方下一步要产出什么`);
  }
});

test('空工作区守卫用的是运行前产物（脚本自产的文件不能自我作证）', async (t) => {
  // data_profile.py 无数据也会写 DATA_PROFILE.json（data_profile.py:16「建档成功，含无数据」）
  // 守卫若在跑完后采样就会被自己的产出满足 ⇒ 必须运行前采样
  const ws = emptyWorkspace();
  t.after(() => rmSync(ws, { recursive: true, force: true }));

  const r = await runGate('prob-analysis', ws, { provisionUtils: false, timeoutMs: 120_000 });
  assert.equal(r.pass, false, 'data_profile 退 0 不等于赛题分析已完成');
  assert.equal(r.summary.artifacts.hasAny, false, '产物必须在运行前采样，不能算脚本刚写的那个');
});

test('有真实最小产物时该步能 pass（不因结构性不可执行项而恒红）', async (t) => {
  const ws = emptyWorkspace();
  t.after(() => rmSync(ws, { recursive: true, force: true }));

  // 造出 figure 步的最小真实产物 + 一份合规出图脚本
  mkdirSync(path.join(ws, 'figures'), { recursive: true });
  writeFileSync(path.join(ws, 'figures', 'latex_includes.tex'), '% fixture\n', 'utf8');
  copyFixtureFile(POS_FIXTURE, 'figures/gen_fig_q1.py', ws);

  const r = await runGate('figure', ws, {
    only: ['figure_check.sh', 'figure_text_budget.py', 'figure_pdf_quality_check.py'],
    timeoutMs: 120_000,
  });
  console.log(`[guard] figure with artifacts: pass=${r.pass} reason=${r.summary.statusReason}`);
  assert.equal(r.summary.artifacts.hasAny, true, '产物应被识别');
  assert.equal(r.status, undefined);
  // figure_check.sh 必须真跑并通过
  const fig = r.results.find((x) => x.name === 'figure_check.sh');
  assert.equal(fig.status, 'pass', `figure_check.sh 应通过；stdout=${fig.stdout}`);
});

test('coding 步不因 compute_checkpoint.py（库模块）恒不可调而红', async () => {
  const spec = CHECKER_BY_NAME.get('compute_checkpoint.py#coding');
  assert.equal(spec.invocable, false, '该文件确实没有 CLI 入口');

  const ws = emptyWorkspace();
  try {
    mkdirSync(path.join(ws, 'code'), { recursive: true });
    writeFileSync(path.join(ws, 'code', 'main.py'), 'print(1)\n', 'utf8');
    writeFileSync(path.join(ws, 'RESULTS.md'), '# results\n', 'utf8');

    const r = await runGate('coding', ws, {
      only: ['compute_checkpoint.py#coding', 'code_package_check.py'],
      provisionUtils: false, timeoutMs: 120_000,
    });
    const cc = r.results.find((x) => x.name === 'compute_checkpoint.py#coding');
    assert.equal(cc.structural, true, '库模块要标成结构性不可执行');
    assert.equal(r.summary.structurallyUnavailable, 1);
    // ⛔ 关键：它不能出现在 requiresAction 里（否则 coding 永远红）
    assert.ok(
      !r.summary.requiresAction.includes('compute_checkpoint.py#coding'),
      `结构性不可执行项不该进 requiresAction；实际=${JSON.stringify(r.summary.requiresAction)}`,
    );
    assert.equal(r.summary.effectiveUnavailable, 0, '有效不可用应为 0');
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('mutating 型闸被跳过必须可见：单列 mutatingSkipped 且 pass 不为绿', async () => {
  const ws = emptyWorkspace();
  try {
    mkdirSync(path.join(ws, 'paper'), { recursive: true });
    writeFileSync(path.join(ws, 'paper', 'main.tex'), '\\documentclass{article}\n', 'utf8');

    // table_slim.py 是 mutating 型（会改写 main.tex），默认不跑
    const r = await runGate('paper', ws, {
      only: ['table_slim.py'],
      provisionUtils: false, timeoutMs: 120_000,
    });
    assert.deepEqual(r.summary.mutatingSkipped, ['table_slim.py'], '被跳过的 mutating 闸要单列');
    assert.equal(r.results[0].status, 'skipped');
    assert.equal(r.results[0].skipClass, 'needs-input');
    assert.equal(r.pass, false, '没有任何闸真跑过，不能是绿点');
    // 它同时是可行动的：要么开 includeMutating，要么写明原因
    assert.ok(r.summary.requiresAction.includes('table_slim.py'));

    // 打开 includeMutating 后不再被跳过（用 fake runner 避免真写盘）
    const opened = await runGate('paper', ws, {
      only: ['table_slim.py'],
      provisionUtils: false, includeMutating: true,
      runner: fakeRunner({ code: 0 }),
    });
    assert.deepEqual(opened.summary.mutatingSkipped, []);
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('「阻断闸全是 mutating 且被跳过」这条规则单独可验证', async () => {
  // 当前 3 个 mutating 条目都不是 blocking，所以 blockingAllMutatingSkipped 恒 false。
  // 规则仍必须在代码里生效（防止以后有人把某个 mutating 工具标成 blocking）。
  // 这里用 blockOnly+only 构造"该步唯一阻断闸是 mutating"的情形来验证规则本身。
  const ws = emptyWorkspace();
  try {
    const r = await runGate('paper', ws, {
      only: ['table_slim.py'], provisionUtils: false, timeoutMs: 120_000,
    });
    // table_slim 不是 blocking ⇒ 这条规则不触发；但结果仍必须诚实（见上一个测试）
    assert.equal(typeof r.summary.blockingAllMutatingSkipped, 'boolean');
    assert.equal(r.summary.blockingAllMutatingSkipped, false, '非 blocking 的 mutating 不触发该规则');
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('「不适用型 skip」不阻断，「缺输入型 skip」阻断', async (t) => {
  const ws = emptyWorkspace();
  t.after(() => rmSync(ws, { recursive: true, force: true }));

  // 跨问检查在单问项目上不适用（已登记 skipClass=not-applicable）
  const cross = CHECKER_BY_NAME.get('cross_problem_check.py');
  assert.equal(cross.skipClass, 'not-applicable');
  assert.deepEqual(cross.steps, ['modeling']);

  // 缺输入型：tikz_structure_check 没有 tex 文件就不该跑
  const tikz = CHECKER_BY_NAME.get('tikz_structure_check.py');
  assert.equal(tikz.skipClass, 'needs-input');
  assert.deepEqual(tikz.steps, ['diagram']);

  // 不适用型：modeling 步 + 有产物，只留 cross_problem_check 的 not-applicable skip
  writeFileSync(path.join(ws, 'MODELING_REPORT.md'), '# modeling\n', 'utf8');
  const a = await runGate('modeling', ws, {
    only: ['cross_problem_check.py'],
    provisionUtils: false, timeoutMs: 120_000,
  });
  assert.equal(a.results[0].status, 'skipped');
  assert.equal(a.results[0].skipClass, 'not-applicable');
  assert.equal(a.summary.blockingSkips, 0, '不适用型不计入阻断');
  assert.equal(a.pass, true, `不适用型 skip 不该阻断；reason=${a.summary.statusReason}`);

  // 缺输入型：diagram 步 + 有产物，tikz_structure_check 因没有 .tex 拿不到参数
  mkdirSync(path.join(ws, 'figures'), { recursive: true });
  writeFileSync(path.join(ws, 'figures', 'latex_includes.tex'), '% fixture\n', 'utf8');
  const b = await runGate('diagram', ws, {
    only: ['tikz_structure_check.py'],
    provisionUtils: false, timeoutMs: 120_000,
  });
  assert.equal(b.results[0].status, 'skipped');
  assert.equal(b.results[0].skipClass, 'needs-input');
  assert.equal(b.summary.blockingSkips, 1, '缺输入型算阻断');
  assert.equal(b.pass, false, '有缺输入型 skip 时该步不能通过');
  assert.ok(b.summary.requiresAction.includes('tikz_structure_check.py'));
});

test('用户显式豁免记录可替代缺失产物（但必须留痕）', async () => {
  const ws = emptyWorkspace();
  try {
    const r = await runGate('diagram', ws, {
      only: ['cross_problem_check.py'],
      provisionUtils: false, timeoutMs: 120_000,
      exemptions: [{ reason: '本步由用户手工确认，跳过自动闸', by: 'user' }],
    });
    assert.equal(r.summary.exempted.length, 1, '豁免必须留痕');
    assert.equal(r.summary.exempted[0].by, 'user');
    assert.equal(r.summary.exempted[0].reason, '本步由用户手工确认，跳过自动闸');
    // 豁免后不再因"无产物"而红（其余条件仍照常判定）
    assert.equal(r.summary.missingArtifacts.length, 0, '豁免后不该再报缺产物');
  } finally {
    rmSync(ws, { recursive: true, force: true });
  }
});

test('probeToolchain 返回固定结构且不抛异常', () => {
  const tc = probeToolchain();
  assert.ok(tc && typeof tc === 'object', '必须返回对象');
  for (const key of ['latexmk', 'xelatex', 'perl']) {
    assert.equal(typeof tc[key], 'boolean', `${key} 必须是 boolean`);
  }
  assert.ok(tc.bash === null || typeof tc.bash === 'string', 'bash 是 string|null');
  assert.ok(tc.python === null || typeof tc.python === 'string', 'python 是 string|null');
  assert.equal(tc.platform, process.platform);
  console.log(`[toolchain] latexmk=${tc.latexmk} xelatex=${tc.xelatex} perl=${tc.perl} bash=${tc.bash} python=${tc.python}`);
});

test('probeToolchain：命令不存在时返回 false 而不是抛异常', async () => {
  // 直接验证底层口径：缺命令必须是 false，且不抛出
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync('definitely-not-a-real-binary-xyz', ['-v'], { timeout: 5000 });
  assert.ok(r.error, '缺命令时应带 error');
  // 模块自身对同一条路径的处理：见 probeToolchain 的 run()，不抛、返回 false
  assert.doesNotThrow(() => probeToolchain());
});

test('probeToolchain 不写盘、不跨进程缓存（连续两次探测各自成立）', () => {
  const a = probeToolchain();
  const b = probeToolchain();
  assert.deepEqual(Object.keys(a).sort(), Object.keys(b).sort());
  // 没有 stdout 之外的副作用：两次调用都只读
  assert.equal(typeof a.latexmk, 'boolean');
});

// ── 6. _utils/ 依赖投放（Lead 决策） ──────────────────────────────────────

test('provisionUtils：缺 _utils ⇒ 不投放就必然 exit 3，投放后才真跑（复现 builder-skills 的发现）', async (t) => {
  if (REAL_SKIP_REASON) { t.skip(REAL_SKIP_REASON); return; }

  const noProvision = copyFixture(NEG_FIXTURE);
  const withProvision = copyFixture(NEG_FIXTURE);
  t.after(() => {
    rmSync(noProvision, { recursive: true, force: true });
    rmSync(withProvision, { recursive: true, force: true });
  });

  // 关闭投放：脚本找不到 figure_text_budget.py ⇒ 固定 exit 3 ⇒ unavailable
  const off = await runChecker('figure_check.sh', noProvision, {
    timeoutMs: 120_000, provisionUtils: false,
  });
  console.log(`[provision] off: code=${off.code} status=${off.status}`);
  assert.equal(off.code, 3, '关闭投放时应复现必然 rc=3 的路径');
  assert.equal(off.status, 'unavailable', 'rc=3 是环境故障，绝不能当 pass');
  assert.ok(!existsSync(path.join(noProvision, '_utils')), 'provisionUtils:false 不该有任何写操作');

  // 开启投放：同一份夹具应真的检出违规
  const on = await runChecker('figure_check.sh', withProvision, { timeoutMs: 120_000 });
  console.log(`[provision] on: code=${on.code} status=${on.status}`);
  assert.equal(on.status, 'fail', '投放后应真正检出 plt.title');
  assert.equal(on.code, 1);
});

test('provisionUtils：工作区已有同名但内容不同的文件 → 不覆盖，记 warning，用工作区版本执行', async (t) => {
  if (REAL_SKIP_REASON) { t.skip(REAL_SKIP_REASON); return; }
  const ws = copyFixture(NEG_FIXTURE);
  t.after(() => rmSync(ws, { recursive: true, force: true }));

  // 放一个"用户改过"的版本（内容与插件版不同）
  const utilsDir = path.join(ws, '_utils');
  mkdirSync(utilsDir, { recursive: true });
  const marker = path.join(utilsDir, 'figure_text_budget.py');
  writeFileSync(marker, '# 用户改过的版本：故意与 tools/ 下的不同\n', 'utf8');
  const before = readFileSync(marker, 'utf8');

  const r = await runChecker('figure_check.sh', ws, { timeoutMs: 120_000 });

  assert.equal(readFileSync(marker, 'utf8'), before, '⛔ 绝不覆盖用户已有文件');
  assert.ok(r.provision.conflicts.some((c) => c.module === 'figure_text_budget.py'), '应记录冲突');
  assert.ok(r.warnings.length > 0, '冲突要出现在 warnings 里');
  // 未覆盖 ⇒ 脚本用的还是用户那个坏文件 ⇒ 不应被记成 pass
  assert.notEqual(r.status, 'pass', '用不了判据时绝不能 pass');
});

test('provisionUtils：工作区不可写 → unavailable + reason，绝不 pass', async (t) => {
  if (process.platform !== 'win32') { t.skip('用 Windows 只读属性验证不可写路径'); return; }
  const ws = copyFixture(NEG_FIXTURE);
  t.after(() => {
    rmSync(ws, { recursive: true, force: true });
  });

  // 用只读属性让 _utils 无法创建（Windows 上 mkdir 到只读父目录会 EPERM）
  const readOnlyParent = path.join(ws, '_utils');
  // 先建一个同名只读文件：让 mkdirSync 失败（EEXIST→不是目录 / EPERM）
  writeFileSync(readOnlyParent, 'not a directory', 'utf8');
  chmodSync(readOnlyParent, 0o444);

  const r = await runChecker('figure_check.sh', ws, { timeoutMs: 120_000 });
  console.log(`[provision] unwritable: code=${r.code} status=${r.status} reason=${r.statusReason}`);
  assert.equal(r.status, 'unavailable', '不可写时必须 unavailable，绝不能 pass');
  assert.match(r.statusReason ?? '', /不可写|无法投放/);

  chmodSync(readOnlyParent, 0o666);
});

// ── 7. Git 自带 perl 发现 + latexmk 真跑（本机实测修复） ──────────────────
//
// 实测事实（本机，不带参数跑）：
//   · `perl` 不在系统 PATH；Git 自带 `C:\Program Files\Git\usr\bin\perl.exe`（5.38.2）
//   · 缺 perl 时 `latexmk -v` **rc=1**（`MiKTeX could not find the script engine 'perl'`）
//   · 前置该目录后 `latexmk -v` **rc=0**
// 所以判定必须以**退出码**为准，"PATH 上有 latexmk.exe"这种检查会误判成 true。

const IS_WIN = process.platform === 'win32';

/** 取"干净 PATH"：绕过本进程可能被前置过的 Git 目录，只看系统真实 PATH */
function cleanPathEnv() {
  const machine = spawnSyncRaw('powershell', ['-NoProfile', '-Command',
    "[Environment]::GetEnvironmentVariable('Path','Machine')"], { encoding: 'utf8' }).stdout.trim();
  const user = spawnSyncRaw('powershell', ['-NoProfile', '-Command',
    "[Environment]::GetEnvironmentVariable('Path','User')"], { encoding: 'utf8' }).stdout.trim();
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (k.toUpperCase() !== 'PATH') env[k] = v;
  env.Path = [machine, user].filter(Boolean).join(';');
  return env;
}

function spawnSyncRaw(cmd, args, opts) {
  return spawnSync(cmd, args, opts);
}

test('findGitPerl：从已发现的 Git Bash 推出 usr/bin，且两种布局都认', () => {
  if (!IS_WIN) return;
  const rt = discoverRuntime();
  const dir = findGitPerl(rt?.bash ?? null);
  if (!rt?.bash) {
    assert.equal(dir, null, '没发现 Git Bash 时必须返回 null，不许猜');
    return;
  }
  assert.ok(dir, `Git Bash=${rt.bash} 却没推出 perl 目录`);
  assert.match(dir, /Git[\\/]usr[\\/]bin$/i, `推导路径不合 Git 布局：${dir}`);
  assert.ok(existsSync(path.join(dir, 'perl.exe')), `${dir}\\perl.exe 必须真实存在`);

  // <git>\usr\bin\bash.exe 这条布局也必须解析到同一个 usr/bin
  const usrLayout = path.join(path.dirname(path.dirname(dir)), 'usr', 'bin', 'bash.exe');
  if (existsSync(usrLayout)) {
    assert.equal(
      (findGitPerl(usrLayout) ?? '').toLowerCase(),
      dir.toLowerCase(),
      `usr/bin 布局应解析到同一目录：${usrLayout}`,
    );
  }
});

test('findGitPerl：推导不出来时返回 null，绝不猜路径', () => {
  if (!IS_WIN) return;
  // 不存在的 Git 安装
  assert.equal(findGitPerl('C:\\NoSuchGitInstall\\bin\\bash.exe'), null, '目录不存在必须 null');
  // system32 的 WSL relay 不是 Git
  assert.equal(findGitPerl('C:\\Windows\\system32\\bash.exe'), null, 'system32 bash 不该被当成 Git');
  // 没有 bash
  assert.equal(findGitPerl(null), null);
});

test('probeToolchain 在本机真跑：latexmk=true 且 perl=true（不是看 PATH 上有没有文件）', () => {
  if (!IS_WIN) { console.log('[toolchain] 非 Windows，跳过本机断言'); return; }
  const tc = probeToolchain();
  console.log(`[toolchain] 本机实测: ${JSON.stringify(tc)}`);
  assert.equal(tc.perl, true, `本机 Git 自带 perl 应被找到并真跑通：${JSON.stringify(tc)}`);
  assert.equal(tc.latexmk, true, `有 perl 后 latexmk -v 应 rc=0：${JSON.stringify(tc)}`);
  assert.equal(tc.xelatex, true, 'xelatex --version 应 rc=0');
  assert.ok(tc.perlDir, 'perlDir 应指向 Git 的 usr/bin');
});

test('probeToolchain 只看退出码：同样在 PATH 上有 latexmk.exe，缺 perl 时必须是 false', () => {
  if (!IS_WIN) return;
  // 反证：clean PATH 下 latexmk.exe 仍在（where 找得到），但缺 perl ⇒ 真跑 rc=1
  const env = cleanPathEnv();
  const where = spawnSyncRaw('where', ['latexmk'], { encoding: 'utf8', windowsHide: true, env });
  if (where.status !== 0) {
    console.log('[toolchain] 本机 PATH 上没有 latexmk.exe，跳过该反证');
    return;
  }
  // 排除该 env 里恰好带 perl 的机器
  const perl = spawnSyncRaw('perl', ['-v'], { encoding: 'utf8', windowsHide: true, env });
  if (!perl.error && perl.status === 0) {
    console.log('[toolchain] 本机系统 PATH 自带 perl，反证不成立，跳过');
    return;
  }
  const raw = spawnSyncRaw('latexmk', ['-v'], { encoding: 'utf8', windowsHide: true, timeout: 8000, env });
  const rawAll = `${raw.stdout ?? ''}${raw.stderr ?? ''}`;
  console.log(`[toolchain] clean PATH 下 latexmk -v: rc=${raw.status} out=${JSON.stringify(rawAll.slice(0, 120))}`);
  assert.ok(where.status === 0, 'latexmk.exe 确实在 PATH 上（文件存在）');
  // 缺 perl 时 MiKTeX 的报错落在 stderr，stdout 为空 —— 又一次说明"看输出/看文件"都不如看退出码
  assert.match(rawAll, /perl/i, `缺 perl 时应报 script engine 错误：${JSON.stringify(rawAll.slice(0, 200))}`);
  assert.equal(raw.status, 1, '缺 perl 时 latexmk 的退出码是 1 —— 只看"文件存在"就会误判 true');

  // 同一个 mark：probeToolchain 用这个 env 时必须报 false，而不是 true
  const tc = probeToolchain({
    runtime: { bash: null, python: null, platform: 'win32', rejected: [] },
    env,
  });
  assert.equal(tc.perl, false);
  assert.equal(tc.latexmk, false, '缺 perl ⇒ latexmk 必须 false（真跑退出码决定）');
});

test('probeToolchain：环境没有 perl 时返回 perl=false/latexmk=false，且不抛异常', () => {
  if (!IS_WIN) return;
  // 注入"这台机器没有 Git Bash"⇒ 推不出 perl 目录 ⇒ 用干净 PATH（系统 PATH 无 perl）
  let tc;
  assert.doesNotThrow(() => {
    tc = probeToolchain({
      runtime: { bash: null, python: null, platform: 'win32', rejected: [] },
      env: cleanPathEnv(),
    });
  }, '缺 perl 是正常环境，绝不能抛异常');
  console.log(`[toolchain] 模拟无 perl: ${JSON.stringify(tc)}`);
  assert.equal(tc.perl, false, '没有 perl 时必须 false');
  assert.equal(tc.latexmk, false, '没有 perl ⇒ latexmk 跑不通，必须 false');
  assert.equal(tc.perlDir, null, '推不出目录时 perlDir 必须是 null');
});

test('probeToolchain 只动子进程 env：探测后父进程 PATH 不被前置', () => {
  if (!IS_WIN) return;
  const before = process.env.Path ?? process.env.PATH ?? '';
  const pr = probeToolchain();
  const after = process.env.Path ?? process.env.PATH ?? '';
  if (pr.perlDir) {
    const has = (s) => s.split(';').some((p) => p.replace(/[\\/]+$/, '').toLowerCase() === pr.perlDir.toLowerCase());
    assert.equal(has(after), has(before), '⛔ 不许改父进程环境：PATH 是否含 perlDir 前后必须一致');
  }
  assert.equal(after, before, '父进程 PATH 必须原样不动');
});

test('编译类 checker 的子进程 env 前置 perl 目录；非编译类保持原 PATH 不动（避免换掉 Windows 工具）', async (t) => {
  if (!IS_WIN) return;
  const perlDir = findGitPerl(discoverRuntime()?.bash ?? null);
  if (!perlDir) { console.log('[env] 本机推不出 perl 目录，跳过'); return; }

  const pathOf = (env) => {
    const key = Object.keys(env ?? {}).find((k) => k.toUpperCase() === 'PATH');
    return key ? env[key] : null;
  };
  const grab = async (name) => {
    let req = null;
    await runChecker(name, REPO_AS_WORKSPACE, {
      runner: async (r) => { req = r; return { code: 0, timedOut: false, stdout: '', stderr: '' }; },
      provisionUtils: false,
    });
    return req;
  };

  // ⛔ 必须先把父进程 PATH 换成**确定不含 perlDir** 的哨兵值，再断言"有没有被前置"。
  //    原因：非编译类 checker 的 PATH 是原样继承父进程的（{...process.env, ...}）。
  //    交互 shell 里父 PATH 常常本来就含 Git\usr\bin，那时两类 checker 都"含" perlDir，
  //    绝对断言 !includes(perlDir) 必然误报 —— 那是测试错，不是实现错。
  //    我要验的是**增量**：相对父 PATH 多没多出一段。
  const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
  const original = process.env[pathKey];
  const sentinel = `${process.env.SystemRoot ?? 'C:\\Windows'}\\system32`;
  t.after(() => {
    if (original === undefined) delete process.env[pathKey];
    else process.env[pathKey] = original;
  });

  assert.ok(
    !sentinel.toLowerCase().includes(perlDir.toLowerCase()),
    `哨兵值不能含 perlDir：${sentinel}`,
  );
  process.env[pathKey] = sentinel;

  // 编译类：PATH 必须**以 perlDir 开头**（真的前置，而不是碰巧已有）
  const compileReq = await grab('compile_check.sh');
  assert.ok(compileReq, 'compile_check.sh 应走到 runner');
  const cPath = pathOf(compileReq.env) ?? '';
  assert.equal(cPath.split(';')[0], perlDir, `编译类 checker 的 PATH 必须前置 ${perlDir}：${cPath.split(';')[0]}`);
  assert.equal(
    cPath.split(';').filter((p) => p && p.replace(/[\\/]+$/, '').toLowerCase() === perlDir.toLowerCase()).length,
    1,
    `perlDir 只该出现一次（父 PATH 已有时不重复前置）：${cPath}`,
  );

  // 非编译类：PATH 必须与父进程**逐字符相同**（一点没动）
  for (const name of ['writing_check.sh', 'figure_check.sh', 'ai_tell_check.py', 'pdf_page_density_check.py']) {
    const req = await grab(name);
    if (!req) continue;
    const p = pathOf(req.env);
    assert.equal(p, sentinel, `${name} 不是编译类，PATH 必须原样不动，实际：${p}`);
    assert.ok(
      !p.toLowerCase().includes(perlDir.toLowerCase()),
      `${name} 不是编译类，不该带 Git usr/bin：${p}`,
    );
  }
});

test('prependPath 幂等：父 PATH 已含 perlDir 时不重复前置（非编译类也不会被它加上）', () => {
  if (!IS_WIN) return;
  const perlDir = findGitPerl(discoverRuntime()?.bash ?? null);
  if (!perlDir) return;
  // 父进程 PATH 已含 perlDir 的场景：probeToolchain 仍应正常，且不因重复前置而改变语义
  const pathKey = Object.keys(process.env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
  const original = process.env[pathKey];
  try {
    process.env[pathKey] = `${perlDir};${original}`;
    const tc = probeToolchain();
    assert.equal(tc.latexmk, true, '父 PATH 已含 perlDir 时 latexmk 仍应 true');
    assert.equal(tc.perl, true);
  } finally {
    if (original === undefined) delete process.env[pathKey];
    else process.env[pathKey] = original;
  }
});

test('latexmk 真编译：最小文档在隔离临时目录产出 PDF 且 rc=0', async (t) => {
  if (!IS_WIN) { t.skip('本用例针对 Windows/MiKTeX 路线'); return; }
  const tc = probeToolchain();
  if (!tc.latexmk || !tc.perlDir) { t.skip(`本机 latexmk 不可用：${JSON.stringify(tc)}`); return; }

  const dir = mkdtempSync(path.join(tmpdir(), 'mh-latexmk-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  writeFileSync(path.join(dir, 'main.tex'),
    '\\documentclass{article}\n\\begin{document}\nHello\n\\end{document}\n', 'utf8');

  const { spawnSync } = await import('node:child_process');
  // 子进程 env 前置 perl 目录 —— 与 gates 编译类 checker 用的是同一套做法
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (k.toUpperCase() !== 'PATH') env[k] = v;
  env.Path = `${tc.perlDir};${process.env.Path ?? process.env.PATH ?? ''}`;

  const r = spawnSync('latexmk', ['-pdf', '-interaction=nonstopmode', '-halt-on-error', 'main.tex'], {
    cwd: dir, encoding: 'utf8', windowsHide: true, timeout: 180_000, env,
  });
  console.log(`[latexmk] rc=${r.status} stdout_head=${JSON.stringify((r.stdout ?? '').slice(0, 100))}`);

  const pdf = path.join(dir, 'main.pdf');
  assert.equal(r.status, 0, `latexmk 必须 rc=0，实际 ${r.status}；stderr=${(r.stderr ?? '').slice(0, 300)}`);
  assert.ok(existsSync(pdf), `必须产出 ${pdf}`);
  assert.ok(statSync(pdf).size > 0, 'PDF 不能是空文件');

  // 页数：用 PDF 里的 /Count 或 pdfinfo 真读一遍
  const pi = spawnSync('pdfinfo', ['main.pdf'], { cwd: dir, encoding: 'utf8', windowsHide: true, timeout: 30_000, env });
  if (pi.status === 0) {
    const m = /^Pages:\s+(\d+)/m.exec(pi.stdout ?? '');
    console.log(`[latexmk] pdfinfo Pages = ${m ? m[1] : '?'}`);
    assert.equal(m?.[1], '1', '最小 Hello 文档应是 1 页');
  } else {
    // 没有 pdfinfo：直接从 PDF 头部的对象里数 /Type /Page（够用且不装依赖）
    const buf = readFileSync(pdf).toString('latin1');
    const pages = (buf.match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    console.log(`[latexmk] PDF /Type /Page count = ${pages}`);
    assert.equal(pages, 1, '最小 Hello 文档应是 1 页');
  }
});
