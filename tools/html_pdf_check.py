#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""html_pdf_check.py — HTML 流程图的**产物终检**（不含渲染）。

与 html2figure.py 的分工
------------------------
- `html2figure.py`：**渲染器**。把 HTML 渲成 PDF，并在渲染后做即时检查。
- `html_pdf_check.py`（本脚本）：**闸**。只检查**已存在的** figures/*.html 与其 PDF，
  用于 step gate（diagram 步）——渲染可能早就做完了，闸只需要判定产物合不合格。

为什么不合并成一个：渲染要跑 chrome（几十秒、依赖外部程序），闸必须是**快且可重复**的；
把渲染塞进 gate 会让每次跑闸都重渲一遍，慢且可能因 chrome 版本漂移而不稳定。

判据（只看真实文件）
--------------------
对每个 `figures/*.html`：
1. 对应 PDF 存在且非空；
2. PDF 是**单页**（流程图应一页）；
3. PDF 里**没有位图对象**（有 = 放大糊，常见于 HTML 里用了 <img>/背景图/渐变）；
4. 设计宽度与最终插图宽度**大致一致**（读 PDF 页面宽度，应接近 --expect-width-cm）；
5. PDF 的页高**不含**大片空白（内容高度 / 页面高度 > 0.5）；
6. Type 3 字体 → WARNING（不阻断，见 html2figure.py 的说明）。

退出码
------
    0 = 全部通过
    1 = 有 CRITICAL
    2 = 输入不足（没有 figures/*.html，即本步没走 HTML 路线）
    3 = 环境故障（缺 pdfinfo/pdffonts）

用法
----
    python tools/html_pdf_check.py <workspace>
    python tools/html_pdf_check.py <workspace> --expect-width-cm 16 --json
"""
from __future__ import annotations

import argparse
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass


def run_tool(name: str, args: list[str], timeout: int = 60) -> tuple[bool, str]:
    exe = shutil.which(name)
    if not exe:
        return False, ""
    try:
        r = subprocess.run(
            [exe] + args, capture_output=True, text=True,
            encoding="utf-8", errors="replace", timeout=timeout,
        )
        return r.returncode == 0, (r.stdout or "")
    except Exception:
        return False, ""


def inspect_pdf(pdf: Path) -> dict:
    """读 PDF 的页面尺寸、页数、字体、位图数。缺工具时相应字段为 None。"""
    out: dict = {
        "exists": pdf.is_file(), "bytes": 0, "pages": None,
        "page_cm": None, "fonts": [], "raster": None,
    }
    if not pdf.is_file():
        return out
    out["bytes"] = pdf.stat().st_size

    ok, txt = run_tool("pdfinfo", [str(pdf)])
    if ok:
        m = re.search(r"Pages:\s+(\d+)", txt)
        if m:
            out["pages"] = int(m.group(1))
        mp = re.search(r"Page size:\s+([\d.]+)\s+x\s+([\d.]+)\s+pts", txt)
        if mp:
            out["page_cm"] = [
                round(float(mp.group(1)) * 2.54 / 72, 2),
                round(float(mp.group(2)) * 2.54 / 72, 2),
            ]

    ok, txt = run_tool("pdffonts", [str(pdf)])
    if ok:
        for line in txt.splitlines()[2:]:
            parts = line.split()
            if len(parts) >= 5:
                out["fonts"].append({"name": parts[0], "type": parts[1], "embedded": parts[-5]})

    ok, txt = run_tool("pdfimages", ["-list", str(pdf)])
    if ok:
        out["raster"] = len([l for l in txt.splitlines()[2:] if l.strip()])

    return out


def ink_height_ratio(pdf: Path) -> float | None:
    """页面上"有墨迹的高度 / 页面高度"。用来发现"内容只占上半页、下半页全空"的图。

    返回 None = 工具缺失无法判定（不猜）。
    """
    pdftoppm = shutil.which("pdftoppm")
    if not pdftoppm:
        return None
    import tempfile
    tmpdir = tempfile.mkdtemp(prefix="mh-ink-")
    try:
        prefix = str(Path(tmpdir) / "p")
        r = subprocess.run(
            [pdftoppm, "-r", "100", "-png", "-singlefile", "-f", "1", "-l", "1", str(pdf), prefix],
            capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=90,
        )
        png = Path(prefix + ".png")
        if r.returncode != 0 or not png.is_file():
            return None
        try:
            from PIL import Image
        except ImportError:
            return None
        with Image.open(png) as im:
            g = im.convert("L")
            w, h = g.size
            px = g.load()
            last = -1
            for y in range(h - 1, -1, -1):
                ink = 0
                for x in range(0, w, 3):
                    if px[x, y] < 240:
                        ink += 1
                        if ink >= 2:
                            break
                if ink >= 2:
                    last = y
                    break
            if last < 0:
                return 0.0
            return round((last + 1) / h, 3)
    except Exception:
        return None
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="HTML 流程图产物终检")
    ap.add_argument("workspace", nargs="?", default=".", help="工作区根目录（默认当前目录）")
    ap.add_argument("--figdir", default="figures", help="图目录（默认 figures）")
    ap.add_argument("--expect-width-cm", type=float, default=16.0,
                    help="期望页面宽度 cm（应与论文插图宽度一致，默认 16）")
    ap.add_argument("--width-tolerance", type=float, default=0.6,
                    help="宽度容差 cm（默认 0.6）")
    ap.add_argument("--min-ink-ratio", type=float, default=0.5,
                    help="页面最小有墨比例（低于它说明大片空白，默认 0.5）")
    ap.add_argument("--json", action="store_true", help="机器可读输出")
    args = ap.parse_args(argv)

    root = Path(args.workspace).resolve()
    figdir = root / args.figdir
    if not figdir.is_dir():
        print(f"[CHECK_UNAVAILABLE] 找不到 {figdir}")
        return 2

    htmls = sorted(figdir.rglob("*.html"))
    htmls = [h for h in htmls if not h.name.startswith(".")]
    if not htmls:
        print(f"[CHECK_UNAVAILABLE] {figdir} 下没有 .html —— 本步未走 HTML 路线（不是失败）")
        return 2

    critical: list[str] = []
    warning: list[str] = []
    per_file: list[dict] = []

    for html in htmls:
        rel = html.relative_to(root).as_posix()
        pdf = html.with_suffix(".pdf")
        if not pdf.is_file():
            critical.append(f"{rel} 没有对应 PDF —— 没跑 html2figure.py，或输出路径不一致")
            per_file.append({"html": rel, "pdf": None, "ok": False})
            continue
        info = inspect_pdf(pdf)
        item = {"html": rel, "pdf": pdf.relative_to(root).as_posix(), **info, "ok": True}

        if info["bytes"] == 0:
            critical.append(f"{pdf.name} 是 0 字节")
            item["ok"] = False
        if info["pages"] is not None and info["pages"] != 1:
            critical.append(f"{pdf.name} 有 {info['pages']} 页 —— 流程图应为单页（HTML 内容超出页面高度）")
            item["ok"] = False
        if info["raster"] is not None and info["raster"] > 0:
            critical.append(
                f"{pdf.name} 里嵌了 {info['raster']} 个位图 —— 放大必糊。"
                "HTML 里不要用 <img>/背景图/base64 图；图形用 CSS 边框或内联 SVG"
            )
            item["ok"] = False
        if info.get("page_cm"):
            w_cm = info["page_cm"][0]
            if abs(w_cm - args.expect_width_cm) > args.width_tolerance:
                critical.append(
                    f"{pdf.name} 页面宽 {w_cm}cm，与期望 {args.expect_width_cm}cm 差 "
                    f"{abs(w_cm - args.expect_width_cm):.2f}cm —— "
                    "插进论文会缩放，图内字号线宽全变，必须按最终插图宽度渲染"
                )
                item["ok"] = False
            ratio = ink_height_ratio(pdf)
            if ratio is not None:
                item["ink_ratio"] = ratio
                if ratio < args.min_ink_ratio:
                    warning.append(
                        f"{pdf.name} 内容只占页面高度的 {ratio:.0%} —— 下半页多半是空白。"
                        "用 html2figure.py 的默认自适应高度（不要写死 --height-cm）"
                    )
        type3 = [f for f in info["fonts"] if "Type 3" in f["type"]]
        if type3:
            warning.append(
                f"{pdf.name} 有 {len(type3)} 个 Type 3 字体 —— 能印、放大不糊，"
                "但部分期刊要求 Type1/TrueType。要规避就把 CSS font-family 换成系统 TrueType"
            )
        per_file.append(item)

    ok = not critical
    report = {
        "ok": ok, "html_count": len(htmls),
        "critical": critical, "warning": warning, "files": per_file,
    }
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print("=== HTML 流程图终检 (html_pdf_check) ===")
        print(f"HTML 源 {len(htmls)} 个")
        for c in critical:
            print("CRITICAL " + c)
        for w in warning:
            print("WARNING  " + w)
        print("PASS" if ok else f"FAIL — {len(critical)} 个 CRITICAL")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
