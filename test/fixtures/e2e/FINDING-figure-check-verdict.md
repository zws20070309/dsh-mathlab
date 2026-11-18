# figure_check.sh 的两个真实判定问题（实测复现）

这份记录针对参考项目 figure 步唯一的 fail（`figure_check.sh rc=1`，2 个 CRITICAL 都指向
`figures/gen_fig_framework_chain.py`）。结论：**不是误报，但判据本身有两个真缺陷。**

---

## 结论一：这次 fail 是「真缺陷」，不是误报

依据（全部实测）：

| 事实 | 证据 |
|---|---|
| 该脚本不含 matplotlib，只 `import pandas`，输出 HTML | `figures/gen_fig_framework_chain.py` 5590 字符；`含 'matplotlib': false`、`含 'plt.': false`；import 行只有 `from __future__` / `from pathlib` / `import pandas as pd`；`:157` `(FIGS / "fig_framework_chain.html").write_text(...)` |
| 它命名成 `gen_fig_*.py`（数据图脚本的命名） | `skills/figure/SKILL.md:18` 规定 `figures/gen_fig_*.py` 是**数据图**出图脚本，闸按此 glob |
| 而流程/架构图属第 5 步，不该出现在 figure 步 | `skills/figure/SKILL.md:8`「只有**数据图**属于本步。流程/架构图是第 5 步，不要在这里画。」`skills/diagram/SKILL.md:3` 规定流程图表产是 `figures/*.drawio` 或 `figures/*.tex`(TikZ) |
| 我也验证过：改名成非 `gen_fig*` 后闸不再管它 | 实验：把同一文件改名 `fig_framework_chain_build.py` → `rc=0 status=pass` |

**所以参考项目这里确有不合规**：一个 HTML→PDF 流程图脚本用了数据图脚本的命名前缀，
被 figure 步的 glob 收进来。这属于**参考项目自身**的问题（脚本命名），
不是插件误报——但它暴露了闸的两个真实缺陷（下面两条），因为正确做法
（改名、或标注这是流程图）在闸里没有任何表达方式。

**建议**（归属 `skills/figure` + `gates` 写域，不是测试域）：
要么 figure 步的 glob 排除已知非 matplotlib 脚本，要么允许脚本自声明类型
（例如首行 docstring 写 `MH-FIGURE-KIND: diagram`）并让闸跳过 matplotlib 判据。

---

## 结论二（真缺陷，比误报更严重）：`setup_style` / `PALETTE` 是**文本存在性**检查，注释即可满足

**实测证据**（同一份不装 matplotlib 的 HTML 流程图脚本）：

| 输入 | 结果 |
|---|---|
| 原样 | `rc=1 status=fail`，2 个 CRITICAL |
| **仅在最前面加一行注释 `# setup_style PALETTE`**（代码一个字符没改） | `rc=0 status=pass`，`自检完成: 0 个 CRITICAL` |

判据出处：`tools/figure_check.sh:102` `if ! echo "$_SRC_ALL" | grep -q 'setup_style'`、
`:106` 同理。`_SRC_ALL`（`:32-59` `_expanded_src`）是**原始文本**拼接，不剥注释、不剥字符串。

**后果**：任何脚本只要在注释里写一句 `setup_style PALETTE`，就能让这两条 CRITICAL 消失，
从而"合规"。参考项目里 9 个数据图脚本正是靠 `figures/_figbase.py:37 setup_style(palette=PAPER)`
的一层展开通过的——**展开本身是正确设计**（`skills/figure/SKILL.md:79-80` 明确允许样板抽到
本地模块），但它与"文本命中即通过"共用同一实现，于是同一个通道也能被注释利用。

**这与已文档化的 `plt.title` 情况不同**：`skills/figure/SKILL.md:75` 承认 `plt.title` 不剥注释，
方向是"更严"（注释里出现也报错，误报但保守）；而 `setup_style`/`PALETTE` 不剥注释的方向是
**"更松"（漏报，可被注释直接绕过）**，SKILL.md 没有记录这一点。

**建议**（归属 `tools/figure_check.sh` 写域）：存在性检查改为剥离注释/字符串后再 grep，
或（更稳）改为 AST / `python -c "import ast;..."` 判断是否真有 `setup_style(...)` 调用。

---

## 结论三（真缺陷，同类）：`save_fig` 判据会把已合规脚本报 WARNING

参考项目 `gen_fig_framework_chain.py` 得到 `WARNING ... 没有 save_fig/savefig 调用` ——
对 HTML→PDF 脚本这条提醒无意义。同属"判据不区分脚本类型"的连带现象（仅 WARNING，不阻断）。

---

## 可复现（一条命令，只读参考项目）

```powershell
node --test --test-name-pattern="figure 步 gate" <repo>\test\e2e.test.mjs
```

锁住的断言见 `test/e2e.test.mjs`「figure 步 gate」用例：`figure_check.sh` code=1/status=fail，
且 stdout 含这两条 CRITICAL 原文。

注：上述"注释即可通过"的实验**没有**写进 `test/e2e.test.mjs`——它锁的是
`tools/figure_check.sh` 的行为，而那是另一位 teammate 的写域；此文件只作证据与交接。
