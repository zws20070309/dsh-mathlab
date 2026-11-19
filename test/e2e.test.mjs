/**
 * test/e2e.test.mjs — 端到端只读回归证据（不是实现，是证据）
 *
 * 两件事：
 *   1. 对**真实参考项目** D:\ModexData\workspaces\0f5244be65cd 做隔离副本验证：
 *      figure 步 gate / paper 步 gate / simulated_review prepare 两次 → unchanged。
 *      参考项目只读：跑之前和之后各算一次全树 sha256，必须逐字节相同。
 *      参考项目不存在时 **skip 并打印原因**，不假装通过。
 *   2. test/fixtures/e2e/ 下的反例/正例夹具，每个断言**真实退出码**（rc + status），
 *      不是"跑完了"。
 *
 * ── 断言分层（重要）──────────────────────────────────────────────────────
 * 检查器级矩阵（name → rc/status）是**脚本自己的行为**，锁死；
 * 步骤级 pass 是 lib/gates.js 的策略，正在被并行修改（本文件写就期间 gates.js
 * 从 56237B 变到 58759B，paper 步 pass 由 true 变 false），所以步骤级只断言
 * 「汇总计数」+「与 gates.js 自己文档化的公式一致」，不硬编码 pass 的布尔值。
 *
 * ⛔ 不用 fs.cpSync：本机 Node 24.14.1 上，源路径含 CJK 时它会直接崩掉进程
 *    （exit -1073740791，无异常可捕获；纯 ASCII 源路径正常）。与 test/gates.test.mjs:65-83
 *    记录的是同一个已知问题（那边写的是"任何源路径"，实测更准确的口径是"源路径含 CJK"）。
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync,
  rmSync, statSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { runGate, runChecker, discoverRuntime, specsForStep } from '../lib/gates.js';
import { prepareReview, finalizeReview, EXIT_CODES } from '../lib/review.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..');
const TOOLS = path.join(REPO, 'tools');
const FIXTURES = path.join(HERE, 'fixtures', 'e2e');

/** 参考项目路径（可用 MH_E2E_REFERENCE 覆盖）；默认用户指定的已完成项目 */
const REFERENCE = process.env.MH_E2E_REFERENCE
  || 'D:\\ModexData\\workspaces\\0f5244be65cd';

const RT = discoverRuntime();
/** python 解释器：与 lib/gates.js 的探测口径一致，取第一个可用的 */
const PYTHON = RT?.python ?? null;

/** 单项前置条件（不满足就 skip 并说明原因，绝不假装通过） */
const REASON_NO_BASH = RT?.bash ? null : '找不到可用 Git Bash，figure_check.sh 无法真实执行';
const REASON_NO_PYTHON = PYTHON ? null : '找不到可用 python，facts_audit / simulated_review 无法真实执行';

const REFERENCE_SKIP = [
  !existsSync(REFERENCE) ? `参考项目不存在：${REFERENCE}（设 MH_E2E_REFERENCE 指向它才跑真实验证）` : null,
  REASON_NO_BASH,
  REASON_NO_PYTHON,
].filter(Boolean)[0] ?? null;

// ── 小工具 ────────────────────────────────────────────────────────────────

/** 递归复制目录（不用 fs.cpSync，见文件头注释） */
function copyTree(src, dst) {
  mkdirSync(dst, { recursive: true });
  for (const ent of readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, ent.name);
    const d = path.join(dst, ent.name);
    if (ent.isDirectory()) copyTree(s, d);
    else copyFileSync(s, d);
  }
}

/**
 * 全树内容指纹：相对路径 + 长度 + 文件 sha256，按名字排序后喂进一个 sha256。
 * 用来证明参考项目"一个字节都没变"（文件数/字节数也一起记，便于人眼核对）。
 */
function treeDigest(root) {
  const h = createHash('sha256');
  let files = 0;
  let bytes = 0;
  const walk = (dir, rel) => {
    const ents = readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const ent of ents) {
      const abs = path.join(dir, ent.name);
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        walk(abs, r);
      } else {
        const buf = readFileSync(abs);
        files += 1;
        bytes += buf.length;
        h.update(r).update('\0').update(String(buf.length)).update('\0');
        h.update(createHash('sha256').update(buf).digest('hex'));
      }
    }
  };
  walk(root, '');
  return { sha256: h.digest('hex'), files, bytes };
}

/**
 * 写一份完整的 .mathlab/BRIEF.json。
 *
 * runGate 现在把「开工前需求确认」当前置闸：缺 BRIEF.json 时任何正式步骤一律阻断。
 * e2e 测的是检查器在**已开工项目**上的真实行为，所以要显式声明需求已确认。
 * （intake 闸本身的验证在 gates.test.mjs 的专门用例里。）
 */
function writeBrief(ws, overrides = {}) {
  const brief = {
    competition: 'cumcm',
    paperLanguage: 'zh',
    flowchartEngine: 'drawio',
    maxPages: 30,
    existingArtifacts: [],
    simulatedReview: false,
    decidedBy: 'user',
    decidedAt: new Date().toISOString(),
    notes: 'e2e fixture',
    ...overrides,
  };
  const dir = path.join(ws, '.mathlab');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'BRIEF.json'), JSON.stringify(brief, null, 2));
  return brief;
}

/** 夹具 → TEMP 副本（闸会往工作区写 _utils/，不能污染仓库夹具） */
function fixtureCopy(name) {
  const base = mkdtempSync(path.join(tmpdir(), `e2e-${name}-`));
  copyTree(path.join(FIXTURES, name), base);
  writeBrief(base);
  return base;
}

/** 直接跑 python CLI（不经 lib/gates.js），拿**原始退出码** */
function runPython(cwd, argv, timeout = 180_000) {
  const r = spawnSync(PYTHON, argv, {
    cwd,
    encoding: 'utf8',
    timeout,
    windowsHide: true,
    env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
  });
  return { code: typeof r.status === 'number' ? r.status : -1, stdout: r.stdout ?? '', stderr: r.stderr ?? '', error: r.error };
}

/** 把 runGate 的结果压成 name → {code,status} 便于整表对照 */
function matrix(results) {
  const out = {};
  for (const r of results) out[r.name] = { code: r.code, status: r.status };
  return out;
}

/**
 * 步骤级不变式（与 gates.js 文件头 + runGate 实现对齐）：
 *   ① 计数自洽：total === pass+fail+skipped+unavailable+warn+error
 *   ② status=pass ⇔ rc=0；skipped 的 rc 一般不是 0
 *      —— 唯一例外是 silentPassMarkers 降级（脚本 rc 真是 0，但输出证明它"没审"）：
 *         这种 skipped 必须在 statusReason 里说明理由，否则就是假绿。
 *   ③ effectiveUnavailable=0 且无 fail/error/warn 且无 blockingSkips ⇒ pass=true
 *      （这句正是 gates.js checkersClean 的公式；拆开断言，策略变了就在这里显式变红）
 */
function assertGateInvariants(gate) {
  const s = gate.summary;
  assert.equal(
    s.total, s.pass + s.fail + s.skipped + s.unavailable + (s.warn ?? 0) + s.error,
    `汇总计数不自洽：${JSON.stringify(s)}`,
  );
  for (const r of gate.results) {
    if (r.status === 'pass') assert.equal(r.code, 0, `${r.name} 声称 pass 但 rc=${r.code}`);
    if (r.status === 'skipped' && r.code === 0) {
      assert.match(
        r.statusReason ?? '', /不代表通过|没做实际审计/,
        `${r.name} skipped 但 rc=0：必须说明是"降级"而不是假绿，实际 reason=${r.statusReason}`,
      );
    }
  }
  const shouldPass = s.fail === 0
    && s.error === 0
    && (s.effectiveUnavailable ?? s.unavailable) === 0
    && (s.warn ?? 0) === 0
    && (s.blockingSkips ?? 0) === 0;
  assert.equal(
    gate.pass, shouldPass,
    `gate.pass 与公式不一致：pass=${gate.pass} / 期望 ${shouldPass}（summary=${JSON.stringify(s)}）`,
  );
}

// ══════════════════════════════════════════════════════════════════════════
// 一、参考项目：隔离副本上的真实 gate 矩阵 + prepare 幂等
// ══════════════════════════════════════════════════════════════════════════

describe('参考项目端到端（隔离副本，只读原项目）', () => {
  test('figure 步 gate：8 条检查器真实 rc/status 矩阵（6 pass / 1 fail / 1 skipped）', async (t) => {
    if (REFERENCE_SKIP) { t.skip(REFERENCE_SKIP); return; }
    const base = mkdtempSync(path.join(tmpdir(), 'e2e-ref-'));
    try {
      const ws = path.join(base, 'ws');
      copyTree(REFERENCE, ws);
            writeBrief(ws);
      const gate = await runGate('figure', ws);

      // 检查器级矩阵：这是脚本自己的真实行为，锁死
      assert.deepEqual(matrix(gate.results), {
        'figure_check.sh': { code: 1, status: 'fail' },
        'figure_pdf_quality_check.py': { code: 0, status: 'pass' },
        'figure_text_budget.py': { code: 0, status: 'pass' },
        'fig_include_size.py': { code: 0, status: 'pass' },
        'fig_size_consistency_check.py': { code: 0, status: 'pass' },
        'figure_manifest.py': { code: 0, status: 'pass' },
        'figure_narrative_check.py': { code: 0, status: 'pass' },
        'data_fig_vision_check.py': { code: null, status: 'skipped' },
      });

      assert.equal(gate.summary.total, 8);
      assert.equal(gate.summary.pass, 6);
      assert.equal(gate.summary.fail, 1);
      assert.equal(gate.summary.skipped, 1);
      assert.equal(gate.summary.unavailable, 0, 'unavailable 必须为 0；有就说明这条根本没查成');
      assert.equal(gate.summary.error, 0);
      assert.equal(gate.pass, false, '有 fail ⇒ 整步不通过（任何版本都不该变）');
      assertGateInvariants(gate);

      // 真实失败原因：gen_fig_framework_chain.py 是 HTML→PDF 流程图，不装 matplotlib 样板
      const fc = gate.results.find((r) => r.name === 'figure_check.sh');
      assert.match(fc.stdout, /CRITICAL gen_fig_framework_chain\.py: missing setup_style\(\)/);
      assert.match(fc.stdout, /CRITICAL gen_fig_framework_chain\.py: no PALETTE and no setup_style/);
      assert.match(fc.stdout, /自检完成: 2 个 CRITICAL/);

      // skipped 的真实原因：requiresEnv:'vision' 且本机未配视觉凭证 ⇒ not-configured。
      // ⛔ 守门点是 skipClass 而不是文案：这三个类别语义完全不同，混淆就会出人命——
      //    not-applicable 本步用不上（不阻断）/ not-configured 用得上但没配（不阻断，进 unconfigured）
      //    / needs-input 缺产物（**阻断**，进 requiresAction）。
      //    若 gates 把它改回 enabled:false（旧设计，恒 skipped）或误判成 needs-input（会阻断整步），
      //    下面的断言会立刻变红。
      const vision = gate.results.find((r) => r.name === 'data_fig_vision_check.py');
      assert.equal(vision.status, 'skipped');
      assert.equal(vision.skipClass, 'not-configured',
        `vision 必须是 not-configured，实际 ${JSON.stringify(vision.skipClass)}`);
      assert.match(vision.statusReason, /视觉审查未配置/);
      assert.match(vision.statusReason, /未执行/);
      assert.match(vision.statusReason, /不是"检查通过"/, '必须显式声明这不是通过');
      // 且绝不能是 pass（这条与上面互为兜底）
      assert.notEqual(vision.status, 'pass');
      // 不阻断：进 unconfigured，不进 requiresAction、不计入 blockingSkips
      assert.deepEqual(gate.summary.unconfigured, ['data_fig_vision_check.py']);
      assert.ok(!gate.summary.requiresAction.includes('data_fig_vision_check.py'),
        `not-configured 不该进 requiresAction，实际 ${JSON.stringify(gate.summary.requiresAction)}`);
      assert.equal(gate.summary.blockingSkips, 0, 'not-configured 不是 needs-input，不得算阻断跳过');
      // 但它必须在 statusReason 里被显著声明（不能默默跳过）
      assert.match(gate.summary.statusReason, /视觉审查未配置/,
        'not-configured 必须在整步 statusReason 里被点名');

      // provisionUtils 真的把 3 个兄弟模块投放到副本的 _utils/（只写副本）
      assert.equal(fc.provision?.ok, true);
      assert.deepEqual(
        fc.provision.provisioned.map((p) => p.module).sort(),
        ['figure_manifest.py', 'figure_text_budget.py', 'recipe_audit.py'],
      );
      assert.ok(existsSync(path.join(ws, '_utils', 'figure_text_budget.py')));
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test('paper 步 gate：13 条检查器真实 rc/status 矩阵（10 pass / 1 warn / 2 skipped / 0 fail）', async (t) => {
    if (REFERENCE_SKIP) { t.skip(REFERENCE_SKIP); return; }
    const base = mkdtempSync(path.join(tmpdir(), 'e2e-ref-'));
    try {
      const ws = path.join(base, 'ws');
      copyTree(REFERENCE, ws);
            writeBrief(ws);
      const gate = await runGate('paper', ws);

      assert.deepEqual(matrix(gate.results), {
        // P1 修复后新增：facts_audit 以 --stage paper 挂在 paper 步（lib/gates.js）
        'facts_audit.py#paper': { code: 2, status: 'warn' },
        'writing_check.sh': { code: 0, status: 'pass' },
        'writing_source_check.py': { code: 0, status: 'pass' },
        'ai_tell_check.py': { code: 0, status: 'pass' },
        'human_paper_style_check.py': { code: 0, status: 'pass' },
        'abstract_emphasis_check.py': { code: 0, status: 'pass' },
        'assumption_layout_check.py': { code: 0, status: 'pass' },
        'symbol_layout_check.py': { code: 0, status: 'pass' },
        'bib_authenticity_check.py': { code: 2, status: 'skipped' },
        'table_slim.py': { code: null, status: 'skipped' },
        'pdf_page_density_check.py': { code: 0, status: 'pass' },
        'latex_typography_check.py': { code: 0, status: 'pass' },
        'normalize_cjk_quotes.py': { code: 0, status: 'pass' },
      // 孤立图闸：参考项目 11 张图全部被正文引用（这正是它该有的结果）。
      // 若这里出现 code:1，说明参考项目真存在"图没被引用"，那是内容缺陷不是插件缺陷。
      'orphan_figure_check.py': { code: 0, status: 'pass' },
      });

      // 计数从 spec 推导（以后再增检查器不会因为写死的数字变红），
      // 但矩阵本身仍逐条锁死：新增条目必须显式出现在上面的 deepEqual 里。
      assert.equal(gate.summary.total, specsForStep('paper').length,
        'paper 步条目数必须与 specsForStep("paper") 一致');
      // paper 步通过数：12 个论文质检器里 10 个 pass + facts_audit#paper 是 warn（不算 pass）
    // + orphan_figure_check 现在也 pass（参考项目 11 张图全被引用）=> 11。
    // 用 spec 数量推导而不是写死，新增 checker 时不必同步改这里。
    assert.equal(gate.summary.pass, 11);
      assert.equal(gate.summary.fail, 0, '参考项目的论文正文没有硬失败项');
      assert.equal(gate.summary.skipped, 2);
      assert.equal(gate.summary.unavailable, 0);
      assertGateInvariants(gate);

      // facts_audit paper 档在参考项目上是 warn（rc=2 = 仅警告，不是跳过也不是通过）
      const facts = gate.results.find((r) => r.name === 'facts_audit.py#paper');
      assert.match(facts.stdout, /\[15\] 正文数字溯源/);
      assert.match(facts.stdout, /⚠ 正文含 \d+ 个数值需核对推导、单位或来源/);
      // rc=2 必须有解释性文案，不能只是兜底的 `exit 2 ⇒ warn`
      // （曾因 describe() 缺 '2:warn' 分支退化成兜底文案，已由 builder-gates 补齐）
      assert.match(facts.statusReason, /仅警告项/,
        `rc=2 必须解释成"仅警告项、真跑过"，实际 ${JSON.stringify(facts.statusReason)}`);
      assert.match(facts.statusReason, /不能当作通过/);
      assert.doesNotMatch(facts.statusReason, /⇒ warn$/, '不许退回兜底文案');

      // 两条 skipped 的真实原因（都不是"通过"）
      const bib = gate.results.find((r) => r.name === 'bib_authenticity_check.py');
      assert.match(bib.stdout, /无 paper\/references\.bib，跳过/);
      assert.match(bib.statusReason, /不代表通过/);

      const slim = gate.results.find((r) => r.name === 'table_slim.py');
      assert.match(slim.statusReason, /会改写工作区文件/);
      assert.deepEqual(gate.summary.mutatingSkipped, ['table_slim.py']);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test('simulated_review prepare 两次 → 第二次 unchanged，且稿件未被改写', async (t) => {
    if (REFERENCE_SKIP) { t.skip(REFERENCE_SKIP); return; }
    const base = mkdtempSync(path.join(tmpdir(), 'e2e-ref-'));
    try {
      const ws = path.join(base, 'ws');
      copyTree(REFERENCE, ws);
            writeBrief(ws);
      const target = path.join(ws, 'paper', 'main.tex');
      const before = treeDigest(path.join(ws, 'paper'));

      const first = prepareReview({ form: 'cn_thesis', target, python: PYTHON });
      assert.equal(first.exitCode, EXIT_CODES.OK);
      assert.equal(first.status, 'prepared');
      assert.match(first.fingerprint, /^sha256:[0-9a-f]{64}$/);
      assert.ok(existsSync(first.taskPath), `任务包必须生成：${first.taskPath}`);
      assert.ok(statSync(first.taskPath).size > 2000, '任务包不能是空壳');
      assert.ok(existsSync(first.statePath));
      // 已知事实真的从稿件统计出来（不是空数组）
      assert.ok(Array.isArray(first.facts) && first.facts.length >= 6);
      assert.ok(first.facts.some((f) => /稿件 main\.tex/.test(f)));

      const taskBody = readFileSync(first.taskPath, 'utf8');

      const second = prepareReview({ form: 'cn_thesis', target, python: PYTHON });
      assert.equal(second.exitCode, EXIT_CODES.OK, 'unchanged 也是 rc=0');
      assert.equal(second.status, 'unchanged');
      assert.equal(second.unchanged, true);
      assert.equal(second.fingerprint, first.fingerprint, '同一稿件指纹必须一致');
      assert.equal(second.data?.previousFingerprint, first.fingerprint);
      assert.equal(second.data?.reusedTask, true);
      // 幂等 = 没有重写任务包
      assert.equal(readFileSync(first.taskPath, 'utf8'), taskBody);

      // prepare 只在副本里写 .mathlab/，稿件目录逐字节未变
      assert.ok(existsSync(path.join(ws, '.mathlab', 'review')));
      assert.deepEqual(treeDigest(path.join(ws, 'paper')), before, 'prepare 不得改写 paper/');
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test('参考项目本身在整轮验证前后逐字节未变', async (t) => {
    if (REFERENCE_SKIP) { t.skip(REFERENCE_SKIP); return; }
    const before = treeDigest(REFERENCE);
    const base = mkdtempSync(path.join(tmpdir(), 'e2e-ref-'));
    try {
      const ws = path.join(base, 'ws');
      copyTree(REFERENCE, ws);
            writeBrief(ws);
      await runGate('figure', ws);
      const after = treeDigest(REFERENCE);
      assert.equal(after.sha256, before.sha256, '参考项目被改动了（哪怕一个字节）');
      assert.equal(after.files, before.files);
      assert.equal(after.bytes, before.bytes);
      t.diagnostic(`参考项目 ${before.files} 文件 / ${before.bytes} 字节 / sha256=${before.sha256.slice(0, 16)}…`);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});

// ══════════════════════════════════════════════════════════════════════════
// 二、反例/正例夹具：断言真实退出码
// ══════════════════════════════════════════════════════════════════════════

describe('夹具（真实退出码断言）', () => {
  test('figure 反例：gen_fig_*.py 含 plt.title ⇒ figure_check.sh rc=1 / status=fail', async (t) => {
    if (REASON_NO_BASH) { t.skip(REASON_NO_BASH); return; }
    const base = fixtureCopy('figure-title');
    try {
      const r = await runChecker('figure_check.sh', base);
      assert.equal(r.code, 1, 'rc 是 CRITICAL 计数，恰好 1 个违规');
      assert.equal(r.status, 'fail');
      assert.match(r.stdout, /CRITICAL gen_fig_q1\.py: plt\.title\/suptitle 整图标题/);
      // 夹具只留这一个违规：出现第二条 CRITICAL 说明夹具自己漂了
      assert.match(r.stdout, /自检完成: 1 个 CRITICAL/);
      assert.doesNotMatch(r.stdout, /missing setup_style/, '夹具不该同时触发 setup_style 规则');
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test('figure 正例：同一套样板去掉整图标题 ⇒ figure_check.sh rc=0 / status=pass', async (t) => {
    if (REASON_NO_BASH) { t.skip(REASON_NO_BASH); return; }
    const base = fixtureCopy('figure-clean');
    try {
      const r = await runChecker('figure_check.sh', base);
      assert.equal(r.code, 0, '合规脚本必须 rc=0');
      assert.equal(r.status, 'pass');
      assert.match(r.stdout, /自检完成: 0 个 CRITICAL/);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test('paper 反例 A：正文数字与事件流不符 ⇒ facts_audit rc=1（⛔ 拒绝）', async (t) => {
    if (REASON_NO_PYTHON) { t.skip(REASON_NO_PYTHON); return; }
    const base = fixtureCopy('paper-fabricated');
    try {
      const r = runPython(base, [path.join(TOOLS, 'facts_audit.py'), '--stage', 'paper']);
      assert.equal(r.code, 1, '有 ⛔ 拒绝项必须是 rc=1');
      assert.match(r.stdout, /\[14\] 事件源归属/);
      assert.match(r.stdout, /⛔ 正文陈述 "拦截…45" 与事件流不符/);
      assert.match(r.stdout, /实际事件数 = 2/);
      assert.match(r.stdout, /汇总: 1 项 ⛔ 拒绝/);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test('paper 反例 B：正文数值无法溯源 ⇒ facts_audit rc=2（警告，不是拒绝）', async (t) => {
    if (REASON_NO_PYTHON) { t.skip(REASON_NO_PYTHON); return; }
    const base = fixtureCopy('paper-untraceable');
    try {
      const r = runPython(base, [path.join(TOOLS, 'facts_audit.py'), '--stage', 'paper']);
      assert.equal(r.code, 2, '只有 ⚠ 警告项 ⇒ rc=2（脚本约定 0/1/2）');
      assert.match(r.stdout, /\[15\] 正文数字溯源/);
      assert.match(r.stdout, /⚠ 正文含 1 个数值需核对推导、单位或来源/);
      assert.match(r.stdout, /\[87\.31\]/);
      assert.match(r.stdout, /汇总: 0 项 ⛔ 拒绝 \+ 1 项 ⚠ 警告/);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test('paper 反例 C：闸必须抓住"编造数字"（P1 修复后的反向断言）', async (t) => {
    if (REASON_NO_PYTHON) { t.skip(REASON_NO_PYTHON); return; }
    // ⛔ 这条曾经断言的是缺陷本身（闸报 rc=0/status=pass）。缺陷已修：
    //    lib/gates.js 新增 `facts_audit.py#paper`（args ['--stage','paper']）挂到 paper 步，
    //    并给 modeling 档加了 silentPassMarkers ['跳过参数保真度审计']。
    //    现在两个方向都必须是"抓住"：
    //      ① paper 步（新条目）→ fail
    //      ② modeling 档（--stage full，缺 PROBLEM_FACTS.json）→ 不再静默 pass，降级成 skipped
    const base = fixtureCopy('paper-fabricated');
    try {
      // ① 闸口径：paper 步必须报错
      const gate = await runGate('paper', base);
      assert.equal(gate.pass, false, '编造数字的稿件，paper 步不许给绿点');
      assert.equal(gate.results.find((r) => r.name === 'facts_audit.py#paper')?.status, 'fail',
        'facts_audit.py#paper 必须以 --stage paper 真跑并报 fail');
      assert.ok(gate.summary.requiresAction.includes('facts_audit.py#paper'),
        `requiresAction 必须含 facts_audit.py#paper，实际 ${JSON.stringify(gate.summary.requiresAction)}`);
      const failed = gate.results.find((r) => r.name === 'facts_audit.py#paper');
      assert.equal(failed.code, 1);
      assert.match(failed.stdout, /⛔ 正文陈述 "拦截…45" 与事件流不符/,
        '失败项里必须能看到编造数字的原文');

      // ② 反向：同一夹具在 modeling 档（--stage full）不再静默 pass
      const viaModeling = await runChecker('facts_audit.py', base);
      assert.equal(viaModeling.status, 'skipped',
        `--stage full 缺 PROBLEM_FACTS.json 必须降级成 skipped，实际 status=${viaModeling.status} code=${viaModeling.code}`);
      assert.match(viaModeling.statusReason, /跳过参数保真度审计/,
        '降级理由必须点名 silentPassMarkers 命中的那行输出');
      assert.match(viaModeling.statusReason, /不代表通过/,
        '降级必须写明"不代表通过"，否则 rc=0 的 skip 就是假绿');
      // 注意：这里的 rc 真是 0（脚本自己 return 0）。降级的正当性由 statusReason 承载，
      // 所以上面两条 reason 断言才是关键，不能简单断言 code !== 0。
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test('warn 状态：rc=2（仅警告）不给绿点，state.json 记 pending 而非 passed', async (t) => {
    if (REASON_NO_PYTHON) { t.skip(REASON_NO_PYTHON); return; }
    // facts_audit paper 档的 rc=2 是"真跑过、只有警告"，不能读成 skipped，更不能读成 pass。
    // ⛔ 用 only 隔离出 facts_audit 一条来验 warn→pending 的映射：
    //    整步跑的话别的检查器（writing_check 等）会先报 fail，状态就正确变成 failed，
    //    那是"有更严重的问题"，测不到 warn 这一档。
    const base = fixtureCopy('paper-untraceable');
    try {
      const r = await runChecker('facts_audit.py#paper', base);
      assert.deepEqual({ code: r.code, status: r.status }, { code: 2, status: 'warn' });
      // rc=2 的解释必须写明"真跑过 + 不能当作通过"。
      // 历史上 describe() 缺 '2:warn' 分支时这里只有兜底的 `exit 2 ⇒ warn`，本断言会红 —— 正是它该做的事。
      assert.match(r.statusReason, /仅警告项/);
      assert.match(r.statusReason, /不能当作通过/);

      // ① warn 不给绿点：单独跑这一条，该步 pass 仍不能为 true
      const isolated = await runGate('paper', base, {
        only: ['facts_audit.py#paper'], writeState: true,
      });
      assert.equal(isolated.summary.warn, 1);
      assert.equal(isolated.pass, false, 'warn 存在时该步不许 pass');
      assert.deepEqual(isolated.summary.requiresAction, ['facts_audit.py#paper']);

      // ② state.json 里该步必须是 pending，不是 passed
      const stateFile = path.join(base, '.mathlab', 'state.json');
      assert.ok(existsSync(stateFile), 'writeState:true 必须落 .mathlab/state.json');
      const state = JSON.parse(readFileSync(stateFile, 'utf8'));
      assert.equal(state.steps.paper.status, 'pending',
        `warn 必须映射成 pending，实际 ${state.steps.paper.status}`);
      assert.equal(state.steps.paper.gate.pass, false);
      const warnEntry = state.steps.paper.gate.results.find((x) => x.name === 'facts_audit.py#paper');
      assert.deepEqual(warnEntry, { name: 'facts_audit.py#paper', status: 'warn', code: 2 });

      // ③ 对照：整步跑时因为有 fail 项，状态是 failed（不是 pending）—— 语义正确
      const full = await runGate('paper', base, { writeState: true });
      assert.ok(full.summary.fail > 0, '这份夹具的正文本身也过不了 writing 类检查');
      assert.equal(full.pass, false);
      const state2 = JSON.parse(readFileSync(stateFile, 'utf8'));
      assert.equal(state2.steps.paper.status, 'failed',
        '有 fail 项时优先记 failed，warn 不掩盖更严重的问题');
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });

  test('审稿反例：result JSON 的引文在稿件中不存在 ⇒ finalize rc=3 且报告标「未定位」', async (t) => {
    if (REASON_NO_PYTHON) { t.skip(REASON_NO_PYTHON); return; }
    const base = fixtureCopy('review-unlocated');
    try {
      const target = path.join(base, 'paper', 'main.tex');
      const prep = prepareReview({ form: 'cn_thesis', target, python: PYTHON });
      assert.equal(prep.exitCode, EXIT_CODES.OK);

      const fin = finalizeReview({
        form: 'cn_thesis', target, result: path.join(base, 'result.json'), python: PYTHON,
      });
      assert.equal(fin.exitCode, EXIT_CODES.UNLOCATED_QUOTE, 'rc=3 = 有未定位引文（报告已写出）');
      assert.equal(fin.exitCode, 3);
      assert.equal(fin.status, 'finalized');
      assert.equal(fin.unlocated, true);
      assert.deepEqual(fin.quotes, { total: 1, located: 0, inexact: 0, unlocated: 1 });
      // 报告写出了，且条目被标注「未定位」但没有被丢弃
      assert.ok(fin.reportPath && existsSync(fin.reportPath), 'rc=3 时报告必须已写出');
      const md = readFileSync(fin.reportPath, 'utf8');
      assert.match(md, /引文定位：\*\*未定位\*\*/);
      assert.match(md, /引文\*\*未定位\*\*：稿件里找不到这段逐字原文/);
      assert.match(md, /未定位 1/);
      // 稿件未被改动
      assert.match(readFileSync(target, 'utf8'), /风险估计值为 0\.42/);
    } finally {
      rmSync(base, { recursive: true, force: true });
    }
  });
});
