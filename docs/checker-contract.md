# 质检器契约

所有质检器必须遵守。

## 签名

```bash
python tools/<name>.py <workspace> [--strict] [--json]
```

```bash
bash tools/<name>.sh <workspace>
```

## 退出码

| 码 | 含义 | 调用方行为 |
|---:|---|---|
| 0 | 全部通过 | 步骤可以结束 |
| 1 | 有 CRITICAL | **阻断**，必须修 |
| 2 | 软跳过（不适用） | 记录原因，继续 |
| 3 | 环境故障（缺依赖、缺文件） | 修环境，不算失败 |

## 输出

人类可读：

```
CRITICAL figures/gen_fig_q1.py: plt.title 整图标题 — 标题必须只在 LaTeX caption 中
WARNING  figures/gen_fig_q2.py: 多处面板图例未合并
INFO     figures/gen_fig_q3.py: 3 个硬编码颜色（≤2 允许作高亮）
自检完成: 1 个 CRITICAL（阻断） + 2 个 WARNING（仅提醒，不阻断）
```

`--json` 时：

```json
{"ok": false, "critical": 1, "warning": 2, "info": 1,
 "items": [{"severity":"critical","file":"...","line":42,"rule":"no-plt-title","message":"..."}]}
```

## 禁止

1. **不许假阳性**。误报会训练用户忽略闸。
2. **不许自动修**。只报告，改由人或模型决定。
3. **不许联网**。质检必须离线可复现。
