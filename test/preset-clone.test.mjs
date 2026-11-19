/**
 * preset-clone.test.mjs — 断言 presets/mathlab.patch.yml 是当前生效官方 PTC 预设的逐行克隆。
 *
 * 零依赖：不引 yaml 库（DSH 的 !!js 自定义标签会让现成解析器直接失败）。
 * 全部用「读文件 + 缩进块提取」而不是 YAML 解析：只关心行文本与缩进层级。
 *
 * 基线：test/fixtures/ptc.patch.yml（DSH 0.2.2-rc.3 官方 ptc 原文，138 正文行）
 * 允许的差异恰好三类：
 *   1. preset identity（plugin 行 id + config.id / name / description / order）
 *   2. persona.prefix（换成数学建模人格）
 *   3. 新增 dsh-mathlab 插件行（两行）
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const BASE_PATH = join(ROOT, 'test', 'fixtures', 'ptc.patch.yml');
const CAND_PATH = join(ROOT, 'presets', 'mathlab.patch.yml');

const BASE_SHA256 = '838665E063DC8BCAB4CAF24E41EC848373C434DF4262FEB981306944E1CEC7FD';
const IDENTITY_KEYS = ['id', 'name', 'description', 'order'];

/** 读成行数组：CRLF -> LF，去掉行尾空白，去掉文件末尾换行产生的空元素。 */
function readLines(absPath) {
  const raw = readFileSync(absPath, 'utf8');
  const lines = raw.replace(/\r\n/g, '\n').split('\n').map((l) => l.replace(/[ \t]+$/u, ''));
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

const indentOf = (line) => line.length - line.trimStart().length;
const isBlank = (line) => line.trim() === '';

/** 找到第一处满足条件的行号；找不到就抛出带定位信息的错误。 */
function indexOfLine(lines, pred, label) {
  for (let i = 0; i < lines.length; i += 1) if (pred(lines[i], i)) return i;
  throw new Error(`定位失败：${label}`);
}

/**
 * 从 start 起按缩进切出条目块（条目首行缩进 === entryIndent 且以 '- ' 开头）。
 * 返回 [{ id, start, end, lines }]；lines 含首行与之后的从属行，end 不含。
 */
function entryBlocks(lines, start, entryIndent) {
  const blocks = [];
  let cur = null;
  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i];
    if (isBlank(line)) {
      if (cur) cur.lines.push(line);
      continue;
    }
    const ind = indentOf(line);
    if (ind < entryIndent) {
      if (cur) { cur.end = i; cur = null; }
      break;
    }
    if (ind === entryIndent && line.trimStart().startsWith('- ')) {
      if (cur) cur.end = i;
      cur = { id: null, start: i, end: lines.length, lines: [line] };
      blocks.push(cur);
      continue;
    }
    if (cur) cur.lines.push(line);
  }
  for (const b of blocks) {
    const head = b.lines[0].trimStart().replace(/^-\s+/u, '');
    const m = /^id:\s*(.+)$/u.exec(head);
    b.id = m ? m[1].trim() : head;
  }
  return blocks;
}

/** plugins 列表：`        plugins:`（8 空格）之下的条目块（10 空格）。 */
function pluginsRegion(lines, label) {
  const keyIdx = indexOfLine(lines, (l) => l === '        plugins:', `${label} 的 config.plugins 键`);
  const blocks = entryBlocks(lines, keyIdx + 1, 10);
  if (blocks.length === 0) throw new Error(`${label} 的 plugins 列表为空`);
  return { keyIdx, blocks, blockById: (id) => blocks.find((b) => b.id === id) };
}

/** persona 条目的 prefix 段：单行标量或块标量，都折成正文行数组。 */
function personaPrefix(block) {
  const off = indexOfLine(block.lines, (l) => l.trimStart().startsWith('prefix:'), 'persona 的 prefix 键');
  const headValue = block.lines[off].trimStart().slice('prefix:'.length).trim();
  const headLine = block.start + off + 1; // 1-based 行号
  if (headValue !== '' && !/^[|>][-+]?$/u.test(headValue)) {
    return { style: 'inline', body: [headValue], headLine, bodyIndent: null };
  }
  const bodyRaw = block.lines.slice(off + 1);
  const firstNonBlank = bodyRaw.find((l) => !isBlank(l));
  const bodyIndent = firstNonBlank === undefined ? null : indentOf(firstNonBlank);
  const body = bodyRaw.map((l) => (isBlank(l) ? '' : l.slice(bodyIndent)));
  while (body.length > 0 && body[body.length - 1] === '') body.pop();
  return { style: headValue, body, headLine, bodyIndent };
}

/** plan-mode.section 原文：`section: |` 之后的块标量正文（按首行缩进整体去缩进）。 */
function planSection(lines) {
  const at = indexOfLine(lines, (l) => l.trimStart().startsWith('section: |'), 'plan-mode 的 section 块');
  const raw = [];
  for (let i = at + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (isBlank(line)) { raw.push(''); continue; }
    if (indentOf(line) <= indentOf(lines[at])) break;
    raw.push(line);
  }
  while (raw.length > 0 && raw[raw.length - 1] === '') raw.pop();
  const bodyIndent = indentOf(raw.find((l) => l !== ''));
  return raw.map((l) => (l === '' ? '' : l.slice(bodyIndent)));
}

/** LCS 行级 diff：返回 [{ type: 'same'|'del'|'add', a, b, text }]（a/b 为 0-based 行下标）。 */
function lineDiff(a, b) {
  const n = a.length;
  const m = b.length;
  const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const ops = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ type: 'same', a: i, b: j, text: a[i] });
      i += 1; j += 1;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      ops.push({ type: 'del', a: i, b: null, text: a[i] });
      i += 1;
    } else {
      ops.push({ type: 'add', a: null, b: j, text: b[j] });
      j += 1;
    }
  }
  for (; i < n; i += 1) ops.push({ type: 'del', a: i, b: null, text: a[i] });
  for (; j < m; j += 1) ops.push({ type: 'add', a: null, b: j, text: b[j] });
  return ops;
}

const base = readLines(BASE_PATH);
const cand = readLines(CAND_PATH);
const basePlugins = pluginsRegion(base, '基线');
const candPlugins = pluginsRegion(cand, '候选');

const personaBlock = (region) => region.blockById('persona');
const cpPrefix = personaPrefix(personaBlock(candPlugins));

/** 候选行号（1-based）说明，用于断言消息定位。 */
const at = (i) => `候选 presets/mathlab.patch.yml:${i + 1}`;

test('基线快照就是当前生效的官方 PTC 原文', () => {
  const sha = createHash('sha256').update(readFileSync(BASE_PATH)).digest('hex').toUpperCase();
  assert.equal(sha, BASE_SHA256, 'test/fixtures/ptc.patch.yml 与 Lead 冻结的 sha256 不一致');
  assert.equal(base.length, 138, `基线应为 138 正文行，实际 ${base.length}`);
});

test('候选文件存在、LF 换行、结尾单换行', () => {
  const raw = readFileSync(CAND_PATH, 'utf8');
  assert.ok(!raw.includes('\r\n'), `presets/mathlab.patch.yml 含 CRLF（首个位置 ${raw.indexOf('\r\n')}）`);
  assert.ok(raw.endsWith('\n'), 'presets/mathlab.patch.yml 未以换行结尾');
  assert.ok(!raw.endsWith('\n\n'), 'presets/mathlab.patch.yml 结尾有连续空行');
  assert.ok(cand.length > base.length, `候选应有新增行：候选 ${cand.length} 行 / 基线 ${base.length} 行`);
});

test('顶层结构与基线同构：一条 insert / @deepseek-ai/dsh-agent-preset', () => {
  const insertIdx = indexOfLine(cand, (l) => l === '- insert:', '候选缺少 - insert:');
  assert.equal(cand[0], base[0], `头部注释应与基线逐字一致（${at(0)}）`);
  assert.deepEqual(cand.slice(0, 3), base.slice(0, 3), '头部三行注释应与基线逐字一致');

  // plugins 之前的骨架行：跳过身份字段与 preset 行 id（这两处属于 identity 差异）
  const skeleton = (lines, keyIdx) => lines.slice(0, keyIdx).filter((l) => {
    if (isBlank(l) || l.trimStart().startsWith('#')) return false;
    if (/^ {4}- id: preset-/u.test(l)) return false;
    if (new RegExp(`^ {8}(${IDENTITY_KEYS.join('|')}):`, 'u').test(l)) return false;
    return true;
  });
  assert.deepEqual(skeleton(cand, candPlugins.keyIdx), skeleton(base, basePlugins.keyIdx),
    'plugins 之前的骨架行（insert / name / config: / plugins:）应与基线一致');
  assert.equal(cand[insertIdx + 1], '    - id: preset-mathlab', `预设行 id 应为 preset-mathlab（${at(insertIdx + 1)}）`);
  assert.equal(cand[insertIdx + 2], "      name: '@deepseek-ai/dsh-agent-preset'", `预设 name 不对（${at(insertIdx + 2)}）`);
  assert.equal(cand[insertIdx + 3], '      config:', `预设 config 行不对（${at(insertIdx + 3)}）`);
});

test('preset identity 差异仅限 plugin 行 id 与 config.id/name/description/order', () => {
  const pick = (lines, keyIdx) => {
    const out = {};
    for (let i = 0; i < keyIdx; i += 1) {
      const m = new RegExp(`^ {8}(${IDENTITY_KEYS.join('|')}):\\s*(.*)$`, 'u').exec(lines[i]);
      if (m) out[m[1]] = m[2].trim();
    }
    return out;
  };
  const b = pick(base, basePlugins.keyIdx);
  const c = pick(cand, candPlugins.keyIdx);
  assert.deepEqual(Object.keys(b).sort(), ['id', 'order'], '基线身份字段应只有 id / order');
  assert.deepEqual(Object.keys(c).sort(), ['description', 'id', 'name', 'order'], '候选身份字段应恰好四个');
  assert.equal(c.id, 'mathlab', 'config.id 应为 mathlab');
  assert.equal(c.name, "'数学建模'", 'config.name 应为 数学建模');
  assert.equal(c.order, '8', 'config.order 应为 8');
  assert.equal((c.description.match(/。/gu) ?? []).length, 1, 'config.description 应是一句中文（单个句号）');
  assert.equal(c.description.endsWith('。'), true, 'config.description 应以中文句号结尾');
  assert.equal(c.description.includes("'"), false, 'config.description 不应包含单引号（YAML 裸标量）');
  assert.notEqual(b.id, c.id, 'identity 的 id 应确实不同');
  assert.notEqual(b.order, c.order, 'identity 的 order 应确实不同');
});

test('新增行恰好两行，紧跟 persona、在 agent-instructions 之前', () => {
  const ids = candPlugins.blocks.map((b) => b.id);
  assert.equal(ids.filter((id) => id === 'dsh-mathlab').length, 1, 'dsh-mathlab 插件行应恰好出现一次');
  assert.equal(ids.indexOf('dsh-mathlab'), ids.indexOf('persona') + 1, 'dsh-mathlab 必须紧跟在 persona 之后');
  assert.equal(ids.indexOf('dsh-mathlab') + 1, ids.indexOf('agent-instructions'), 'dsh-mathlab 必须在 agent-instructions 之前');
  assert.equal(basePlugins.blocks.some((b) => b.id === 'dsh-mathlab'), false, '基线不应含 dsh-mathlab 行');

  const persona = personaBlock(candPlugins);
  const blk = candPlugins.blockById('dsh-mathlab');
  assert.deepEqual(blk.lines, [
    '          - id: dsh-mathlab',
    "            name: '@zws/dsh-mathlab'",
  ], `新增插件行必须恰好是这两行（${at(blk.start)}）`);
  assert.equal(blk.start, persona.start + persona.lines.length,
    `dsh-mathlab 必须紧接 persona 末行之后（persona 起于 ${at(persona.start)}）`);
});

test('plugins 列表：去掉 persona 块与新增两行后与基线逐行等价', () => {
  const strip = (region, dropIds) => region.blocks
    .filter((b) => !dropIds.includes(b.id))
    .flatMap((b) => b.lines);
  const b = strip(basePlugins, ['persona']);
  const c = strip(candPlugins, ['persona', 'dsh-mathlab']);

  assert.equal(b.length, c.length, `plugins 行数不一致：基线 ${b.length} / 候选 ${c.length}`);
  for (let i = 0; i < Math.max(b.length, c.length); i += 1) {
    assert.equal(c[i], b[i], `plugins 第 ${i + 1} 行不一致：基线「${b[i]}」候选「${c[i]}」`);
  }
  assert.deepEqual(c, b, 'plugins 列表必须与基线逐行等价');
});

test('persona 条目：除 prefix 外与基线一致，prefix 换成 |- 块标量人格', () => {
  const bp = personaBlock(basePlugins);
  const cp = personaBlock(candPlugins);
  assert.ok(bp && cp, '两端都必须有 persona 条目');

  const bPrefix = personaPrefix(bp);
  const cPrefix = personaPrefix(cp);

  assert.equal(bPrefix.style, 'inline', '基线 persona.prefix 应是单行标量');
  assert.equal(cPrefix.style, '|-', `persona.prefix 必须用 |- 块标量（${at(cPrefix.headLine - 1)}）`);
  assert.ok(cPrefix.body.length >= 15, `persona 正文至少 15 行，实际 ${cPrefix.body.length}`);
  assert.notDeepEqual(cPrefix.body, bPrefix.body, 'persona.prefix 必须已替换为数学建模人格');

  // persona 条目 prefix 之前的行（- id / name / config）应与基线逐行一致
  const before = (block, p) => block.lines.slice(0, p.headLine - 1 - block.start);
  assert.deepEqual(before(cp, cPrefix), before(bp, bPrefix), 'persona 条目除 prefix 外应与基线一致');

  // 块标量正文缩进必须深于 prefix 键
  const prefixIndent = indentOf(cand[cPrefix.headLine - 1]);
  assert.ok(cPrefix.bodyIndent > prefixIndent, `|- 正文缩进（${cPrefix.bodyIndent}）必须深于 prefix 键（${prefixIndent}）`);
});

test('persona 正文覆盖任务要求的口径', () => {
  const body = cpPrefix.body.join('\n');
  const has = (kw, label) => assert.ok(body.includes(kw), `persona 缺「${label ?? kw}」`);

  // 身份与赛事
  assert.match(body, /数学建模/u, 'persona 应声明数学建模 agent 身份');
  for (const kw of ['CUMCM', 'MathorCup', 'MCM/ICM', '华为杯', '统计建模', '五一']) has(kw, `赛事 ${kw}`);
  has('LANGUAGE', '语言条款');

  // 工具形态：PTC 口径 —— 工具在 run_code 内以 await tools.<name>(...) 调用
  has('TOOLS', '工具条款');
  has('run_code', 'PTC 的 run_code 程序');
  has('await tools.', 'PTC 的 await tools.<name>(...) 调用形态');
  has('串行', '有副作用的调用必须串行');
  has('并发', '只读调用可并发');
  assert.match(body, /Promise\.all/u, '应说明只读调用可在 Promise.all 内并发');
  assert.match(body, /MCP/u, '应声明不使用任何 MCP 工具');
  assert.match(body, /不使用任何\s*MCP|No MCP tools/u, '应明确写出不使用 MCP 工具');
  assert.equal(body.includes('mcp__'), false, 'persona 正文不得出现 mcp__ 字样');
  assert.match(body, /tools\.pwsh/u, '应说明本地脚本经 tools.pwsh 执行');
  has('assets/scripts/', '本地脚本目录 assets/scripts/');
  has('tools/', '本地质检器目录 tools/');

  // 负向断言：卡住「工具直接调用」这种把 PTC 写反的表述
  for (const wrong of [
    '不需要经过 run_code',
    '不需要 run_code',
    '无需 run_code',
    '工具直接调用',
    '直接调用工具',
    '工具是直接调用',
  ]) {
    assert.equal(body.includes(wrong), false, `persona 不得出现与 PTC 矛盾的表述：「${wrong}」`);
  }
  assert.equal(
    /(?<!await\s(?:tools\.\s*)?)\btools\.(?!pwsh\b)\w+\(/u.test(body.replace(/await tools\.<name>\(\.\.\.\)/gu, '')),
    false,
    'persona 里的工具调用示例必须带 await tools. 前缀',
  );

  // 绑定断言：只要预设里保留 tool-executor-ptc（PTC 执行器），persona 工具段就必须是 PTC 口径
  const keepsPtcExecutor = candPlugins.blocks.some((b) => b.id === 'tool-executor-ptc');
  assert.equal(keepsPtcExecutor, true, '前置条件：预设应保留 tool-executor-ptc（与基线 :127-128 同款）');
  if (keepsPtcExecutor) {
    assert.ok(body.includes('run_code') && body.includes('await tools.'),
      '预设保留了 tool-executor-ptc，persona 工具段必须是 PTC 口径（run_code + await tools.）');
    assert.equal(body.includes('工具直接调用'), false,
      '预设保留了 tool-executor-ptc，persona 不得声称工具直接调用');
  }

  // 七步 + 两个可选步骤
  for (const step of ['prob-analysis', 'modeling', 'coding', 'figure', 'diagram', 'paper', 'compile']) has(step, `七步之一 ${step}`);
  has('review', 'review 可选步骤');
  has('verify', 'verify 可选步骤');
  has('skills/', 'skills/<step>/SKILL.md 路径');
  has('SKILL.md', 'SKILL.md 文件名');
  has('skill 工具', '用 skill 工具加载');
  has('declared outputs', '跳步条件基于 declared outputs');
  // 跳步必须绑定"真实检查记录"，而不是用户口头说过做过。
  // A/B 两条硬约束改了措辞（现在落在 .mathlab/state.json 上），这里按语义匹配而非固定短语。
  assert.ok(
    /检查记录|state\.json/.test(body),
    'persona 缺「跳步需有检查记录」：应出现"检查记录"或 ".mathlab/state.json"',
  );
  assert.ok(
    /口头说|口头/.test(body),
    'persona 缺「用户口头说做过了不构成通过依据」这一句',
  );
  assert.match(body, /用户.{0,10}"?做过了/u, 'persona 应说明用户口头"做过了"不算通过');

  // 质量闸
  has('QUALITY GATES', '质量闸条款');
  has('checker', '真实 checker');
  has('退出码', '退出码判据');
  has('阻断', '退出码 1 阻断');
  assert.match(body, /不可用/u, '应说明检查器不可用不算通过');
  assert.match(body, /削弱判据|放宽阈值|删掉检查/u, '应禁止为了变绿削弱判据');

  // 数字纪律
  has('AUTHOR_INPUT_NEEDED', 'AUTHOR_INPUT_NEEDED 约定');
  has('编造', '禁止编造');
  assert.match(body, /参考文献|页码|行号/u, '应点名禁止编造参考文献/页码/行号');

  // 图表
  for (const kw of ['plot_utils.py', 'setup_style', 'save_fig', 'PALETTE', 'plt.title', 'RdYlGn', 'PDF']) has(kw, `图表约束 ${kw}`);
  assert.match(body, /贴边|padding/u, '应要求坐标轴留白');
  assert.match(body, /默认蓝|默认 matplotlib 蓝/u, '应禁止默认 matplotlib 蓝');

  // 论文
  assert.match(body, /控制方程|推导/u, '应先推导后装饰');
  assert.match(body, /离散化/u, '应写清离散化');
  assert.match(body, /边界/u, '应写清边界条件');
  has('模板', '按竞赛模板正文骨架');

  // 封面
  has('封面', '封面条款');
  has('assets/templates', '禁止 include assets/templates 封面');
  assert.match(body, /不提供封面/u, '应说明插件不提供封面模板');

  // 模拟审稿
  has('skills/review/SKILL.md', '模拟审稿 skill 路径');
  has('SIMULATED_REVIEW.md', '模拟审稿产物');
  has('unchanged', '同稿同表指纹未变返回 unchanged');
  has('指纹', '评审表指纹');
  assert.match(body, /外部模型/u, '应禁止调用外部模型 API');
  assert.match(body, /未定位/u, '定位不到应如实标未定位');

  // 子代理
  has('lib/roster.js', '角色文件 lib/roster.js');
  for (const role of ['lead', 'modeler', 'coder', 'figurer', 'writer', 'reviewer', 'verifier']) has(role, `角色 ${role}`);
  has('subagent', 'subagent 用法');
  assert.match(body, /自包含简报|独立/u, '应说明只给独立工作开子代理');
});

test('禁止项：无 mcp__ / 无 complete: true / 无 modelSelectionSettings', () => {
  const text = cand.join('\n');
  const lines = (needle) => cand.map((l, i) => (l.includes(needle) ? i + 1 : 0)).filter(Boolean);
  assert.deepEqual(lines('mcp__'), [], `mcp__ 出现在候选行 ${lines('mcp__').join(',')}`);
  assert.deepEqual(lines('modelSelectionSettings'), [], `modelSelectionSettings 出现在候选行 ${lines('modelSelectionSettings').join(',')}`);
  assert.deepEqual(
    cand.map((l, i) => (/^\s*complete:\s*true\b/u.test(l) ? i + 1 : 0)).filter(Boolean),
    [],
    '不允许出现 complete: true',
  );
  assert.equal(/^\s*complete:/mu.test(text), false, '不允许出现 complete 键');
  assert.equal(text.includes('includeRuntimeContext'), false, '不允许出现 includeRuntimeContext');
  assert.equal(/^\s*complete:\s*false/mu.test(text), false, '不需要显式写 complete: false');
});

test('plan-mode.section 与基线逐字一致', () => {
  const b = planSection(base);
  const c = planSection(cand);
  assert.ok(b.length >= 6, `plan-mode.section 应是完整正文，实际 ${b.length} 段行`);
  assert.deepEqual(c, b, 'plan-mode.section 原文被改动了');
});

test('关键插件与开关保留', () => {
  const text = cand.join('\n');
  // 顶层的 plugins 条目（10 空格）
  for (const id of [
    'persona', 'agent-instructions', 'time-context', 'tool-schedule', 'tool-executor-ptc',
    'tool-office', 'delegation', 'planning', 'compaction', 'tool-fs', 'tool-fs-search',
    'tool-web', 'tool-ask-user', 'tool-todo', 'tool-skill', 'skill-filesystem', 'present',
  ]) {
    assert.ok(candPlugins.blockById(id), `缺顶层插件行：- id: ${id}`);
  }
  // 嵌套在 group 里的条目（delegation / planning / compaction 内部，不等于 10 空格）
  const nestedIds = cand.map((l, i) => {
    const m = /^(\s+)- id: (\S+)$/u.exec(l);
    return m && m[1].length !== 10 ? { id: m[2], line: i + 1 } : null;
  }).filter(Boolean);
  const nested = new Map(nestedIds.map((x) => [x.id, x.line]));
  for (const [id, line] of [
    ['plan-mode', 0], ['compaction-basic', 0], ['command-compact', 0], ['tool-result-pruner', 0],
    ['tool-subagent-control', 0], ['tool-subagent', 0], ['tool-subagent-fork', 0],
    ['workflow-ptc', 0], ['tool-workflow', 0],
  ]) {
    assert.ok(nested.has(id), `缺嵌套插件行：- id: ${id}`);
    if (line) assert.equal(nested.get(id), line);
  }
  const flagLine = (re, label) => {
    const hits = cand.map((l, i) => (re.test(l) ? i + 1 : 0)).filter(Boolean);
    assert.ok(hits.length > 0, `缺 ${label}`);
    return hits[0];
  };
  flagLine(/^\s*modelSelection: true$/u, 'modelSelection: true');
  flagLine(/^\s*modelDiscovery: true$/u, 'modelDiscovery: true');
  flagLine(/^\s*applyPatch: false$/u, 'applyPatch: false');
  flagLine(/^\s*fetch: true$/u, 'tool-web fetch: true');
  assert.ok(!/^\s*modelSelection: false$/mu.test(text), 'modelSelection 不应为 false');
});

test('全文差异恰好三类，并打印差异清单', (t) => {
  const ops = lineDiff(base, cand);
  const persona = personaBlock(candPlugins);
  const personaEnd = persona.start + persona.lines.length - 1; // 0-based 末行
  const identityTop = indexOfLine(cand, (l) => l === '- insert:', 'insert 行');
  const identityBottom = candPlugins.keyIdx - 1;

  const classify = (op) => {
    const cIdx = op.b;
    const bIdx = op.a;
    // 新增的两行插件声明
    if (cIdx !== null && op.text === '          - id: dsh-mathlab') return 'new-plugin';
    if (cIdx !== null && op.text === "            name: '@zws/dsh-mathlab'") return 'new-plugin';
    if (bIdx !== null && /^\s*name: '@zws\/dsh-mathlab'$/u.test(op.text)) return 'new-plugin';
    // persona 段（prefix 头行与正文）
    if (cIdx !== null && cIdx >= persona.start && cIdx <= personaEnd) return 'persona';
    if (bIdx !== null && /^\s*prefix:/u.test(op.text)) return 'persona';
    // identity 段：insert 行到 plugins 键之前（identityBottom 为 0-based 末行）
    if (cIdx !== null && cIdx > identityTop && cIdx <= identityBottom) return 'identity';
    if (bIdx !== null && bIdx > identityTop && bIdx <= identityBottom) return 'identity';
    return 'unclassified';
  };

  const buckets = { identity: [], persona: [], 'new-plugin': [], unclassified: [] };
  for (const op of ops) {
    if (op.type === 'same') continue;
    buckets[classify(op)].push(op);
  }

  const fmt = (op) => `${op.type === 'del' ? '-' : '+'} 基线:${op.a === null ? '—' : op.a + 1} 候选:${op.b === null ? '—' : op.b + 1} │ ${op.text}`;
  const count = (k) => buckets[k].length;
  const total = count('identity') + count('persona') + count('new-plugin');

  console.log('');
  console.log(`差异只有 ${total} 行 / 三类：identity ${count('identity')} 行 + persona ${count('persona')} 行 + 新增插件行 ${count('new-plugin')} 行`);
  console.log('--- 1. identity ---');
  for (const op of buckets.identity) console.log('  ' + fmt(op));
  console.log('--- 2. persona.prefix ---');
  const personaOps = buckets.persona;
  const personaDel = personaOps.filter((o) => o.type === 'del');
  for (const op of personaDel) console.log('  ' + fmt(op));
  console.log(`  + 候选:${cpPrefix.headLine - 1} │               prefix: |-`);
  console.log(`  （persona 正文共 ${cpPrefix.body.length} 行，候选 presets/mathlab.patch.yml:${cpPrefix.headLine + 1}-${cpPrefix.headLine + cpPrefix.body.length}）`);
  for (const line of cpPrefix.body.filter(Boolean)) console.log(`      │ ${line.slice(0, 60)}${line.length > 60 ? '…' : ''}`);
  console.log('--- 3. 新增插件行 ---');
  for (const op of buckets['new-plugin']) console.log('  ' + fmt(op));
  console.log('');

  assert.deepEqual(buckets.unclassified.map(fmt), [], '存在无法归入三类的差异');
  assert.ok(count('identity') > 0, '应有 identity 差异');
  assert.ok(count('persona') > 0, '应有 persona 差异');
  assert.equal(count('new-plugin'), 2, `新增插件行应恰好 2 行，实际 ${count('new-plugin')}`);
  assert.equal(
    buckets.identity.filter((o) => o.type === 'add' && /^ {8}id:/u.test(o.text)).length, 1,
    'identity 只应新增一行 config.id',
  );
  assert.ok(count('identity') <= 8, `identity 差异不应超过 8 行（默认 2 + 最多新增 4 + preset 行 id 2），实际 ${count('identity')}`);
  assert.equal(total, ops.filter((o) => o.type !== 'same').length, '差异总数应等于 diff 的非 same 行数');

  t.diagnostic(`差异分类：identity=${count('identity')} persona=${count('persona')} new-plugin=${count('new-plugin')} 合计=${total}`);
});
