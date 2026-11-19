import { readFileSync } from 'node:fs';

const dir = '<home>\\.dsh\\compaction-spine\\shadow\\session-f13a650a-9cfb-4f0e-8168-f6e568574d43';
const f = dir + '\\official-1795003956811-4247acca.txt';
const lines = readFileSync(f, 'utf8').split('\n').filter(Boolean);

// 找 paper-figure-html 的详细内容：模板名、风格、html_pdf_check.py
const keys = ['tpl_arch', 'themes.css', 'html_pdf_check', 'paper-figure-html', '黑白线稿', 'flowchart_engine'];
for (const key of keys) {
  console.log(`\n\n########## ${key} ##########`);
  let shown = 0;
  for (const l of lines) {
    if (!l.includes(key)) continue;
    if (l.length < 200) continue;
    const raw = l.replace(/\\r\\n/g, '\n').replace(/\\n/g, '\n').replace(/\\"/g, '"');
    const i = raw.indexOf(key);
    console.log(raw.slice(Math.max(0, i - 700), i + 1400));
    if (++shown >= 2) break;
  }
  if (!shown) console.log('(无命中)');
}
