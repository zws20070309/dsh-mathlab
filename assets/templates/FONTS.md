# assets/templates/FONTS.md

大字体（单文件 >5 MB）不进 git：它们单独占 145,422,868 B，是仓库体积的 8.7 倍于其余全部资产。
本文件登记**哪些字体需要用户自备、放在哪个路径、被哪个文件引用**。

排除规则写在 `assets/templates/.gitignore`（11 条，与下表一一对应）。
仓库根 `.gitignore` 不在本任务写域内，未改动。

## 一、需要自备的字体（11 个，均已用 `git check-ignore -v` 验证被忽略）

| 放置路径 | 字节 | 引用的文件 |
|---|---:|---|
| `cumcm/simkai.ttf` | 11,787,328 | `cumcm/cumcmthesis.cls:159` `\setCJKfamilyfont{kai}[AutoFakeBold]{simkai.ttf}` |
| `cumcm/simsun.ttc` | 18,008,680 | `cumcm/cumcmthesis.cls:161` `{SimSun}`（TeX Live 按文件名回落，未显式给路径） |
| `huawei/KaiTi.ttf` | 11,785,184 | `huawei/gmcmthesis.cls:289` `KaiTi_GB2312` / `:292` `KaiTi`（按字体**名**找系统字体，不按文件） |
| `huawei/LiSu.ttf` | 9,223,160 | `huawei/gmcmthesis.cls:298` `\setCJKfamilyfont{zhli}{LiSu}`（同样按字体名） |
| `huawei/SimHei.ttf` | 10,050,868 | `huawei/gmcmthesis.cls:294` `\setCJKsansfont[AutoFakeBold=2.15]{SimHei}` |
| `huawei/simsun.ttf` | 10,499,104 | `huawei/gmcmthesis.cls:288` `\setCJKmainfont[AutoFakeBold=2.15,...]{SimSun}` |
| `huazhong/simkai.ttf` | 11,787,328 | `huazhong/cumcmthesis.cls:157`（与 cumcm 同一文件，SHA256 相同） |
| `huazhong/simsun.ttc` | 18,008,680 | `huazhong/cumcmthesis.cls:159`（与 cumcm 同一文件，SHA256 相同） |
| `wuyi/simkai.ttf` | 11,787,328 | `wuyi/cumcmthesis.cls:201`（同上） |
| `wuyi/simsun.ttc` | 18,008,680 | `wuyi/cumcmthesis.cls:203`（同上） |
| `wuyi/YaHei.Consolas.1.11b.ttf` | 14,476,528 | `wuyi/cumcmthesis.cls:129` `:134` `\newfontfamily\yaheiconsola{...}` + `\setmonofont` |

上面这 11 个文件的 SHA256 前 12 位（自备时可用于核对）：
`simkai.ttf`=9dd76f7ab430、`simsun.ttc`=05068fa1acae、`KaiTi.ttf`=f49873fbe168、
`LiSu.ttf`=e5a3a1e2e2cb、`SimHei.ttf`=c582099366b2、`huawei/simsun.ttf`=ca4da082cd97、
`wuyi/YaHei.Consolas.1.11b.ttf`=89f1d0174412。

## 二、已随包发布的字体（单文件 ≤5 MB，共 20 个 / 13,214,312 B，未被忽略）

`changsanjiao/fonts/`、`diangongbei/fonts/`、`shuweibei/fonts/`、`shuweibei/` 各 4 个 UbuntuMono
（Regular/Bold/Italic/BoldItalic = 174,860 / 199,044 / 193,936 / 189,892 B，四目录 SHA256 相同，4×757,732 = 3,030,928 B）；
`stats/fsGB2312.ttf` 3,996,872 B、`stats/fzxbsongti.TTF` 3,835,244 B；
`wuyi/Fira Code Retina Nerd Font Complete.otf` 2,285,564 B、`wuyi/MONACO.TTF` 65,704 B。
合计 20 个文件 13,214,312 B；模板目录其余 42 个文件仅 597,587 B。

这些是模板自身用 `Path=fonts/` 显式引用、缺文件就**无法**编译的，所以随包发布。
5 MB 阈值只用来决定「进不进 git」，不是许可判断。

## 三、自备后的验证方式

```bash
# 1. 确认文件在位、哈希对得上（Windows 上可用 certutil）
certutil -hashfile assets/templates/cumcm/simsun.ttc SHA256

# 2. 确认 .gitignore 生效（有输出 = 被忽略，正确）
git check-ignore -v assets/templates/cumcm/simsun.ttc

# 3. 真正编译一个模板（字体是否被找到只有 xelatex 说了算）
cd assets/templates/cumcm && xelatex -interaction=nonstopmode main.tex
```

## 四、已知限制（不是「装好字体就能编」）

1. **16 个模板目录都不含 `sections/` 章节骨架。** 每个 `main.tex` 都有 9~10 条
   `\input{sections/…}`，磁盘上 0 个 `sections/` 目录（`Get-ChildItem -Recurse -Directory -Filter sections` 计数为 0）。
   直接 `xelatex main.tex` 会因找不到章节文件而失败。模板是**版式**资产，章节骨架要由上层技能生成。
   > 已由 `tools-src/scaffold-sections.mjs` 补齐（详见该脚本与 `assets/templates/README.md`）。
2. `shuweibei/` 引用了不存在的图片与代码：`main.tex:184` `gonghao`、`:461` `fig1.pdf`、
   `:492` `fig4.pdf`、`:631` `./code/mcmthesis-matlab1.m`、`:636` `./code/mcmthesis-sudoku.cpp`。
3. `huawei/gmcmthesis.cls:289` 引用的 `KaiTi_GB2312` 在简体 Windows 上才有；
   `C:/bootfont.bin` 存在与否决定走哪一支（`:287` 的 `\IfFileExists`）。
   **实测本机 `C:\bootfont.bin` 不存在，故该分支不会执行**；同层还有 macOS 专用的
   `Baoli SC`/`Heiti SC`/`Songti SC`/`Kaiti SC`/`Menlo`，在 Windows 上同样不会被用到 ——
   那是模板**有意的分平台设计**，不是缺陷。
4. `stats/main.tex` 原先硬编码 `fsGB2312.ttf` / `fzxbsongti.TTF`（方正**商业字体**），
   缺文件则整个模板编译失败。**已改为条件加载**：
   `\IfFontExistsTF` 找得到就用方正原字体，找不到退回 TeX 发行版自带的
   `FandolSong-Regular.otf` / `FandolSong-Bold.otf`（开源，随 MiKTeX/TeX Live 分发），
   并打印 `PackageWarning` 说明降级。装了方正字体的人版式与官方一致，没装的人也能编译。
   **本仓库仍不分发这两个商业字体文件。**

## 五、字体体检工具（`tools-src/font_doctor.py`）

不用猜缺什么——直接跑体检：

```bash
python tools-src/font_doctor.py            # 人读报告
python tools-src/font_doctor.py --json     # 机器可读
python tools-src/font_doctor.py --template cumcm
```

它做三件事：

1. **扫描**每个模板 `.cls`/`.tex`/`.sty` 里所有字体声明（`\setCJKmainfont` /
   `\setCJKfamilyfont` / `\setmainfont` / `\fontspec` 等），共识别 40+ 处引用。
2. **在两级来源里查**：系统字体目录（`C:\Windows\Fonts` 等）+ TeX 发行版
   （用 `kpsewhich` 查 `texgyre*.otf` / `Fandol*.otf`，这是 TeX Gyre 与 Fandol 的正确位置）。
3. **标注上下文**：给每个字体标出它处在什么条件里（`[仅 macOS]` / `[else 分支]` /
   `[IfFileExists 条件分支内]`）。这样你能判断「这个缺失是否真的会影响我当前平台」，
   而不是被一堆 macOS 字体吓到。

退出码：`0` 全部找得到；`2` 有缺失但给了补救指引；`3` 环境问题（模板目录不存在等）。

### 为什么不把字体打进仓库

- **许可**：`SimSun`/`SimHei`/`KaiTi`/`Times New Roman`/`Courier New` 是 Microsoft 随
  Windows 分发的商业字体；`fsGB2312`/`fzxbsongti` 是方正商业字体。把它们复制进一个
  MIT 仓库再分发，等于替字体厂商做授权决定——仓库无权这么做。
- **体积**：仅 11 个大字体就 138 MiB，克隆仓库会变成下载字体包。
- **无效**：模板绝大多数是**按字体名**引用（`\setCJKmainfont{SimSun}`），系统装了就用
  系统那份；把同名字体塞进仓库反而可能遮蔽用户已装的版本。

正确做法就是本节的体检工具 + 条件加载：**能编译的保证能编译，缺的自备，不分发别人的字体。**

