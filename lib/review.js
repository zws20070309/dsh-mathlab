/**
 * lib/review.js — 模拟审稿的宿主接口（薄封装）
 *
 * 职责边界（与 tools/simulated_review.py 一致）：
 *   本模块**不生成任何审稿意见**，只把 CLI 的两阶段能力暴露成 ESM 函数：
 *     prepareReview  → 选表 + 构任务包 + 算指纹（指纹未变返回 unchanged）
 *     finalizeReview → 校验 Agent 产出的 result JSON + 引文逐字回查 + 降档 + 出只读报告
 *   真正的评审内容由 DSH 主 Agent 阅读稿件后写出 result JSON 提供。
 *
 * 退出码语义（CLI 原样透传，见 `exitCodes`）：
 *   0  成功（prepare / unchanged / finalize 且引文全部定位或仅空白差异）
 *   1  输入错误（找不到稿件、未知评审表、--result 不存在或 JSON 非法）
 *   2  结构化结果校验失败（不写报告）
 *   3  finalize 完成但存在未定位引文（报告已写出，对应条目标注「未定位」）
 *
 * 约定：除进程无法启动（找不到 python / 脚本缺失）外**不抛异常**，
 *       一律返回 { ok, exitCode, ...payload }，由调用方按 exitCode 决定 UI 表现。
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
/** 插件根目录（lib/ 的上一级） */
export const PLUGIN_ROOT = resolve(HERE, '..');
/** Python CLI 绝对路径 */
export const CLI_PATH = join(PLUGIN_ROOT, 'tools', 'simulated_review.py');
/** 评审表清单绝对路径 */
export const FORMS_PATH = join(PLUGIN_ROOT, 'assets', 'review-forms', 'forms.json');

/** 10 张评审表 id（与 forms.json 的 formIds 一致，仅用于调用前校验） */
export const FORM_IDS = Object.freeze([
  'cn_thesis',
  'cn_journal',
  'cn_journal_hum',
  'en_journal',
  'ml_conf',
  'en_conf',
  'nature',
  'cn_course',
  'cn_proposal',
  'cn_review',
]);

/** 退出码语义 */
export const EXIT_CODES = Object.freeze({
  OK: 0,
  INPUT_ERROR: 1,
  INVALID_RESULT: 2,
  UNLOCATED_QUOTE: 3,
});

/** 默认超时（毫秒）：稿件统计与渲染都在本地，只留一份保守预算 */
const DEFAULT_TIMEOUT_MS = 120_000;

let cachedForms = null;

function readForms() {
  if (cachedForms) return cachedForms;
  if (!existsSync(FORMS_PATH)) {
    throw new Error(`缺少评审表清单：${FORMS_PATH}`);
  }
  const doc = JSON.parse(readFileSync(FORMS_PATH, 'utf8'));
  if (!Array.isArray(doc.forms) || doc.forms.length !== FORM_IDS.length) {
    throw new Error(`评审表清单应有 ${FORM_IDS.length} 张表，实际 ${doc.forms?.length ?? 0}`);
  }
  cachedForms = doc;
  return doc;
}

/**
 * 读取全部评审表。
 * @returns {{version:number, source:string, formIds:string[], constants:object, forms:object[]}}
 */
export function loadForms() {
  // 返回深拷贝，避免调用方改动污染缓存
  return JSON.parse(JSON.stringify(readForms()));
}

/** 10 张表 id 列表（从 forms.json 读取，权威来源） */
export function formIds() {
  return [...readForms().formIds];
}

/**
 * 取一张表。
 * @param {string} id
 * @returns {object|null} 找不到返回 null
 */
export function getForm(id) {
  return readForms().forms.find((f) => f.id === id) ?? null;
}

/** 13 条评审规则原文（来自 REVIEW-PROMPT.txt） */
export function rules() {
  return [...(readForms().constants?.rules ?? [])];
}

/**
 * 解析 python 解释器：显式入参 > 环境变量 > 平台默认。
 * @param {{python?:string}} [options]
 * @returns {string}
 */
export function resolvePython(options = {}) {
  const explicit = options.python || process.env.DSH_MATHLAB_PYTHON || process.env.MATHLAB_PYTHON;
  if (explicit) return explicit;
  return process.platform === 'win32' ? 'python' : 'python3';
}

/**
 * 直接调用 CLI（底层入口）。stdout 按 UTF-8 解析为 JSON（传了 --json 时）。
 * @param {string[]} argv 传给脚本的参数
 * @param {{python?:string, cwd?:string, timeoutMs?:number, json?:boolean}} [options]
 */
export function runCli(argv, options = {}) {
  const { python, cwd = PLUGIN_ROOT, timeoutMs = DEFAULT_TIMEOUT_MS, json = true } = options;
  if (!existsSync(CLI_PATH)) {
    return { ok: false, exitCode: EXIT_CODES.INPUT_ERROR, data: null, stdout: '', stderr: `缺少 CLI：${CLI_PATH}` };
  }
  const args = [CLI_PATH, ...argv];
  if (json) args.push('--json');
  const child = spawnSync(resolvePython(options), args, {
    cwd,
    encoding: 'utf8',
    timeout: timeoutMs,
    windowsHide: true,
    env: { ...process.env, PYTHONUTF8: '1', PYTHONIOENCODING: 'utf-8' },
  });
  const exitCode = typeof child.status === 'number' ? child.status : -1;
  const stdout = child.stdout ?? '';
  const stderr = child.stderr ?? '';
  let data = null;
  if (json && stdout.trim()) {
    try {
      data = JSON.parse(stdout);
    } catch {
      data = null;
    }
  }
  return {
    ok: exitCode === EXIT_CODES.OK,
    exitCode,
    data,
    stdout,
    stderr,
    error: child.error ? String(child.error.message || child.error) : null,
  };
}

/**
 * 计算稿件指纹（不含任何审稿意见）。稿件或 focus 变了指纹才变。
 * @param {{form:string, target:string, focus?:string, python?:string, cwd?:string}} params
 * @returns {{ok:boolean, exitCode:number, fingerprint?:string, error?:string|null}}
 */
export function fingerprint(params) {
  const { form, target, focus, ...rest } = params ?? {};
  if (!form || !target) {
    return { ok: false, exitCode: EXIT_CODES.INPUT_ERROR, error: '需要 form 与 target' };
  }
  const argv = ['--form', form, '--target', target, '--fingerprint'];
  if (focus) argv.push('--focus', focus);
  const result = runCli(argv, rest);
  return {
    ok: result.ok,
    exitCode: result.exitCode,
    fingerprint: result.data?.fingerprint ?? null,
    error: result.data?.error ?? result.error ?? null,
    stderr: result.stderr,
  };
}

/**
 * prepare：选表 + 构任务包 + 写 state.json。
 * 指纹与上次一致且未 force 时返回 status='unchanged'（退出码仍是 0）。
 * @param {{form:string, target:string, focus?:string, force?:boolean, python?:string, cwd?:string, timeoutMs?:number}} params
 */
export function prepareReview(params) {
  const { form, target, focus, force, ...rest } = params ?? {};
  if (!form || !target) {
    return { ok: false, exitCode: EXIT_CODES.INPUT_ERROR, status: 'error', error: '需要 form 与 target', data: null };
  }
  if (!FORM_IDS.includes(form)) {
    return { ok: false, exitCode: EXIT_CODES.INPUT_ERROR, status: 'error', error: `未知评审表 ${form}`, data: null };
  }
  const argv = ['--form', form, '--target', target];
  if (focus) argv.push('--focus', focus);
  if (force) argv.push('--force');
  const result = runCli(argv, rest);
  return {
    ok: result.ok,
    exitCode: result.exitCode,
    status: result.data?.status ?? 'error',
    unchanged: result.data?.status === 'unchanged',
    fingerprint: result.data?.fingerprint ?? null,
    taskPath: result.data?.taskPath ?? null,
    statePath: result.data?.statePath ?? null,
    resultPath: result.data?.resultPath ?? null,
    facts: result.data?.facts ?? [],
    error: result.data?.error ?? result.error ?? null,
    data: result.data,
    stderr: result.stderr,
  };
}

/**
 * finalize：校验 Agent 产出的 result JSON → 引文逐字回查 → 降档 → 写只读报告。
 * 退出码 0 = 全部定位；2 = 校验失败（无报告）；3 = 有未定位引文（报告已写出、条目已标注）。
 * @param {{form:string, target:string, result:string, focus?:string, out?:string, python?:string, cwd?:string, timeoutMs?:number}} params
 */
export function finalizeReview(params) {
  const { form, target, result, focus, out, ...rest } = params ?? {};
  if (!form || !target || !result) {
    return { ok: false, exitCode: EXIT_CODES.INPUT_ERROR, status: 'error', error: '需要 form、target 与 result', data: null };
  }
  const argv = ['--form', form, '--target', target, '--result', result];
  if (focus) argv.push('--focus', focus);
  if (out) argv.push('--out', out);
  const run = runCli(argv, rest);
  const data = run.data;
  return {
    ok: run.ok,
    exitCode: run.exitCode,
    status: data?.status ?? 'error',
    reportPath: data?.reportPath ?? null,
    decision: data?.decision ?? null,
    decisionFinal: data?.decisionFinal ?? data?.decision ?? null,
    downgraded: data?.downgraded ?? null,
    counts: data?.counts ?? null,
    quotes: data?.quotes ?? null,
    warnings: data?.warnings ?? [],
    errors: data?.errors ?? [],
    unlocated: (data?.quotes?.unlocated ?? 0) > 0,
    error: data?.error ?? run.error ?? null,
    data,
    stderr: run.stderr,
  };
}

/** 列出 10 张表（含 criteria/decisions 数量），供 UI 选表 */
export function listForms() {
  return readForms().forms.map((f) => ({
    id: f.id,
    title: f.title,
    label: f.label,
    reviewer: f.reviewer,
    description: f.description,
    asked: f.asked,
    defense: f.defense,
    criteria: f.criteria.length,
    decisions: f.decisions.length,
    positive: [...f.positive],
  }));
}

/** 模块常量（MAX_ISSUES / DOC_LIMIT / REPORT_NAME / INEXACT 等） */
export function constants() {
  return JSON.parse(JSON.stringify(readForms().constants ?? {}));
}

export default {
  FORM_IDS,
  EXIT_CODES,
  PLUGIN_ROOT,
  CLI_PATH,
  FORMS_PATH,
  loadForms,
  formIds,
  getForm,
  rules,
  listForms,
  constants,
  resolvePython,
  runCli,
  fingerprint,
  prepareReview,
  finalizeReview,
};
