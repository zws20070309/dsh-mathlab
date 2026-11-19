#!/usr/bin/env node
/**
 * scaffold-sections.mjs — 给 assets/templates/ 下的竞赛 LaTeX 模板补章节骨架。
 *
 * 背景：16 个模板的 main.tex 都 `\input{sections/...}`，但仓库里一个 sections/ 都没有，
 * 于是模板无法独立编译（xelatex 首错 `File 'sections/1_restatement.tex' not found`）。
 * 本脚本扫描每个模板 main.tex 的 \input 清单，按引用路径**精确**补出缺失文件。
 *
 * 用法：
 *   node tools-src/scaffold-sections.mjs --dry-run     # 只列出将创建的文件
 *   node tools-src/scaffold-sections.mjs               # 实际创建（已存在的跳过，不覆盖）
 *   node tools-src/scaffold-sections.mjs --template=cumcm,mcm
 *   node tools-src/scaffold-sections.mjs --root=<templates 目录>
 *
 * 退出码：0 = 所有 \input 目标都存在（含本次新建）；1 = 仍有缺失或扫描出错；2 = 参数错误。
 * 零依赖，只用 node: 内置模块。
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = dirname(HERE);
const DEFAULT_TEMPLATES_DIR = join(REPO_ROOT, 'assets', 'templates');

/** 每个模板的语种与附录写法。未登记的模板按 zh 处理。 */
const TEMPLATE_OPTS = {
  // 英文赛道（APMCM / MCM 交英文论文）
  apmcm: { lang: 'en' },
  mcm: { lang: 'en' },
  // 附录由 main.tex 自排「附录」大标题、无 appendices 环境包裹 —— 章节标题必须带星号
  dongsansheng: { lang: 'zh', codeStyle: 'star' },
};

const HEADER = '% 骨架占位（tools-src/scaffold-sections.mjs 生成）—— 正式论文请整段替换本文件内容。';

/** 中文模板的章节正文。key = \input 路径的 basename（去掉 .tex）。 */
const ZH_BODIES = {
  '1_restatement': `\\section{问题重述}

本节复述题目背景与要求，并逐条列出需要解决的问题。`,

  '2_analysis': `\\section{问题分析}

本节按问题编号说明建模思路：先分析问题一的目标与约束，再说明后续问题的递进关系。`,

  '3_assumptions': `\\section{模型假设}

本节列出建模所需的基本假设，并说明每条假设的合理性。

\\begin{enumerate}
  \\item 假设题目所给数据真实可靠。
  \\item 假设建模的时间尺度内外部条件保持稳定。
  \\item 假设对结果影响可忽略的次要因素不计入模型。
\\end{enumerate}`,

  '4_symbols': `\\section{符号说明}

本节统一给出全文使用的符号及其含义。

\\begin{itemize}
  \\item $x_{i}$：第 $i$ 个决策变量。
  \\item $c_{i}$：第 $i$ 项目标系数。
  \\item $f$：目标函数。
  \\item $\\mathbf{A}$：约束矩阵。
  \\item $t$：时间索引。
\\end{itemize}`,

  '5_problem1': `\\section{问题一模型的建立与求解}

本节建立问题一的数学模型，给出求解算法与计算结果。`,

  '6_problem2': `\\section{问题二模型的建立与求解}

本节在问题一的基础上建立问题二的模型，给出求解结果。`,

  '7_problem3': `\\section{问题三模型的建立与求解}

本节建立问题三的模型，给出求解结果与结论。`,

  '8_sensitivity': `\\section{灵敏度分析}

本节对模型中的关键参数做灵敏度分析，说明结果的稳定性与适用范围。`,

  '8_evaluation': `\\section{模型评价与推广}

本节总结模型的优点与不足，并说明可进一步推广的方向。`,

  '9_evaluation': `\\section{模型评价与推广}

本节总结模型的优点与不足，并说明可进一步推广的方向。`,

  // stats（统计建模大赛）：官方结构是 问题描述 / 指标选择 / 数据描述 / 模型建立与检验 /
  // 结果分析解释 / 结论建议，文件名与现象赛不同，故单独登记。
  '1_introduction': `\\section{问题描述}

本节说明研究问题、分析目标与需要回答的具体问题。`,

  '2_method': `\\section{指标选择与模型方法}

本节说明指标选取依据、数据预处理方式与所采用的统计模型。`,

  '3_data': `\\section{数据来源与描述}

本节说明数据来源、样本范围、变量含义与描述性统计结果。`,

  '4_analysis': `\\section{模型建立与求解检验}

本节给出模型的建立过程、参数估计与显著性检验结果。`,

  '5_results': `\\section{结果分析与解释}

本节解释模型结果的实际含义，并讨论其稳健性。`,

  '6_conclusion': `\\section{结论与建议}

本节总结主要结论，并给出面向实际应用的建议。`,
};

/** 英文模板的章节正文。 */
const EN_BODIES = {
  '1_introduction': `\\section{Introduction}

This section restates the problem background, the task, and the overall approach taken in this paper.`,

  '2_assumptions': `\\section{Assumptions and Justifications}

We list the assumptions used throughout the model, each with a short justification.

\\begin{enumerate}
  \\item The data given in the problem statement are reliable.
  \\item External conditions remain stable over the modelling horizon.
  \\item Factors with negligible influence are excluded from the model.
\\end{enumerate}`,

  '3_model_design': `\\section{Model Design}

This section defines the decision variables, the objective function, and the constraints of the model.`,

  '4_solution': `\\section{Solution and Results}

This section presents the solution algorithm together with the numerical results obtained.`,

  '5_sensitivity': `\\section{Sensitivity Analysis}

This section examines how the results respond to changes in the key parameters.`,

  '6_strengths_weaknesses': `\\section{Strengths and Weaknesses}

This section summarises the advantages and the limitations of the proposed model.`,

  '7_conclusions': `\\section{Conclusions}

This section states the main conclusions and outlines possible extensions of the work.`,
};

/** 附录代码章节：verbatim 内只放 ASCII，避免等宽字体缺中日韩字形导致 Missing character。 */
const CODE_BLOCK = `\\begin{verbatim}
# TODO: paste the actual solver code here
\\end{verbatim}`;

function codeBody(star, zh) {
  const title = zh
    ? (star ? '\\section*{附录：程序代码}' : '\\section{程序代码}')
    : '\\section{Program Code}';
  const lead = zh
    ? '本节给出求解所用的完整程序代码。'
    : 'This section contains the complete program code used for the solution.';
  return `${title}\n\n${lead}\n\n${CODE_BLOCK}`;
}

/**
 * 兜底：文件名没有登记时，用文件名本身当章节标题（转义 LaTeX 特殊字符）。
 * 目的只是「不生成错误文件」，语义仍需人工替换。
 */
function fallbackBody(basenameKey) {
  const title = basenameKey
    .replace(/^[0-9]+[_-]?/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/([\\%&#${}])/g, '\\$1')
    .trim() || basenameKey.replace(/([\\%&#${}])/g, '\\$1');
  return `\\section{${title}}\n\n本节内容待补充。`;
}

/** 去掉整行/行尾注释后再扫 \input：注释掉的引用不该被当成缺失。 */
function stripComment(line) {
  let out = '';
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '%' && line[i - 1] !== '\\') break;
    out += ch;
  }
  return out;
}

function scanInputs(texPath) {
  const refs = [];
  const lines = readFileSync(texPath, 'utf8').split(/\r?\n/);
  lines.forEach((raw, idx) => {
    const line = stripComment(raw);
    if (!line.includes('\\input') && !line.includes('\\include')) return;
    const re = /\\(?:input|include)\s*\{([^}]*)\}/g;
    let m;
    while ((m = re.exec(line)) !== null) {
      const ref = m[1].trim();
      if (ref) refs.push({ ref, line: idx + 1 });
    }
  });
  return refs;
}

/** 引用 → 相对模板根的 .tex 文件路径（三种写法统一到这里）。 */
function refToRelPath(ref) {
  let p = ref.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!/\.tex$/i.test(p)) p += '.tex';
  return normalize(p).split(sep).join('/');
}

function isFile(p) {
  return existsSync(p) && statSync(p).isFile();
}

function main(argv) {
  const dryRun = argv.includes('--dry-run');
  const rootArg = argv.find((a) => a.startsWith('--root='));
  const tplArg = argv.find((a) => a.startsWith('--template='));
  const templatesDir = rootArg ? rootArg.slice('--root='.length) : DEFAULT_TEMPLATES_DIR;
  const only = tplArg
    ? tplArg.slice('--template='.length).split(',').map((s) => s.trim()).filter(Boolean)
    : null;

  if (argv.includes('--help') || argv.includes('-h')) {
    console.log('usage: node tools-src/scaffold-sections.mjs [--dry-run] [--template=a,b] [--root=<dir>]');
    return 0;
  }
  if (!existsSync(templatesDir)) {
    console.error(`templates 目录不存在：${templatesDir}`);
    return 2;
  }

  const templates = readdirSync(templatesDir)
    .filter((d) => statSync(join(templatesDir, d)).isDirectory())
    .filter((d) => !only || only.includes(d))
    .sort();

  if (templates.length === 0) {
    console.error('没有匹配到任何模板目录');
    return 2;
  }

  let totalRefs = 0;
  let totalCreated = 0;
  let totalSkipped = 0;
  const stillMissing = [];
  const rows = [];

  for (const name of templates) {
    const tplDir = join(templatesDir, name);
    const mainTex = join(tplDir, 'main.tex');
    if (!isFile(mainTex)) {
      rows.push({ name, refs: 0, created: 0, skipped: 0, note: '无 main.tex，跳过' });
      continue;
    }

    const opts = { lang: 'zh', codeStyle: 'plain', ...(TEMPLATE_OPTS[name] || {}) };
    const zh = opts.lang === 'zh';
    const refs = scanInputs(mainTex);
    let created = 0;
    let skipped = 0;

    for (const { ref } of refs) {
      totalRefs += 1;
      const rel = refToRelPath(ref);
      const abs = join(tplDir, rel);
      if (isFile(abs)) {
        skipped += 1;
        totalSkipped += 1;
        continue;
      }

      const key = rel.split('/').pop().replace(/\.tex$/i, '');
      let body;
      if (/^a_?code$/i.test(key)) {
        body = codeBody(opts.codeStyle === 'star', zh);
      } else if (key.toLowerCase() === 'abstract') {
        body = zh
          ? `\\begin{abstract}\n\n本节为摘要占位：正式论文请写明每个子问题的具名方法、关键数值结果与结论。\n\n\\keywords{关键词1；关键词2；关键词3}\n\n\\end{abstract}`
          : `\\begin{abstract}\n\nThis section is a placeholder: state the named method, the verified numerical result and the conclusion for each sub-problem.\n\n\\begin{keywords}\nKeyword1; Keyword2; Keyword3\n\\end{keywords}\n\n\\end{abstract}`;
      } else {
        const table = zh ? ZH_BODIES : EN_BODIES;
        body = table[key] || fallbackBody(key);
      }

      if (dryRun) {
        console.log(`[dry-run] ${name}/${rel}`);
      } else {
        mkdirSync(dirname(abs), { recursive: true });
        writeFileSync(abs, `${HEADER}\n\n${body}\n`, 'utf8');
        console.log(`[create]  ${name}/${rel}`);
      }
      created += 1;
      totalCreated += 1;
    }

    // 重新核对：dry-run 不写盘，所以「创建」只计入将创建的数量
    const missingAfter = refs.filter(({ ref }) => !isFile(join(tplDir, refToRelPath(ref)))).length;
    if (!dryRun) {
      for (const { ref } of refs) {
        if (!isFile(join(tplDir, refToRelPath(ref)))) {
          stillMissing.push(`${name}: ${ref}`);
        }
      }
    }
    rows.push({ name, refs: refs.length, created, skipped, missing: missingAfter, lang: opts.lang });
  }

  console.log('');
  const pad = (s, n) => String(s).padEnd(n);
  console.log(`${pad('模板', 20)}${pad('\\input', 8)}${pad(dryRun ? '将创建' : '新建', 8)}${pad('已存在', 8)}${pad('仍缺失', 8)}语种`);
  for (const r of rows) {
    console.log(
      `${pad(r.name, 20)}${pad(r.refs, 8)}${pad(r.created, 8)}${pad(r.skipped, 8)}${pad(r.missing ?? '-', 8)}${r.lang || ''}`,
    );
  }
  console.log('');
  console.log(
    `合计：\input 引用 ${totalRefs} 条；${dryRun ? '将创建' : '新建'} ${totalCreated}；已存在跳过 ${totalSkipped}；` +
      `剩余缺失 ${dryRun ? '(dry-run 不判定)' : stillMissing.length}`,
  );
  if (stillMissing.length) {
    console.error('仍有缺失：');
    stillMissing.forEach((s) => console.error(`  ${s}`));
    return 1;
  }
  return 0;
}

process.exitCode = main(process.argv.slice(2));
