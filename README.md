# dsh-mathlab

数学建模全流程 DSH 插件。把「赛题分析 → 建模求解 → 编程实现 → 数据图 → 流程架构图 → 竞赛论文 → 编译合规」七步固化成可执行的工作流，每一步都带**质检器**和**判据文档**，不靠模型自觉。

> 状态：**脚手架已就位，功能未实现**（v0.1.0）。

---

## 这个插件解决什么

做数学建模竞赛（MathorCup / 国赛 / 美赛 / 华为杯 / 统计建模 / 五一杯 …）时，最容易出问题的不是"想不出模型"，而是：

| 痛点 | 本插件的对策 |
|---|---|
| 图表丑、坐标轴没单位、数据贴边 | `plot_utils` + 6 套配方 + `figure_check` 21 条硬规则 |
| 论文写得像实验日志、自我否定 | `writing_rules` + `error_prevention`（119 KB）+ AI 味检测 |
| LaTeX 编译不过、浮动体乱跑 | `compile_utils` + `tex_compile_fixes` + 3 遍编译闸 |
| 结果和正文对不上、数字前后矛盾 | `results_consistency_check` + `facts_audit` + `logic_audit` |
| 提交格式违规被取消资格 | 13 个竞赛模板 + `submission_check` + `cumcm_2026_format` |
| 不知道"好"的标准是什么 | 14 份判据文档 + 10 张模拟评审表 |

---

## 七步流水线

```
① 赛题分析       comp-prob-analysis   → PROBLEM_ANALYSIS.md / DATA_FACTS.json
② 建模求解       comp-modeling        → MODELING_REPORT.md / CROSS_PROBLEM_LEDGER.json
③ 编程实现       comp-code            → code/ + RESULTS.md
④ 数据图         paper-figure         → figures/ + latex_includes.tex
⑤ 流程架构图     paper-figure-html    → figures/*.pdf
⑥ 竞赛论文       comp-paper-zh / -en  → paper/main.tex
⑦ 编译合规       comp-compile-zh / -en → paper/main.pdf + 提交包
```

每一步的输入输出、质检项、允许修改的文件范围都写死，不靠 prompt 约束。

---

## 目录结构

```
dsh-mathlab/
├── lib/                    # 宿主半 + 浏览器半
│   ├── index.js            # 插件本体（工具注册、工作流引擎挂接）
│   ├── client.js           # 浏览器半（工作台 UI）
│   ├── preset.js           # agent 预设
│   └── roster.js           # 角色编制
├── presets/                # DSH 预设补丁
│   └── mathlab.patch.yml
├── skills/                 # 七步 skill（每步一个目录，含 SKILL.md）
├── tools/                  # 27 个质检器（Python / Shell）
├── assets/
│   ├── recipes/            # 6 套图表配方（basic/academic/advanced/competition/empirical）
│   ├── rules/              # 14 份判据文档
│   ├── scripts/            # plot_utils.py / compile_utils.sh 等执行器
│   └── templates/          # 13 个竞赛 LaTeX 模板
├── locale/                 # zh.json / en.json
├── docs/                   # 设计文档、逆向记录、贡献指南
├── test/                   # node --test
├── cordis.patch.yml        # 插件注册
└── package.json
```

---

## 设计原则

1. **闸优先于 prompt**。能用脚本判定的绝不用自然语言约束。
2. **判据可读**。每份规则文档都是给人看的 Markdown，不是加密的。
3. **失败要说话**。质检器退出码非 0 就阻断，不允许"警告一下继续跑"。
4. **不编数据**。`facts_audit` + `results_consistency_check` 交叉核对正文与结果 JSON。
5. **模拟评审只读**。只出报告，不改稿。

---

## 开发

```bash
git clone https://github.com/zws20070309/dsh-mathlab.git
cd dsh-mathlab
pnpm install
pnpm test
```

---

## 许可

MIT
