# e2e 反例夹具：figure-title

**这条夹具期望 `figure_check.sh` 退出码 `1`（1 个 CRITICAL）**，检的是「出图脚本里出现整图标题」。

## 怎么跑（一条命令，cwd 必须是工作区根）

```powershell
$ws = "$env:TEMP\fx-figure-title"; Remove-Item $ws -Recurse -Force -ErrorAction SilentlyContinue
Copy-Item <repo>\test\fixtures\e2e\figure-title $ws -Recurse
cd $ws
& 'C:\Program Files\Git\bin\bash.exe' <repo>\tools\figure_check.sh
```

（闸会往工作区写 `_utils/`，所以必须先复制到临时目录，不能原地跑。）

**期望**：`rc=1`，stdout 含

```
CRITICAL gen_fig_q1.py: plt.title/suptitle 整图标题 — 标题必须只在 LaTeX caption 中，删掉图内整图标题（子图面板标签 ax.set_title('(a)…') 合法可保留）
自检完成: 1 个 CRITICAL（阻断） + 0 个 WARNING（仅提醒，不阻断）
```

**实际**（2026-11-19 实测）：`rc=1`，`status=fail`，恰好 1 个 CRITICAL。

## 配套正例

`../figure-clean/` 是同一套样板去掉整图标题的版本，期望 `rc=0`。两条一起跑才能证明
"红不是因为闸乱报"。

## 为什么夹具里不能写禁用字面量

`tools/figure_check.sh:97` 是 `grep -nE 'plt\.title|\.suptitle'`，**不剥注释和字符串**。
所以本夹具的注释/docstring 里不出现该字面量的完整形态（只用中文描述"整图标题"）。
同理 `#1f77b4`、`RdYlGn`、`RdBu`、`dark_background` 也不能写进注释。

⛔ 这份夹具是**只读**的回归资产：不要修改它以迁就实现。
