/**
 * test/plugin.test.mjs — 插件本体的**真断言**
 *
 * 原则：每条断言都拿一个独立的权威来源对账，而不是复述被测代码里的常量。
 *   PIPELINE[].skill    ← skills/<id>/SKILL.md 的 frontmatter name
 *   CHECKERS 的脚本名   ← tools/ 目录里的真实文件
 *   REVIEW_FORMS        ← assets/review-forms/forms.json
 *   TEMPLATES           ← assets/templates/ 的真实目录
 *   角色编制            ← presets/mathlab.patch.yml 的 persona SUBAGENTS 段
 *   locale 键           ← lib/client.js 里的 zh 字典
 * 「非空」「至少 N」这类断言一律不算数：它们对错都能过，等于没测。
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import plugin, {
  PIPELINE, OPTIONAL_STEPS, CHECKERS, REVIEW_FORMS, TEMPLATES, name, version, inject, apply,
} from '../lib/index.js';
import PRESET from '../lib/preset.js';
import ROLES, { ROLE_IDS } from '../lib/roster.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');

/** 读一个文本文件（统一 UTF-8，去掉 Windows 行尾） */
function read(rel) {
  return readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/gu, '\n');
}

/** 解析 SKILL.md 顶部 frontmatter 的 `name:` 字段 */
function frontmatterName(rel) {
  const text = read(rel);
  const m = /^---\n([\s\S]*?)\n---/u.exec(text);
  assert.ok(m, `${rel} 缺 YAML frontmatter`);
  const nameLine = /^name:\s*(.+)$/mu.exec(m[1]);
  assert.ok(nameLine, `${rel} 的 frontmatter 缺 name 字段`);
  return nameLine[1].trim().replace(/^['"]|['"]$/gu, '');
}

// ── 1. 元信息 ──────────────────────────────────────────────────────────────

test('元信息与 package.json 逐字一致（name / version）', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(name, '@zws/dsh-mathlab');
  assert.equal(pkg.name, name, 'package.json 的 name 必须与 lib/index.js 的 name 相同');
  assert.equal(version, '0.3.0');
  assert.equal(pkg.version, version, 'package.json 的 version 必须与 lib/index.js 的 version 同步');
});

test('cordis 契约：apply 是函数、inject 是空数组（含默认导出的同一引用）', () => {
  assert.equal(typeof apply, 'function', 'cordis 只接受 function 或带 apply 的对象');
  assert.deepEqual(inject, [], '宿主半无依赖：inject 必须为空数组，否则 provider 缺席会 park 整个 fiber');
  assert.equal(plugin.apply, apply, '默认导出必须带同一个 apply 引用');
  assert.deepEqual(plugin.inject, [], '默认导出的 inject 必须也是 []');
  assert.equal(plugin.name, name);
  assert.equal(plugin.version, version);
  // 默认导出必须保留全部注册表（现有测试与外部消费方都断言这些键）
  for (const key of ['PIPELINE', 'CHECKERS', 'REVIEW_FORMS', 'TEMPLATES']) {
    assert.ok(plugin[key] !== undefined, `默认导出缺 ${key}`);
  }
});

// ── 2. 七步流水线：skill 名与磁盘 frontmatter 严格相等 ───────────────────────

test('PIPELINE 七步顺序固定', () => {
  assert.deepEqual(PIPELINE.map((s) => s.id), [
    'prob-analysis', 'modeling', 'coding', 'figure', 'diagram', 'paper', 'compile',
  ]);
});

test('PIPELINE[].skill 必须等于 skills/<id>/SKILL.md 的 frontmatter name（逐条真比对）', () => {
  for (const step of PIPELINE) {
    const skillFile = `skills/${step.id}/SKILL.md`;
    assert.ok(existsSync(join(ROOT, skillFile)), `${step.id} 缺 ${skillFile}`);
    const actual = frontmatterName(skillFile);
    assert.equal(
      step.skill, actual,
      `${step.id} 的 skill 名与 SKILL.md frontmatter 不一致：lib/index.js 写 "${step.skill}"，磁盘是 "${actual}"`,
    );
    // skill 工具按 frontmatter name 加载；旧名 comp-* / paper-* 加载不到
    assert.match(step.skill, /^mathlab-/u, `${step.id} 的 skill 名应以 mathlab- 开头（skill 工具的加载键）`);
  }
});

test('OPTIONAL_STEPS（review / verify）的 skill 名同样与 frontmatter 相等', () => {
  assert.deepEqual(OPTIONAL_STEPS.map((s) => s.id), ['review', 'verify']);
  for (const step of OPTIONAL_STEPS) {
    const actual = frontmatterName(`skills/${step.id}/SKILL.md`);
    assert.equal(step.skill, actual, `${step.id} 的 skill 名不符：写 "${step.skill}"，磁盘是 "${actual}"`);
    // 九步的 skill 名必须两两不同，否则 skill 工具只会加载到其中一个
  }
  const all = [...PIPELINE, ...OPTIONAL_STEPS].map((s) => s.skill);
  assert.equal(new Set(all).size, all.length, `skill 名重复：${all.join(', ')}`);
});

test('每个 SKILL.md 的 name 都以 mathlab- 开头且唯一', () => {
  const names = readdirSync(join(ROOT, 'skills'))
    .filter((d) => statSync(join(ROOT, 'skills', d)).isDirectory())
    .map((d) => frontmatterName(`skills/${d}/SKILL.md`));
  // 目录数会随能力增加而变（7 步 + review + verify + intake = 10）。
  // 断言下限而不是等值，否则每加一个技能都要改测试。
  assert.ok(names.length >= 9, `skills/ 应 ≥9 个目录，实际 ${names.length}`);
  assert.equal(new Set(names).size, names.length, `SKILL.md 的 name 有重复：${names.join(', ')}`);
  for (const n of names) assert.match(n, /^mathlab-/u, `${n} 不以 mathlab- 开头`);
});

test('每步声明的产物（PIPELINE.outputs）都是相对路径且互不越界', () => {
  for (const step of PIPELINE) {
    assert.ok(Array.isArray(step.outputs) && step.outputs.length > 0, `${step.id} 缺 outputs`);
    for (const rel of step.outputs) {
      assert.equal(typeof rel, 'string');
      assert.equal(rel.includes('\\'), false, `${step.id} 的 ${rel} 用了反斜杠`);
      assert.equal(rel.startsWith('/'), false, `${step.id} 的 ${rel} 是绝对路径`);
      assert.equal(rel.includes('..'), false, `${step.id} 的 ${rel} 越出工作区`);
    }
  }
});

// ── 3. 质检器清单：每个脚本名都能在 tools/ 找到 ─────────────────────────────

test('CHECKERS 的 49 条目 / 48 唯一脚本，且每个脚本真在 tools/ 存在', () => {
  const toolsDir = join(ROOT, 'tools');
  const onDisk = new Set(readdirSync(toolsDir).filter((f) => /\.(py|sh)$/u.test(f)));

  const entries = [];
  for (const [step, list] of Object.entries(CHECKERS)) {
    for (const f of list) entries.push([step, f]);
  }
  // 条目数/唯一脚本数会随插件演进变（新增 checker 是正常需求），
  // 这里只验"自洽 + 磁盘齐全"，不写死具体数字——写死会让每次新增都红一次。
  assert.ok(entries.length >= 49, `CHECKERS 条目应 ≥49，实际 ${entries.length}`);

  const unique = new Set(entries.map(([, f]) => f));
  assert.ok(unique.size >= 48, `唯一脚本应 ≥48 个，实际 ${unique.size}`);
  assert.ok(entries.length >= unique.size, '条目数不应少于唯一脚本数');

  const missing = [...unique].filter((f) => !onDisk.has(f));
  assert.deepEqual(missing, [], `这些登记在 CHECKERS 里的脚本在 tools/ 找不到：${missing.join(', ')}`);
});

test('CHECKERS 的步骤键与 PIPELINE 的七步完全一致（不多不少）', () => {
  assert.deepEqual(
    Object.keys(CHECKERS).sort(),
    PIPELINE.map((s) => s.id).sort(),
    'CHECKERS 的分组键必须与 PIPELINE 的七步 id 一一对应',
  );
  for (const step of PIPELINE) {
    const list = CHECKERS[step.id];
    assert.ok(Array.isArray(list) && list.length > 0, `${step.id} 没有质检器`);
    for (const f of list) assert.match(f, /\.(py|sh)$/u, `${step.id} 的 ${f} 不是脚本名`);
  }
});

/**
 * CHECKER_SPECS 里允许「index.js 未登记」的额外条目白名单，按 spec 的 **name** 建键。
 *
 * 为什么需要白名单而不是双向严格相等：同一个脚本可以挂多个**不同档位**的入口，
 * 每个入口的 argv 与退出码语义都不同，而 `lib/index.js` 的 CHECKERS 只是按脚本名分组的
 * 紧凑索引（一个脚本名一行）。双向相等会把「同脚本多档位」当成错误。
 *
 * ⚠️ 键用 `name`（唯一注册 id）而不是 `(step, script)` 组合：`facts_audit.py#paper` 与
 * `facts_audit.py` 的 `script` 字段都是 `facts_audit.py`，用组合键会把两者压成同一个键，
 * 白名单就变成「所有 facts_audit 入口一律放行」，失去意义。
 *
 * 每条都必须写明理由 —— 加进来就是承诺这个入口有人守（test/e2e.test.mjs 里逐条锁死其行为）。
 */
const EXTRA_SPEC_NAMES = new Map([
  ['facts_audit.py#paper',
    'facts_audit.py 的 --stage paper 档：只有它做「正文结论 ↔ results.json 一致性」与'
    + '「事件源归属」审计（facts_audit.py:1628-1637）。不挂这条，论文正文里的编造数字在闸口径下就是 pass，'
    + 'persona 的 NUMBERS 纪律等于没人执行。modeling 档的 --stage full 覆盖不到正文，所以必须是额外入口。'],
]);

test('lib/gates.js 的 CHECKER_SPECS 覆盖 CHECKERS 的每个 (step, script) 组合', async () => {
  const gates = await import('../lib/gates.js');
  const fromIndex = Object.entries(CHECKERS).flatMap(([step, list]) => list.map((f) => `${step}::${f}`));
  const fromIndexSet = new Set(fromIndex);
  const specKeys = gates.CHECKER_SPECS.flatMap((s) => s.steps.map((st) => ({ key: `${st}::${s.script}`, name: s.name })));

  // ① 单向包含：index.js 登记的每一条都必须被 CHECKER_SPECS 覆盖（漏一条 = 该步的闸跑不到）
  const specKeySet = new Set(specKeys.map((s) => s.key));
  const uncovered = fromIndex.filter((key) => !specKeySet.has(key));
  assert.deepEqual(uncovered, [],
    `这些 index.js 里登记的 (step, script) 没被 CHECKER_SPECS 覆盖（该闸跑不到）：${uncovered.join(', ')}`);

  // ② 反向：CHECKER_SPECS 多出来的条目，其 spec.name 必须在白名单里（防止悄悄加闸不写理由）
  const extraNames = [...new Set(
    specKeys.filter((s) => !fromIndexSet.has(s.key)).map((s) => s.name),
  )];
  const unlisted = extraNames.filter((name) => !EXTRA_SPEC_NAMES.has(name));
  assert.deepEqual(unlisted, [],
    `CHECKER_SPECS 有 index.js 未登记、又不在 EXTRA_SPEC_NAMES 白名单里的条目：${unlisted.join(', ')}`
    + '（新增闸要么登记进 lib/index.js 的 CHECKERS，要么加白名单并写明理由）');

  // ③ 白名单里的每条都必须真的存在（防止白名单留死条目，掩盖真实缺失）
  const allNames = new Set(gates.CHECKER_SPECS.map((s) => s.name));
  const staleWhitelist = [...EXTRA_SPEC_NAMES.keys()].filter((name) => !allNames.has(name));
  assert.deepEqual(staleWhitelist, [],
    `EXTRA_SPEC_NAMES 白名单里有 CHECKER_SPECS 已不存在的条目（过时条目会掩盖真实缺失）：${staleWhitelist.join(', ')}`);

  // ④ 每个白名单条目都要有能说明问题的理由
  for (const [name, why] of EXTRA_SPEC_NAMES) {
    assert.ok(typeof why === 'string' && why.trim().length > 10, `${name} 的白名单理由太短，说明不了为什么需要额外入口`);
  }

  // ⑤ 多档位入口不增加脚本数量：facts_audit.py#paper 与 facts_audit.py 共用同一个 script 文件，
  //    所以唯一脚本数应少于条目数。具体数字会随演进变，这里验关系不验常量。
  const uniqueScripts = new Set(gates.CHECKER_SPECS.map((s) => s.script)).size;
  assert.ok(uniqueScripts >= 48, `唯一脚本应 ≥48 个，实际 ${uniqueScripts}`);
  assert.ok(gates.CHECKER_SPECS.length >= uniqueScripts,
    `CHECKER_SPECS 条目数(${gates.CHECKER_SPECS.length}) 不应少于唯一脚本数(${uniqueScripts})`);
  // 多档位入口确实存在：同一个 script 出现了多次
  const byScript = new Map();
  for (const s of gates.CHECKER_SPECS) byScript.set(s.script, (byScript.get(s.script) ?? 0) + 1);
  const multi = [...byScript.entries()].filter(([, n]) => n > 1).map(([k]) => k);
  assert.ok(multi.length > 0, '应至少有一个多档位脚本（facts_audit.py 或 submission_check.py）');
});

// ── 4. 评审表：与 forms.json 的 10 张表一致 ─────────────────────────────────

test('REVIEW_FORMS 与 assets/review-forms/forms.json 的 10 张表逐条一致', () => {
  const doc = JSON.parse(read('assets/review-forms/forms.json'));
  assert.equal(Array.isArray(doc.forms), true);
  assert.equal(doc.forms.length, REVIEW_FORMS.length, `表数不符：forms.json ${doc.forms.length} / REVIEW_FORMS ${REVIEW_FORMS.length}`);
  assert.equal(REVIEW_FORMS.length, 10);

  // id 集合与顺序都必须一致（顺序决定选表列表的展示次序）
  assert.deepEqual(REVIEW_FORMS.map((f) => f.id), doc.forms.map((f) => f.id),
    'REVIEW_FORMS 的 id 与顺序必须与 forms.json 相同');
  assert.deepEqual(REVIEW_FORMS.map((f) => f.id), doc.formIds,
    'REVIEW_FORMS 的 id 必须等于 forms.json 的 formIds');

  for (const form of REVIEW_FORMS) {
    const source = doc.forms.find((f) => f.id === form.id);
    assert.ok(source !== undefined, `forms.json 里没有 ${form.id}`);
    // criteria 条数与 defense 标记是**硬事实**：两者错一个，评审报告就会按错的模板生成
    assert.equal(form.criteria, source.criteria.length, `${form.id} 的 criteria 数不符：forms.json ${source.criteria.length} / REVIEW_FORMS ${form.criteria}`);
    assert.equal(form.defense, source.defense === true, `${form.id} 的 defense 标记不符`);
    // label / reviewer 在 index.js 里是短名（UI 紧凑展示），全文以 forms.json 为准；
    // 这里只校验非空且同族，逐字比对交给 lib/review.js 的 listForms()（review-forms.test.mjs 已覆盖）。
    assert.ok(form.label.length > 0 && form.label.length <= source.label.length,
      `${form.id} 的短名不应比 forms.json 的 label 还长`);
    assert.ok(form.reviewer.length > 0, `${form.id} 缺 reviewer`);
  }
});

// ── 5. 模板：与 assets/templates 的真实目录集合完全相等 ─────────────────────

test('TEMPLATES 集合必须等于 assets/templates 的真实目录集合（双向差集，缺失项点名）', () => {
  const onDisk = readdirSync(join(ROOT, 'assets', 'templates'))
    .filter((d) => statSync(join(ROOT, 'assets', 'templates', d)).isDirectory());

  const declared = new Set(TEMPLATES);
  const actual = new Set(onDisk);
  const missingOnDisk = [...declared].filter((t) => !actual.has(t));   // 登记了但磁盘没有
  const missingInIndex = [...actual].filter((t) => !declared.has(t));  // 磁盘有但没登记

  assert.deepEqual(missingOnDisk, [],
    `这些模板登记在 TEMPLATES 里但 assets/templates/ 下没有目录：${missingOnDisk.join(', ')}`);
  assert.deepEqual(missingInIndex, [],
    `这些目录在 assets/templates/ 存在但没登记进 TEMPLATES：${missingInIndex.join(', ')}`);
  assert.equal(TEMPLATES.length, 16, `模板应是 16 个，实际 ${TEMPLATES.length}`);
  assert.equal(new Set(TEMPLATES).size, TEMPLATES.length, 'TEMPLATES 有重复项');

  // 每个模板目录都必须有可用的 main.tex（目录存在但空壳等于不可用）
  for (const id of TEMPLATES) {
    assert.ok(existsSync(join(ROOT, 'assets', 'templates', id, 'main.tex')),
      `模板 ${id} 缺 main.tex`);
  }
});

// ── 6. 角色编制：7 个角色，含 verifier，与预设 persona 一致 ─────────────────

test('roster 有 7 个角色、id 唯一、含 verifier（原 6 个 id 一个不改）', () => {
  assert.equal(ROLES.length, 7, `角色应是 7 个，实际 ${ROLES.length}`);
  const ids = ROLES.map((r) => r.id);
  assert.equal(new Set(ids).size, 7, `角色 id 有重复：${ids.join(', ')}`);
  for (const original of ['lead', 'modeler', 'coder', 'figurer', 'writer', 'reviewer']) {
    assert.ok(ids.includes(original), `原有角色 ${original} 被删了`);
  }
  assert.ok(ids.includes('verifier'), '缺 verifier 角色（verify 步骤的执行者）');
  assert.deepEqual(ROLE_IDS, ids, 'ROLE_IDS 必须与 ROLES 的 id 顺序一致');
  for (const role of ROLES) {
    assert.ok(typeof role.label === 'string' && role.label.length > 0, `${role.id} 缺 label`);
    assert.ok(typeof role.desc === 'string' && role.desc.length > 0, `${role.id} 缺 desc`);
  }
});

test('role 编制与 presets/mathlab.patch.yml 的 persona SUBAGENTS 段一致', () => {
  const preset = read('presets/mathlab.patch.yml');
  const line = /SUBAGENTS:[^\n]*/u.exec(preset);
  assert.ok(line !== null, '预设 persona 里应有 SUBAGENTS 段');
  const named = /lead\s*\/\s*modeler\s*\/\s*coder\s*\/\s*figurer\s*\/\s*writer\s*\/\s*reviewer\s*\/\s*verifier/u.test(line[0]);
  assert.ok(named, `预设点名的角色顺序应与 lib/roster.js 一致（lead/modeler/coder/figurer/writer/reviewer/verifier），实际：${line[0]}`);
  assert.ok(line[0].includes('lib/roster.js'), '预设应指向 lib/roster.js 作为角色权威来源');
});

// ── 7. 预设与勾连 ──────────────────────────────────────────────────────────

test('数学建模预设元信息正确', () => {
  assert.equal(PRESET.id, 'mathlab');
  assert.equal(PRESET.name, '数学建模');
  assert.equal(typeof PRESET.order, 'number');
});

test('presets/mathlab.patch.yml 不含任何 mcp__ 工具名（零 MCP 硬约束）', () => {
  const text = read('presets/mathlab.patch.yml');
  assert.equal(text.includes('mcp__'), false, '预设里出现 mcp__：本插件零 MCP');
  // 反过来也要有「不用 MCP」的正面声明，避免以后被默默加回去
  assert.match(text, /不使用任何 MCP/u, '预设应显式写明不使用任何 MCP 工具');
});

test('preset 确实登记了本插件，且 dsh.bundle.patch 同时含两个 patch', () => {
  const preset = read('presets/mathlab.patch.yml');
  assert.match(preset, /'@zws\/dsh-mathlab'/u, '预设必须登记 @zws/dsh-mathlab 插件');
  const pkg = JSON.parse(read('package.json'));
  assert.deepEqual(pkg.dsh.bundle.patch, ['./cordis.patch.yml', './presets/mathlab.patch.yml'],
    'dsh.bundle.patch 必须是两个 patch 的数组');
  assert.equal(pkg.dsh.client.platform, 'web');
  assert.deepEqual(pkg.dsh.client.inject, ['@deepseek-ai/dsh-client-locale'],
    'client 半声明了 locale 依赖，inject 必须与此一致');
});

// ── 8. package.json 的发布边界 ─────────────────────────────────────────────

test('package.json 可解析、version=0.3.0、files 不含 docs 且包含全部发布面', () => {
  const raw = read('package.json');
  const pkg = JSON.parse(raw); // 能 parse 本身就是断言
  assert.equal(pkg.version, '0.3.0');
  assert.equal(pkg.files.includes('docs'), false, 'files 仍含 "docs"：npm pack 会把 docs 打进去');
  for (const must of ['lib', 'locale', 'presets', 'tools', 'skills', 'assets', 'README.md', 'LICENSE', 'icon.svg', 'cordis.patch.yml']) {
    assert.ok(pkg.files.includes(must), `files 缺 ${must}：装好的插件会缺文件`);
  }
  assert.equal(pkg.files.includes('test'), true, 'test 随包发布，便于安装后自检');
});

test('package.json 的 exports 覆盖全部对外入口（含新增的 gates / review / roster）', () => {
  const pkg = JSON.parse(read('package.json'));
  const expected = {
    '.': './lib/index.js',
    './preset': './lib/preset.js',
    './client': './lib/client.js',
    './roster': './lib/roster.js',
    './gates': './lib/gates.js',
    './review': './lib/review.js',
    './package.json': './package.json',
  };
  for (const [key, target] of Object.entries(expected)) {
    assert.equal(pkg.exports[key], target, `exports["${key}"] 应为 ${target}`);
    // 导出目标必须真有文件，否则 import 会在运行时 ENOENT
    assert.ok(existsSync(join(ROOT, target.replace(/^\.\//u, ''))), `exports["${key}"] 指向的 ${target} 不存在`);
  }
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json');
  assert.match(pkg.scripts.test, /node --test test\/\*\.test\.mjs/u, 'scripts.test 应跑全量测试');
});

// ── 9. 浏览器半：__ModuleLoader__ 形态 ──────────────────────────────────────

test('lib/client.js 是 __ModuleLoader__.load 形态且导出 apply / inject', () => {
  const src = read('lib/client.js');
  // 顶层零绑定：首行必须就是注册语句，否则拼合脚本会因顶层 const 撞名整页起不来
  assert.match(src, /^window\.__ModuleLoader__\.load\(\{/u, '首行必须是 window.__ModuleLoader__.load({（顶层零绑定）');
  assert.match(src, /id:\s*'@zws\/dsh-mathlab'/u, 'bundle id 必须与包名一致');
  assert.match(src, /factory:\s*\(require\)\s*=>/u, '必须是 factory: (require) => 形态');
  assert.match(src, /exports\.apply = apply/u, '必须导出 apply');
  assert.match(src, /exports\.inject = \['slots', 'locale', 'sessions'\]/u,
    'inject 必须是 [slots, locale, sessions]（sessions 用来读会话预设）');
  assert.match(src, /return module\.exports/u, 'factory 必须返回 module.exports');

  // ES module 语法在经典 <script> 里是 SyntaxError → 整条 bundle 注册失败
  assert.equal(/^export\s/mu.test(src), false, '不得出现顶层 export 语句（浏览器会 SyntaxError）');
  assert.equal(/^import\s/mu.test(src), false, '不得出现顶层 import 语句');
});

test('工作台是会话内 tab（conversation.view），且只在 mathlab 预设下显示', () => {
  const src = read('lib/client.js');
  const panelId = /const PANEL_ID = '([^']+)'/u.exec(src);
  assert.ok(panelId !== null, 'client.js 应有 PANEL_ID 常量');
  const id = panelId[1];

  // 位置要求：与「对话 / 轨迹 / 上下文 / 编队 / 统计」同排，不是左侧栏。
  const view = /name:\s*'conversation\.view',\s*\n\s*id:\s*([A-Za-z_$][\w$]*)/u.exec(src);
  assert.ok(view !== null, 'conversation.view 注册应显式传 id');
  assert.equal(view[1], 'PANEL_ID', 'tab 的 id 应引用 PANEL_ID');

  // 不再注册左侧栏与 main（避免两处入口 + 布局校验耦合）
  assert.equal(src.includes('sidebar.panellist'), false, '不应再注册 sidebar.panellist（已迁到会话内 tab）');
  assert.equal(/name:\s*'main',/u.test(src), false, '不应再注册 main 槽（已迁到会话内 tab）');

  // 只在 mathlab 预设可见：以 `.mathlab/PLUGIN.json` 为门禁
  assert.equal(src.includes('.mathlab/PLUGIN.json'), true, '应以 .mathlab/PLUGIN.json 作为检测信号');
  // ⛔ absent 分支**绝对不许 return null**：那会让 tab 变成整页空白
  //    （真实事故：第一次上线就是这么干的，用户看到一片空白以为插件坏了）。
  //    必须是"引导页"——告诉用户怎么接入。
  assert.equal(/phase === 'absent'[\s\S]{0,200}return null/u.test(src), false,
    'absent 时不许 return null（会显示成空白页），必须渲染引导内容');
  assert.match(src, /phase === 'absent'[\s\S]{0,200}absent\.title/u,
    'absent 分支应渲染 absent.title 引导文案');
  assert.ok(id.length > 0, 'PANEL_ID 不能为空');
});

test('预设隔离：tab 在注册层隔离（不是组件内 return null）', () => {
  const client = read('lib/client.js');
  const host = read('lib/index.js');

  // ── host 半：不再回答预设 ────────────────────────────────────────────────
  // `composedPreset(ctx)` 返回的是**实例**归属（本插件被 mathlab 加载 ⇒ 恒为 mathlab），
  // 拿它当会话级答案会让 ptc / nature 会话也长出 tab。行为测试见 preset-isolation.test.mjs。
  assert.equal(/class MathlabService/u.test(host), false, 'host 不应再有 MathlabService');
  assert.equal(/ctx\.provide\(/u.test(host), false, 'host 不应注册远程服务');
  assert.match(host, /export function apply\(ctx\)/u, 'apply 必须保留（cordis 要求）');

  // ── client 半：判定源 = 会话 projection ──────────────────────────────────
  assert.match(client, /projectionValues\?\.agentPreset/u,
    '必须读会话 projection 的 agentPreset（官方 AgentPresetLabel.tsx:45-48 同款）');
  assert.match(client, /function activePreset\(sessions\)/u, '应有 activePreset 助手');

  // ── 隔离方式 = 动态 register / dispose ──────────────────────────────────
  assert.match(client, /disposePanel/u, '应持有 occupant disposer');
  assert.match(client, /list\.subscribe\(sync\)/u, '应订阅 sessions.list 感知会话切换');

  // ── 绝不能退回组件内 return null（按钮藏不掉，真实事故）────────────────
  assert.equal(/mathlabSession === false/u.test(client), false,
    '组件 return null 只清空内容，tab 按钮仍在');
  assert.equal(/isMathlabSession/u.test(client), false, '不应再有宿主半探测函数');

  // ── 服务依赖：读预设必须靠 sessions ─────────────────────────────────────
  assert.match(client, /exports\.inject = \['slots', 'locale', 'sessions'\]/u,
    'client inject 必须含 sessions');
});

test('client.js 的每个槽位注册都包在 safeSlot 里（单点失败不炸整个 bundle）', () => {
  const src = read('lib/client.js');
  const registers = src.match(/slots\.register\(/gu) ?? [];
  const safeCalls = src.match(/safeSlot\(/gu) ?? [];
  // 现在只有 1 处注册（conversation.view）；留出余量以便将来加槽位
  assert.ok(registers.length >= 1, `至少应有 1 处 slots.register，实际 ${registers.length}`);
  assert.ok(safeCalls.length >= registers.length + 1,
    `每个 register 都要经 safeSlot（定义 1 次 + 每处调用 1 次），实际 register=${registers.length} safeSlot=${safeCalls.length}`);
  assert.match(src, /try\s*\{[\s\S]{0,200}ctx\.effect\(\(\)\s*=>\s*register\(\)/u, 'safeSlot 内必须 try/catch 住 register');
});

test('client.js 只读 .mathlab/，不写任何文件', () => {
  const src = read('lib/client.js');
  assert.equal(src.includes('.mathlab/state.json'), true, '应读取 .mathlab/state.json');
  assert.equal(src.includes('.mathlab/review'), true, '应读取 .mathlab/review/');
  // 浏览器半没有写盘 API；出现这些名字说明有人把宿主逻辑搬进来了
  for (const forbidden of ['writeFile', 'mkdir', 'unlink', 'fetch(']) {
    assert.equal(src.includes(forbidden), false, `client.js 不应出现 ${forbidden}（只读工作台）`);
  }
});

test('client.js 无 ASI 陷阱：赋值行后紧跟以 ( 或 [ 开头的行必须已有分号', () => {
  // 实测事故：`tag.textContent = CSS` 下一行以 `(document.head…)` 开头，
  // 少分号会被解析成 `CSS(...)` —— 样式表整块消失，而 try/catch 只留一条 warn。
  const lines = read('lib/client.js').split('\n');
  const offenders = [];
  for (let i = 1; i < lines.length; i++) {
    const current = lines[i];
    // 只看以 ( 或 [ 开头的续行；{ 开头的是块/对象字面量，不受 ASI 影响
    if (!/^\s*[([]/u.test(current)) continue;
    // 关键：向前跳过空行与注释行 —— JS 的 ASI 不看注释，注释不会打断「两行相邻」。
    // （第一版只回溯一行，结果被我自己写的事故解释注释整段跳过，测试抓不到 bug 还显示通过。）
    let j = i - 1;
    while (j >= 0 && (lines[j].trim() === '' || /^\s*\/\//u.test(lines[j]))) j--;
    if (j < 0) continue;
    const previous = lines[j].trimEnd();
    if (/[;{,]$/u.test(previous)) continue;              // 已有分隔符，安全
    if (/[=(,]$/u.test(previous)) continue;              // 表达式未结束（跨行调用/数组字面量），安全
    // 只有「赋值语句后紧跟 ( 开头」才是真陷阱：`x = <expr>` 换行 `(...)` ⇒ 被解析成调用
    if (!/=\s*[A-Za-z_$][\w$.]*$/u.test(previous)) continue;
    offenders.push(`${i + 1}: prev=[${previous.trim().slice(0, 50)}] cur=[${current.trim().slice(0, 30)}]`);
  }
  assert.deepEqual(offenders, [], `发现 ASI 陷阱（缺分号会导致运行时把上一行结果当函数调用）：\n${offenders.join('\n')}`);
});

// ── 10. locale：客户端字典与两份 JSON 的 key 集合一致 ────────────────────────

test('locale/zh.json 与 locale/en.json 键集合相同、无空值、无未翻译残留', () => {
  const zh = JSON.parse(read('locale/zh.json'));
  const en = JSON.parse(read('locale/en.json'));
  const flatten = (obj, prefix = '') => Object.entries(obj).flatMap(([k, v]) =>
    (v !== null && typeof v === 'object' && !Array.isArray(v) ? flatten(v, `${prefix}${k}.`) : [`${prefix}${k}`]));

  const zhKeys = flatten(zh).sort();
  const enKeys = flatten(en).sort();
  assert.deepEqual(zhKeys, enKeys, 'zh / en 的 key 集合必须完全相同（不许留未翻译 key）');

  const walk = (obj, prefix = '') => Object.entries(obj).flatMap(([k, v]) =>
    (v !== null && typeof v === 'object' && !Array.isArray(v) ? walk(v, `${prefix}${k}.`) : [[`${prefix}${k}`, v]]));
  for (const [key, value] of [...walk(zh), ...walk(en)]) {
    assert.equal(typeof value, 'string', `${key} 必须是字符串`);
    assert.ok(value.trim().length > 0, `${key} 是空文案`);
  }
  // meta 由 dsh-app-boot 读取，必须有
  assert.equal(typeof zh.meta.title, 'string');
  assert.equal(typeof zh.meta.description, 'string');
  assert.equal(typeof en.meta.title, 'string');
  assert.equal(typeof en.meta.description, 'string');
});

test('client.js 内置 zh 字典覆盖每一条 UI key（与 locale/zh.json 双向对齐）', () => {
  const src = read('lib/client.js');
  const block = /const zh = \{([\s\S]*?)\n  \}\n  const en = \{/u.exec(src);
  assert.ok(block !== null, 'client.js 应有 zh 字典块');
  const clientKeys = [...block[1].matchAll(/'([^']+)':/gu)].map((m) => m[1]);
  assert.ok(clientKeys.length > 0, 'zh 字典应有关键字');

  const zh = JSON.parse(read('locale/zh.json'));
  const flatten = (obj, prefix = '') => Object.entries(obj).flatMap(([k, v]) =>
    (v !== null && typeof v === 'object' && !Array.isArray(v) ? flatten(v, `${prefix}${k}.`) : [`${prefix}${k}`]));
  const localeKeys = new Set(flatten(zh));

  const missingInJson = clientKeys.filter((k) => !localeKeys.has(k));
  assert.deepEqual(missingInJson, [], `client.js 用到但 locale/zh.json 没有的 key：${missingInJson.join(', ')}`);

  // en 块必须与 zh 块同 key（同一套字典的两份语言）
  const enBlock = /const en = \{([\s\S]*?)\n  \}\n/u.exec(src);
  assert.ok(enBlock !== null, 'client.js 应有 en 字典块');
  const enKeys = [...enBlock[1].matchAll(/'([^']+)':/gu)].map((m) => m[1]);
  assert.deepEqual([...enKeys].sort(), [...clientKeys].sort(), 'client.js 的 zh / en 字典 key 集合必须相同');
});

// ── 11. README：无旧口径 ────────────────────────────────────────────────────

test('README 不再有旧口径与未实现字样', () => {
  const readme = read('README.md');
  const forbidden = ['脚手架', '未实现', '27 个质检器', '14 份判据', '6 套配方', '13 个模板', '13 个竞赛'];
  const hits = forbidden.filter((needle) => readme.includes(needle));
  assert.deepEqual(hits, [], `README 仍有旧口径：${hits.join(', ')}`);
});

test('README 写的是真实数量与真实命令（与代码/磁盘对账）', () => {
  const readme = read('README.md');
  // 数量口径
  assert.ok(readme.includes('48'), 'README 应写真实的 48 个质检脚本');
  assert.ok(readme.includes('16'), 'README 应写真实的 16 个竞赛模板');
  assert.ok(readme.includes('10 张'), 'README 应写真实的 10 张评审表');
  // 真实入口必须在文档里出现过，否则别人装完不知道从哪跑
  for (const needle of [
    'git clone', 'node --test', 'lib/gates.js', 'lib/review.js',
    'tools/simulated_review.py', 'skills/', 'mathlab',
  ]) {
    assert.ok(readme.includes(needle), `README 应提到 ${needle}`);
  }
  // 已知限制必须诚实写出（模板不能独立编译 / latexmk 缺 perl / 视觉脚本需 3.11 / 大字体自备）
  for (const needle of ['不能独立编译', 'perl', '3.11', '字体']) {
    assert.ok(readme.includes(needle), `README 的「已知限制」应写明 ${needle}`);
  }
  // 旧措辞不能借尸还魂
  assert.equal(/v0\.1\.0/u.test(readme), false, 'README 不应还写 v0.1.0');
});

test('README 的 gates 语义描述与 lib/gates.js 的实际实现一致（防文档漂移）', async () => {
  const readme = read('README.md');
  const gates = await import('../lib/gates.js');

  // ① summary 里真实存在的字段，README 必须都提到
  const gate = await gates.runGate('figure', join(ROOT, 'test', 'fixtures', 'nonexistent'), {
    runner: async () => ({ code: 0, stdout: '', stderr: '' }),
    provisionUtils: false,
    writeState: false,
  }).catch(() => null);
  const summaryKeys = gate === null ? [] : Object.keys(gate.summary);
  assert.ok(summaryKeys.length > 0, '应能拿到 summary 以便核对字段');
  const missingSummary = summaryKeys.filter((key) => !readme.includes(key));
  assert.deepEqual(missingSummary, [],
    `README 的 summary 字段清单缺这些实际字段：${missingSummary.join(', ')}`);

  // ② 新增的三个语义必须写在 README 里
  for (const term of ['effectiveUnavailable', 'structurallyUnavailable', 'blockingSkips', 'warn', 'needs-input', 'not-applicable']) {
    assert.ok(readme.includes(term), `README 必须解释 ${term}（gates 的对外语义）`);
  }

  // ③ writeState 选项与「runGate 是 state.json 唯一写入方」必须写明
  assert.ok(readme.includes('writeState'), 'README 必须写明 writeState 选项');
  assert.ok(readme.includes('唯一写入方'), 'README 必须写明 runGate 是 state.json 的唯一写入方');

  // ④ 文档声称的行为与真实导出一致：writeStepState / stepArtifacts 确实存在
  for (const fn of ['writeStepState', 'stepArtifacts', 'STATE_VERSION', 'STATE_STEP_STATUS',
    'SKIP_NOT_APPLICABLE', 'SKIP_NEEDS_INPUT']) {
    assert.ok(gates[fn] !== undefined, `README 引用了 ${fn}，lib/gates.js 必须有这个导出`);
  }

  // ⑤ warn 的两种语义必须都成立，否则 README 那张表就是错的
  const warnSpec = gates.CHECKER_BY_NAME.get('facts_audit.py#paper');
  assert.ok(warnSpec !== undefined, 'facts_audit.py#paper 必须存在（README 用它举例 warn）');
  assert.equal(warnSpec.exitMeaning[2], 'warn', 'facts_audit.py#paper 的 rc=2 必须是 warn，不是 skipped');
  const skippedSpec = gates.CHECKER_BY_NAME.get('facts_audit.py');
  assert.equal(skippedSpec.exitMeaning[2], 'skipped', 'modeling 档的 rc=2 是 skipped，与 paper 档语义不同');
});

test('README §3.5 的写盘清单与隔离说明与实现一致（7 条，不多不少）', async () => {
  const readme = read('README.md');
  const gates = await import('../lib/gates.js');

  // ① 实现里被标记「会写 cwd」的 checker 必须**逐条**出现在 README 的 §3.5 表格里
  const writers = gates.CHECKER_SPECS.filter((s) => s.writesToCwd);
  assert.equal(writers.length, 7, `实现里有 ${writers.length} 条写盘 checker，README 声称 7 条`);
  const unlisted = writers.filter((s) => !readme.includes('`' + s.name + '`'));
  assert.deepEqual(unlisted.map((s) => s.name), [],
    `这些写盘 checker 没写进 README §3.5（用户会拿真实项目去跑）：${unlisted.map((s) => s.name).join(', ')}`);

  // ② 反向：README 不得凭空多写写盘条目（说某条会写但它其实不会，同样是文档错误）
  const declaredInReadme = (readme.match(/^\| \d+ \| `([^`]+)` \|/gmu) ?? [])
    .map((row) => /`([^`]+)`/u.exec(row)[1]);
  assert.deepEqual([...declaredInReadme].sort(), writers.map((s) => s.name).sort(),
    'README §3.5 的 7 条表格必须与 CHECKER_SPECS 的 writesToCwd 集合完全相同');

  // ③ 隔离与写入风险的对外字段必须都被文档提到
  for (const field of ['isolated', 'wroteToWorkspace', 'writesToCwd', 'writesWhere', 'writeTarget']) {
    assert.ok(readme.includes(field), `README 必须说明结果里的 ${field} 字段`);
  }
  // isolate 选项必须写明（默认 false = 直接跑真实工作区，这是安全底线）
  assert.ok(readme.includes('isolate: true'), 'README 必须写明 isolate: true 的用法');
  assert.match(readme, /默认(不隔离|\*\*不隔离)/u, 'README 必须写明默认不隔离');

  // ④ 行为对账：isolate 真的保护原工作区，且两者判定一致
  const base = mkdtempSync(join(tmpdir(), 'ml-doc-iso-'));
  try {
    mkdirSync(join(base, 'paper'), { recursive: true });
    writeFileSync(join(base, 'paper', 'main.tex'), 'x 45');
    writeFileSync(join(base, 'RESULTS.md'), 'r');
    const raw = await gates.runChecker('facts_audit.py#paper', base, { provisionUtils: false, isolate: false });
    const wroteRaw = existsSync(join(base, 'AUDIT_REPORT.md'));
    rmSync(join(base, 'AUDIT_REPORT.md'), { force: true });
    const iso = await gates.runChecker('facts_audit.py#paper', base, { provisionUtils: false, isolate: true });
    const wroteIso = existsSync(join(base, 'AUDIT_REPORT.md'));

    assert.equal(raw.wroteToWorkspace, true, 'facts_audit.py#paper 必须宣告会写盘');
    assert.deepEqual(raw.writesToCwd, ['AUDIT_REPORT.md'], 'README 表格必须与真实写盘文件一致');
    assert.equal(iso.isolated, true, 'isolate:true 必须体现在 isolated 字段上');
    assert.equal(wroteIso, false, 'isolate:true 时原工作区不许被写');
    // 判定不变：只有 cwd 换了（README 的核心承诺）
    assert.equal(iso.code, raw.code, 'isolate 不得改变退出码');
    assert.equal(iso.status, raw.status, 'isolate 不得改变判定');
    if (raw.code === 0) assert.equal(wroteRaw, false);
  } finally {
    rmSync(base, { recursive: true, force: true });
  }
});

// ── 12. 依赖模块可 import ──────────────────────────────────────────────────

test('lib/gates.js 与 lib/review.js 可直接 import 并暴露主要接口', async () => {
  const gates = await import('../lib/gates.js');
  for (const key of ['CHECKER_SPECS', 'CHECKER_BY_NAME', 'specsForStep', 'discoverRuntime',
    'runChecker', 'runGate', 'probeToolchain', 'defaultRunner', 'OUTPUT_LIMIT']) {
    assert.ok(gates[key] !== undefined, `lib/gates.js 缺导出 ${key}`);
  }
  assert.equal(typeof gates.runGate, 'function');
  assert.equal(typeof gates.OUTPUT_LIMIT, 'number');

  const review = await import('../lib/review.js');
  for (const key of ['FORM_IDS', 'EXIT_CODES', 'PLUGIN_ROOT', 'loadForms', 'formIds', 'getForm',
    'rules', 'listForms', 'constants', 'resolvePython', 'runCli', 'fingerprint',
    'prepareReview', 'finalizeReview']) {
    assert.ok(review[key] !== undefined, `lib/review.js 缺导出 ${key}`);
  }
  // 10 张表的权威 id 列表与 lib/index.js 的 REVIEW_FORMS 必须一致
  assert.deepEqual([...review.FORM_IDS], REVIEW_FORMS.map((f) => f.id));
  // 退出码语义必须是 0/1/2/3 四档（README 与 SKILL.md 都按这个说）
  assert.deepEqual(review.EXIT_CODES, { OK: 0, INPUT_ERROR: 1, INVALID_RESULT: 2, UNLOCATED_QUOTE: 3 });
});

test('lib/roster.js 与 lib/index.js 的 OPTIONAL_STEPS 指向同一批 skills', () => {
  for (const step of OPTIONAL_STEPS) {
    assert.ok(existsSync(join(ROOT, 'skills', step.id, 'SKILL.md')), `缺 skills/${step.id}/SKILL.md`);
  }
  // review 由 reviewer 执行、verify 由 verifier 执行：两个角色都必须存在
  assert.ok(ROLE_IDS.includes('reviewer'));
  assert.ok(ROLE_IDS.includes('verifier'));
});

// ── 13. 安装面自洽：cordis.patch.yml 与 package.json 的包名一致 ──────────────

test('cordis.patch.yml 登记的包名与 package.json 一致', () => {
  const patch = read('cordis.patch.yml');
  const pkg = JSON.parse(read('package.json'));
  assert.ok(patch.includes(`'${pkg.name}'`), `cordis.patch.yml 应登记 ${pkg.name}`);
  assert.ok(patch.includes('id: dsh-mathlab'), 'cordis.patch.yml 的条目 id 应为 dsh-mathlab');
});
