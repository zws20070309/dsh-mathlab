/**
 * 预设隔离测试：**tab 只在 mathlab 会话注册**。
 *
 * 为什么用 vm + 假 ctx 跑真代码，而不是正则断言源码：
 *   这条逻辑的真假在于「什么时候 register / 什么时候 dispose」，
 *   而这只有让 `apply()` 真跑一遍才看得见。正则只能证明"写了某个词"，
 *   上一版就是这么被假绿骗过的（组件内 `return null` 断言通过，但按钮其实藏不掉）。
 *
 * 被测事实（全部来自 DSH 官方源码，见 docs/investigation/）：
 *   ① tab 按钮由 ui-conversation `viewTabs()` 遍历 slot 注册表生成 —— 与 occupant 组件解耦，
 *      组件 `return null` 藏不掉按钮（apply.ts:210-222）。
 *   ② `slots.register()` 返回 disposer（ui-renderer registry.ts:741-746），
 *      注销会触发 `slots.subscribe('conversation.view', refreshViews)`（apply.ts:255-257）。
 *   ③ 会话预设读 `session.projectionValues.agentPreset`（官方 AgentPresetLabel.tsx:45-48）。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const CLIENT_SRC = readFileSync(join(ROOT, 'lib', 'client.js'), 'utf8');
const PANEL_ID = 'mathlab-workbench';

/** React 只用在这些地方：组件定义期不调用任何 hook，所以桩件足够。 */
function fakeReact() {
  return {
    createElement: () => null,
    useState: () => [undefined, () => {}],
    useEffect: () => {},
    useCallback: (fn) => fn,
    useRef: () => ({ current: null }),
    useMemo: (fn) => fn(),
  };
}

/**
 * 加载 client bundle，返回它的 exports（含 apply）。
 * client.js 是 `window.__ModuleLoader__.load({id, factory})` 形态，不是 ESM。
 */
function loadClientExports() {
  let definition = null;
  const sandbox = {
    window: { __ModuleLoader__: { load: (value) => { definition = value } } },
    console: { warn: () => {}, error: () => {}, log: () => {} },
    // document 故意不给：ensureCss 见 `typeof document === 'undefined'` 会直接 return
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(CLIENT_SRC, sandbox);
  assert.ok(definition !== null, 'client.js 应通过 window.__ModuleLoader__.load 注册');
  return definition.factory(fakeReact);
}

const clientExports = loadClientExports();

/**
 * 造一个假 ctx：记录 register / dispose，并可模拟会话变化。
 *
 * @param {object} options
 * @param {string|undefined} options.preset 当前主视图会话的 agentPreset
 * @param {boolean} options.withSessions 是否提供 ctx.sessions（false = 服务缺席）
 */
function makeHarness({ preset, withSessions = true } = {}) {
  const registered = [];
  const disposed = [];
  const listeners = new Set();
  const state = {
    byId: {
      s1: {
        id: 's1',
        retainedBy: { mainView: preset === undefined ? 0 : 1 },
        projectionValues: preset === undefined ? {} : { agentPreset: preset },
      },
    },
  };

  const slots = {
    inject: (_name, callback) => {
      const cleanup = callback();
      return typeof cleanup === 'function' ? cleanup : () => {};
    },
    register: (options) => {
      registered.push(options);
      let done = false;
      return () => {
        if (done) return;
        done = true;
        disposed.push(options.id);
      };
    },
  };

  const ctx = {
    slots,
    locale: {
      register: () => () => {},
      bind: () => (key) => key,
    },
    sessions: withSessions
      ? {
        list: {
          getSnapshot: () => state,
          subscribe: (fn) => {
            listeners.add(fn);
            return () => listeners.delete(fn);
          },
        },
      }
      : undefined,
    effect: (fn) => {
      const dispose = fn();
      return typeof dispose === 'function' ? dispose : () => {};
    },
    get: () => undefined,
  };

  /** 模拟「用户切到另一个预设的会话」：改 projection 再通知订阅者。 */
  const switchPreset = (next) => {
    const row = state.byId.s1;
    row.retainedBy = { mainView: next === undefined ? 0 : 1 };
    row.projectionValues = next === undefined ? {} : { agentPreset: next };
    for (const listener of listeners) listener();
  };

  return { ctx, registered, disposed, switchPreset, listeners };
}

test('mathlab 会话 ⇒ 注册 tab', () => {
  const h = makeHarness({ preset: 'mathlab' });
  clientExports.apply(h.ctx);
  assert.equal(h.registered.length, 1, '应注册 1 个 occupant');
  assert.equal(h.registered[0].id, PANEL_ID);
  assert.equal(h.registered[0].name, 'conversation.view');
});

test('ptc 会话 ⇒ 完全不注册（不是"注册了再隐藏"）', () => {
  const h = makeHarness({ preset: 'ptc' });
  clientExports.apply(h.ctx);
  assert.equal(h.registered.length, 0, 'ptc 会话不许有 occupant，否则 tab 按钮会出现在 tab 栏');
});

test('拿不到预设（会话未加载 / projection 未下发）⇒ 不注册', () => {
  const h = makeHarness({ preset: undefined });
  clientExports.apply(h.ctx);
  assert.equal(h.registered.length, 0, '问不到时宁可不出现，也不要在别的预设里冒出来');
});

test('切会话：ptc → mathlab 时 tab 出现，mathlab → ptc 时 tab 注销', () => {
  const h = makeHarness({ preset: 'ptc' });
  clientExports.apply(h.ctx);
  assert.equal(h.registered.length, 0);

  h.switchPreset('mathlab');
  assert.equal(h.registered.length, 1, '切到 mathlab 会话应长出 tab');

  h.switchPreset('ptc');
  assert.equal(h.disposed.length, 1, '切走后应注销 occupant（tab 按钮随之消失）');
  assert.equal(h.disposed[0], PANEL_ID);

  // 再来一轮，确认可重复注册（不会因为"已注册过"而卡死）
  h.switchPreset('mathlab');
  assert.equal(h.registered.length, 2, '应能再次注册');
});

test('反复切换到同一个预设不会重复注册 / 重复注销', () => {
  const h = makeHarness({ preset: 'mathlab' });
  clientExports.apply(h.ctx);
  assert.equal(h.registered.length, 1);

  h.switchPreset('mathlab'); // 同值
  h.switchPreset('mathlab');
  assert.equal(h.registered.length, 1, '同预设重复通知不许重复注册（会抛 duplicate declaration）');
  assert.equal(h.disposed.length, 0);
});

test('sessions 服务缺席 ⇒ 不注册且不崩', () => {
  const h = makeHarness({ preset: 'mathlab', withSessions: false });
  assert.doesNotThrow(() => clientExports.apply(h.ctx));
  assert.equal(h.registered.length, 0, '拿不到 sessions 就不注册（宁可没有 tab）');
});

test('client inject 必须声明 sessions（否则读不到会话预设）', () => {
  // 注意：vm 沙箱里的 Array 与主上下文不同 realm，deepEqual 会因引用不等而失败，
  // 所以用 join 比较内容。
  assert.equal(clientExports.inject.join(','), 'slots,locale,sessions');
});

test('卸载时清理：注销 occupant 并退订', () => {
  const h = makeHarness({ preset: 'mathlab' });
  // effect 的 disposer 链：apply 里 safeSlot 用 ctx.effect 包了 inject
  const disposers = [];
  h.ctx.effect = (fn) => {
    const dispose = fn();
    const wrapped = typeof dispose === 'function' ? dispose : () => {};
    disposers.push(wrapped);
    return wrapped;
  };
  clientExports.apply(h.ctx);
  assert.equal(h.registered.length, 1);
  assert.equal(h.listeners.size, 1, '应订阅了 sessions.list');

  for (const dispose of disposers) dispose();
  assert.equal(h.disposed.length, 1, '卸载应注销 occupant');
  assert.equal(h.listeners.size, 0, '卸载应退订 sessions.list');
});

test('宿主半不再回答预设（会话级事实在客户端可得）', () => {
  const host = readFileSync(join(ROOT, 'lib/index.js'), 'utf8');
  assert.equal(/class MathlabService/u.test(host), false,
    '不应再有 MathlabService —— composedPreset 给的是实例归属，不是会话归属');
  assert.equal(/ctx\.provide\(/u.test(host), false, '不应注册远程服务');
  assert.match(host, /export function apply\(ctx\)/u, 'apply 必须保留（cordis 要求）');
  assert.match(host, /export const inject = \[\]/u, 'inject 保持空数组');
});

test('隔离不许退回"组件内 return null"（藏不掉按钮）', () => {
  assert.equal(/mathlabSession === false/u.test(CLIENT_SRC), false,
    '组件 return null 只清空内容，tab 按钮仍在 —— 这是上一版的真实事故');
  assert.match(CLIENT_SRC, /projectionValues\?\.agentPreset/u,
    '判定源必须是会话 projection，不是插件实例归属');
  assert.match(CLIENT_SRC, /disposePanel/u, '应有 occupant disposer 状态');
});