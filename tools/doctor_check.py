#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""doctor_check.py — 环境体检：跑完整套数学建模流程所需工具与包是否就绪。

为什么要这个脚本（而不是让人手敲一堆 command -v）
--------------------------------------------------
本插件有 40+ 个检查器、4 条出图路线，其中一半依赖外部程序：
xelatex（编译）、latexmk+perl（编译快路线）、python+matplotlib/pandas（计算出图）、
chrome（HTML 流程图）、pdftoppm/pdfinfo/pdffonts（PDF 检查）、drawio（导出）、Git Bash（.sh 检查器）。

这些缺失**不会在开始时报错**，而是在跑到第 6 步才炸。体检的价值是把失败提前。

关键纪律
--------
1. **探测必须真跑**：版本号来自 `--version` 的真实输出，包来自真 `import`，不能凭记忆。
2. **命令存在 ≠ 能跑**：`latexmk` 在 PATH 上但缺 perl 时 `-v` 退 1 —— 必须看退出码。
   （实测：这就是之前误判"latexmk 可用"的根源）
3. **缺失要翻译成"损失什么能力"**，不只报"缺 X"。

退出码
------
    0 = 必需项齐全
    1 = 有必需项缺失（但体检本身成功）
    3 = 体检本身失败（连 python 基本功能都不行）

用法
----
    python tools/doctor_check.py [workspace] [--json] [--out .mathlab/DOCTOR.json]
"""
from __future__ import annotations

import argparse
import importlib
import json
import os
import platform
import shutil
import subprocess
import sys
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

# Windows 上 Chrome/Edge 的候选路径（与 html2figure.py 保持一致）
CHROME_WIN = [
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
]
CHROME_UNIX = [
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
]

# 必需项：缺了主流程跑不通
REQUIRED = {"xelatex", "python", "matplotlib", "pandas", "numpy"}
# 可选项：缺了只是某些能力受限
OPTIONAL = {"scipy", "sklearn", "openpyxl", "chrome", "drawio", "pdftoppm", "pdfinfo", "pdffonts", "bash", "git", "latexmk"}

# 缺失项 → 损失的能力（必须写清严重度，用户才知道要不要装）
CAPABILITY_LOSS = {
    "xelatex": ("latex_compile", "无法编译 PDF，第 7 步（编译合规）直接不可用", "阻断"),
    "python": ("python_run", "无法跑任何计算与质检器", "阻断"),
    "matplotlib": ("data_figure", "无法出数据图（第 4 步）", "阻断"),
    "pandas": ("data_read", "无法读数据，data_profile.py 失效", "阻断"),
    "numpy": ("numeric", "数值计算基本不可用", "阻断"),
    "latexmk": ("latexmk_route", "只能用多轮 xelatex 手动编译（不损失功能，只是慢）", "可接受"),
    "scipy": ("optimization", "优化/插值/统计检验受限，需手写替代", "中等"),
    "sklearn": ("ml_modeling", "机器学习类模型受限", "中等"),
    "openpyxl": ("excel_input", "无法读 .xlsx 附件（很多赛题给 Excel）", "中等"),
    "chrome": ("html_flowchart", "HTML 流程图路线不可用（若 intake 选了 html 则必须装）", "视选择"),
    "pdftoppm": ("pdf_visual_check", "PDF 视觉检查不可用，只能做元数据检查", "中等"),
    "pdfinfo": ("pdf_meta", "无法检查页数/页面尺寸", "中等"),
    "pdffonts": ("font_check", "无法检查字体嵌入与 Type3", "中等"),
    "drawio": ("drawio_route", "DrawIO 路线导出 PDF 需手动操作", "视选择"),
    "bash": ("shell_checkers", "5 个 .sh 检查器不可用（含 figure_check.sh）", "中等"),
    "git": ("vcs", "无法用 git 管理/回滚（不影响建模本身）", "轻微"),
}


def run_version(cmd: list[str], timeout: int = 20) -> tuple[int, str]:
    """真跑命令取版本。返回 (退出码, 首行输出)。找不到命令返回 (-1, '')。"""
    try:
        r = subprocess.run(
            cmd, capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=timeout
        )
        out = ((r.stdout or "") + (r.stderr or "")).strip()
        first = out.splitlines()[0] if out else ""
        return (r.returncode if isinstance(r.returncode, int) else -1), first[:160]
    except FileNotFoundError:
        return -1, ""
    except subprocess.TimeoutExpired:
        return 124, "timeout"
    except Exception as e:
        return -1, f"{type(e).__name__}: {e}"


def check_bash() -> dict:
    """Git Bash 优先（Windows 上 system32\\bash.exe 是坏的 WSL relay）。"""
    if os.name == "nt":
        for p in (r"C:\Program Files\Git\bin\bash.exe", r"C:\Program Files (x86)\Git\bin\bash.exe"):
            if Path(p).is_file():
                code, ver = run_version([p, "--version"])
                return {"found": True, "path": p, "version": ver, "works": code == 0}
        return {"found": False, "note": "未找到 Git Bash（system32\\bash.exe 是 WSL relay，不可用）"}
    exe = shutil.which("bash")
    if exe:
        code, ver = run_version([exe, "--version"])
        return {"found": True, "path": exe, "version": ver, "works": code == 0}
    return {"found": False}


def check_latexmk() -> dict:
    """latexmk 的特殊处理：必须带 perl 真跑，看退出码。

    实测：缺 perl 时 `latexmk -v` **退出码 1**、报错在 stderr、stdout 为空。
    所以"PATH 上有 latexmk"和"stdout 有版本串"两种判据都会误判，只有退出码靠得住。
    """
    exe = shutil.which("latexmk")
    if not exe:
        return {"found": False, "works": False, "perl": False}

    # 先试系统 PATH
    code, ver = run_version([exe, "-v"])
    if code == 0:
        return {"found": True, "path": exe, "works": True, "perl": True, "version": ver}

    # 系统 PATH 失败 → 试 Git 自带 perl（与 lib/gates.js 的 findGitPerl 同思路）
    perl_dir = None
    if os.name == "nt":
        for gitbin in (r"C:\Program Files\Git\bin", r"C:\Program Files (x86)\Git\bin"):
            cand = Path(gitbin).parent / "usr" / "bin" / "perl.exe"
            if cand.is_file():
                perl_dir = str(cand.parent)
                break
    if perl_dir:
        env = dict(os.environ)
        env["PATH"] = perl_dir + os.pathsep + env.get("PATH", "")
        try:
            r = subprocess.run(
                [exe, "-v"], capture_output=True, text=True,
                encoding="utf-8", errors="replace", timeout=20, env=env,
            )
            if r.returncode == 0:
                first = ((r.stdout or "") + (r.stderr or "")).strip().splitlines()
                return {
                    "found": True, "path": exe, "works": True, "perl": True,
                    "perlDir": perl_dir,
                    "version": first[0][:160] if first else "",
                    "note": "系统 PATH 无 perl，但 Git 自带 perl 可用（lib/gates.js 会自动注入）",
                }
        except Exception:
            pass

    return {
        "found": True, "path": exe, "works": False, "perl": False,
        "note": "latexmk 存在但跑不起来（多半缺 perl）；编译将回落到多轮 xelatex",
    }


def check_python_pkg(name: str) -> str | None:
    """真 import 并取版本。失败返回 None。"""
    mod = {"sklearn": "sklearn", "openpyxl": "openpyxl"}.get(name, name)
    try:
        importlib.import_module(mod)
    except Exception:
        return None
    try:
        from importlib.metadata import version as pkg_version

        pkg = {"sklearn": "scikit-learn"}.get(name, name)
        return pkg_version(pkg)
    except Exception:
        return "?"


def find_chrome() -> str | None:
    env = os.environ.get("MATHLAB_CHROME") or os.environ.get("CHROME_PATH")
    if env and Path(env).is_file():
        return env
    for p in CHROME_WIN + CHROME_UNIX:
        if Path(p).is_file():
            return p
    for name in ("chrome", "chromium", "google-chrome", "msedge"):
        hit = shutil.which(name)
        if hit:
            return hit
    return None


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="环境体检：工具与 Python 包是否就绪")
    ap.add_argument("workspace", nargs="?", default=".", help="工作区（用于写 DOCTOR.json）")
    ap.add_argument("--json", action="store_true", help="把 JSON 打到 stdout")
    ap.add_argument("--out", default=None, help="JSON 输出路径（默认 <ws>/.mathlab/DOCTOR.json）")
    args = ap.parse_args(argv)

    tools: dict = {}

    # Python 本身
    py = sys.executable or shutil.which("python") or ""
    code, ver = run_version([py, "--version"]) if py else (-1, "")
    tools["python"] = {"found": bool(py), "path": py, "version": ver, "works": code == 0}

    # xelatex
    xe = shutil.which("xelatex")
    if xe:
        code, ver = run_version([xe, "--version"])
        tools["xelatex"] = {"found": True, "path": xe, "version": ver, "works": code == 0}
    else:
        tools["xelatex"] = {"found": False}

    # latexmk（特殊：带 perl 真跑）
    tools["latexmk"] = check_latexmk()

    # PDF 三件套
    for name in ("pdftoppm", "pdfinfo", "pdffonts"):
        exe = shutil.which(name)
        if exe:
            code, ver = run_version([exe, "-v"])
            tools[name] = {"found": True, "path": exe, "version": ver, "works": True}
        else:
            tools[name] = {"found": False}

    # Chrome / Edge
    chrome = find_chrome()
    tools["chrome"] = {"found": bool(chrome), "path": chrome or ""}

    # drawio
    dj = shutil.which("drawio") or shutil.which("draw.io") or shutil.which("draw.io.exe")
    tools["drawio"] = {"found": bool(dj), "path": dj or ""}

    # Git Bash / git
    tools["bash"] = check_bash()
    g = shutil.which("git")
    tools["git"] = {"found": bool(g), "path": g or ""}

    # Python 包
    pkgs: dict = {}
    for name in ("numpy", "pandas", "matplotlib", "scipy", "sklearn", "openpyxl"):
        pkgs[name] = check_python_pkg(name)
    for name, ver_ in pkgs.items():
        tools[name] = {"found": ver_ is not None, "version": ver_ or ""}

    # ── 汇总 ────────────────────────────────────────────────────────────────
    def is_ok(name: str) -> bool:
        t = tools.get(name, {})
        if not t.get("found"):
            return False
        # latexmk 额外要求 works
        if name == "latexmk":
            return bool(t.get("works"))
        return True

    missing: list[str] = []
    for name in sorted(REQUIRED | OPTIONAL):
        if name not in tools:
            continue
        if not is_ok(name):
            # latexmk 跑不起来算"可接受缺失"，仍记入 missing 但不算阻断
            missing.append(name)

    blocking = [m for m in missing if CAPABILITY_LOSS.get(m, ("", "", ""))[2] == "阻断"]

    capabilities = {}
    for name, (cap, _why, _sev) in CAPABILITY_LOSS.items():
        capabilities[cap] = is_ok(name)

    report = {
        "version": 1,
        "checkedAt": __import__("datetime").datetime.now().astimezone().isoformat(timespec="seconds"),
        "platform": sys.platform,
        "machine": platform.machine(),
        "tools": tools,
        "pythonPackages": pkgs,
        "missing": missing,
        "blocking": blocking,
        "capabilities": capabilities,
        "capabilityNotes": {
            m: {"capability": CAPABILITY_LOSS[m][0], "loss": CAPABILITY_LOSS[m][1], "severity": CAPABILITY_LOSS[m][2]}
            for m in missing if m in CAPABILITY_LOSS
        },
    }

    out = Path(args.out) if args.out else Path(args.workspace).resolve() / ".mathlab" / "DOCTOR.json"
    try:
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
        report["outPath"] = str(out)
    except OSError as e:
        report["outError"] = str(e)

    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print("=== 环境体检 (doctor_check) ===")
        pyver = tools.get("python", {}).get("version", "")
        print(f"平台: {sys.platform} {platform.machine()}  |  {pyver}")
        print()
        for name in sorted(REQUIRED | OPTIONAL):
            t = tools.get(name)
            if not t:
                continue
            ok = is_ok(name)
            mark = "✓" if ok else "✗"
            extra = ""
            if name == "latexmk" and t.get("found") and not t.get("works"):
                extra = "  ← 存在但跑不起来（缺 perl）；编译回落多轮 xelatex"
            elif name == "bash" and t.get("found") and not t.get("works"):
                extra = "  ← 找到但不可用"
            print(f"  {mark} {name:12} {t.get('version', '')[:60]}{extra}")

        if missing:
            print(f"\n⚠ 缺失 {len(missing)} 项：")
            for m in missing:
                info = CAPABILITY_LOSS.get(m)
                if info:
                    cap, why, sev = info
                    print(f"  - {m:12} [{sev}] {why}")
                else:
                    print(f"  - {m}")
        else:
            print("\n✓ 全部就绪")

        if blocking:
            print(f"\n⛔ 阻断项 {len(blocking)} 个：{', '.join(blocking)} —— 这些不补齐，主流程跑不通")
        print(f"\n报告已写入: {report.get('outPath', '(失败)')}")

    return 1 if blocking else 0


if __name__ == "__main__":
    raise SystemExit(main())
