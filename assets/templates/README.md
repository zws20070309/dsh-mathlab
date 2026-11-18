# assets/templates/

16 个竞赛 LaTeX 模板（磁盘上实际 16 个目录，与 `lib/index.js:47-51` 的 16 个名字不完全一致，见末尾差异）。

入库 62 个文件 / 13,811,899 B（其中字体 20 个 / 13,214,312 B，非字体 42 个 / 597,587 B）。
另有 11 个大字体（单文件 >5 MB，合计 145,422,868 B）**不进 git**，清单与自备路径见 [FONTS.md](FONTS.md)。
全部 62 个文件的 SHA256 与 harvest 源逐字节一致（0 处不一致，见 `MANIFEST.sha256`）。

## 目录清单

| 目录 | 主类文件 | 文件数 | 入库字节 | 大字体（自备） |
|---|---|---:|---:|---|
| `apmcm/` | `apmcmthesis.cls` 13,953 | 3 | 18,812 | — |
| `apmcm_zh/` | `MathorCupmodeling.cls` 6,867 | 2 | 8,160 | — |
| `changsanjiao/` | `yrdmcm.cls` 12,556 | 6 | 772,222 | — |
| `cumcm/` | `cumcmthesis.cls` 27,297 | 2 | 31,008 | `simkai.ttf` + `simsun.ttc` |
| `default/` | （`ctexart`，无类文件） | 1 | 3,100 | — |
| `diangongbei/` | `neepumcm.cls` 10,551 | 6 | 770,156 | — |
| `dongsansheng/` | `nemcmthesis.cls` 15,865 | 3 | 18,022 | — |
| `huashubei/` | `JXUSTmodeling.cls` 7,281 | 2 | 9,234 | — |
| `huawei/` | `gmcmthesis.cls` 22,971 | 4 | 257,575 | `KaiTi.ttf` `LiSu.ttf` `SimHei.ttf` `simsun.ttf` |
| `huazhong/` | `cumcmthesis.cls` 26,960 | 2 | 29,722 | `simkai.ttf` + `simsun.ttc` |
| `mathorcup/` | `MathorCupmodeling.cls` 6,818 | 2 | 9,455 | — |
| `mathorcup_bigdata/` | `MathorCupmodeling.cls` 6,818 | 2 | 9,498 | — |
| `mcm/` | `mcmthesis.cls` 10,564 | 3 | 19,994 | — |
| `shuweibei/` | `nmmcm.cls` 12,165 | 14 | 1,584,505 | — |
| `stats/` | （`ctexart` + `cover station.tex`） | 5 | 7,873,622 | — |
| `wuyi/` | `cumcmthesis.cls` 28,969 | 5 | 2,396,814 | `simkai.ttf` `simsun.ttc` `YaHei.Consolas.1.11b.ttf` |

源码侧原始 73 个文件 / 159,234,767 B。

## 已知限制（实测，不是推测）

1. **16 个目录全部缺 `sections/` 章节骨架。** 每个 `main.tex` 都有 9~10 条 `\input{sections/…}`；
   递归查 `-Filter sections` 目录计数为 **0**。模板是版式资产，直接 `xelatex` 会在 `\input` 处失败。
   `huawei/main.tex:74` 引用的是 `appendix/A_code`，同样不存在。
2. `shuweibei/` 引用 5 个不存在的外部文件：`main.tex:184` `gonghao`、`:461` `fig1.pdf`、
   `:492` `fig4.pdf`、`:631` `./code/mcmthesis-matlab1.m`、`:636` `./code/mcmthesis-sudoku.cpp`。
3. `stats/` 是唯一带图片以外**自备字体**需求的正文模板（`main.tex:32` `:34`）。
4. `dongsansheng/nemcmthesis.cls:114` 期望 `./misc/times.ttf`，该目录不在模板里（有 `\IfFontExistsTF` 兜底走 `TeX Gyre Termes`）。
5. 字体许可见 [FONTS.md](FONTS.md) 第四节第 4 条：`fsGB2312.ttf` / `fzxbsongti.TTF` 是商业字体，授权未核实。

## 与 `lib/index.js` 的差异（只报告，不改 lib/：不在本任务写域）

- `lib/index.js:48` 列了 `cumcm_bigdata`，但**磁盘上不存在这个目录**。
- 磁盘上有 `apmcm_zh/`（2 文件 / 8,160 B），`lib/index.js:48` **未登记**。
- 因此「16 个名字」不等于「这 16 个目录」：实为 15 个同名 + 1 个未登记目录。

## 校验

`MANIFEST.sha256` 是本目录 62 个入库文件的 `sha256  相对路径` 两列清单，
由复制时的源文件哈希与目标文件哈希双向比对后写出，全部相等。

```bash
# 逐文件复核（Git Bash）
cd assets/templates && sha256sum -c MANIFEST.sha256
# 实测：62 行全部 ": OK"，0 处失败
```
