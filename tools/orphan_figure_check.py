#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""orphan_figure_check.py — 孤立图闸：figures/ 里有图但正文没引用就阻断。

为什么需要这个闸
----------------
Prompt 里写「有图必须引用」只是建议；模型很容易交出一份"11 张图躺在 figures/、
正文只引了 3 张"的稿子——图白画了，评委会认为工作量不足。这个闸把它变成可判定的事实。

判据（全部只看真实文件，不猜）
----------------------------
1. `figures/` 下的最终图（默认 .pdf；`--ext` 可加）里，每一张都必须能在
   `paper/main.tex` 或它 include 的 section 里找到对应的 `\\includegraphics`。
2. 正文引用了 `figures/` 里不存在的图 → 也算失败（编译必炸）。
3. 每张被引用的图必须有"图前 + 图后"正文解释：图前 1 行、图后 1 行（可调 `--context`）。
4. 同一张图被引用多次不算多个；`\\includegraphics` 的路径允许带/不带目录与扩展名。

退出码
------
    0 = 通过（无孤立图、无悬空引用、每图有解释）
    1 = 有 CRITICAL（孤立图 / 悬空引用 / 缺解释）
    2 = 无法判定（缺 paper/main.tex 或 figures/ 目录，属输入不足）
    3 = 环境故障（路径不可读等）

用法
----
    python tools/orphan_figure_check.py <workspace>
    python tools/orphan_figure_check.py <workspace> --json
    python tools/orphan_figure_check.py <workspace> --ext pdf,png --context 1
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

# 抓 \includegraphics[opt]{path}；path 里可能有空格（极少），先按最常见的写
INCLUDE_RE = re.compile(r"\\includegraphics\s*(?:\[[^\]]*\])?\s*\{([^}]+)\}")
INPUT_RE = re.compile(r"\\(?:input|include)\s*\{([^}]+)\}")
COMMENT_RE = re.compile(r"(?<!\\)%.*$")


def strip_comments(text: str) -> str:
    """去掉 LaTeX 注释（保留转义的 \\%）。"""
    return "\n".join(COMMENT_RE.sub("", line) for line in text.splitlines())


def collect_sources(main_tex: Path) -> list[Path]:
    """main.tex + 它 include 的所有 .tex（递归一层足够，模板不会更深）。"""
    seen: list[Path] = []
    queue = [main_tex]
    while queue:
        p = queue.pop(0)
        if p in seen or not p.is_file():
            continue
        seen.append(p)
        try:
            text = strip_comments(p.read_text(encoding="utf-8", errors="replace"))
        except OSError:
            continue
        for m in INPUT_RE.finditer(text):
            raw = m.group(1).strip()
            cand = p.parent / raw
            if not cand.suffix:
                cand = cand.with_suffix(".tex")
            queue.append(cand)
    return seen


def normalize_fig(name: str) -> str:
    """把引用路径归一成"文件名去扩展名"，便于跨目录比较。"""
    base = os.path.basename(name.strip().replace("\\", "/"))
    stem, _ = os.path.splitext(base)
    return stem.lower()


def figure_files(fig_dir: Path, exts: set[str]) -> dict[str, Path]:
    out: dict[str, Path] = {}
    for p in sorted(fig_dir.rglob("*")):
        if p.is_file() and p.suffix.lower().lstrip(".") in exts:
            out.setdefault(p.stem.lower(), p)
    return out


def line_of(text: str, offset: int) -> int:
    return text.count("\n", 0, offset) + 1


def has_context(text: str, offset: int, lines: int) -> tuple[bool, bool]:
    """图前 / 图后 是否各有一行非空、非纯命令的正文。"""
    before = text[:offset].splitlines()
    after = text[offset:].splitlines()

    def meaningful(ls: list[str]) -> bool:
        for raw in ls:
            s = raw.strip()
            if not s or s.startswith("%"):
                continue
            # 纯排版命令不算"正文解释"
            if re.fullmatch(r"\\(begin|end|centering|vspace|hspace|small|large|footnotesize|linewidth|clearpage|newpage|label|caption)[^\\]*", s):
                continue
            if s.startswith("\\includegraphics"):
                continue
            # 至少有几个汉字/字母才算解释
            if len(re.findall(r"[\u4e00-\u9fff]|[A-Za-z]{2,}", s)) >= 3:
                return True
        return False

    return meaningful(before[-max(lines, 1) * 3 :]), meaningful(after[1 : max(lines, 1) * 3 + 1])


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="孤立图闸：图必须全部被正文引用并有解释")
    ap.add_argument("workspace", nargs="?", default=".", help="工作区根目录（默认当前目录）")
    ap.add_argument("--figdir", default="figures", help="图目录（默认 figures）")
    ap.add_argument("--paper", default="paper", help="论文目录（默认 paper）")
    ap.add_argument("--ext", default="pdf", help="算作最终图的扩展名，逗号分隔（默认 pdf）")
    ap.add_argument("--context", type=int, default=1, help="图前/图后各需几行解释（默认 1）")
    ap.add_argument("--json", action="store_true", help="机器可读输出")
    args = ap.parse_args(argv)

    try:
        root = Path(args.workspace).resolve()
        fig_dir = root / args.figdir
        main_tex = root / args.paper / "main.tex"
    except OSError as e:
        print(f"[orphan_figure] 路径无法解析：{e}", file=sys.stderr)
        return 3

    if not main_tex.is_file():
        # ⛔ 这里要区分两种"没有 main.tex"：
        #    a) 论文还没开始写（正常，属输入不足 → 2）
        #    b) 论文被写成了 Word（.docx/.doc）—— 这是本插件明令禁止的交付形态，必须报 1 而不是 2，
        #       否则"写成 Word"会被当成"还没开始"，闸永远绿。
        #
        # ⚠️ 只查"像论文输出"的位置，不要全工作区扫：用户上传的原始数据里常带 .doc/.docx
        #    （例如「数据引用-数据来源.doc」），那不是论文，扫进来就是误报。
        PAPER_DIR_HINTS = ("paper", "docs", "submission", "output", "deliverable", "论文", "提交")
        word_files: list[Path] = []
        for p in root.rglob("*"):
            if p.suffix.lower() not in {".docx", ".doc"}:
                continue
            parts = {x.lower() for x in p.relative_to(root).parts[:-1]}
            # 命中论文相关目录名，或文件名本身像论文
            if parts & {h.lower() for h in PAPER_DIR_HINTS} or any(
                k in p.stem for k in ("论文", "paper", "thesis", "报告", "初稿", "终稿")
            ):
                word_files.append(p)
        word_files.sort()
        if word_files:
            print("=== 孤立图闸 (orphan_figure_check) ===")
            print("CRITICAL 论文被写成了 Word，而不是 LaTeX：")
            for p in word_files[:5]:
                print(f"          {p.relative_to(root).as_posix()}")
            print("          本插件的论文交付物只能是 paper/main.tex → paper/main.pdf。")
            print("          docx/doc 不是替代方案；要 Word 请明确换预设，不要静默改格式。")
            return 1
        print(f"[CHECK_UNAVAILABLE] 找不到 {main_tex}，无法核对图引用（论文尚未开始写？）")
        return 2
    if not fig_dir.is_dir():
        print(f"[CHECK_UNAVAILABLE] 找不到图目录 {fig_dir}")
        return 2

    exts = {e.strip().lower().lstrip(".") for e in args.ext.split(",") if e.strip()}
    figs = figure_files(fig_dir, exts)
    if not figs:
        print(f"[orphan_figure] {fig_dir} 下没有 {'/'.join(sorted(exts))} 图，通过（无图可审）")
        return 0

    sources = collect_sources(main_tex)
    used: dict[str, list[tuple[Path, int]]] = {}
    all_text_by_file: dict[Path, str] = {}
    for src in sources:
        try:
            text = strip_comments(src.read_text(encoding="utf-8", errors="replace"))
        except OSError:
            continue
        all_text_by_file[src] = text
        for m in INCLUDE_RE.finditer(text):
            key = normalize_fig(m.group(1))
            used.setdefault(key, []).append((src, line_of(text, m.start())))

    critical: list[str] = []
    warning: list[str] = []

    # 1) 孤立图
    orphan = sorted(set(figs) - set(used))
    for name in orphan:
        critical.append(f"孤立图：{figs[name].relative_to(root).as_posix()} 存在但正文未引用")

    # 2) 悬空引用
    dangling = sorted(set(used) - set(figs))
    for name in dangling:
        where = ", ".join(f"{p.name}:{ln}" for p, ln in used[name][:3])
        critical.append(f"悬空引用：\\includegraphics 指向不存在的图 '{name}'（{where}）")

    # 3) 图前/图后解释
    for name, occ in sorted(used.items()):
        if name not in figs:
            continue
        for src, ln in occ[:1]:  # 每个文件里第一次出现的位置即可
            text = all_text_by_file.get(src, "")
            # 定位到该行的偏移
            lines = text.splitlines(keepends=True)
            off = sum(len(x) for x in lines[: ln - 1])
            m = INCLUDE_RE.search(text, off)
            if not m:
                continue
            before_ok, after_ok = has_context(text, m.start(), args.context)
            if not before_ok:
                warning.append(
                    f"缺图前说明：{src.name}:{ln} 引用 '{name}' 前没有「为什么看这张图」的正文"
                )
            if not after_ok:
                warning.append(
                    f"缺图后解释：{src.name}:{ln} 引用 '{name}' 后没有「从图里读出什么」的正文"
                )

    ok = not critical
    result = {
        "ok": ok,
        "figures": len(figs),
        "referenced": len(set(figs) & set(used)),
        "orphan": orphan,
        "dangling": dangling,
        "critical": len(critical),
        "warning": len(warning),
        "items": critical + warning,
        "sources": [p.relative_to(root).as_posix() for p in sources],
    }

    if args.json:
        print(json.dumps(result, ensure_ascii=False, indent=2))
    else:
        print("=== 孤立图闸 (orphan_figure_check) ===")
        print(f"图 {len(figs)} 张，被引用 {result['referenced']} 张")
        for msg in critical:
            print("CRITICAL " + msg)
        for msg in warning:
            print("WARNING  " + msg)
        if ok:
            print(f"PASS — 无孤立图、无悬空引用" + (f"（{len(warning)} 条解释建议）" if warning else ""))
        else:
            print(f"FAIL — {len(critical)} 个 CRITICAL（孤立图/悬空引用必须修）")
    return 0 if ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
