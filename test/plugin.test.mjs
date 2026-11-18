import { test } from 'node:test';
import assert from 'node:assert/strict';

import plugin, { PIPELINE, CHECKERS, REVIEW_FORMS, TEMPLATES } from '../lib/index.js';
import PRESET from '../lib/preset.js';
import ROLES from '../lib/roster.js';

test('插件元信息完整', () => {
  assert.equal(plugin.name, '@zws/dsh-mathlab');
  assert.match(plugin.version, /^\d+\.\d+\.\d+$/);
});

test('七步流水线顺序正确', () => {
  assert.equal(PIPELINE.length, 7);
  assert.deepEqual(
    PIPELINE.map((s) => s.id),
    ['prob-analysis', 'modeling', 'coding', 'figure', 'diagram', 'paper', 'compile'],
  );
  for (const step of PIPELINE) {
    assert.ok(step.skill, `${step.id} 缺 skill`);
    assert.ok(step.label, `${step.id} 缺 label`);
    assert.ok(Array.isArray(step.outputs) && step.outputs.length > 0, `${step.id} 缺 outputs`);
  }
});

test('每一步都有质检器', () => {
  for (const step of PIPELINE) {
    const list = CHECKERS[step.id];
    assert.ok(Array.isArray(list), `${step.id} 没有质检器`);
    assert.ok(list.length > 0, `${step.id} 质检器为空`);
  }
});

test('质检器文件名不重复归属冲突', () => {
  const seen = new Map();
  for (const [step, list] of Object.entries(CHECKERS)) {
    for (const f of list) {
      assert.match(f, /\.(py|sh)$/, `${f} 不是脚本`);
      seen.set(f, [...(seen.get(f) ?? []), step]);
    }
  }
  // submission_check.py 允许同时出现在 coding 与 compile
  for (const [f, steps] of seen) {
    assert.ok(steps.length <= 2, `${f} 出现在 ${steps.length} 个步骤`);
  }
});

test('模拟评审表 10 张且字段完整', () => {
  assert.equal(REVIEW_FORMS.length, 10);
  const ids = new Set();
  for (const f of REVIEW_FORMS) {
    assert.ok(f.id && !ids.has(f.id), `id 重复: ${f.id}`);
    ids.add(f.id);
    assert.ok(f.label, `${f.id} 缺 label`);
    assert.ok(f.reviewer, `${f.id} 缺 reviewer`);
    assert.ok(Number.isInteger(f.criteria) && f.criteria >= 5, `${f.id} criteria 异常`);
    assert.equal(typeof f.defense, 'boolean');
  }
  assert.ok(ids.has('cn_thesis'));
  assert.ok(ids.has('ml_conf'));
  assert.ok(ids.has('nature'));
});

test('只有学位论文支持答辩结论', () => {
  const withDefense = REVIEW_FORMS.filter((f) => f.defense).map((f) => f.id);
  assert.deepEqual(withDefense, ['cn_thesis']);
});

test('模板清单覆盖主流竞赛', () => {
  for (const t of ['cumcm', 'mathorcup', 'mcm', 'huawei']) {
    assert.ok(TEMPLATES.includes(t), `缺模板 ${t}`);
  }
});

test('预设与角色编制可用', () => {
  assert.equal(PRESET.id, 'mathlab');
  assert.ok(ROLES.length >= 6);
  assert.ok(ROLES.some((r) => r.id === 'lead'));
});
