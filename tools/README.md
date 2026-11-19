# tools/

48 个唯一质检器（`lib/index.js:22-30` 的 49 条 = 48 唯一脚本，`submission_check.py` 在 coding 与 compile
各出现一次）+ 6 个运行必需的同目录依赖模块，共 54 个文件 / 1,067,106 B。

**54 个文件里 53 个与 harvest `0f21e7031a22/_utils` 源逐字节一致；唯一例外是 `figure_text_budget.py`**
（修上游 `--selftest` 的 1 处 FAIL，48,260 B vs 原 44,782 B，见 §4.4）。两者合并后 48 个唯一脚本
合计 928,244 B（原 924,766 B + 3,478 B）。`MANIFEST.sha256` 记的是**本目录实际字节**，`sha256sum -c`
实测 54 行全 `: OK`；与 harvest 源的对账见 §4.4「回滚」。

## 一、先读这几条（否则会误判「检查通过」）

1. **退出码只有四种含义**，全目录统一：
   - `0` 通过；`1` 检出确定的违规（阻断）；`2` **无据可查 / 材料缺失，跳过**（不等于通过）；
   - `3` **检查本身跑不起来**（缺解释器、缺依赖、工具异常）—— 同样不等于通过。
   少数脚本用 `2` 表示「必填参数缺失/用法错误」（`md_formula_wrap_check.py`、`tex_compile_fixes.py`、
   三个 vision 脚本），见各自行。
2. **参数不统一，没有 `--workspace`。** 所有脚本都按**当前工作目录**或显式位置参数取文件；
   `figure_check.sh:419` 的注释写明了这个约定：`bash _utils/figure_check.sh`（cwd = 工作区根）。
   调度层必须 `cwd=workspace` 启动，不能给所有脚本塞同一个 `--workspace` 参数。
3. **`.sh` 必须用 GNU bash 跑。** Windows 上 `C:\Windows\system32\bash.exe` 是 WSL relay（坏的），
   实测用 `C:\Program Files\Git\bin\bash.exe`（GNU bash 5.2.37）。
4. **3 个 vision 脚本现在在默认 Python 3.10 下可导入。** 它们 `from trusted_gateway_config import
   verified_tls_context`（`data_fig_vision_check.py:37` / `drawio_vision_check.py:30` /
   `tikz_vision_check.py:25`）。本目录新增了**纯 Python 标准库**实现的
   `tools/trusted_gateway_config.py`，导入优先级让它盖过同目录的 `.pyc`（见第七节），
   因此 3.10.11 下不再 `ImportError: bad magic number`。实测三个脚本在 3.10 下都已走到
   参数校验（rc=2 = 用法错误），给真实图片时走到 `NO_VISION_API`（rc=2 = 未审成）。
   ⚠ **这只是"能导入"**：真正完成一次视觉审查仍需外部视觉模型凭证
   （`EDITOR_AI_API_KEY` / `OPENAI_API_KEY`），那是另一件事，不要把它当成"视觉闸已能纯绿"。

5. **`figure_check.sh` 找不到 `figure_text_budget.py` 时 exit 3**（`:664-674`），不是 0；
   `figure_manifest.py` / `recipe_audit.py` 找不到时只是少两段建议输出，不影响退出码。
6. **⚠ Git Bash 下必须 `export LANG=C.UTF-8`（或任意 UTF-8 locale），否则 `grep -P` 静默失效、
   多条判据被跳过、闸报「0 个 CRITICAL」。** 这是实测的假通过，不是理论风险：

   ```
   C:\Program Files\Git\bin\bash.exe -c 'echo abc | grep -cP b'
   → grep: -P supports only unibyte and UTF-8 locales     rc=2

   # 同一个含裸 gray 文字的 TikZ 文件：
   bash tools/tikz_check.sh figures/bad.tex                        → 自检完成: 0 个 CRITICAL  RC=0   ← 假通过
   export LANG=C.UTF-8; bash tools/tikz_check.sh figures/bad.tex    → CRITICAL: 3 处裸 gray 文字  RC=1  ← 真实
   ```

   `figure_check.sh` 有 8 处、`tikz_check.sh` 6 处、`compile_check.sh` 1 处 `grep -P`；
   三个脚本自身**都没有** locale 兜底（grep `LANG|LC_ALL|locale` 均无命中）。
   影响面已用共享模块场景验证：`figures/_figcommon.py` 把 `setup_style`/`PALETTE` 抽进公用模块时，
   无 locale 下 `_expanded_src` 的 `grep -oP` 抓不到模块名 → 误报 2 个 CRITICAL（假失败）；
   设 `LANG=C.UTF-8` 后同一工作区 rc=0（正确）。
   所以**调度层必须显式注入 UTF-8 locale**，否则两个方向都会错（漏报 + 误报）。

## 二、6 个依赖模块 + 1 个包标记（不是质检器，别当质检器调度）

`paper_source_scope.py` 同时也是 prob-analysis 步骤登记的质检器，在 `lib/index.js` 里出现一次，
下面按「依赖」说明它的双重身份；文件计数只算一次。

| 文件 | 字节 | 被谁 import / 调用 | 缺失后果 |
|---|---:|---|---|
| `paper_source_scope.py` | 7,216 | 13 处：`facts_audit` `claim_code_check` `figure_narrative_check` `figure_pdf_quality_check` `ai_tell_check` `human_paper_style_check` `abstract_emphasis_check` `assumption_layout_check` `symbol_layout_check` `latex_typography_check` `writing_source_check` `compile_source_check` `modeling_tex_policy` + `compile_check.sh:58-62` | 全部 ImportError |
| `tex_layout.py` | 8,838 | `figure_pdf_quality_check.py:15`（`try/except` 兜底按单栏） | 降级，不失败 |
| `vision_ledger.py` | 27,419 | `data_fig_vision_check.py:871` `drawio_vision_check.py:363` `tikz_vision_check.py:298` | 三脚本 print `UNREVIEWED` 并 exit 2 |
| `modeling_tex_policy.py` | 50,812 | `compile_check.sh:256-257` 以 `check` 子命令调用；也定义 `normalize`（compile_utils.sh 用） | 该段检查被跳过 |
| `recipe_audit.py` | 9,145 | `figure_check.sh:592-606` | 少一段「配方对账」建议 |
| `trusted_gateway_config.py` | 见文件 | 3 个 vision 脚本（`verified_tls_context` / `local_model_proxy_url` / `api_url` / `backend_loopback_url`） | 三脚本 ImportError |
| `trusted_gateway_config.pyc` | 42,648 | 仅 `assets/scripts/gpt_image.py` 等**没有同名 `.py` 的目录** | 该处 ImportError（3.10/3.13） |

| `__init__.py` | 0 | 让 `tools/` 可作为包导入（0 字节，源文件同样 0 字节） | 不影响脚本式调用 |

⚠ **本目录的 `.gitignore` 单独处理了 `trusted_gateway_config.pyc`。** 起初我写了 `*.py[cod]` 通配，
结果把这个**必需依赖**当缓存吞掉了（`git check-ignore` 命中 `tools/.gitignore:3`）。
现在只忽略 `__pycache__/` 目录，并显式 `!/trusted_gateway_config.pyc`。
实测：`git check-ignore tools/trusted_gateway_config.pyc` 无命中（= 会被跟踪），
`git check-ignore tools/__pycache__/x.cpython-310.pyc` 命中（= 缓存被忽略）。
`assets/scripts/.gitignore` 同样处理。

## 七、`.py` 与 `.pyc` 共存策略（`trusted_gateway_config`）

同目录下现在同时有两个文件，**这是刻意的**：

| 文件 | 角色 |
|---|---|
| `trusted_gateway_config.py` | 纯 Python 标准库实现，3.10/3.11 都能导入；只实现了 3 个 vision 脚本实际用到的 4 个函数 + 依赖的验签/URL 规范化内部件 |
| `trusted_gateway_config.pyc` | 上游 CPython **3.11** 字节码（magic `0x0a0d0da7`），**原样保留、未改动**；是完整实现（含 `https_connection` / 代理路由等） |

**导入优先级（Python 3 的 `FileFinder` 按 path hook 顺序：扩展模块 → 源码 `.py` → 字节码 `.pyc`）**

* `tools/` 在 `sys.path` 上时 → 加载 `.py`，`.pyc` 被忽略。**3.11 运行时在 `tools/` 里拿到的也是 `.py`**，
  不是 `.pyc`。实测：`python -c "import trusted_gateway_config; print(t.__file__)"`
  → `...\tools\trusted_gateway_config.py`。
* 没有同名 `.py` 的目录（`assets/scripts/`、宿主投放到工作区的 `_utils/`）→ 仍然加载那份 `.pyc`。
  `assets/scripts/gpt_image.py:1183` 用的 `https_connection` 就是那条路径，3.11 下正常。

**⚠ 两条禁令**

1. **不要把 `tools/trusted_gateway_config.py` 复制进 `_utils/`**（也不要加进
   `lib/gates.js` 的 `requiresUtils`）。它只覆盖 4 个函数，一旦遮住 `_utils/` 那份完整 `.pyc`，
   `gpt_image.py` 的 `https_connection` 就会 ImportError。
2. **不要为了"统一"删掉 `.pyc`**。它仍是 `assets/scripts/` 的唯一实现。

行为对齐由对拍测试保证，不是靠肉眼：3.11 直接 `marshal` 执行 `.pyc`（旧）vs 3.10 正常 import `.py`（新），
同一批输入逐条比输出。跑法见 `test/python/test_trusted_gateway_config.py` 顶部注释。
实测对拍规模：**1848 组输入、0 组差异**（六个函数都覆盖了正向成功路径，不是"双方都抛同一异常"的伪一致）。

**⚠ 已知安全限制（原实现既有行为，本次对齐保留未收紧）**

`backend_loopback_url` 只接受 `127.0.0.1` 与 `localhost` **两个字面量**，并且**不校验端口**：

| 输入 | 行为 | 说明 |
|---|---|---|
| `http://127.0.0.1:8756` | 放行 | 正常 |
| `http://localhost:8756` | 放行 | 正常 |
| `http://localhost:任意端口` | 放行 | **风险**：会把带真实凭证的请求发往该本地端口 |
| `http://127.0.0.1.evil.com` | 拒绝 | 已正确拒绝 DNS 欺骗写法 |
| `http://[::ffff:8.8.8.8]` | 拒绝 | 已正确拒绝 IPv6 映射 |
| `http://::1`（IPv6 loopback） | 拒绝 | 比"接受整个 127.0.0.0/8 + ::1"更严格，但方向不一致 |

**为什么没有收紧**：本次任务是"用纯 Python 替代 3.11 字节码、让 3.10 能导入"，
验收标准是**与原 `.pyc` 同输入同输出**（1848 组对拍为证）。擅自收紧 loopback 判定或加端口白名单
会变成行为变更，超出该次任务授权，也会让对拍失去意义。

**如果将来要收紧**（建议做，属独立安全改进）：
1. 用 `ipaddress` 判断 `127.0.0.0/8` 与 `::1`，而不是两个字面量；
2. 增加端口白名单（例如只允许 `8756` 这类已知代理端口）；
3. 收紧后必须重跑对拍、把差异逐条登记为"有意的行为变更"，不能悄悄改。



## 三、48 个质检器：真实 CLI（全部来自源码 argparse / bash 用法，非猜测）

「阻断」= 退出码 1 会挡住交付；「辅助」= 只给建议或跳过（2/3）不阻断。参数列只列真实存在的。

### 3.1 赛题分析 prob-analysis（4）

| 脚本 | 参数 | 退出码 | 类型 |
|---|---|---|---|
| `data_profile.py` | `--datadir DIR`(默认 `user_data`) `--out FILE`(默认 `DATA_PROFILE.json`) | 0=建档成功（含无数据） 1=所有文件读取失败 | 辅助 |
| `modeling_coverage_check.py` | `--checklist FILE`(默认 `CAPABILITY_CHECKLIST.json`) `--modeling FILE`(默认 `MODELING_REPORT.md`) | 0=每条能力被认领 1=有项无着落 **2=无清单/报告** | 阻断 |
| `count_subproblems.sh` | 位置参数 `<file.md>` 或 `--ids <file.md>`；无参数或文件不存在 → 输出 `0` 并 **exit 0** | 恒 0（输出整数或编号列表，判定交给调用方） | 辅助 |
| `paper_source_scope.py` | 位置参数 `paper`（默认 `paper`）；打印活跃源码清单 | 恒 0 | 辅助（依赖模块兼工具） |

### 3.2 建模求解 modeling（6）

| 脚本 | 参数 | 退出码 | 类型 |
|---|---|---|---|
| `logic_audit.py` | `--stage STAGE`(默认 `code`) `--contract FILE` `--facts FILE`(默认 `DATA_FACTS.json`) `--figdir DIR`(默认 `figures`) `--codedir DIR`(默认 `code`) `--syntax-only` | 0=通过(可带 WARN) 1=确凿逻辑错 **2=无据可查** | 阻断 |
| `facts_audit.py` | `--stage {prob,modeling,code,figure,paper,full}`(默认 `full`) | 0=通过 1=有 ⛔ 拒绝项 **2=只有 ⚠ 警告** | 阻断 |
| `capability_check.py` | `--checklist FILE` `--analysis FILE` | 0=结构合法 1=结构非法/漏拆 **2=无清单** | 阻断 |
| `capability_audit.py` | `--checklist FILE` `--verdict FILE` `--fast 0\|1` | 0=全部通过 1=未达标/缺结论 **2=无清单** | 阻断 |
| `md_formula_wrap_check.py` | 位置参数 `<Markdown 文件>` | 0=通过 1=有裸 LaTeX **2=用法错误/文件读不了** | 阻断 |
| `cross_problem_check.py` | `--ledger FILE`(默认 `CROSS_PROBLEM_LEDGER.json`) `--figdir DIR`(默认 `figures`) | 0=通过 1=检出矛盾 **2=无据可查** | 阻断 |

### 3.3 编程实现 coding（8）

| 脚本 | 参数 | 退出码 | 类型 |
|---|---|---|---|
| `code_package_check.py` | `--root DIR`(默认 cwd) `--code DIR`(默认 `code`) `--no-write` `--paper` | 0=通过 1=有必修项 **2=无 code/（或 --paper 时无 paper/）** | 阻断 |
| `results_consistency_check.py` | `--root DIR`(默认 `.`) `--emit SPEC [SPEC …]` | 0=未见矛盾 1=有矛盾 **2=无可对账内容** | 阻断 |
| `leakage_audit.py` | `--codedir DIR`(默认 `code`) `--results FILE`(默认 `RESULTS.md`) | 0=静态无待补项 1=缺说明 **2=无可查内容** | 阻断 |
| `claim_code_check.py` | `--modeling FILE` `--codedir DIR` | 0=检索完成（可能仍有待核实） **2=材料不足** | 辅助 |
| `data_ingest_check.py` | `--codedir DIR`(默认 `code`) | 0=无 HARD FAIL 1=有 HARD FAIL（阻断） **2=无法检查** | 阻断 |
| `delivery_audit.py` | `--codedir DIR` `--deliverables FILE` `--results FILE` | 0=通过(可 WARN) 1=HARD FAIL **2=无法检查** | 阻断 |
| `compute_checkpoint.py` | **无 CLI**（纯库：`CaseCheckpoint`；`python compute_checkpoint.py` rc=0，无输出） | — | 库 |
| `submission_check.py` | **位置参数** `{spec,results}` + `--root DIR` `--no-write` | 0=通过 1=有不符项 **2=无 SUBMISSION_SPEC.json** | 阻断 |

### 3.4 数据图 figure（8）

| 脚本 | 参数 | 退出码 | 类型 |
|---|---|---|---|
| `figure_check.sh` | **无参数**；按 cwd 找 `figures/gen_fig*.py` | 0=无 CRITICAL 1=有 CRITICAL **3=检查不可用**（缺 python 或 `figure_text_budget.py`） | 阻断 |
| `figure_pdf_quality_check.py` | 位置参数 `[fig_dir]`(默认 `figures`) `--paper DIR` `--referenced-only` `--only NAME`(可重复) | 0=通过（或 figures 目录不存在） 1=有缺陷 **2=部分检查不可用** | 阻断 |
| `figure_text_budget.py` | 位置参数 `[root]` `--max-w` `--short-max-w` `--json` `--quiet` `--only` `--selftest` | 0=无违规 1=有违规 | 阻断 |
| `fig_include_size.py` | `--figdir DIR` `--latex FILE` `--dry-run` `--strict` `--unit {textwidth,linewidth}` | 0=通过 1=strict 需回源重排 **2=无文件/依赖缺失** | 阻断 |
| `fig_size_consistency_check.py` | `--latex FILE` `--paperdir DIR` | 0=一致 1=被改 **2=无据可查** | 阻断 |
| `figure_manifest.py` | `--root DIR` `--drawio` | 0=有 manifest（可空） **2=无 manifest** | 辅助 |
| `figure_narrative_check.py` | 位置参数 `paper_dir`（默认 `paper`） | 0=有正文说明 1=图/表裸贴 | 阻断 |
| `data_fig_vision_check.py` | 位置参数 `<image.png>`；`--source fig.pdf` `--ai-figure-spec SPEC`(必填于该模式) `--report OUT.json` `--transcription FILE` | 0=PASS 1=ISSUE **2=未审成**（无模型/读图失败/次数用尽） | 阻断 |

### 3.5 流程架构图 diagram（6）

| 脚本 | 参数 | 退出码 | 类型 |
|---|---|---|---|
| `drawio_check.py` | 位置参数 `<file.drawio> <roadmap\|flow\|generic>` | 0=无 critical 1=有 critical；**文件不存在也 exit 0**（只打印「文件不存在」） | 阻断 |
| `drawio_vision_check.py` | 位置参数 `<fig.pdf\|fig.png>`；`--source` | 0=PASS 1=ISSUE **2=未审成** | 阻断 |
| `tikz_check.sh` | 位置参数 `[tikz.tex]`(默认 `figures/tikz_architecture_examples.tex`) | **`exit $critical`** —— 退出码 = CRITICAL **个数**，不只是 1（`:376`）；文件不存在时 exit 0 | 阻断 |
| `tikz_vision_check.py` | 位置参数 `<image.png>`；`--source` `--source-sha256` | 0=PASS 1=ISSUE **2=未审成** | 阻断 |
| `tikz_structure_check.py` | 位置参数 `<tikz_file>`（必填） | 0=无 ERROR 1=有 ERROR 级结构缺陷 | 阻断 |
| `tikz_palette_check.py` | 位置参数 `<tikz_file>`（必填） | 0=语义色可用 1=发现裸 xcolor 绕过语义样式 | 辅助 |

### 3.6 竞赛论文 paper（12）

| 脚本 | 参数 | 退出码 | 类型 |
|---|---|---|---|
| `writing_check.sh` | 位置参数 `[PAPER_DIR]`(默认 `paper`) | 0=通过 1=有失败 **3=检查不可用** | 阻断 |
| `writing_source_check.py` | 位置参数 `paper`（必填，Path） | 0=通过 1=有 FAIL **3=文献检查未完成** | 阻断 |
| `ai_tell_check.py` | 位置参数 `[paths …]`(缺省自动找 `paper/`) `--strict` `--max-show N` `--source-format {auto,markdown,latex}` | 0=无阻断 1=有阻断 **2=没找到正文** | 阻断 |
| `human_paper_style_check.py` | 位置参数 `[paper_dir]` `--source-format {auto,markdown,latex}` `--strict-layout` | 0=通过（找不到正文也 0） 1=有 error | 辅助 |
| `abstract_emphasis_check.py` | 位置参数 `[paper_dir]` `--compiled` `--pdf FILE` `--require-fullness-target` `--source-format …` | 0=通过 1=结构缺陷（空目录也 1：`FAIL: 未定位到摘要`） | 阻断 |
| `assumption_layout_check.py` | 位置参数 `paper_dir` | 0=无确定性缺陷 1=有缺陷 | 阻断 |
| `symbol_layout_check.py` | 位置参数 `paper_dir` | 0=合规 1=有 error 级问题 | 阻断 |
| `bib_authenticity_check.py` | `--bib FILE` `--log FILE` `--online {auto,0,1}` `--sample N` | 0=通过 1=HARD FAIL **2=无 .bib** | 阻断 |
| `table_slim.py` | 位置参数 `[PAPER_DIR]`(默认 `paper`)；**直接改稿** | 恒 0（瘦身工具，不是判定器） | 辅助（会写文件） |
| `latex_typography_check.py` | 位置参数 `[paper_dir]` | 0=pass 1=release blocker **2=no TeX source** | 阻断 |
| `pdf_page_density_check.py` | 位置参数 `pdf`（必填）`--academic` `--chapter-layout` | 0=通过 1=有空白页（PDF 不存在也 1） | 阻断 |
| `normalize_cjk_quotes.py` | 位置参数 `[--dry-run] <file.tex> …`；**原地改写** | 0=完成 1=用法错误 | 辅助（会写文件） |

### 3.7 编译合规 compile（5，其中 `submission_check.py` 与 coding 共用）

| 脚本 | 参数 | 退出码 | 类型 |
|---|---|---|---|
| `compile_check.sh` | 位置参数 `[PAPER_DIR]`(默认 `paper`) | 0=通过 1=有失败 **3=无可用 Python / 检查不可用** | 阻断 |
| `compile_source_check.py` | 位置参数 `paper`（必填） | 0=通过 1=有 FAIL **3=检查不可用** | 阻断 |
| `tex_compile_fixes.py` | 子命令 + 文件：`unicode-ops FILE…` / `symbol-longtable FILE`（**原地改写**） | 0=成功 **2=用法错误**（无参数时 rc=2） | 辅助（会写文件） |
| `precompile_guard.py` | 子命令 `{snapshot,report,restore,symbols,drop,widths-record,keep-preamble}` | 0=成功 1=失败（如 `restore` 无快照） | 辅助（会写文件） |
| `submission_check.py` | 见 3.3（同一条目，`lib/index.js` 在两个步骤各登记一次） | 同上 | 阻断 |

## 四、验证记录（本次真实执行，非声明）

### 4.1 反向/正向夹具：`figure_check.sh` 在 Git Bash 下的退出码

隔离工作区（系统 TEMP），`figures/gen_fig1.py` + `_utils/figure_text_budget.py`，
cwd = 工作区根，`export LANG=C.UTF-8`：

```
# 反例：plt.title(...)，无 setup_style      （实测 grep -c CRITICAL = 4 行，3 条计入 violations）
bash <repo>/tools/figure_check.sh
→ CRITICAL gen_fig1.py: plt.title/suptitle 整图标题 — …
→ CRITICAL gen_fig1.py: missing setup_style() — …
→ CRITICAL gen_fig1.py: no PALETTE and no setup_style — …
→ 自检完成: 3 个 CRITICAL（阻断） + 0 个 WARNING
RC=1

# 正例：setup_style() + PALETTE[0] + save_fig('figures/fig1.pdf')
bash <repo>/tools/figure_check.sh
→ 自检完成: 0 个 CRITICAL（阻断） + 0 个 WARNING
RC=0

# 缺 figure_text_budget.py（正例脚本不变）
RC=3        ← 不是 0，缺依赖必须当「未检查」而不是「通过」
```

部署布局复核（`tools/` 复制为 `<ws>/_utils/`，cwd=`<ws>`）：正例 RC=0、反例 RC=1，与上面一致。

### 4.2 语法检查

覆盖 `tools/` 与 `assets/scripts/` 中本任务复制的全部源码（不含另一任务的 `tools/simulated_review.py`）：

```
tools/ .py            = 48（43 个质检器 + 5 个依赖模块；paper_source_scope 既是依赖也是质检器，只算一次）
tools/ .sh            = 5
assets/scripts/ .py   = 8
assets/scripts/ .sh   = 1
合计 .py = 56 / .sh = 6

ast.parse（UTF-8 严格）→ 56 个 .py，0 失败
py_compile（cfile 落临时目录，不污染仓库）→ 56 个 .py，0 失败
C:\Program Files\Git\bin\bash.exe -n → 6 个 .sh，全部 rc=0
```

`trusted_gateway_config.pyc` 是字节码，不参与语法检查。

> 上面 56 个 `.py` 是**该次记录时**的计数。之后新增了 `tools/trusted_gateway_config.py`
> （见第七节），现在是 57 个；新增文件同样通过 ast.parse / py_compile。
> `tools/MANIFEST.sha256` 覆盖的是 54 个文件的固定清单，新增的 `.py` 不在其中，
> 所以 `sha256sum -c` 的结论不受影响。


### 4.3 SHA256

```
cd tools && sha256sum -c MANIFEST.sha256  → rc=0，54 行全 ": OK"，0 行失败
```

54 个文件里 **53 个**与 harvest 源逐字节一致；`figure_text_budget.py` 是唯一例外（见 §4.4）。

### 4.4 `figure_text_budget.py`：唯一与上游不一致的文件（已修 `--selftest` 的 1 处 FAIL）

**这是本目录唯一一处对 harvest 原版的源码改动。** 其余 53 个文件仍逐字节等于上游。

**修之前**（本机实测，harvest 原版与副本输出相同）：

```
$ python tools/figure_text_budget.py --selftest        # rc=1
FAIL [标注档] $\varphi_B$=1.5% 处上界 2% < 90%/严格不可 期望违规 实际放行(short-anchor)
共 56 项（标注档 51 + 限长档 5），PASS 55，FAIL 1
⛔ 判据自测未全过 —— 不要拿它去扫真实工作区（会制造误报/漏报）
```

**根因**：漏的是 `is_short_anchor` 的第 ⑤ 条（`figure_text_budget.py` 原版 `:228-235`）——
「每行有数字**或**汉字 ≤5 就放行」。该用例第二行 `严格不可行` 只有 5 个汉字、不含数字，
正好卡在「纯命名」的放行缝里，于是一条可行性论断被当成给对象起的名字。
`不可行` 是**下判断**，按脚本自己的分界（`:150` 「标签是给东西起名，结论是下判断」）该拦。

**为什么不直接把「不可行」加进 `_CONCL_WORDS`**：那里是子串包含判定（原版 `:204-206`
`if w in body`），加进去会连坐「不可行区 / 不可行解 / 不可行性」这类运筹学标准名词 ——
那是给可行域划分图里的**区域**起名，属合法短锚点。实测加词版本把
`不可行区 $y>3$` 从放行翻成违规（新误报），故放弃该写法。

**实际改法（三处，均以 `←本地改动` 就地标注）**：

| # | 位置 | 内容 |
|---|---|---|
| 1 | `figure_text_budget.py:2-24` | 「本地改动」注释块：原版 SHA、日期、改了哪几处、原因、影响面、回滚步骤 |
| 2 | `figure_text_budget.py:202-207` | 新正则 `_INFEASIBLE_PREDICATE = re.compile(r'不可行(?![区域解性集点面段界])')`：后面接名词化后缀才是标签 |
| 3 | `figure_text_budget.py:238-242` | `is_short_anchor` 新增「①b」：正则命中 → 不是短锚点（判违规）；`:226` docstring 同步补一条 |

判据思路是**看是否接名词化后缀**，不做子串匹配：`严格不可行` / `90% 不可行` / 单行 `不可行`
后面接的是行尾或标点 → 可行性判断，拦；`不可行区` / `不可行解` / `不可行点` 后面是区/解/点等
名词化后缀 → 命名，放行。`_CONCL_WORDS`、所有阈值（45 / 3 / 12 / 5）、其余判据**一字未动**。

**修之后**（原始 stdout）：

```
$ PYTHONIOENCODING=utf-8 python tools/figure_text_budget.py --selftest    # rc=0
========================================================================
  figure_text_budget 判据自测
========================================================================
  共 56 项（标注档 51 + 限长档 5），PASS 56，FAIL 0
========================================================================
```

**没有放宽其它 55 条来凑过**：拿 harvest 原版与新版本对跑 56 项，逐项比 `(是否违规, 理由)`，
**只有 1 项变化**（就是上面那条），其余 55 项完全一致：

```
DIFF mark '$\varphi_B$=1.5% 处上界 2% < 90%\n严格不可行' (False,'short-anchor') -> (True,'prose')
56 项判定变化数 = 1
```

**回归**：`figure_check.sh` 两条 e2e 夹具 rc 不变（详见 `test/fixtures/e2e/*/README.md`）：

```
figure-title → rc=1（1 个 CRITICAL，与修改前一致）
figure-clean → rc=0（0 个 CRITICAL，与修改前一致）
```

**回滚**（三步，回到与上游逐字节一致）：

1. 删掉 `figure_text_budget.py` 里三处 `←本地改动`（文件头注释块、`_INFEASIBLE_PREDICATE`
   正则与其注释、`is_short_anchor` 的 ①b 与其 docstring 行）——或直接
   `cp <harvest>/0f21e7031a22/_utils/figure_text_budget.py tools/figure_text_budget.py`。
2. 把 `MANIFEST.sha256` 里 `figure_text_budget.py` 那行的 SHA 改回
   `7d46d2f6a31ae1a9a5633803f2dc53124a812b7b747a3cfb67383630312e3306`。
3. `python tools/figure_text_budget.py --selftest` 会重新变回 55 PASS / 1 FAIL（这是预期，
   说明确实回到了原版行为）。

**代价（说清楚，不粉饰）**：因为把「X 不可行」判为结论，下面三类本来放行的标注现在会被拦：
单行 `不可行`、`严格不可行`、`90% 不可行`。`不可行区`/`不可行域`/`不可行解集`/`不可行点`
仍放行。若哪天真出现「只有『不可行』三个字给区域起名」的正当用法，应改用带数字的写法
（如 `不可行区 $x=2$`）——这也是本闸一贯的口径。

**不宣称「48 个质检器全部自测通过」** —— 只有 `figure_text_budget.py` 有 56 项内建自测，
其余 47 个脚本没有 `--selftest`。验证是：本脚本自测 56/56 + `sha256sum -c` 54/54 + 两条真实夹具。


### 4.5 `tikz_check.sh` 的退出码是「个数」不是「有/无」（实测）

```
两个 CRITICAL（1 处浅色文字 + 1 处裸 gray）→ RC=2
一个 CRITICAL（3 处裸 gray 合并成 1 条） → RC=1
```

调度层不能写 `rc === 1` 判失败，必须写 `rc !== 0`。且此结论**只在
`export LANG=C.UTF-8` 下成立**，见第一节第 6 条。

## 五、本目录没有的东西

- **没有 `simulated_review.py`**：归另一个任务（builder-review），不在此处。
- **没有 `assets/review-forms/`**：同上。
- 未迁入 `_utils/` 里的非质检脚本（`dl_env.py`、`gpt_image.py`、`build_ai_disclosure.py`、
  `screenshot_capture.py`、`run_compute.py`、`stats_coherence_check.py` 等）：前 5 个已放
  `assets/scripts/`；`stats_coherence_check.py`（53,623 B）不在 48 个登记脚本内，未迁入。
