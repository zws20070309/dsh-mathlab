/**
 * test/review-forms.test.mjs — 10 张评审表的忠实性与 lib/review.js 真实链路测试
 *
 * 只用 node:test + node:assert。Python 相关用例在 test/python/test_simulated_review.py。
 * 关键约束：forms.json 必须与只读 dump 一致（10 表 / criteria 数 / defense / decisions 子集关系）。
 */

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

import REVIEW, {
  FORM_IDS,
  EXIT_CODES,
  loadForms,
  formIds,
  getForm,
  rules,
  listForms,
  constants,
  fingerprint,
  prepareReview,
  finalizeReview,
  resolvePython,
} from '../lib/review.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(HERE, '..');
const CLI = join(ROOT, 'tools', 'simulated_review.py');
const FORMS_JSON = join(ROOT, 'assets', 'review-forms', 'forms.json');

/** 与 lib/index.js:33-44 的元信息逐条对照（只读快照，不改 index.js） */
const META_SNAPSHOT = [
  { id: 'cn_thesis', criteria: 7, defense: true },
  { id: 'cn_journal', criteria: 6, defense: false },
  { id: 'cn_journal_hum', criteria: 6, defense: false },
  { id: 'en_journal', criteria: 6, defense: false },
  { id: 'ml_conf', criteria: 5, defense: false },
  { id: 'en_conf', criteria: 5, defense: false },
  { id: 'nature', criteria: 7, defense: false },
  { id: 'cn_course', criteria: 6, defense: false },
  { id: 'cn_proposal', criteria: 6, defense: false },
  { id: 'cn_review', criteria: 6, defense: false },
];

const doc = loadForms();

describe('forms.json 忠实性', () => {
  test('10 张表、id 唯一且顺序与 dump 一致', () => {
    assert.equal(doc.forms.length, 10);
    const ids = doc.forms.map((f) => f.id);
    assert.equal(new Set(ids).size, 10, 'id 必须唯一');
    assert.deepEqual(ids, META_SNAPSHOT.map((m) => m.id));
    assert.deepEqual(FORM_IDS, ids, 'FORM_IDS 必须来自 forms.json');
    assert.deepEqual(formIds(), ids);
    assert.deepEqual(doc.formIds, ids);
  });

  test('criteria 数量与元信息一致（7/6/6/6/5/5/7/6/6/6）', () => {
    for (const meta of META_SNAPSHOT) {
      const form = getForm(meta.id);
      assert.ok(form, `缺表 ${meta.id}`);
      assert.equal(form.criteria.length, meta.criteria, `${meta.id} criteria 数不符`);
    }
    assert.deepEqual(doc.forms.map((f) => f.criteria.length), [7, 6, 6, 6, 5, 5, 7, 6, 6, 6]);
  });

  test('每条 criteria 是 {key,label,desc} 三元组且 key 无重复', () => {
    for (const form of doc.forms) {
      const keys = form.criteria.map((c) => c.key);
      assert.equal(new Set(keys).size, keys.length, `${form.id} criteria key 重复`);
      for (const c of form.criteria) {
        assert.equal(typeof c.key, 'string');
        assert.ok(c.key.length > 0, `${form.id} 有空 key`);
        assert.equal(typeof c.label, 'string');
        assert.ok(c.label.length > 0, `${form.id}.${c.key} 缺 label`);
        assert.equal(typeof c.desc, 'string');
        assert.ok(c.desc.length > 0, `${form.id}.${c.key} 缺 desc`);
      }
    }
  });

  test('cn_thesis.defense===true，其余全部 false', () => {
    const defensed = doc.forms.filter((f) => f.defense).map((f) => f.id);
    assert.deepEqual(defensed, ['cn_thesis']);
    for (const form of doc.forms) {
      assert.equal(typeof form.defense, 'boolean', `${form.id} defense 不是布尔`);
      assert.equal(form.defense, form.id === 'cn_thesis', `${form.id} defense 值不对`);
    }
  });

  test('decisions 的 key 唯一，positive 是 decisions 的子集且非空', () => {
    for (const form of doc.forms) {
      const keys = form.decisions.map((d) => d.key);
      assert.ok(keys.length >= 3, `${form.id} decisions 太少`);
      assert.equal(new Set(keys).size, keys.length, `${form.id} decisions key 重复`);
      for (const d of form.decisions) {
        assert.ok(d.key && d.label, `${form.id} 有空 decision`);
      }
      assert.ok(Array.isArray(form.positive) && form.positive.length > 0, `${form.id} positive 为空`);
      const decisionSet = new Set(keys);
      for (const p of form.positive) {
        assert.ok(decisionSet.has(p), `${form.id} positive ${p} 不在 decisions 里`);
      }
      assert.ok(form.positive.length < keys.length, `${form.id} positive 不应等于全部 decisions`);
      // positive 必须是（从好到差的）前几档
      assert.deepEqual(form.positive, keys.slice(0, form.positive.length), `${form.id} positive 不是前几档`);
    }
  });

  test('每张表都有 title/label/reviewer/description/asked', () => {
    for (const form of doc.forms) {
      for (const field of ['title', 'label', 'reviewer', 'description', 'asked']) {
        assert.equal(typeof form[field], 'string', `${form.id} 缺 ${field}`);
        assert.ok(form[field].trim().length > 0, `${form.id} 的 ${field} 为空`);
      }
    }
  });

  test('13 条评审规则与模块常量与 dump 一致', () => {
    assert.equal(rules().length, 13);
    assert.match(rules()[0], /只依据下面给出的稿件/);
    assert.match(rules()[5], /有 major 问题时，结论不能选最高一档/);
    const c = constants();
    assert.deepEqual(c.severities, ['major', 'minor', 'nit']);
    assert.deepEqual(c.severityCn, { major: '重大问题', minor: '一般问题', nit: '小问题' });
    assert.equal(c.module.MAX_ISSUES, 30);
    assert.equal(c.module.DOC_LIMIT, 90000);
    assert.equal(c.module.REPORT_NAME, 'SIMULATED_REVIEW.md');
    assert.equal(c.module.INEXACT, '引文和原文略有出入');
    assert.equal(c.defenseOptions.length, 3);
    assert.deepEqual(c.recheckStates, {
      resolved: '已解决', partial: '部分解决', unresolved: '没解决',
      cannot_tell: '看不出来', unverified: '说已解决、但没核实',
    });
  });

  test('loadForms 返回副本，改动不污染缓存', () => {
    const a = loadForms();
    a.forms[0].label = '被改了';
    a.forms.push({ id: 'x' });
    assert.notEqual(loadForms().forms[0].label, '被改了');
    assert.equal(loadForms().forms.length, 10);
  });

  test('listForms 汇总字段可用于选表 UI', () => {
    const rows = listForms();
    assert.equal(rows.length, 10);
    assert.deepEqual(rows.map((r) => r.criteria), META_SNAPSHOT.map((m) => m.criteria));
    for (const row of rows) {
      assert.ok(row.label && row.reviewer, `${row.id} 缺展示字段`);
      assert.equal(typeof row.defense, 'boolean');
    }
  });

  test('getForm 对未知 id 返回 null', () => {
    assert.equal(getForm('nope'), null);
    assert.equal(getForm('cn_thesis').id, 'cn_thesis');
  });

  test('默认导出聚合了完整接口', () => {
    for (const key of ['FORM_IDS', 'EXIT_CODES', 'loadForms', 'formIds', 'getForm', 'rules',
      'listForms', 'constants', 'fingerprint', 'prepareReview', 'finalizeReview']) {
      assert.ok(REVIEW[key] !== undefined, `默认导出缺 ${key}`);
    }
    assert.deepEqual(REVIEW.EXIT_CODES, {
      OK: 0, INPUT_ERROR: 1, INVALID_RESULT: 2, UNLOCATED_QUOTE: 3,
    });
    assert.deepEqual(REVIEW.EXIT_CODES, EXIT_CODES);
  });
});

// ---------------------------------------------------------------- 真实 CLI（子进程）

const PY = resolvePython();
const hasPython = (() => {
  try {
    const r = spawnSync(PY, ['-V'], { encoding: 'utf8', timeout: 20_000 });
    return r.status === 0;
  } catch {
    return false;
  }
})();

/** 最小 LaTeX 稿件，引文必须逐字可查 */
const TEX = String.raw`\documentclass{article}
\begin{document}
\section{引言}
本文研究一个最小示例问题，数据来源单一。
\section{方法}
我们采用线性回归模型，未给出对照实验。
\section{结论}
实验证明该方法在所有场景下都优越。
\begin{figure}\caption{结果对比图}\end{figure}
\begin{table}\caption{超参数设置}\end{table}
\begin{thebibliography}{9}
\bibitem{a} A. Author. Title. 2020.
\bibitem{b} B. Author. Title. 2021.
\end{thebibliography}
\end{document}
`;

function makeWorkspace() {
  const ws = mkdtempSync(join(tmpdir(), 'mathlab-review-node-'));
  mkdirSync(join(ws, 'paper'), { recursive: true });
  writeFileSync(join(ws, 'paper', 'main.tex'), TEX, 'utf8');
  return ws;
}

function cliJson(args, cwd = ROOT) {
  const r = spawnSync(PY, [CLI, ...args, '--json'], {
    cwd, encoding: 'utf8', timeout: 120_000,
    env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
  });
  let data = null;
  try { data = JSON.parse(r.stdout); } catch { data = null; }
  return { status: r.status, data, stdout: r.stdout, stderr: r.stderr };
}

describe('真实 CLI 子进程（Python 不可用则跳过）', { skip: !hasPython && `找不到 python（${PY}）` }, () => {
  test('--help 提到两阶段与退出码语义', () => {
    const r = spawnSync(PY, [CLI, '--help'], { encoding: 'utf8', timeout: 30_000 });
    assert.equal(r.status, 0);
    for (const needle of ['prepare', 'finalize', '--form', '--target', '--result',
      '--force', '--json', '退出码', '未定位']) {
      assert.ok(r.stdout.includes(needle), `--help 缺 ${needle}`);
    }
  });

  test('--list-forms 输出 10 张表', () => {
    const r = cliJson(['--list-forms']);
    assert.equal(r.status, 0);
    assert.equal(r.data.forms.length, 10);
    assert.deepEqual(r.data.forms.map((f) => f.id), FORM_IDS);
  });

  test('prepare → unchanged → --force 三态（真实子进程）', () => {
    const ws = makeWorkspace();
    try {
      const first = cliJson(['--form', 'cn_thesis', '--target', ws]);
      assert.equal(first.status, 0, first.stderr);
      assert.equal(first.data.status, 'prepared');
      assert.match(first.data.fingerprint, /^sha256:[0-9a-f]{64}$/);
      assert.ok(existsSync(first.data.taskPath), '任务包未写出');

      const task = readFileSync(first.data.taskPath, 'utf8');
      assert.ok(task.includes('规则：'), '任务包缺规则段');
      assert.ok(task.includes('【已知事实（系统统计，可信）】'), '任务包缺已知事实段');
      assert.ok(task.includes('我们采用线性回归模型'), '任务包缺稿件正文');
      assert.ok(task.includes('14. ') === false, '规则不应超过 13 条');

      const second = cliJson(['--form', 'cn_thesis', '--target', ws]);
      assert.equal(second.status, 0, 'unchanged 必须是退出码 0');
      assert.equal(second.data.status, 'unchanged');
      assert.equal(second.data.fingerprint, first.data.fingerprint);

      const forced = cliJson(['--form', 'cn_thesis', '--target', ws, '--force']);
      assert.equal(forced.status, 0);
      assert.equal(forced.data.status, 'prepared');
      assert.equal(forced.data.forced, true);
      assert.equal(forced.data.fingerprint, first.data.fingerprint, '稿件没变，指纹应一致');
    } finally {
      rmSync(ws, { recursive: true, force: true });
    }
  });

  test('lib/review.js 端到端：prepare → finalize（major 降档 + 未定位引文）', () => {
    const ws = makeWorkspace();
    try {
      const prep = prepareReview({ form: 'ml_conf', target: ws });
      assert.equal(prep.exitCode, EXIT_CODES.OK, String(prep.error));
      assert.equal(prep.status, 'prepared');
      assert.equal(prep.unchanged, false);
      assert.ok(prep.resultPath.endsWith('ml_conf.result.json'));

      const fp1 = fingerprint({ form: 'ml_conf', target: ws });
      assert.equal(fp1.fingerprint, prep.fingerprint);

      const resultPath = join(ws, '.mathlab', 'review', 'ml_conf.result.json');
      writeFileSync(resultPath, JSON.stringify({
        summary: '本文研究最小示例问题，贡献有限，结论超出证据。',
        decision: 'accept',
        defense: '',
        scores: { soundness: 3, presentation: 3, contribution: 2, reproducibility: 2, limitations: 1 },
        strengths: ['结构完整', '语言通顺'],
        issues: [
          {
            severity: 'major', aspect: 'soundness',
            quote: '我们采用线性回归模型，未给出对照实验。', location: '第2节 方法',
            problem: '缺对照实验，结论无法支撑。', suggestion: '补对照组实验。', needs_new_data: true,
          },
          {
            severity: 'minor', aspect: 'contribution',
            quote: '这句话在稿件里根本不存在。', location: '第1节 引言',
            problem: '贡献表述含糊。', suggestion: '明确写出贡献点。', needs_new_data: false,
          },
        ],
        questions: ['为什么没有对照组？'],
        integrity: [],
        confidence: 3,
      }, null, 2), 'utf8');

      const fin = finalizeReview({ form: 'ml_conf', target: ws, result: resultPath });
      assert.equal(fin.exitCode, EXIT_CODES.UNLOCATED_QUOTE, '有未定位引文应返回 3');
      assert.equal(fin.decision, 'accept');
      assert.equal(fin.decisionFinal, 'weak_accept', '有 major 时不能给最高档');
      assert.equal(fin.downgraded.applied, true);
      assert.equal(fin.quotes.total, 2);
      assert.equal(fin.quotes.located, 1);
      assert.equal(fin.quotes.unlocated, 1);
      assert.equal(fin.unlocated, true);

      const report = readFileSync(fin.reportPath, 'utf8');
      assert.ok(report.includes('未定位'), '报告应标注未定位');
      assert.ok(report.includes('这句话在稿件里根本不存在。'), '未定位引文不得被丢弃');
      assert.ok(report.includes('已降档'), '报告应说明降档');
      assert.ok(report.includes('weak_accept'), '报告应给出最终结论');

      // 全部引文可定位时退出码 0
      writeFileSync(resultPath, JSON.stringify({
        summary: '无重大问题。',
        decision: 'accept',
        defense: '',
        scores: { soundness: 4, presentation: 4, contribution: 4, reproducibility: 4, limitations: 3 },
        strengths: ['结构完整'],
        issues: [{
          severity: 'nit', aspect: 'presentation', quote: '本文研究一个最小示例问题，数据来源单一。',
          location: '第1节 引言', problem: '措辞可更精确。', suggestion: '补充数据来源说明。', needs_new_data: false,
        }],
        questions: [],
        integrity: [],
        confidence: 4,
      }, null, 2), 'utf8');
      const fin2 = finalizeReview({ form: 'ml_conf', target: ws, result: resultPath });
      assert.equal(fin2.exitCode, EXIT_CODES.OK, String(fin2.error));
      assert.equal(fin2.downgraded.applied, false);
      assert.equal(fin2.decisionFinal, 'accept');
      assert.equal(fin2.quotes.unlocated, 0);
    } finally {
      rmSync(ws, { recursive: true, force: true });
    }
  });

  test('非法 result → 退出码 2 且不写报告', () => {
    const ws = makeWorkspace();
    try {
      prepareReview({ form: 'cn_thesis', target: ws });
      const bad = join(ws, '.mathlab', 'review', 'bad.json');
      writeFileSync(bad, JSON.stringify({
        summary: 'x', decision: 'accept', scores: { topic: 9 }, strengths: [],
        issues: [], questions: [], integrity: [], confidence: 7,
      }), 'utf8');
      const reportPath = join(ws, '.mathlab', 'review', 'SIMULATED_REVIEW.md');
      rmSync(reportPath, { force: true });

      const fin = finalizeReview({ form: 'cn_thesis', target: ws, result: bad });
      assert.equal(fin.exitCode, EXIT_CODES.INVALID_RESULT);
      assert.ok(fin.errors.length >= 2, '应给出多条校验错误');
      assert.ok(fin.errors.some((e) => e.includes('decision')));
      assert.ok(fin.errors.some((e) => e.includes('scores')));
      assert.equal(existsSync(reportPath), false, '校验失败不得写报告');
    } finally {
      rmSync(ws, { recursive: true, force: true });
    }
  });

  test('未知表 / 缺稿件 → 退出码 1', () => {
    const ws = makeWorkspace();
    try {
      const unknown = prepareReview({ form: 'nope', target: ws });
      assert.equal(unknown.exitCode, EXIT_CODES.INPUT_ERROR);

      const missing = fingerprint({ form: 'cn_thesis', target: join(ws, 'nope') });
      assert.equal(missing.exitCode, EXIT_CODES.INPUT_ERROR);
      assert.equal(missing.fingerprint, null);
    } finally {
      rmSync(ws, { recursive: true, force: true });
    }
  });

  test('稿件在 finalize 全程未被修改', () => {
    const ws = makeWorkspace();
    try {
      const manuscript = join(ws, 'paper', 'main.tex');
      const before = readFileSync(manuscript, 'utf8');
      prepareReview({ form: 'cn_journal', target: ws });
      const resultPath = join(ws, '.mathlab', 'review', 'cn_journal.result.json');
      writeFileSync(resultPath, JSON.stringify({
        summary: '示例。', decision: 'accept', defense: '',
        scores: { innovation: 3, literature: 3, design: 3, evidence: 3, argument: 3, norms: 3 },
        strengths: ['结构完整'],
        issues: [{ severity: 'minor', aspect: 'norms', quote: '实验证明该方法在所有场景下都优越。',
          location: '第3节 结论', problem: '绝对化表述。', suggestion: '限定条件。', needs_new_data: false }],
        questions: [], integrity: [], confidence: 3,
      }), 'utf8');
      finalizeReview({ form: 'cn_journal', target: ws, result: resultPath });
      assert.equal(readFileSync(manuscript, 'utf8'), before, '稿件被改动了');
    } finally {
      rmSync(ws, { recursive: true, force: true });
    }
  });
});

test('forms.json 在磁盘上可被独立解析（不依赖 import 缓存）', () => {
  const raw = JSON.parse(readFileSync(FORMS_JSON, 'utf8'));
  assert.equal(raw.forms.length, 10);
  assert.ok(raw.source.includes('REVIEW-FORMS-FULL.txt'), '应注明来源 dump');
});
