---
name: mathlab-doctor
description: 环境体检（随时可跑）—— 检查跑完整套数学建模流程所需的工具与 Python 包是否就绪（xelatex/latexmk/perl/python/matplotlib/pandas/Chrome/pdftoppm 等），对缺失项给出精确安装命令，并说明"缺哪个会损失哪个能力"。不自动安装，只在用户确认后执行。
---

# 环境体检（Doctor）

> 这一步**不产出论文**，它回答一个问题：**这台机器能不能跑完整套流程？缺的东西会损失什么？**
>
> 为什么要有：本插件有 40+ 个检查器和 4 条出图路线，其中一半依赖外部程序。
> 缺 `xelatex` 就出不了 PDF；缺 Chrome 就用不了 HTML 流程图；缺 `pdftoppm` 就做不了视觉检查。
> 这些缺失**不会在开始时报错**，而是在跑到第 6 步时才炸——那时已经浪费了大量工作。

## 什么时候跑

- **开工前**（推荐）：intake 之后、prob-analysis 之前跑一次，把环境问题提前暴露。
- **报错时**：任何"命令找不到""导入失败"的报错，先跑这个，别猜。
- 用户显式要求时。

## 必须产出

| 路径 | 内容 | 机器判定标准 |
|---|---|---|
| `.mathlab/DOCTOR.json` | 本机环境快照（工具版本、Python 包版本、缺失项、能力损失说明） | 文件存在、JSON 合法、含 `missing` 与 `capabilities` 两段 |
| 对话里的一份体检摘要 | 必需项通过数 / 缺失项及其能力影响 / 建议安装命令 | 每项缺失都写"损失哪个能力" |

DOCTOR.json 结构：

```json
{
  "version": 1,
  "checkedAt": "2026-11-19T14:00:00+08:00",
  "platform": "win32",
  "tools": {
    "xelatex": { "found": true, "version": "MiKTeX-XeTeX 4.10", "path": "..." },
    "latexmk": { "found": true, "works": true, "perl": true, "note": "Git 自带 perl 已自动发现" },
    "python":  { "found": true, "version": "3.10.11" },
    "chrome":  { "found": true, "path": "..." },
    "pdftoppm": { "found": true }
  },
  "pythonPackages": {
    "numpy": "2.2.6", "pandas": "2.x", "matplotlib": "3.10.9",
    "scipy": null, "sklearn": null, "openpyxl": null
  },
  "missing": ["scipy", "drawio"],
  "capabilities": {
    "latex_compile": true,
    "latexmk_route": true,
    "html_flowchart": true,
    "pdf_visual_check": true,
    "optimization": false,
    "ml_modeling": false,
    "excel_input": false
  }
}
```

## 执行步骤

### 1. 先跑插件自带的机器体检

插件已经有一个工具做大部分事，**不要手写一堆 `command -v`**：

```bash
python tools/doctor_check.py . --json > .mathlab/DOCTOR.json
```

它会检查：`xelatex` / `latexmk`(+perl) / `python` / `matplotlib` / `pandas` / `numpy` /
`scipy` / `sklearn` / `openpyxl` / `chrome`(或 edge) / `pdftoppm` / `pdfinfo` / `pdffonts` /
`drawio` / `bash`(Git Bash) / `git`，并把结果写成上面的结构。

退出码：`0` 必需项齐全 / `1` 有必需项缺失 / `3` 体检本身失败。

### 2. 读结果，按"能力损失"解释给用户

**不要只报"缺 scipy"**——用户不知道缺 scipy 会怎样。按下表翻译：

| 缺失项 | 损失的能力 | 严重度 |
|---|---|---|
| `xelatex` | **无法编译 PDF**，第 7 步直接不可用 | 阻断 |
| `latexmk` 或 perl | 只能用多轮 xelatex 手动编译（功能不损失，只是慢） | 可接受 |
| `python` | 无法跑任何计算与质检器 | 阻断 |
| `matplotlib` | 无法出数据图（第 4 步） | 阻断 |
| `pandas` | 无法读数据、`data_profile.py` 失效 | 阻断 |
| `numpy` | 数值计算基本不可用 | 阻断 |
| `scipy` | 优化/插值/统计检验受限，需手写替代实现 | 中等 |
| `sklearn` | 机器学习类模型受限 | 中等 |
| `openpyxl` | **无法读 `.xlsx` 附件**（很多赛题给 Excel） | 中等 |
| `chrome`/`edge` | **HTML 流程图路线不可用**（若 intake 选了 html 则必须装） | 视选择 |
| `pdftoppm` | **PDF 视觉检查不可用**（只能做元数据检查） | 中等 |
| `pdfinfo`/`pdffonts` | 无法检查页数/字体嵌入 | 中等 |
| `drawio` | DrawIO 路线导出 PDF 需手动操作 | 视选择 |
| Git Bash | 5 个 `.sh` 检查器不可用 | 中等 |

### 3. 给精确安装命令（按平台）

只列**缺失项**的命令，不要把所有平台命令都倒给用户。

**Windows（winget 优先）**：
```powershell
winget install MiKTeX.MiKTeX            # xelatex + latexmk
winget install Python.Python.3.11       # python
winget install Google.Chrome            # HTML 流程图 / PDF 转图
winget install JGraph.Draw              # drawio 导出
winget install oschwartz10612.poppler   # pdftoppm / pdfinfo / pdffonts
# Python 包：
python -m pip install numpy pandas matplotlib scipy scikit-learn openpyxl
```

**macOS（brew）**：
```bash
brew install --cask mactex              # 或 brew install texlive（更小，需自己补中文包）
brew install python
brew install --cask google-chrome
brew install --cask drawio
brew install poppler
pip3 install numpy pandas matplotlib scipy scikit-learn openpyxl
```

**Linux（apt / dnf / pacman）**：
```bash
# Debian/Ubuntu
sudo apt install texlive-xetex texlive-lang-chinese latexmk python3 python3-pip \
                 poppler-utils chromium-browser
# Fedora
sudo dnf install texlive-scheme-medium texlive-lang-chinese latexmk python3 poppler-utils
# Arch
sudo pacman -S texlive-most texlive-langchinese latexmk python poppler
pip3 install numpy pandas matplotlib scipy scikit-learn openpyxl
```

**perl（latexmk 依赖）**：Windows 上推荐用 **Git 自带**的 perl——
`C:\Program Files\Git\usr\bin\perl.exe`。插件的 `lib/gates.js` 已能自动发现它，
不需要单独安装（若连 Git 都没装，装 Git for Windows 即可，顺带解决 Git Bash）。

### 4. 询问是否安装（**不自动装**）

列出缺失的**必需项**后问一句：

> 以下必需项缺失：`<列表>`。要不要我现在给安装命令逐条执行？（y/N）

- 用户同意 → 逐条执行，每步打印真实结果；装完**重跑第 1 步**确认生效。
- 用户拒绝 → 把命令贴出来让他自己装，并说明"缺这些时哪些步骤会被跳过"。
- **绝不静默安装**：安装会改系统，必须用户明确点头。

### 5. 把结论写进 BRIEF（可选但推荐）

若 `flowchartEngine` 选了 `html` 但本机没有 Chrome，**当场指出矛盾**并让用户二选一：
装 Chrome，或把引擎改成 DrawIO/TikZ。不要等到第 5 步才发现。

## 质检闸

本步没有"闸"——它本身就是诊断。唯一的硬要求：

- **体检结果必须来自真实探测**，不能凭记忆写"应该有"。
  版本号要真跑 `--version`，包要真 `import`，路径要真 `Test-Path`。
- 退出码 `1` 时不许继续往下走：先把必需项补齐或明确接受损失，并在 `DOCTOR.json` 里
  记录"用户已知悉并接受"（`acceptedGaps: [...]`）。

## 失败处理

| 情况 | 处置 |
|---|---|
| 体检脚本自己跑不起来（缺 python） | 先解决 python；用系统 `python3` 或 `py -3` 试 |
| 命令存在但跑失败（如 latexmk 在但缺 perl） | **看退出码，不要看 PATH**：`latexmk -v` 退 1 就是跑不起来 |
| 版本太老（如 Python 3.7） | 说明插件要求（Python ≥ 3.8，推荐 3.10+），给出升级命令 |
| 用户说"装不了/没权限" | 记录为 `acceptedGaps`，跑一次"最小能力集"验证（prob-analysis/coding/figure 的闸能否跑） |
| 平台检测不出来 | 打印三平台命令让用户自己选，不要猜 |

## 禁止

- **禁止自动安装**。改系统环境必须用户明确同意。
- **禁止只报"缺什么"不说"损失什么"**。用户需要知道严重度才能决定装不装。
- **禁止把可选项当必需项**：`drawio`、`scipy`、`sklearn`、`openpyxl` 都不是跑通主流程的必需项
  （但缺 `openpyxl` 时要提醒"Excel 附件读不了"）。
- **禁止凭记忆填版本号**。没跑就是 `null`。
- **禁止跳过体检直接开工**。开工后才发现缺 xelatex，返工成本远高于现在花 30 秒。
