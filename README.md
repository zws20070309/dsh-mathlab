# dsh-mathlab

数学建模全流程 DSH 插件。把「赛题分析 → 建模求解 → 编程实现 → 数据图 → 流程架构图 → 竞赛论文 → 编译合规」七步固化成可执行工作流，每一步都带**真实可执行的质检脚本**和**判据文档**——判定靠脚本退出码，不靠模型自觉。

装上之后你得到三样东西：

| 层 | 落地 | 你能看到什么 |
|---|---|---|
| **agent 预设** `mathlab` | `presets/mathlab.patch.yml` | 会话里切换「数学建模」预设，七步作业说明按需加载 |
| **宿主半** | `lib/gates.js` / `lib/review.js` | 按步跑 48 个质检脚本、两阶段模拟评审（都是本地脚本，零联网零密钥） |
| **浏览器半** | `lib/client.js` | 侧栏「数学建模」工作台：七步进度 + 每步质检灯 + 评审状态 |

---

## 1. 安装

### 1.1 前置

| 依赖 | 用来干嘛 | 没有会怎样 |
|---|---|---|
| Node.js ≥ 18 | 宿主半与工作台 | 装了也起不来 |
| Python ≥ 3.10 | 46 个 `.py` 质检脚本、`plot_utils` 出图 | 这些脚本一律报「不可用」，**不算通过** |
| Git Bash（Windows）| 5 个 `.sh` 质检脚本 | 同上（系统自带 `system32\bash.exe` 是 WSL relay，跑不了） |
| XeLaTeX | 第 7 步编译 | 只能到「源码已质检」，出不了 PDF |

Python 解释器可用环境变量覆盖：`DSH_MATHLAB_PYTHON` 或 `MATHLAB_PYTHON`；都不设时用 `python`（Windows）/ `python3`（其他）。

### 1.2 克隆并装进 DSH

```bash
git clone https://github.com/zws20070309/dsh-mathlab.git
cd dsh-mathlab
pnpm install          # 本包零运行时依赖，这步只是把 pnpm-lock 落齐
node --test test/*.test.mjs   # 先自检：全绿再装
```

然后用下面任一种方式把本仓库挂进 DSH：

- **界面**：`插件 → 已安装 → 添加插件`，填本仓库目录的绝对路径。
- **配置**：在 profile 的 `cordis.patch.yml` 里加一条（`<DSH_HOME>` 默认 `%USERPROFILE%\.dsh`）：

  ```yaml
  - insert:
      - id: dsh-mathlab
        name: '@zws/dsh-mathlab'
  ```

安装后**完全退出并重启 DSH**——DSH 的 HMR 默认不监听插件目录。

### 1.3 启用 mathlab 预设

重启后在会话的预设选择器里选「数学建模」。该预设基于官方 PTC 底子，只改三处：身份/语言段、persona 作业说明、新增本插件一行（`plugins` 24 → 25）。

> 装完不想动预设也不影响：七步的 SKILL.md 与全部质检脚本都在包里，手动 `skills/<step>/SKILL.md` 照样能走。

---

## 2. 七步怎么走

```
① 赛题分析     mathlab-prob-analysis   → PROBLEM_ANALYSIS.md / DATA_FACTS.json / SUBMISSION_SPEC.json
② 建模求解     mathlab-modeling        → MODELING_REPORT.md / CROSS_PROBLEM_LEDGER.json
③ 编程实现     mathlab-coding          → code/main.py / RESULTS.md / CAPABILITY_VERDICT.json
④ 数据图       mathlab-figure          → figures/*.pdf / figures/latex_includes.tex
⑤ 流程架构图   mathlab-diagram         → figures/*.drawio 或 TikZ
⑥ 竞赛论文     mathlab-paper           → paper/main.tex
⑦ 编译合规     mathlab-compile         → paper/main.pdf + 提交包
```

另有两个可选步骤（不在七步里）：
- `review` → `mathlab-review`：模拟审稿，只出报告不改稿。
- `verify` → `mathlab-verify`：交付前按用户原始要求逐条核对，出 PASS / FAIL / NA + `file:line` 证据。

**每步开始前先用 `skill` 工具加载该步的 `skills/<step>/SKILL.md`**——输入清单、声明产出、质检项、失败处理、禁止项都写在那里面。sk​ill 名以上表为准（`mathlab-*`），与各 SKILL.md frontmatter 的 `name` 字段逐字一致。

每一步的判定标准只有一条：**该步质检脚本的真实退出码为 0**。

| 退出码 | 含义 | 怎么办 |
|---:|---|---|
| 0 | 通过 | 继续 |
| 1 | 有必修项 | 修完重跑，不许往下走 |
| 2 | 多数脚本 = 「跳过/证据不足」 | **不算通过**，先补输入 |
| 3 | 检查器不可用（缺配套脚本/缺 Python） | **不算通过**，先装环境（见 §4） |

`unavailable` / `没执行` / `执行了没看输出` / `只有警告` 一律不是 `pass`——`lib/gates.js` 的 `runGate` 把这条写进了 pass 判定：**无 fail、无 error、无有效 unavailable、无 warn、无阻断性 skip、该步声明产物至少存在一个、且阻断闸不是全靠 mutating 跳过**，才 `pass: true`。逐条含义与代码位置见 §3.1。

---

## 3. 质检怎么跑

### 3.1 跑一步（推荐入口）

```js
import { runGate, probeToolchain } from './lib/gates.js';

// 先看本机工具链，避免每次编译白跑一轮 latexmk
console.log(probeToolchain());
// → { latexmk, xelatex, perl, bash, python, platform }

const r = await runGate('figure', '/path/to/workspace');
console.log(r.pass, r.summary);
// r.pass     = 下面「pass 判定」四条同时成立
// r.summary  = { step, total, pass, fail, warn, skipped, unavailable,
//                effectiveUnavailable, structurallyUnavailable, error,
//                blockingFailures, blockingSkips, mutatingSkipped,
//                blockingAllMutatingSkipped,
//                artifacts:{present,missing,hasAny},
//                requiresAction, missingArtifacts, exempted, structural, statusReason }
// r.stateFile / r.stateWritten / r.stateWriteError —— 见 §3.4
for (const item of r.results) {
  console.log(item.name, item.status, item.code, item.skipClass, item.command);
}
```

#### `pass` 判定（四条同时成立，缺一不可）

| # | 条件 | 代码位置 |
|---|---|---|
| ① | 无 `fail`、无 `error`、**无有效 `unavailable`**、**无 `warn`** | `lib/gates.js:1362` |
| ② | 无**阻断型** skip（`skipClass === 'needs-input'` 且无用户豁免） | `:1364` |
| ③ | 该步声明产物**至少存在一个**（或用 `exemptions` 整步豁免） | `:1366` |
| ④ | 阻断闸不是「全靠 mutating 被跳过」得来的绿点 | `:1368` |

> **脚本 `rc=0` 只证明「脚本跑完没闹」，不证明「这一步做完了」。**
> 典型反例：`data_profile.py` 无数据时也退 0（它的语义就是「建档成功，含无数据」），
> 那不等于赛题分析已完成。所以条件 ③ 单独存在，且产物在**跑检查器之前**采样——
> 否则会变成「脚本自己产出自己的证据」。

「有效 `unavailable`」= `unavailable` 里**排除结构性不可执行项**。结构性项（库模块、
写盘工具、分组冲突）永远不可能 pass，也不该让整步永红——恒红的闸会被无视，所以单列在
`summary.structural` 里：可见、但不阻断。

#### `skipped` 分两类（混起来就是「什么都没查也算通过」）

| `skipClass` | 含义 | 阻断 | 进 `requiresAction` |
|---|---|---|---|
| `not-applicable` | 该检查器在本步本质上不适用（单问项目跑跨问检查之类），或调用方显式豁免 | 否 | 否 |
| `needs-input` | 缺输入 / 缺产物 / 缺配套文件 / 脚本不可调用。**默认值** | **是** | **是** |

豁免必须留痕：`exemptions: [{checker, reason, by}]` 会原样进 `summary.exempted`，
`checker:'*'` 表示整步豁免。

#### `warn` 状态（新增）

某些脚本把 `rc=2` 用作「**真跑过、但有警告项**」，例如 `facts_audit.py --stage paper`
（正文数值能溯源但有可疑项）。这是第三种语义，既不是 `pass` 也不是 `skipped`：

| 状态 | 语义 | 灯色 | 进 `requiresAction` | 写进 state.json |
|---|---|---|---|---|
| `pass` | 干净通过 | 绿 | 否 | `passed`（仅当整步 pass） |
| `warn` | 真跑过，仅警告项 | **黄（不给绿）** | **是** | **`pending`**（不是 `passed`） |
| `skipped` | 没查（见上表两类） | 黄 | 仅 needs-input | `pending` |
| `unavailable` | 检查器跑不成 | 黄 | 有效项才进 | `pending` |
| `fail` | 有必修项 | 红 | 是 | `failed` |
| `error` | 执行出错（超时/抛错） | 红 | 是 | `failed` |

**「不可用 ≠ 通过」适用于以上所有非 `pass` 状态。** 有警告就不是干净通过。

`runGate(step, workspace, opts)` 的常用选项：

| 选项 | 作用 |
|---|---|
| `only: ['figure_check.sh']` | 只跑指定的几条（按 `name` 或 `script` 匹配） |
| `blockingOnly: true` | 只跑阻断项 |
| `provisionUtils: false` | 关闭 `_utils/` 自动投放（见 §3.3） |
| `includeMutating: true` | 连会改写工作区文件的闸也跑（默认跳过，见条件 ④） |
| `writeState: false` | **不写 `.mathlab/state.json`**（默认 `true`，见 §3.4）。做实验/试跑时用 |
| `exemptions: [{checker:'*', reason, by}]` | 显式豁免，**会在 summary 里留痕** |
| `timeoutMs` / `env` | 单条超时与子进程环境变量 |
| `runner` | 注入假 runner 做单测，不真起子进程 |

> ⚠️ `runGate` **默认会写** `<workspace>/.mathlab/state.json`（§3.4 是唯一写入方）。
> 只想看结果不落盘就传 `writeState: false`；写失败不抛异常，但要检查
> `r.stateWritten === false` 与 `r.stateWriteError`。

### 3.2 跑一条

```js
import { runChecker } from './lib/gates.js';
const r = await runChecker('figure_check.sh', workspace);
// r = { name, script, status, code, statusReason, stdout, stderr, command, cwd,
//       durationMs, truncated, provision, warnings,
//       skipClass?, needsInput?, structural?, exemption? }
```

`skipClass` / `needsInput` / `structural` / `exemption` **只在相关情形下出现**——
它们是 `runGate` 的标注，不是 `runChecker` 的恒定字段：

- `skipClass` + `needsInput`：`status === 'skipped'` 时（`runGate` 里才有；裸调 `runChecker` 不标注）
- `structural: true`：`unavailable` 且该 spec 属结构性不可执行（不阻断）
- `exemption: {reason, by}`：该 skip 被调用方显式豁免

所以「这条跳过要不要管」不能只看 `status`，必须看 `skipClass`。

也可以直接命令行跑单个脚本（脚本都在 `tools/`）：

```bash
cd <工作区根> && bash <插件目录>/tools/figure_check.sh
python <插件目录>/tools/results_consistency_check.py --root .
```

### 3.3 `_utils/` 部署约定（重要，必须读）

三种脚本对目录布局有**硬要求**，不能靠 `PYTHONPATH` 糊过去：

1. `plot_utils.py` / `stats_utils.py` 的文档字符串写的是 `from _utils.plot_utils import ...`——**要有一个名为 `_utils` 的包目录**。
2. `plot_utils.py` 在运行时 `import tex_layout`（同目录），`compile_utils.sh` 用 `dirname $0` 找 5 个同目录 `.py`——**这批发图/编译脚本必须同目录**。
3. `figure_check.sh` / `tikz_check.sh` / `compile_check.sh` 按 **cwd 相对路径** `_utils/<module>.py` 找配套检查脚本。

**本插件采用的约定（一条规则，三处都满足）：**

> 工作区根建一个 `_utils/` 目录，把插件的 `assets/scripts/` 装进去；`PYTHONPATH` 指向**工作区根**（不是 `_utils/` 本身）。

```bash
cd <工作区根>
mkdir -p _utils
cp <插件目录>/assets/scripts/*.py <插件目录>/assets/scripts/*.sh _utils/
# 编译步额外需要这一个（compile_utils.sh 同目录查找）
cp <插件目录>/tools/modeling_tex_policy.py _utils/

export PYTHONPATH="$PWD"     # ← 关键：让 from _utils.plot_utils 能解析
```

此时三件事同时成立（均为实测）：

| 用法 | 结果 |
|---|---|
| `from _utils.plot_utils import setup_style, save_fig, PALETTE` | OK（`PYTHONPATH=<ws根>`） |
| `bash _utils/compile_utils.sh paper` | 找到同目录 5 个 `.py`，正常跑完 |
| `figure_check.sh` 找 `_utils/figure_text_budget.py` 等 | 找到，进真实判据 |

**配套检查脚本由闸自动投放，不用手工拷。** `lib/gates.js` 的 `runChecker` 在执行这些脚本前，会把 spec 里 `requiresUtils` 列的模块从 `tools/` 投放到 `<workspace>/_utils/`，规则是：

- 不存在 → 拷进去（记 `action: 'copied'`）；
- 已存在且内容相同 → 直接用，不写盘（`already-identical`）；
- 已存在但内容不同 → **不覆盖**，记 warning，改用工作区版本（尊重你改过的版本）；
- 工作区不可写 → 结果标 `unavailable`，**绝不当 pass**。

自动投放的模块：`figure_text_budget.py`、`figure_manifest.py`、`recipe_audit.py`（figure 步）；`tikz_palette_check.py`、`tikz_structure_check.py`（diagram 步）。**`assets/scripts/` 那批不自动投放**——它们是发图/编译工具链，位置由你自己定（见上面的约定）。

> 为什么不把 `assets/scripts/` 直接改名成 `_utils/`：那会把「插件的素材目录」和「用户工作区的运行目录」合成一个概念，用户改一个 `plot_utils.py` 就改了插件本体；而且仓库里出现 `_utils/` 会让人误以为工作区在这里。

### 3.4 工作台读什么 / 谁写它

工作台是**只读**的，只读工作区里的两个东西，不猜任何状态：

```
<workspace>/.mathlab/state.json      # 七步状态 + 每步质检灯   ← runGate 写
<workspace>/.mathlab/review/         # 评审真实产物            ← simulated_review.py 写
    <form>.state.json                #   稿件指纹与 prepare 记录
    <form>.result.json               #   Agent 写的结构化结果
    SIMULATED_REVIEW.md              #   finalize 写出的报告
```

#### `state.json` 的唯一写入方是 `runGate`

**`runGate(step, workspace)` 默认会把本次结果并进 `<workspace>/.mathlab/state.json`**
（`writeState: true`）。工作台自己一个字都不写——它只渲染这个文件。

| 问题 | 答案 |
|---|---|
| 谁写 `state.json` | `lib/gates.js` 的 `runGate` → `writeStepState()`（`lib/gates.js:1163`） |
| 什么时候写 | 每次 `runGate` 结束时。传 `writeState: false` 可关闭 |
| 写什么 | **只增改本步**，其它步原样保留（跨步累积，不清空历史） |
| `only` 局部跑 | 只更新跑到的条目，没跑的保留原值（不留「假 unknown」） |
| 怎么保证不写坏 | 原子写：同目录 `tmp` + `rename` |
| 写失败怎么办 | **不抛异常、不影响本次检查结论**；`r.stateWritten === false` 且 `r.stateWriteError` 有话 |
| 也导出了吗 | `writeStepState` 与 `stepArtifacts` 都有具名导出，可单独调用 |

所以「装配顺序」是：先跑闸 → 闸把结果写进 `state.json` → 打开工作台就看到进度与灯。
**没跑过闸就没有 `state.json`，面板显示「七步都没开始」**——这是如实反映，
不是「没人写」。要初始化一个工作区，跑任意一步闸即可。

```js
const r = await runGate('figure', ws);          // 内部已写 state.json
console.log(r.stateFile, r.stateWritten);       // 落点与是否写成功

// 只想试跑、不污染工作区：
const dry = await runGate('figure', ws, { writeState: false });
console.log(dry.stateWritten);                  // false
```

`state.json` 的格式（`version: 1`，由 `writeStepState` 产出）：

```json
{
  "version": 1,
  "steps": {
    "figure": {
      "status": "passed",
      "outputs": ["figures/latex_includes.tex"],
      "gate": {
        "pass": true,
        "at": "2026-11-18T12:00:00Z",
        "results": [
          { "name": "figure_check.sh", "status": "pass", "code": 0 },
          { "name": "figure_pdf_quality_check.py", "status": "pass", "code": 0 }
        ],
        "scope": 8,
        "blockingSkips": 0,
        "structurallyUnavailable": 0,
        "effectiveUnavailable": 0,
        "reason": "该步产物存在且检查器全部有效通过"
      }
    }
  }
}
```

> `gate` 里后 5 个键（`scope` / `blockingSkips` / `structurallyUnavailable` /
> `effectiveUnavailable` / `reason`）工作台不渲染，是留给排错用的：**面板只显示灯，
> 但「为什么不是绿灯」的答案在这里**。工作台忽略不认识的键，两边可以各自演进。

#### 面板如何把闸结果翻译成状态

`step.status` 白名单：`pending` / `running` / `passed` / `failed` / `unknown`
（其余值显示为「无法读取」，不猜）。

`state.json` 里 `gate.results[].status` 的取值：`pass` / `fail` / `warn` / `skipped` / `unavailable` / `error`。

> ⚠️ **已知不一致（截至 v0.2.0）**：`lib/client.js` 的 `GATE_STATUS` 白名单目前是
> `pass` / `fail` / `skipped` / `unavailable` / `error` / `unknown`，**没有 `warn`**，
> 所以 `warn` 灯在工作台上会显示成灰点（`unknown`）而不是黄点。
> 数据本身没丢（`state.json` 里就是 `warn`，`requiresAction` 也含该条），只是**灯色偏保守**：
> 黄点与灰点都不是绿点，不会把「有警告」误报成通过。
> 修法是给 `lib/client.js` 的 `GATE_STATUS` 补 `'warn'` 并让它落到 `mlc-warn` 类——
> 属浏览器半的改动，不在本轮写域内。

由 `runGate` 的结果映射成 `step.status`（`lib/gates.js:1128` `stepStatusFromGate`）：

| 闸结果 | → `step.status` |
|---|---|
| `pass === true` | `passed` |
| 有 `fail` 或 `error` | `failed` |
| 有 `warn` | **`pending`**（警告不算通过，也不冒充实测失败） |
| 有阻断型 skip 或有效 `unavailable` | `pending` |
| 该步无任何声明产物 | `pending` |
| 其它 | `failed` |

**灯色**：`pass` → 绿；`fail` / `error` → 红；`warn` / `skipped` / `unavailable` → **黄**
（`warn` 目前落到灰点，见上面的已知不一致）；无记录 → 灰。
**`warn` 不给绿点**，`skipped` 与 `unavailable` 同理——没查过、有警告都不等于通过。

---

## 4. 已知限制（实测，不是推测）

1. **16 个竞赛模板不能独立编译。** 每个 `main.tex` 都有 9~10 条 `\input{sections/…}`，而模板目录里 `sections/` 数量为 **0**。模板是**版式资产**：提供 `.cls`、封面、页边距、页码格式，章节骨架要你自己写（`skills/paper/SKILL.md` 给了骨架）。
2. **`latexmk` 需要 perl；本机缺 perl。** 实测 `latexmk -v` 失败、`xelatex --version` 通过，所以 `probeToolchain()` 会先报 `perl: false`，编译走**直接调 `xelatex`**（`compile_check.sh` 内部也是这条路线），不要指望 `latexmk -pdf` 的自动多遍。
3. **视觉审查脚本需要 Python 3.11。** `data_fig_vision_check.py` / `drawio_vision_check.py` / `tikz_vision_check.py` 依赖只有 `.pyc` 的 `trusted_gateway_config`，其 magic number 是 CPython **3.11**；3.10 / 3.13 下导入即 `ImportError: bad magic number`。本机默认 `python` 是 3.10.11，所以这三个在 `CHECKER_SPECS` 里登记为 `enabled: false`，`runGate` 记为 `skipped`（**永不当 pass**）。改用 3.11 运行时后它们返回 `rc=2` = 「无法判定」，仍不是通过。
4. **大字体需自备。** `assets/templates/` 入库 62 个文件，另有 **11 个大字体**（单文件 >5 MB，合计 138.69 MiB）按 `.gitignore` 排除，不在仓库里。需要它们（`simsun.ttc`、`simkai.ttf`、`SimHei.ttf`、`KaiTi.ttf` 等）时自行按各模板 `.cls` 引用路径放置；缺失时编译直接报错，**不静默降级**。
5. **`assets/templates/` 里有 5 处引用不存在的外部文件**（`shuweibei/main.tex:184,461,492,631,636`）。用该模板时缺图/缺代码属于预期，需自己补。

---

## 5. 模拟审稿怎么 prepare / finalize

两阶段，脚本只负责流程与校验，**评审内容由 Agent 真读稿件后产出**——不调任何外部模型 API。

### 5.1 prepare：选表 + 记指纹 + 出任务包

```bash
python tools/simulated_review.py --form cn_course --target paper/main.tex
```

产物落在 `<workspace>/.mathlab/review/`：

| 文件 | 内容 |
|---|---|
| `<form>.task.md` | 任务包：评审表评价项 + 13 条规则 + 已知事实 + 稿件正文 |
| `<form>.state.json` | 稿件指纹（`sha256:` + 64 位十六进制）、`facts`、时间戳 |

指纹未变时再次 prepare 返回 `status: "unchanged"`（退出码仍是 0），不重复造任务包。要强制重来加 `--force`。

### 5.2 写结果

读 `.mathlab/review/<form>.task.md`，按里面「输出要求」段写 `.mathlab/review/<form>.result.json`。schema 校验很严：`decision` 必须在该表的 `decisions` 里、`scores` 六项齐全且为 1–5 整数、`issues` 字段完整。

### 5.3 finalize：校验 + 引文回查 + 降档 + 出报告

```bash
python tools/simulated_review.py --form cn_course --target paper/main.tex \
  --result .mathlab/review/cn_course.result.json
```

退出码：

| 码 | 含义 |
|---:|---|
| 0 | 成功（引文全部定位，或仅空白差异） |
| 1 | 输入错误（找不到稿件 / 未知表 / result 不存在或非法 JSON） |
| 2 | 结构化结果校验失败，**不写报告** |
| 3 | 报告已写出，但存在**未定位引文**（对应条目标注「未定位」） |

稿件的任何字节都不会被修改——这是硬约束，`test/review-forms.test.mjs` 有一条测试专门守它。

也可以从 Node 调：

```js
import { prepareReview, finalizeReview, listForms } from './lib/review.js';
prepareReview({ form: 'cn_course', target: 'paper/main.tex', cwd: workspace });
finalizeReview({ form: 'cn_course', target: 'paper/main.tex', result: '.mathlab/review/cn_course.result.json', cwd: workspace });
```

10 张表：`cn_thesis`（唯一带答辩结论）、`cn_journal`、`cn_journal_hum`、`en_journal`、`ml_conf`、`en_conf`、`nature`、`cn_course`、`cn_proposal`、`cn_review`。权威定义在 `assets/review-forms/forms.json`，`lib/review.js` 的 `FORM_IDS` 由它派生。

---

## 6. 目录结构

```
dsh-mathlab/
├── lib/
│   ├── index.js        # 注册表 + cordis 入口（name / inject / apply）
│   ├── gates.js        # 质检闸适配层：异构 CLI、退出码语义、_utils 投放、工具链探测、state.json 写入
│   ├── review.js       # 模拟评审的两阶段宿主接口
│   ├── client.js       # 浏览器半（工作台 UI，只读 .mathlab/）
│   ├── preset.js       # agent 预设元信息
│   └── roster.js       # 7 个角色：lead/modeler/coder/figurer/writer/reviewer/verifier
├── presets/mathlab.patch.yml   # 预设补丁（PTC 底子 + 身份/persona/插件三处改动）
├── skills/             # 9 份 SKILL.md（七步 + review + verify）
├── tools/              # 48 个质检脚本（49 条目，submission_check.py 双入口）+ 6 个依赖模块
│   └── MANIFEST.sha256 # 149 条清单，sha256sum -c 可复核
├── assets/
│   ├── scripts/        # 发图/编译工具链（plot_utils / compile_utils / stats_utils …）
│   ├── rules/          # 判据文档 14 份
│   ├── recipes/        # 5 套编号图表配方 + 风格指南 + 示例集
│   ├── templates/      # 16 个竞赛 LaTeX 模板（62 文件入 git，11 大字体排除）
│   └── review-forms/forms.json   # 10 张评审表 + 13 条规则 + 常量
├── locale/             # zh.json / en.json（工作台每一处文案都有中英两份）
├── docs/               # 设计文档、逆向记录、MCP 蒸馏对照（不随包发布）
├── test/               # node --test
├── cordis.patch.yml
└── package.json
```

---

## 7. 开发

```bash
pnpm test                    # 全量
node --test test/plugin.test.mjs    # 只跑插件本体的真断言
```

`test/plugin.test.mjs` 的断言全部拿**独立权威来源**对账，不对着被测代码复述常量：
`PIPELINE[].skill` ← 各 `SKILL.md` 的 frontmatter `name`；`CHECKERS` ← `tools/` 真实文件；
`REVIEW_FORMS` ← `forms.json`；`TEMPLATES` ← `assets/templates/` 真实目录（双向差集，缺项点名）；
角色编制 ← 预设 persona 的 `SUBAGENTS` 段；locale 键 ← `lib/client.js` 的 zh 字典。

---

## 8. 设计原则

1. **闸优先于 prompt。** 能用脚本判定的绝不用自然语言约束。
2. **不可用 ≠ 通过。** 检查器没跑成、缺依赖、没执行——一律不是 `pass`。
3. **判据可读。** 每份规则文档都是给人看的 Markdown，不是加密的。
4. **不编数据。** `facts_audit` + `results_consistency_check` 交叉核对正文与结果文件；算不出来的量写 `AUTHOR_INPUT_NEEDED`。
5. **模拟评审只读。** 只出报告，不改稿件一个字节。
6. **工作台不猜。** 只渲染磁盘上真有的记录。

---

## 许可

MIT
