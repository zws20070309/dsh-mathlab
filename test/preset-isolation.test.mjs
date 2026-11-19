/**
 * 预设隔离的宿主半测试：MathlabService 的三级探测。
 *
 * 为什么单独一个文件：这段逻辑在 lib/index.js 里，是纯函数式的（不依赖 cordis 运行时），
 * 可以用假 ctx 直接跑。放进 plugin.test.mjs 会让那个文件太长、失败定位变难。
 *
 * 三级探测（按可靠性降序）：
 *   1. agentPresets.composedPreset(ctx) —— 本插件被写在 mathlab 的 plugins 里，直接答案
 *   2. session/event 的 agent-preset/selected 缓存 —— 同 host 的其它会话
 *   3. 都没有 ⇒ undefined ⇒ 浏览器半走"保守显示"
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

/** 在沙箱里加载 lib/index.js，取到 MathlabService（去掉 ESM 语法）。 */
function loadServiceClass() {
  const src = readFileSync(join(ROOT, 'lib', 'index.js'), 'utf8')
    .replace(/^export const /gm, 'const ')
    .replace(/^export function /gm, 'function ')
    .replace(/^export default /gm, 'const __default = ')
    + '\n;globalThis.__exports = { MathlabService };';
  const sandbox = { console, Date, Map, JSON };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(src, sandbox);
  return sandbox.__exports.MathlabService;
}

const MathlabService = loadServiceClass();

/** 造一个只提供指定能力的假 ctx。 */
function fakeCtx({ presets, onEvent } = {}) {
  return {
    get: (key) => (key === 'agentPresets' ? presets : undefined),
    on: (_name, fn) => {
      if (onEvent) onEvent(fn);
      return () => {};
    },
    effect: () => {},
  };
}

test('① composedPreset 返回 mathlab ⇒ isMathlab=true', () => {
  const svc = new MathlabService(fakeCtx({ presets: { composedPreset: () => 'mathlab' } }));
  assert.equal(svc.presetOf('any'), 'mathlab');
  assert.equal(svc.isMathlab('any'), true);
  assert.equal(svc.probe().ownPreset, 'mathlab');
});

test('① composedPreset 返回 ptc ⇒ isMathlab=false（浏览器半据此隐藏 tab）', () => {
  const svc = new MathlabService(fakeCtx({ presets: { composedPreset: () => 'ptc' } }));
  assert.equal(svc.presetOf('any'), 'ptc');
  assert.equal(svc.isMathlab('any'), false);
});

test('② 没有 agentPresets ⇒ 退回事件缓存；缓存命中后能答', () => {
  let listener = null;
  const svc = new MathlabService(fakeCtx({ onEvent: (fn) => { listener = fn; } }));
  assert.equal(svc.probe().ownPreset, null, '拿不到就是 null，不编造');
  assert.equal(svc.isMathlab('s1'), undefined, '未知时返回 undefined，不是 false');

  assert.equal(typeof listener, 'function', '应订阅了 session/event');
  listener({ id: 's1' }, { type: 'agent-preset/selected', data: { agentPreset: 'mathlab' } });
  assert.equal(svc.isMathlab('s1'), true);
  assert.equal(svc.isMathlab('s2'), undefined, '别的会话不受影响');
});

test('② 非 preset 事件被忽略（不缓存对话内容）', () => {
  let listener = null;
  const svc = new MathlabService(fakeCtx({ onEvent: (fn) => { listener = fn; } }));
  listener({ id: 's1' }, { type: 'assistant/message', data: { text: 'hi' } });
  listener({ id: 's1' }, { type: 'agent-preset/selected', data: {} }); // 缺字段
  assert.equal(svc.probe().cachedSessions, 0, '只缓存合法的 agent-preset/selected');
});

test('③ composedPreset 抛错 / 无 ctx.get ⇒ 不崩，返回 undefined', () => {
  const throwing = new MathlabService(fakeCtx({
    presets: { composedPreset: () => { throw new Error('boom'); } },
  }));
  assert.equal(throwing.isMathlab('s'), undefined);

  const empty = new MathlabService({ on: () => () => {}, effect: () => {} });
  assert.equal(empty.isMathlab('s'), undefined);
});

test('host 半导出 apply 且不把 agentPresets 写进 inject（避免 park fiber）', () => {
  const src = readFileSync(join(ROOT, 'lib', 'index.js'), 'utf8');
  assert.match(src, /export function apply\(ctx\)/u, '应导出 apply(ctx)');
  assert.match(src, /ctx\.provide\(SERVICE_KEY/u, 'apply 里应 provide 服务');
  // inject 必须保持空数组：写进非空会让 provider 缺席时 fiber 被 park，
  // 那时连浏览器半都不上线（连 tab 都没有）
  assert.match(src, /export const inject = \[\]/u, 'inject 必须为空数组');
  assert.equal(/inject\s*=\s*\[\s*['"]/u.test(src), false, 'inject 里不许出现服务名');
});

test('Remote 方法名与参数名符合 Gateway 的源码解析约定', () => {
  const src = readFileSync(join(ROOT, 'lib', 'index.js'), 'utf8');
  // Gateway 从函数源码解析参数名（dsh-api-gateway/lib/index.js:1715），
  // 所以不能用默认值 / 解构 / 剩余参数
  assert.match(src, /presetOf\(sessionId\)\s*\{/u, 'presetOf(sessionId) 不能有默认值/解构');
  assert.match(src, /isMathlab\(sessionId\)\s*\{/u, 'isMathlab(sessionId) 不能有默认值/解构');
  assert.match(src, /probe\(\)\s*\{/u, 'probe() 无参');
  for (const m of ['presetOf', 'isMathlab', 'probe']) {
    assert.ok(src.includes(`method: '${m}'`), `REMOTE_METHODS 应声明 ${m}`);
  }
});
