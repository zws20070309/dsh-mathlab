#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""html2figure.py — 把 HTML 流程图/架构图渲染成可直接进 LaTeX 的矢量 PDF。

为什么需要这个脚本（而不是让模型自己拼 chrome 命令）
----------------------------------------------------
HTML→PDF 有三个坑，每次手拼都会踩一遍，而且踩了不一定看得出来：

1. **打印尺寸**：chrome 默认按 A4 整页打印，图会被塞在左上角、留一大片空白，
   或者按 CSS 宽度被裁掉。必须用 `@page { size: <宽> <高>; margin: 0 }` 精确控制。
2. **字号缩放**：图最终按 `\\includegraphics[width=0.8\\textwidth]`（约 13cm）插入论文。
   若按 16cm 设计、字号 13px，插进论文后实际只有约 10.5pt；论文图内字号要 8–9pt
   （正文小四 12pt 的 0.7 倍）才合格。所以**设计宽度要和最终插图宽度对齐**。
3. **字体类型**：chrome 用 Skia 出 PDF，中文字常被写成 **Type 3**（位图化字形描述）。
   Type 3 能印、放大不糊（仍是矢量指令），但部分期刊/学校要求 Type1/TrueType。
   本脚本渲染后会**检查并如实报告**，不假装通过。

用法
----
    python tools/html2figure.py <input.html> [-o figures/fig_roadmap.pdf]
                                  [--width-cm 16] [--height-cm 6]
                                  [--dpi-check] [--json]

退出码
------
    0 = 渲染成功且检查通过
    1 = 渲染成功但**有阻断问题**（如出成了位图、空白、尺寸为 0）
    2 = 输入不足（html 不存在）
    3 = 环境故障（找不到 chrome/edge、chrome 崩了）

⚠ 关于 Type 3 字体：**默认不算失败**（它是可印的矢量），只在 `--strict-font` 时算失败。
   原因：把默认行为设成失败会让绝大多数中文图都报错，那是训练用户忽略告警。
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

# Chrome/Edge 的常见安装位置（Windows）。按顺序探测，不猜。
CHROME_CANDIDATES_WIN = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
]
CHROME_CANDIDATES_UNIX = [
    "/usr/bin/google-chrome",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
]


def find_browser() -> str | None:
    """找可用的 Chromium 内核浏览器。先看环境变量，再按候选路径，最后看 PATH。"""
    env = os.environ.get("MATHLAB_CHROME") or os.environ.get("CHROME_PATH")
    if env and Path(env).is_file():
        return env
    for p in CHROME_CANDIDATES_WIN + CHROME_CANDIDATES_UNIX:
        if Path(p).is_file():
            return p
    for name in ("chrome", "chromium", "google-chrome", "msedge"):
        hit = shutil.which(name)
        if hit:
            return hit
    return None


def ensure_page_css(html: str, width_cm: float, height_cm: float | None, *, probe: bool = False) -> str:
    """注入 @page 尺寸与"无外边距"规则，并确保 body 不吃默认 margin。

    height_cm=None 表示**只设宽度**（探针模式用）：让 chrome 按内容出页。
    非探针模式下若 height_cm=None，说明量测失败，退回一个保守高度（调用方应已知会）。

    只在用户没自己写 @page 时注入（尊重用户显式设定）。
    """
    size = f"{width_cm}cm" if height_cm is None else f"{width_cm}cm {height_cm}cm"
    inject = (
        f"<style id=\"__mh_page__\">\n"
        f"@page {{ size: {size}; margin: 0; }}\n"
        f"html, body {{ margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }}\n"
        f"* {{ -webkit-font-smoothing: antialiased; }}\n"
        # 探针模式：让根元素高度跟着内容走，chrome 才会按内容裁页（而非填满 A4）
        + ("html, body { height: auto !important; min-height: 0 !important; }\n" if height_cm is None else "")
        + f"</style>\n"
    )
    if re.search(r"@page\s*\{", html):
        return html  # 用户自己定了，别覆盖
    if re.search(r"</head>", html, re.I):
        return re.sub(r"</head>", inject + "</head>", html, count=1, flags=re.I)
    if re.search(r"<html[^>]*>", html, re.I):
        return re.sub(r"(<html[^>]*>)", r"\1\n<head>" + inject + "</head>", html, count=1, flags=re.I)
    return inject + html


def render(browser: str, html_path: Path, out_pdf: Path, width_cm: float, height_cm: float) -> tuple[int, str, str]:
    """调 chrome headless 出 PDF。返回 (code, stdout, stderr)。"""
    # 用 --user-data-dir 指向临时目录，避免污染用户 profile / 撞上已运行的 chrome
    profile = tempfile.mkdtemp(prefix="mh-chrome-")
    cmd = [
        browser,
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        "--no-first-run",
        "--no-pdf-header-footer",          # 关键：不打印页眉页脚
        "--print-to-pdf-no-header",        # 老版本参数名
        f"--user-data-dir={profile}",
        f"--print-to-pdf={out_pdf}",
        html_path.as_uri(),
    ]
    try:
        # ⛔ 必须显式指定编码：Windows 默认 GBK，chrome 的 stderr 含 UTF-8 字节时
        #    会抛 UnicodeDecodeError 并在线程里炸掉（只影响读取线程，但输出会被吞）。
        r = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=180,
        )
        return r.returncode, r.stdout or "", r.stderr or ""
    except subprocess.TimeoutExpired:
        return 124, "", "chrome 渲染超时（180s）"
    finally:
        shutil.rmtree(profile, ignore_errors=True)


def pdf_info(pdf: Path) -> dict:
    """用 pdfinfo / pdfimages / pdffonts 取真实信息。缺工具就标 unavailable，不猜。"""
    info: dict = {"exists": pdf.is_file(), "bytes": 0, "pages": None, "fonts": [], "raster": None, "tools": {}}
    if not pdf.is_file():
        return info
    info["bytes"] = pdf.stat().st_size

    def run(name: str, args: list[str]) -> tuple[bool, str]:
        exe = shutil.which(name)
        if not exe:
            info["tools"][name] = "missing"
            return False, ""
        info["tools"][name] = "ok"
        try:
            r = subprocess.run(
                [exe] + args,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=60,
            )
            return r.returncode == 0, (r.stdout or "")
        except Exception:
            return False, ""

    ok, out = run("pdfinfo", [str(pdf)])
    if ok:
        # 页数：兼容 "Pages:" 与本地化输出；也接受 "Pages: 1" 行尾带 \r
        m = re.search(r"^Pages:\s+(\d+)", out, re.M)
        if not m:
            m = re.search(r"Pages:\s+(\d+)", out)  # 兜底：非行首
        if m:
            info["pages"] = int(m.group(1))
        # 真实页面尺寸（用于验证 --width-cm / 自适应高度是否生效）
        mp = re.search(r"Page size:\s+([\d.]+)\s+x\s+([\d.]+)\s+pts", out)
        if mp:
            info["page_pt"] = [float(mp.group(1)), float(mp.group(2))]
            info["page_cm"] = [round(float(mp.group(1)) * 2.54 / 72, 2),
                               round(float(mp.group(2)) * 2.54 / 72, 2)]

    # pdffonts：判断字体类型（Type 3 / TrueType / Type 1 / CID）
    ok, out = run("pdffonts", [str(pdf)])
    if ok:
        for line in out.splitlines()[2:]:
            parts = line.split()
            if len(parts) >= 5:
                name = parts[0]
                ftype = parts[1]
                emb = parts[-5] if len(parts) >= 5 else "?"
                info["fonts"].append({"name": name, "type": ftype, "embedded": emb})

    # pdfimages -list：有任何一行 = 里面嵌了位图（HTML 出图可能是位图化的字形）
    ok, out = run("pdfimages", ["-list", str(pdf)])
    if ok:
        lines = [l for l in out.splitlines()[2:] if l.strip()]
        info["raster"] = len(lines)

    return info


def detect_bottom_clipping(pdf: Path, rows: int = 3, threshold: int = 8) -> bool | None:
    """检测页面底边是否还有内容像素（= 图很可能被裁切）。

    做法：`pdftoppm` 渲第一页成 PNG → 读最后 `rows` 行 → 数非白像素。
    返回 True（疑似裁切）/ False（底部干净）/ None（工具缺失，无法判定 —— 不猜）。

    为什么不用 pdfinfo 的页面尺寸判断：尺寸对不代表内容没被切，
    内容可能超出 content-box 而 chrome 悄悄截断。只有看像素才可靠。
    """
    pdftoppm = shutil.which("pdftoppm")
    if not pdftoppm:
        return None
    tmpdir = tempfile.mkdtemp(prefix="mh-clip-")
    try:
        prefix = str(Path(tmpdir) / "p")
        r = subprocess.run(
            [pdftoppm, "-r", "120", "-png", "-singlefile", "-f", "1", "-l", "1", str(pdf), prefix],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=90,
        )
        png = Path(prefix + ".png")
        if r.returncode != 0 or not png.is_file():
            return None
        try:
            from PIL import Image  # Pillow 由插件环境提供
        except ImportError:
            return None
        with Image.open(png) as im:
            im = im.convert("L")  # 灰度
            w, h = im.size
            if h <= rows:
                return None
            px = im.load()
            inked = 0
            for y in range(h - rows, h):
                for x in range(w):
                    if px[x, y] < 200:  # 非白
                        inked += 1
            return inked >= threshold
    except Exception:
        return None
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)


def measure_content_height(browser: str, html_path: Path, width_cm: float) -> float | None:
    """测量 HTML 内容的真实高度（cm）。

    ⛔ 两条走过的弯路，别重踩：
      1) `scrollHeight`：chrome `--dump-dom` 下被窗口高度污染（实测 window-size=2000
         时量出 49cm，内容实际 6cm）。
      2) `@page { size: Wcm }` 只给宽度：chrome 会用一个**默认高度**把页撑满
         （实测不同内容都量出 16.22cm），不是内容高度。

    可靠做法：**截图 + 找最后一行非白像素**。
      用 `--screenshot` 以固定窗口宽度出全页图，扫描从底往上第一条有墨迹的行，
      换算成 cm 即为内容高度。这个值是"真实画出来的东西有多高"，不受 @page 影响。
    """
    profile = tempfile.mkdtemp(prefix="mh-measure-")
    shot = html_path.with_name(html_path.stem + ".__mh_shot__.png")
    # 窗口宽度 = 设计宽度换算成像素（96dpi）；高度给足，让内容自然展开
    win_w = max(320, int(round(width_cm * 96 / 2.54)))
    win_h = 4000
    cmd = [
        browser, "--headless=new", "--disable-gpu", "--no-sandbox", "--no-first-run",
        f"--user-data-dir={profile}",
        f"--window-size={win_w},{win_h}",
        "--hide-scrollbars",
        "--force-device-scale-factor=1",
        f"--screenshot={shot}",
        html_path.as_uri(),
    ]
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8",
                           errors="replace", timeout=120)
        if r.returncode != 0 or not shot.is_file():
            return None
        try:
            from PIL import Image
        except ImportError:
            return None
        with Image.open(shot) as im:
            g = im.convert("L")
            w, h = g.size
            px = g.load()
            # 从底往上找第一条有非白像素的行
            last_ink = -1
            for y in range(h - 1, -1, -1):
                row_ink = 0
                for x in range(0, w, 2):  # 隔列采样，够用且快
                    if px[x, y] < 240:
                        row_ink += 1
                        if row_ink >= 3:
                            break
                if row_ink >= 3:
                    last_ink = y
                    break
            if last_ink < 0:
                return None
            # 像素 → cm（截图 1 CSS px = 1 设备 px，因为 force-device-scale-factor=1）
            content_cm = last_ink / 96 * 2.54
            # ⛔ 下边要留够余量：@page 高度 == 内容高度时，浏览器会认为"刚好装不下"
            #    （亚像素/舍入），把最后一点挤到第 2 页。实测 0.15cm 不够，0.5cm 稳定单页。
            return round(content_cm + 0.5, 2)
    except Exception:
        return None
    finally:
        try:
            shot.unlink()
        except OSError:
            pass
        shutil.rmtree(profile, ignore_errors=True)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="HTML 流程图 → 矢量 PDF（含尺寸/位图/字体检查）")
    ap.add_argument("html", help="输入 HTML 文件")
    ap.add_argument("-o", "--out", default=None, help="输出 PDF（默认与 html 同名 .pdf）")
    ap.add_argument("--width-cm", type=float, default=None,
                    help="页面宽度 cm（默认 16，即 \\textwidth 的常见值；应与最终插图宽度一致）")
    ap.add_argument("--height-cm", type=float, default=None,
                    help="页面高度 cm（默认 auto=按内容量测；给固定值会强制裁切）")
    ap.add_argument("--auto-height", action="store_true", default=None,
                    help="按 HTML 实际内容高度自动定页面高（默认开启；给了 --height-cm 则关闭）")
    ap.add_argument("--strict-font", action="store_true",
                    help="把 Type 3 字体当失败（默认只告警，因为它是可印的矢量）")
    ap.add_argument("--json", action="store_true", help="机器可读输出")
    args = ap.parse_args(argv)

    html_path = Path(args.html).resolve()
    if not html_path.is_file():
        print(f"[html2figure] 输入不存在：{html_path}", file=sys.stderr)
        return 2

    # 默认尺寸：宽度对齐论文插图（16cm 接近 A4 正文宽 6.3in≈16cm）；
    # 高度默认自适应：先量内容高度，再把 @page 设成略大一点，避免"边缘被切"或"多出一页"。
    width_cm = args.width_cm if args.width_cm is not None else 16.0
    measured_cm: float | None = None
    if args.height_cm is not None:
        height_cm: float | None = args.height_cm
    elif args.auto_height is False:
        height_cm = 6.0
    else:
        height_cm = None  # 自适应（下面量测后填）

    browser = find_browser()
    if not browser:
        print("[html2figure] 找不到 Chrome/Edge（可用 MATHLAB_CHROME 环境变量指定路径）", file=sys.stderr)
        return 3

    # 注入 @page；写到同目录临时文件，避免覆盖用户原 HTML
    raw = html_path.read_text(encoding="utf-8", errors="replace")

    # 自适应高度：先量内容真实高度，把 @page 设成"内容高度 + 安全边距"的一页。
    # 这样不会出现"内容少时大片空白"（写死 height）、也不会"边缘被切"或"多出一页"（纯自适应）。
    if height_cm is None:
        measured_cm = measure_content_height(browser, html_path, width_cm)
        if measured_cm:
            height_cm = measured_cm
            print(f"[html2figure] 量测内容高度 {measured_cm}cm，按此出单页", file=sys.stderr)

    patched = ensure_page_css(raw, width_cm, height_cm)
    tmp_html = html_path.with_name(html_path.stem + ".__mh_page__.html")
    tmp_html.write_text(patched, encoding="utf-8")

    out_pdf = Path(args.out).resolve() if args.out else html_path.with_suffix(".pdf")
    out_pdf.parent.mkdir(parents=True, exist_ok=True)

    try:
        code, so, se = render(browser, tmp_html, out_pdf, width_cm, height_cm)
    finally:
        try:
            tmp_html.unlink()
        except OSError:
            pass

    if code != 0 or not out_pdf.is_file():
        print(f"[html2figure] chrome 渲染失败 rc={code}", file=sys.stderr)
        if se.strip():
            print(se.strip()[:1500], file=sys.stderr)
        return 3

    info = pdf_info(out_pdf)

    # ── 判定 ────────────────────────────────────────────────────────────────
    critical: list[str] = []
    warning: list[str] = []

    if not info["exists"] or info["bytes"] == 0:
        critical.append("PDF 没生成或为 0 字节")
    if info["pages"] is not None and info["pages"] != 1:
        warning.append(f"PDF 有 {info['pages']} 页（流程图应为 1 页；HTML 内容可能超出 --height-cm）")
    if info["raster"] is not None and info["raster"] > 0:
        critical.append(
            f"PDF 里嵌了 {info['raster']} 个位图 —— 放大后会糊。"
            "常见原因：HTML 里用了 <img>/background-image/base64 图，或 CSS 渐变被栅格化"
        )
    type3 = [f for f in info["fonts"] if "Type 3" in f["type"]]
    if type3:
        msg = (
            f"{len(type3)} 个字体是 Type 3（{', '.join(sorted({f['name'].split('+')[-1] for f in type3}))[:120]}）。"
            "Type 3 能印、放大不糊，但部分期刊/学校要求 Type1/TrueType。"
            "规避办法：把中文字体换成系统已装的 TrueType 并在 CSS 里显式 font-family；"
            "或改用 DrawIO/TikZ 出图。"
        )
        (critical if args.strict_font else warning).append(msg)

    # ── 底边裁切检测 ────────────────────────────────────────────────────────
    # 自适应高度时 chrome 按内容高度出页，最后一块内容的下边框可能正好压在页边被切掉。
    # 做法：把 PDF 第一页渲成 PNG，看最底部若干行是否还有非白像素。
    # 若底部 3 行内仍有墨迹 ⇒ 内容很可能被切（真实事故：arch 版式数据层被切一半）。
    if info["pages"] == 1:
        cut = detect_bottom_clipping(out_pdf)
        if cut is not None:
            if cut:
                warning.append(
                    "页面底边仍有内容像素 —— 图可能被裁切（常见于自适应高度）。"
                    "给 HTML 的 body 加 padding-bottom，或改用 --height-cm 显式指定更高页面。"
                )
            info["bottom_clipped"] = cut

    ok = not critical
    report = {
        "ok": ok,
        "input": str(html_path),
        "output": str(out_pdf),
        "page_cm": [width_cm, height_cm],
        "browser": browser,
        "pdf": info,
        "critical": critical,
        "warning": warning,
    }

    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print("=== HTML → PDF 流程图渲染 ===")
        print(f"  输入: {html_path.name}")
        print(f"  输出: {out_pdf}  ({info['bytes']:,} B, {info['pages']} 页)")
        if info.get("page_cm"):
            pw, ph = info["page_cm"]
            print(f"  实际页面: {pw}cm × {ph}cm" + ("" if height_cm is not None else "（高度自适应）"))
        print(f"  设计宽度: {width_cm}cm（应与论文插图宽度一致）")
        print(f"  浏览器: {Path(browser).name}")
        if info["fonts"]:
            print(f"  字体: {len(info['fonts'])} 个")
            for f in info["fonts"][:6]:
                mark = "  ⚠ Type3" if "Type 3" in f["type"] else ""
                print(f"    - {f['name'][:44]:44} {f['type']:10} emb={f['embedded']}{mark}")
        if info["raster"] is not None:
            print(f"  位图对象: {info['raster']}（应为 0）")
        for w in warning:
            print("WARNING  " + w)
        for c in critical:
            print("CRITICAL " + c)
        print("PASS" if ok else "FAIL")

    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
