# e2e 正例夹具：figure-clean

**这条夹具期望 `figure_check.sh` 退出码 `0`**，是 `../figure-title/` 反例的对照：
同一套样板、只去掉整图标题。

存在的意义：证明反例变红是**闸真的在判那一条规则**，不是闸在乱报。

## 怎么跑（一条命令）

```powershell
$ws = "$env:TEMP\fx-figure-clean"; Remove-Item $ws -Recurse -Force -ErrorAction SilentlyContinue
Copy-Item <repo>\test\fixtures\e2e\figure-clean $ws -Recurse
cd $ws
& 'C:\Program Files\Git\bin\bash.exe' <repo>\tools\figure_check.sh
```

**期望**：`rc=0`，stdout 含 `自检完成: 0 个 CRITICAL（阻断） + 0 个 WARNING`。
**实际**（2026-11-19 实测）：`rc=0`、`status=pass`、0 CRITICAL / 0 WARNING。

⛔ 这份夹具是**只读**的回归资产：不要修改它以迁就实现。
