import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runGate, checkBrief } from '../lib/gates.js';

function freshWs() {
  return mkdtempSync(join(tmpdir(), 'brief-'));
}

// 1) 没有 BRIEF → 任何正式步骤都应被阻断
const w1 = freshWs();
for (const step of ['prob-analysis', 'coding', 'paper']) {
  const r = await runGate(step, w1, { writeState: false });
  console.log(
    `[无BRIEF] ${step.padEnd(14)} pass=${String(r.pass).padEnd(5)} blockingSkips=${r.summary.blockingSkips} reason=${(r.summary.statusReason ?? '').slice(0, 48)}`,
  );
}

// 2) 缺字段 → 阻断
const w2 = freshWs();
mkdirSync(join(w2, '.mathlab'), { recursive: true });
writeFileSync(join(w2, '.mathlab', 'BRIEF.json'), JSON.stringify({ competition: 'cumcm' }));
const b2 = checkBrief(w2);
console.log('\n[缺字段] ok=' + b2.ok, '| missing:', b2.missing.join(','));

// 3) 非法枚举值 → 阻断
const w3 = freshWs();
mkdirSync(join(w3, '.mathlab'), { recursive: true });
writeFileSync(
  join(w3, '.mathlab', 'BRIEF.json'),
  JSON.stringify({
    competition: 'cumcm',
    paperLanguage: 'zh',
    flowchartEngine: 'powerpoint', // 非法
    maxPages: 30,
    decidedBy: 'user',
  }),
);
const b3 = checkBrief(w3);
console.log('[非法值] ok=' + b3.ok, '| bad:', b3.badValues.join(';'));

// 4) 完整 BRIEF → 放行到真检查（检查器会因缺产物而 needs-input，但不是被 intake 拦）
const w4 = freshWs();
mkdirSync(join(w4, '.mathlab'), { recursive: true });
writeFileSync(
  join(w4, '.mathlab', 'BRIEF.json'),
  JSON.stringify({
    competition: 'cumcm',
    paperLanguage: 'zh',
    flowchartEngine: 'drawio',
    maxPages: 30,
    existingArtifacts: [],
    simulatedReview: true,
    decidedBy: 'user',
  }),
);
const b4 = checkBrief(w4);
const r4 = await runGate('paper', w4, { writeState: false });
console.log('\n[完整BRIEF] checkBrief ok=' + b4.ok);
console.log(
  '            runGate pass=' + r4.pass,
  '| 不再被 intake 拦:',
  !(r4.summary.statusReason ?? '').includes('需求确认'),
);
console.log('            statusReason:', (r4.summary.statusReason ?? '').slice(0, 60));

// 5) intake 步自己不该被自己拦
const r5 = await runGate('intake', freshWs(), { writeState: false });
console.log('\n[intake自检] pass=' + r5.pass, '（intake 无 checker，结果为 skipped 属预期）');
