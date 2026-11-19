#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""new_flowchart.py — 生成纯黑白线稿风格的 HTML 流程图骨架。

为什么要有模板而不是让模型从零写 HTML
--------------------------------------
1. **风格一致性**：同一篇论文里 5 张流程图，如果每张都从零写，边框粗细、箭头样式、
   字号、行距全会不一样。评委一眼就看出来是拼凑的。
2. **打印安全**：模板把 `@page`、`box-sizing`、`print-color-adjust` 都设好，
   避开"渲染出来是 A4 带大片空白"和"颜色被打印驱动吃掉"这两个坑。
3. **字号受控**：模板按"最终插图宽度"反算字号，保证插进论文后是 8–9pt 而不是 10.5pt。

风格 = 纯黑白线稿（Modex 的 style C）
--------------------------------------
- 白底、黑线（不用灰、不用彩色），线条 1.2px，圆角 4px
- 无阴影、无渐变、无背景色块（打印和复印都不失真）
- 字体优先用系统已装的 TrueType 中文字体（可显著减少 Type 3）
- 箭头用 CSS 边框三角（矢量），不用字符 →（字体依赖）

用法
----
    python tools/new_flowchart.py --type flow --out figures/flow_q1.html
    python tools/new_flowchart.py --type arch --title "模型总体架构" --out figures/arch.html
    python tools/new_flowchart.py --list      # 看有哪些版式

四种版式（对应 Modex 的 tpl_*）
------------------------------
    flow       线性流程：输入 → 处理 → 模型 → 输出（最常用）
    pipeline   多阶段流水线：横向分栏，每栏多步
    arch       分层架构：自下而上的层（数据层/模型层/应用层）
    roadmap    技术路线：带分支与汇合的路线图
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

# ── 纯黑白线稿的共用 CSS ─────────────────────────────────────────────────────
# 字体族优先真实存在的 TrueType：Windows 的中文字体名能被 fontconfig/chrome 解析，
# 比 fallback 到 sans-serif（常变成 Type 3）好得多。
BASE_CSS = """
  :root {
    --ink: #000;
    --line: 1.2px;
    --radius: 4px;
    --gap: 10px;
  }
  * { box-sizing: border-box; }
  html, body {
    margin: 0; padding: 0;
    background: #fff;
    color: var(--ink);
    font-family: "Microsoft YaHei", "SimSun", "Noto Sans CJK SC", "Source Han Sans SC", sans-serif;
    /* 关键：下面这行是"最终插图宽度 16cm 时字号落到 8.5pt"的换算基准 */
    font-size: 11.3px;   /* 16cm 页面下 ≈ 8.5pt；改 --width-cm 要同步改这里 */
    line-height: 1.35;
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  .canvas { padding: 8px; }
  /* ⛔ 不要给 body 加 padding-bottom：截图量测会把那片空白当成内容末尾，
     导致最后一块（如 arch 的数据层）被 @page 裁掉。真正需要留白时由渲染器的
     +0.5cm 安全边距负责（见 html2figure.py 的 measure_content_height）。 */
  .title {
    font-size: 1.15em; font-weight: 600; text-align: center;
    margin: 0 0 8px; letter-spacing: .02em;
  }
  /* 节点：白底黑线，无阴影无渐变 */
  .node {
    display: inline-flex; align-items: center; justify-content: center;
    border: var(--line) solid var(--ink);
    border-radius: var(--radius);
    background: #fff;
    padding: 6px 10px;
    text-align: center;
    white-space: nowrap;
  }
  .node.sub { border-radius: 999px; }            /* 圆形/胶囊：起止节点 */
  .node.diamond {                                 /* 判断节点：菱形 */
    border-radius: 0;
    transform: rotate(45deg);
    padding: 0;
  }
  .node.diamond > span { transform: rotate(-45deg); display: block; padding: 4px 6px; }
  /* 箭头：纯 CSS 三角，矢量，不依赖字体 */
  .arrow {
    display: inline-block; position: relative;
    width: 26px; height: var(--line); background: var(--ink);
    flex: 0 0 auto;
  }
  .arrow::after {
    content: ""; position: absolute; right: -1px; top: 50%;
    transform: translateY(-50%);
    border-left: 6px solid var(--ink);
    border-top: 4px solid transparent;
    border-bottom: 4px solid transparent;
  }
  .row { display: flex; align-items: center; justify-content: center; gap: var(--gap); }
  .col { display: flex; flex-direction: column; align-items: center; gap: var(--gap); }
  /* 分层架构 */
  .layer {
    border: var(--line) solid var(--ink); border-radius: var(--radius);
    padding: 6px 8px; width: 100%;
  }
  .layer + .layer { margin-top: 6px; }
  .layer-title {
    font-weight: 600; font-size: .95em; margin-bottom: 5px;
    border-bottom: 1px dashed var(--ink); padding-bottom: 3px;
  }
  .chips { display: flex; gap: 6px; flex-wrap: wrap; justify-content: center; }
  .chip {
    border: var(--line) solid var(--ink); border-radius: var(--radius);
    padding: 3px 8px; background: #fff; font-size: .95em;
  }
  /* 流水线分栏 */
  .stages { display: flex; gap: 8px; align-items: stretch; width: 100%; }
  .stage {
    flex: 1 1 0; border: var(--line) solid var(--ink); border-radius: var(--radius);
    padding: 6px; display: flex; flex-direction: column; gap: 5px;
  }
  .stage-title { font-weight: 600; font-size: .95em; text-align: center; }
  .step { border: var(--line) solid var(--ink); border-radius: var(--radius); padding: 4px 6px; font-size: .9em; }
"""

# 每种版式的 body 骨架。占位符用 {TITLE} / {NODES} 替换。
TPL_FLOW = """<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>{TITLE}</title>{CSS}</head>
<body><div class="canvas">
  <div class="title">{TITLE}</div>
  <div class="row">
    <div class="node sub"><span>输入数据</span></div>
    <div class="arrow"></div>
    <div class="node"><span>数据预处理</span></div>
    <div class="arrow"></div>
    <div class="node"><span>模型构建</span></div>
    <div class="arrow"></div>
    <div class="node"><span>参数求解</span></div>
    <div class="arrow"></div>
    <div class="node sub"><span>结果输出</span></div>
  </div>
</div></body></html>
"""

TPL_PIPELINE = """<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>{TITLE}</title>{CSS}</head>
<body><div class="canvas">
  <div class="title">{TITLE}</div>
  <div class="stages">
    <div class="stage">
      <div class="stage-title">数据准备</div>
      <div class="step">多源数据接入</div>
      <div class="step">缺失与异常处理</div>
      <div class="step">特征工程</div>
    </div>
    <div class="stage">
      <div class="stage-title">建模求解</div>
      <div class="step">模型选择</div>
      <div class="step">参数标定</div>
      <div class="step">灵敏度分析</div>
    </div>
    <div class="stage">
      <div class="stage-title">结果验证</div>
      <div class="step">交叉验证</div>
      <div class="step">误差评估</div>
      <div class="step">结论输出</div>
    </div>
  </div>
</div></body></html>
"""

TPL_ARCH = """<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>{TITLE}</title>{CSS}</head>
<body><div class="canvas">
  <div class="title">{TITLE}</div>
  <div class="col" style="width:100%">
    <div class="layer">
      <div class="layer-title">应用层</div>
      <div class="chips"><div class="chip">风险预警</div><div class="chip">可视化看板</div><div class="chip">决策支持</div></div>
    </div>
    <div class="layer">
      <div class="layer-title">模型层</div>
      <div class="chips"><div class="chip">关联分析</div><div class="chip">时空预测</div><div class="chip">情景模拟</div></div>
    </div>
    <div class="layer">
      <div class="layer-title">数据层</div>
      <div class="chips"><div class="chip">气象再分析</div><div class="chip">地形 DEM</div><div class="chip">历史灾点</div></div>
    </div>
  </div>
</div></body></html>
"""

TPL_ROADMAP = """<!DOCTYPE html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>{TITLE}</title>{CSS}</head>
<body><div class="canvas">
  <div class="title">{TITLE}</div>
  <div class="col" style="width:100%">
    <div class="row">
      <div class="node"><span>问题拆解</span></div>
      <div class="arrow"></div>
      <div class="node"><span>数据建模</span></div>
      <div class="arrow"></div>
      <div class="node"><span>结果验证</span></div>
    </div>
    <div class="row" style="margin-top:6px">
      <div class="node" style="width:30%"><span>问题一：关联分析</span></div>
      <div class="node" style="width:30%"><span>问题二：临界阈值</span></div>
      <div class="node" style="width:30%"><span>问题三：时空预测</span></div>
    </div>
    <div class="row" style="margin-top:6px">
      <div class="node sub" style="width:60%"><span>综合研判与防灾建议</span></div>
    </div>
  </div>
</div></body></html>
"""

TEMPLATES = {
    "flow": (TPL_FLOW, "线性流程：输入 → 处理 → 模型 → 输出"),
    "pipeline": (TPL_PIPELINE, "多阶段流水线：横向分栏，每栏多步"),
    "arch": (TPL_ARCH, "分层架构：应用层 / 模型层 / 数据层"),
    "roadmap": (TPL_ROADMAP, "技术路线：分支与汇合"),
}


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="生成纯黑白线稿风格的 HTML 流程图骨架")
    ap.add_argument("--type", choices=sorted(TEMPLATES), default="flow", help="版式（默认 flow）")
    ap.add_argument("--title", default="技术路线图", help="图标题（会被 LaTeX caption 取代时可不改）")
    ap.add_argument("--out", default=None, help="输出 HTML（默认 figures/flow.html）")
    ap.add_argument("--width-cm", type=float, default=16.0,
                    help="设计宽度 cm（默认 16，应与论文插图宽度一致）")
    ap.add_argument("--list", action="store_true", help="列出可用版式")
    args = ap.parse_args(argv)

    if args.list:
        print("可用版式：")
        for k, (_, desc) in sorted(TEMPLATES.items()):
            print(f"  {k:10} {desc}")
        return 0

    tpl, _ = TEMPLATES[args.type]
    # 字号随设计宽度线性换算：11.3px 是 16cm 宽度下约 8.5pt 的基准值
    font_px = round(11.3 * args.width_cm / 16.0, 2)
    css = BASE_CSS.replace("font-size: 11.3px;", f"font-size: {font_px}px;")
    html = tpl.format(TITLE=args.title, CSS=f"<style>{css}</style>")

    out = Path(args.out) if args.out else Path("figures") / f"{args.type}.html"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(html, encoding="utf-8")

    height_guess = {"flow": 3.2, "pipeline": 4.5, "arch": 6.0, "roadmap": 5.0}[args.type]
    print(f"已生成 {args.type} 版式：{out}")
    print(f"  设计宽度 {args.width_cm}cm，正文字号 {font_px}px（≈{font_px * 0.75:.1f}pt）")
    # ⛔ 模板**不写 @page**：尺寸由 html2figure.py 决定。
    #    早先这里写死了 @page，导致渲染器的"量内容高度再定页"被静默跳过，
    #    arch 版式因此被切成 2 页。模板只管样式，页面尺寸归渲染器。
    print(f"  下一步：python tools/html2figure.py {out} --width-cm {args.width_cm}")
    print(f"          （高度由渲染器量测内容后自动定；也可用 --height-cm {height_guess} 强制）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
