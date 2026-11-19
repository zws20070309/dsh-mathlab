#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""字体体检与自备引导 —— 让模板在自己机器上能编译，而不是把商业字体塞进仓库。

为什么不把字体打进仓库
----------------------
1. **许可**：SimSun / SimHei / KaiTi / Times New Roman / Courier New 是 Microsoft
   随 Windows 分发的商业字体；fsGB2312 / fzxbsongti 是方正商业字体。把它们复制进
   一个 MIT 仓库再分发，等于替字体厂商做出授权决定，这件事仓库无权做。
2. **体积**：仅 11 个大字体就 138 MiB，克隆仓库会变成下载字体包。
3. **无效**：模板里绝大多数是**按字体名**引用（`\\setCJKmainfont{SimSun}`），
   系统装了就用系统那份；把同名字体文件塞进仓库反而可能遮蔽用户已装的版本。

所以正确做法是：**检测本机缺什么，告诉用户怎么补**，而不是替用户分发。

用法
----
    python tools-src/font_doctor.py                 # 体检当前机器
    python tools-src/font_doctor.py --json          # 机器可读
    python tools-src/font_doctor.py --template cumcm  # 只看某个模板要什么

退出码
------
    0 = 所有被模板引用的字体本机都找得到（或已有等价替代）
    2 = 有缺失，但给了可执行的补救指引（不是硬失败）
    3 = 检查本身无法进行（找不到模板目录等环境问题）
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

# ── 字体名 → 可接受的本机文件名/族名别名 ──────────────────────────────────────
# 键 = 模板里写的字体名；值 = 本机可能出现的形式（小写、去空格比较）。
# 只放**事实等价**的别名（同一字体的不同文件名），不做"长得差不多就算"的模糊匹配。
ALIASES = {
    "simsun": ("simsun", "simsunb", "songti", "宋体"),
    "simhei": ("simhei", "heiti", "黑体"),
    "kaiti": ("kaiti", "stkaiti", "simkai", "楷体"),
    "lisu": ("lisu", "隶书"),
    "fangsong": ("fangsong", "simfang", "仿宋"),
    "microsoftyahei": ("msyh", "microsoftyahei", "yahei"),
    "timesnewroman": ("times", "timesnewroman", "tnr"),
    "arial": ("arial",),
    "couriernew": ("cour", "couriernew"),
    "ubuntu mono": ("ubuntumono",),
    "ubuntu-mono": ("ubuntumono",),
    "ubuntumono": ("ubuntumono",),
    "firacode": ("firacode",),
    "monaco": ("monaco",),
    "consolas": ("consola", "consolas"),
    # macOS 字体（huawei 模板引用）：Windows/Linux 上本来就不会有
    "baolisc": ("baoli", "baolisc"),
    "heitisc": ("heiti", "heitisc", "stheiti"),
    "kaitisc": ("kaiti", "kaitisc", "stkaiti"),
    "songtisc": ("songti", "songtisc", "stsong"),
    "menlo": ("menlo",),
    "kaitigb2312": ("kaitigb2312", "simkai", "kaiti", "stkaiti", "kaiti_gb2312"),
}

# 开源/随 TeX 发行版分发的等价替代：缺失时可建议，而不是硬塞商业字体。
OPEN_SUBSTITUTES = {
    "simsun": ("FandolSong（TeX Live 自带）", "Noto Serif CJK SC（SIL OFL）"),
    "simhei": ("FandolHei（TeX Live 自带）", "Noto Sans CJK SC（SIL OFL）"),
    "kaiti": ("FandolKai（TeX Live 自带）", "LXGW WenKai（SIL OFL）"),
    "lisu": ("（无常用开源等价）",),
    "fangsong": ("FandolFang（TeX Live 自带）",),
    "microsoftyahei": ("Noto Sans CJK SC（SIL OFL）",),
    "timesnewroman": ("TeX Gyre Termes（GUST 许可，随发行版）",),
    "arial": ("TeX Gyre Heros（GUST 许可，随发行版）",),
    "couriernew": ("TeX Gyre Cursor（GUST 许可，随发行版）",),
    "ubuntu mono": ("Ubuntu Mono（Ubuntu Font Licence）",),
    "ubuntumono": ("Ubuntu Mono（Ubuntu Font Licence）",),
    "firacode": ("Fira Code（SIL OFL）",),
    "monaco": ("（Monaco 为 Apple 商业字体，无开源等价；建议改用 Fira Code）",),
    "consolas": ("（Consolas 为 Microsoft 商业字体；建议改用 Fira Code）",),
    # macOS 字体：Windows/Linux 上不存在，给出跨平台替代
    "baolisc": ("（仅 macOS，Windows 无；建议改用 FandolKai 或 Noto Serif CJK）",),
    "heitisc": ("Noto Sans CJK SC（SIL OFL）/ FandolHei（随 TeX 发行版）",),
    "kaitisc": ("LXGW WenKai（SIL OFL）/ FandolKai（随 TeX 发行版）",),
    "songtisc": ("Noto Serif CJK SC（SIL OFL）/ FandolSong（随 TeX 发行版）",),
    "menlo": ("（仅 macOS；建议改用 Fira Code / JetBrains Mono，均 SIL OFL）",),
    "kaitigb2312": ("FandolKai（随 TeX 发行版）/ LXGW WenKai（SIL OFL）",),
    "fsgb2312.ttf": ("（方正 GB2312 商业字体，不能随仓库分发；建议改用 FandolSong 或 Noto Serif CJK SC）",),
    "fzxbsongti.ttf": ("（方正小标宋商业字体，不能随仓库分发；建议改用 Noto Serif CJK SC Bold）",),
}

FONT_EXTS = {".ttf", ".ttc", ".otf", ".otc", ".pfb"}

# 模板里引用字体的常见写法
PATTERNS = [
    re.compile(r"\\set(?:CJK)?(?:main|sans|mono)font(?:\[[^\]]*\])?\{([^}]+)\}"),
    re.compile(r"\\setCJKfamilyfont\{[^}]*\}(?:\[[^\]]*\])?\{([^}]+)\}"),
    re.compile(r"\\newCJKfontfamily(?:\[[^\]]*\])?\{[^}]*\}\{([^}]+)\}"),
    re.compile(r"\\fontspec(?:\[[^\]]*\])?\{([^}]+)\}"),
]


def font_dirs() -> list[Path]:
    """本机可能放字体的目录。"""
    dirs: list[Path] = []
    if os.name == "nt":
        windir = os.environ.get("WINDIR", r"C:\Windows")
        dirs += [Path(windir) / "Fonts"]
        local = os.environ.get("LOCALAPPDATA")
        if local:
            dirs.append(Path(local) / "Microsoft" / "Windows" / "Fonts")
    else:
        dirs += [Path("/usr/share/fonts"), Path("/usr/local/share/fonts"), Path.home() / ".fonts"]
    return [d for d in dirs if d.is_dir()]


def installed() -> dict[str, list[str]]:
    """扫描本机字体文件 → {小写文件名去空格: [实际路径]}。"""
    found: dict[str, list[str]] = {}
    for d in font_dirs():
        try:
            for entry in d.rglob("*"):
                if entry.suffix.lower() in FONT_EXTS and entry.is_file():
                    key = re.sub(r"[\s_\-]", "", entry.stem.lower())
                    found.setdefault(key, []).append(str(entry))
        except OSError:
            continue
    return found


def normalize(name: str) -> str:
    return re.sub(r"\s+", "", name.strip().lower())


def kpse_find(font_file: str) -> str | None:
    """TeX 发行版自带的字体（TeX Gyre / Fandol 等）不在系统字体目录，要用 kpsewhich 查。

    返回命中路径或 None。找不到 kpsewhich / 找不到字体都返回 None（不猜）。
    """
    try:
        import shutil
        import subprocess

        exe = shutil.which("kpsewhich")
        if not exe:
            return None
        out = subprocess.run(
            [exe, font_file], capture_output=True, text=True, timeout=8
        )
        p = (out.stdout or "").strip()
        return p or None
    except Exception:
        return None


def lookup(name: str, have: dict[str, list[str]]) -> list[str]:
    """按别名表查本机是否有这个字体；返回命中的真实路径列表。

    两级查找：
    1. 系统字体目录（Windows: C:\\Windows\\Fonts；Linux: /usr/share/fonts 等）
    2. TeX 发行版字体（kpsewhich），用于 TeX Gyre / Fandol 这类随发行版分发的字体
    """
    key = normalize(name)
    candidates = ALIASES.get(key, (key,))
    hits: list[str] = []
    for cand in candidates:
        c = re.sub(r"[\s_\-]", "", cand.lower())
        for hk, paths in have.items():
            if c and (c in hk or hk in c):
                hits += paths
    # TeX 发行版字体：用名字直接问 kpsewhich
    # TeX Gyre 的实际文件名带 -regular 后缀（texgyretermes-regular.otf），先试这个再试无后缀
    if not hits:
        stem = re.sub(r"\.(ttf|otf|ttc)$", "", key, flags=re.I)
        probes = []
        for base in (stem, stem.replace("texgyre", "texgyre") if stem.startswith("texgyre") else stem):
            probes += [base + "-regular.otf", base + "-regular.ttf",
                       base + ".otf", base + ".ttf", base + ".pfb"]
        for probe in probes:
            p = kpse_find(probe)
            if p:
                hits.append(p)
                break
    return sorted(set(hits))


def _context_flags(lines: list[str], idx: int) -> str:
    """给一个字体引用打上下文标记，帮助用户判断它是否真的会被用到。

    静态分析跨平台条件分支很容易出错（嵌套 if/else/fi、\\IfFileExists 的
    花括号分支都会干扰）。与其给出一个可能错的"必需/不必要"二元判断，
    不如把**它处在什么条件里**如实标出来，让用户自己判断。
    """
    # 向上找最近的条件标记
    flags: list[str] = []
    depth = 0
    for j in range(idx, -1, -1):
        s = lines[j].strip()
        if s.startswith("%"):
            continue
        sl = s.lower()
        if re.fullmatch(r"\\fi\b.*", sl):
            depth += 1
        elif re.search(r"\\ifmcm@(mac|windows|linux)\b", sl) or re.search(r"\\if(mac|windows|linux)\b", sl):
            if depth > 0:
                depth -= 1
                continue
            m = re.search(r"\\if(?:mcm@)?(mac|windows|linux)\b", sl)
            if m:
                flags.append("仅 " + {"mac": "macOS", "windows": "Windows", "linux": "Linux"}[m.group(1)])
            break
        elif re.fullmatch(r"\\else\b.*", sl) and depth == 0:
            flags.append("else 分支")
            break
    # 特殊：\\IfFileExists 分支
    for j in range(max(0, idx - 12), idx):
        if "\\IfFileExists" in lines[j]:
            flags.append("IfFileExists 条件分支内")
            break
    return "；".join(flags)


def scan_template(tpl: Path) -> dict[str, set[str]]:
    """一个模板引用了哪些字体名，并记录每个字体的上下文标记。"""
    result: dict[str, set[str]] = {}

    for f in list(tpl.rglob("*.cls")) + list(tpl.rglob("*.tex")) + list(tpl.rglob("*.sty")):
        try:
            lines = f.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            continue

        for idx, line in enumerate(lines):
            stripped = line.strip()
            if stripped.startswith("%"):
                continue
            for pat in PATTERNS:
                for m in pat.finditer(stripped):
                    raw = m.group(1).strip()
                    if not raw or raw.startswith("\\"):
                        continue
                    ctx = _context_flags(lines, idx)
                    result.setdefault(raw, set())
                    if ctx:
                        result[raw].add(ctx)
    return result


def main() -> int:
    ap = argparse.ArgumentParser(description="字体体检：本机缺哪些模板要的字体，怎么补")
    ap.add_argument("--templates", default=None, help="模板根目录（默认 assets/templates）")
    ap.add_argument("--template", default=None, help="只检查某个模板（目录名）")
    ap.add_argument("--json", action="store_true", help="输出机器可读 JSON")
    args = ap.parse_args()

    here = Path(__file__).resolve().parent
    root = Path(args.templates) if args.templates else here.parent / "assets" / "templates"
    if not root.is_dir():
        print(f"[font_doctor] 找不到模板目录：{root}", file=sys.stderr)
        return 3

    tpls = [root / args.template] if args.template else sorted(p for p in root.iterdir() if p.is_dir())
    tpls = [t for t in tpls if t.is_dir()]
    if not tpls:
        print(f"[font_doctor] 没找到可检查的模板目录", file=sys.stderr)
        return 3

    have = installed()
    report = {"templates": {}, "missing": {}, "checked_fonts": 0, "found": 0}
    for tpl in tpls:
        refs = scan_template(tpl)
        report["checked_fonts"] += len(refs)
        status = {}
        for name, ctx in sorted(refs.items()):
            hits = lookup(name, have)
            status[name] = {"paths": hits, "context": sorted(ctx)}
            if hits:
                report["found"] += 1
            else:
                report["missing"].setdefault(name, {"templates": [], "context": set()})
                report["missing"][name]["templates"].append(tpl.name)
                report["missing"][name]["context"] |= ctx
        report["templates"][tpl.name] = status

    # set 不能 JSON 序列化
    missing_json = {
        k: {"templates": sorted(set(v["templates"])), "context": sorted(v["context"])}
        for k, v in report["missing"].items()
    }

    if args.json:
        out = {
            "templates": {k: {n: v["paths"] for n, v in s.items()} for k, s in report["templates"].items()},
            "missing": missing_json,
            "checked_fonts": report["checked_fonts"],
            "found": report["found"],
        }
        print(json.dumps(out, ensure_ascii=False, indent=2))
    else:
        print("=== 字体体检 ===")
        print(f"模板目录：{root}")
        print(f"检查模板：{len(tpls)} 个；引用字体 {report['checked_fonts']} 处，可在本机找到 {report['found']} 处")
        if not missing_json:
            print("\n✓ 所有被引用的字体本机都能找到（或按名字由系统/TeX 发行版解析）。")
            print("  若编译仍报字体缺失，多半是字体缓存问题：")
            print("     运行一次 MiKTeX Console → Tasks → Refresh file name database")
            print("     Linux: fc-cache -fv")
        else:
            print(f"\n⚠ 本机找不到 {len(missing_json)} 种字体：")
            for n, info in sorted(missing_json.items()):
                ctx = f"  [{info['context'][0]}]" if info["context"] else ""
                print(f"  - {n}{ctx}")
                print(f"      被 {', '.join(info['templates'])} 使用")
                subs = OPEN_SUBSTITUTES.get(normalize(n))
                if subs:
                    print(f"      开源替代：{' / '.join(subs)}")
                else:
                    print(f"      开源替代：（未登记，请查该字体许可后再决定）")
            print("\n注意：带 [仅 macOS] / [else 分支] 标记的字体**在 Windows 上本来就不会被用到**，")
            print("     那是模板的分平台设计，不是缺陷。只有无标记或标记为当前平台的才需要处理。")
            print("\n补救方式（三选一）：")
            print("  1. 安装字体到系统（Windows：右键 .ttf → 安装）")
            print("  2. 改用上面的开源替代字体（改 .cls 里那一行，前提是该分支在当前平台生效）")
            print("  3. 把自备字体放到模板目录并用文件名引用（不要把商业字体提交进仓库）")
        print("\n说明：本仓库**不分发**商业字体（SimSun/SimHei/Times New Roman 等 Windows 自带；")
        print("      fsGB2312/fzxbsongti 为方正商业字体）。详见 assets/templates/FONTS.md。")

    return 0 if not missing_json else 2


if __name__ == "__main__":
    raise SystemExit(main())
