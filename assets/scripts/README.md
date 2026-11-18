# assets/scripts/

执行器与共享库 —— **不是质检器**。质检器在 `tools/`。

10 个文件 / 777,907 B，SHA256 与 harvest 源逐字节一致（`MANIFEST.sha256`，0 处不一致）。

## 文件

| 文件 | 字节 | 作用 | 运行方式 |
|---|---:|---|---|
| `plot_utils.py` | 347,180 | 绘图库：`setup_style` / `save_fig` / `PALETTE`(8 色) / `nature_palette` / `consolidate_shared_legends` / `draw_vector_heatmap` / `uncertainty_band` / `set_paper_placement` | `from _utils.plot_utils import ...` 导入用 |
| `tex_layout.py` | 8,838 | 单栏/双栏判断与栏宽：`paper_layout()` / `column_fraction()` | CLI：`python tex_layout.py fig-unit paper/` → 打印 `linewidth` 或 `textwidth` |
| `compile_utils.sh` | 109,069 | LaTeX 预处理（路径、浮动体、表、图宽归一化后编译） | `bash compile_utils.sh [paper/]`，默认 `paper`；内部调 5 个同目录 .py |
| `build_ai_disclosure.py` | 93,893 | 从清单生成 AI 使用声明 | `python build_ai_disclosure.py [--manifest …] [--paper-source …] [--output …] [--check-only]` |
| `screenshot_capture.py` | 55,222 | HTML → PNG/PDF（Electron printToPDF） | `python screenshot_capture.py [--url …\|--file …] [--out …] [--format {png,pdf}]`；另有 `--check --self-test --geom-check` |
| `stats_utils.py` | 14,662 | 统计三线表：`regression_table` / `descriptive_table` | 导入用（`from _utils.stats_utils import ...`），无 CLI |
| `gpt_image.py` | 98,971 | 生图客户端（需网关配置） | CLI --help 可用；**运行需要 `trusted_gateway_config`（见下）** |
| `run_compute.py` | 3,733 | 远程/隔离计算入口 | `python run_compute.py [--workspace …] [--cwd {workspace,script}] script …` |
| `get_recipe.py` | 3,691 | 取单个图表配方章节 | `python get_recipe.py <basic\|advanced\|competition\|empirical\|academic> <N>`；实测 `basic 8` → 73 行、rc=0 |
| `trusted_gateway_config.pyc` | 42,648 | 网关配置/签名校验（.pyc，无源码） | 仅导入用，见「已知阻断」 |

## 部署布局（导入路径是硬要求）

`plot_utils.py:6` 与 `stats_utils.py:6` 的文档字符串写的是 `from _utils.plot_utils import ...`，
`plot_utils.py:516` 在运行时 `import tex_layout`。所以这几个文件必须被放进一个名为 `_utils/`
的目录（`compile_utils.sh:6` 也是用 `dirname $0` 定位自己，同一批文件必须在同一目录）。

实测（Python 3.10.11，隔离目录 `<ws>/_utils/`，`sys.path` 加入 `<ws>`）：

```
from _utils.plot_utils import setup_style, save_fig, PALETTE, nature_palette
→ plot_utils OK; PALETTE len = 8
importlib.import_module('_utils.tex_layout') → tex_layout OK; has paper_layout: True
importlib.import_module('_utils.stats_utils') → stats_utils OK; has regression_table: True
```

直接把这批文件平铺到 `assets/scripts/` 下（当前布局）**不能**用 `from _utils.plot_utils import ...` 导入；
要么把目录改名为 `_utils/`，要么用 `from plot_utils import ...` 并把目录本身加进 `sys.path`。

## 可选第三方依赖（实测）

`scienceplots` 与 `adjustText` 本机**未安装**。`plot_utils.py` 对二者都是可选：
`_has_scienceplots` 有 try/except（`:1069-1082`），`adjustText` 有 `_ensure_adjustText()`（`:5447`）退化路径。
缺它们不报错，只用默认样式 / 简易偏移。

## 已知阻断：`trusted_gateway_config`

`gpt_image.py:34`、`tools/data_fig_vision_check.py:37`、`tools/drawio_vision_check.py:30`、
`tools/tikz_vision_check.py:25` 都 `from trusted_gateway_config import verified_tls_context`。

harvest 里**只有 .pyc，没有 .py 源码**（全盘 grep `def verified_tls_context` 无结果）。
该 .pyc 的 magic 是 `0x0a0d0da7` = **CPython 3.11**（本机默认 `python` 是 3.10.11，`py -3.13` 也不行）：

```
python tools/tikz_vision_check.py --help
→ ImportError: bad magic number in 'trusted_gateway_config': b'\xa7\r\r\n'
```

用机器上现成的 3.11 解释器 `D:\modex\Modex-MH-Agent\runtime\python\python.exe`（Python 3.11.9）实测可导入：

```
import trusted_gateway_config → IMPORT OK
['DEFAULT_GATEWAY_PROFILE', 'Ed25519PublicKey', 'GatewayConfigError', ..., 'api_url',
 'backend_loopback_url', 'get_api_url', 'verified_tls_context', ...]
python data_fig_vision_check.py   → rc=2（Usage: … <image.png>），不再是 ImportError
python drawio_vision_check.py     → rc=2
python tikz_vision_check.py       → rc=2
```

结论：这 4 个脚本**只有在 3.11 运行时下**能启动；3.10/3.13 下必然 ImportError。
没有 3.11 时它们的正确语义是「视觉审查未完成」（rc=2），不是通过。

## 校验

```bash
cd assets/scripts && sha256sum -c MANIFEST.sha256     # 实测 10 行全 ": OK"
```
