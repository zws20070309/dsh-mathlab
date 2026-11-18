#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""simulated_review.py — 模拟审稿两阶段 CLI（prepare → Agent 阅读稿件产出 result JSON → finalize）。

本脚本**不生成任何审稿意见**。它只做六件事：
  1. 选表（assets/review-forms/forms.json，从真实 dump 解析）
  2. 构造评审任务包（13 条规则 + 评审表 + 已知事实 + 稿件正文）
  3. 计算稿件指纹（内容变了才重写任务包）
  4. 校验 Agent 返回的结构化 JSON
  5. 把每条引文逐字回查稿件（定位 / 仅空白差异 / 未定位）
  6. 按规则 6 降档，渲染只读报告 SIMULATED_REVIEW.md（绝不改稿件）

评审内容由 DSH 主 Agent 阅读稿件后产出；不调用任何外部模型 API、不需要密钥、不引入 MCP。

退出码
  0  成功（prepare 新建任务包 / status=unchanged / finalize 且引文全部定位或仅有空白差异）
  1  输入错误（找不到稿件、未知评审表、result 文件不存在或不是合法 JSON、找不到 forms.json）
  2  结构化结果校验失败（缺字段、decision 不在表内、scores 键或取值非法等），不写报告
  3  finalize 成功但存在**未定位引文**，报告已写出并在对应条目上标注「未定位」
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import sys
from datetime import datetime, timezone
from pathlib import Path

SCRIPT_VERSION = "1.0.0"
ROOT = Path(__file__).resolve().parent.parent
FORMS_PATH = ROOT / "assets" / "review-forms" / "forms.json"

# 从 dump 解析出的模块常量（forms.json.constants.module）在运行期被读入下面的缺省值；
# 这里的缺省值用于 forms.json 缺失该字段时兜底，与 REVIEW-PROMPT.txt:42-68 一致。
FALLBACK_CONST = {
    "MAX_ISSUES": 30,
    "MAX_INTEGRITY": 8,
    "DOC_LIMIT": 90000,
    "DOC_LIMIT_SMALL": 45000,
    "REPORT_NAME": "SIMULATED_REVIEW.md",
    "INEXACT": "引文和原文略有出入",
    "REQ_EXCERPT": 3000,
}

MANUSCRIPT_CANDIDATES = (
    "paper/main.tex",
    "main.tex",
    "manuscript/main.tex",
    "paper/main.md",
    "main.md",
    "manuscript.md",
)
MANUSCRIPT_GLOBS = ("paper/*.tex", "*.tex", "paper/*.md", "*.md")
TEX_SUFFIXES = (".tex", ".latex")
CJK_RE = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]")


# ---------------------------------------------------------------- 基础设施


def force_utf8() -> None:
    """Windows 控制台默认 GBK，统一 UTF-8（不依赖 PYTHONUTF8）。"""
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace")
        except Exception:
            pass


def now_iso() -> str:
    return datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds")


def norm_newlines(text: str) -> str:
    """行尾归一：CRLF/CR → LF，并去掉每行尾随空白。"""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    return "\n".join(line.rstrip() for line in text.split("\n"))


def sha256_hex(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def die(code: int, msg: str, payload: dict | None = None) -> "NoReturn":  # type: ignore[name-defined]
    if payload is not None:
        payload = dict(payload, status="error", error=msg)
        sys.stdout.write(json.dumps(payload, ensure_ascii=False, indent=2) + "\n")
    else:
        sys.stderr.write("error: " + msg + "\n")
    raise SystemExit(code)


# ---------------------------------------------------------------- 评审表


def load_forms(path: Path = FORMS_PATH) -> dict:
    if not path.is_file():
        die(1, f"找不到评审表清单 {path}")
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        die(1, f"评审表清单不是合法 JSON: {exc}")
    forms = doc.get("forms") or []
    if len(forms) != 10:
        die(1, f"评审表清单应有 10 张表，实际 {len(forms)}")
    return doc


def get_form(doc: dict, form_id: str) -> dict:
    for form in doc["forms"]:
        if form["id"] == form_id:
            return form
    die(1, f"未知评审表 {form_id!r}；可用：{', '.join(doc['formIds'])}")


def modules(doc: dict) -> dict:
    return dict(FALLBACK_CONST, **(doc.get("constants", {}).get("module") or {}))


# ---------------------------------------------------------------- 稿件定位与统计


def resolve_target(target: str) -> tuple[Path, Path]:
    """返回 (workspace, manuscript)。target 可以是 workspace 目录或稿件文件。"""
    raw = Path(target).expanduser()
    if not raw.exists():
        die(1, f"目标不存在：{target}")
    path = raw.resolve()
    if path.is_file():
        manuscript = path
        parent = manuscript.parent
        workspace = parent.parent if parent.name.lower() in ("paper", "manuscript") else parent
    else:
        workspace = path
        manuscript = None
        for rel in MANUSCRIPT_CANDIDATES:
            cand = workspace / rel
            if cand.is_file():
                manuscript = cand
                break
        if manuscript is None:
            found: list[Path] = []
            for pattern in MANUSCRIPT_GLOBS:
                found.extend(sorted(p for p in workspace.glob(pattern) if p.is_file()))
            uniq = sorted({p.resolve() for p in found})
            if len(uniq) == 1:
                manuscript = uniq[0]
            elif not uniq:
                die(1, f"{workspace} 下找不到稿件（找过 {', '.join(MANUSCRIPT_CANDIDATES)} 与 {', '.join(MANUSCRIPT_GLOBS)}）")
            else:
                die(1, "找到多份候选稿件，请用 --target 直接指定其中一份：\n  "
                     + "\n  ".join(str(p) for p in uniq))
    if not manuscript.is_file():
        die(1, f"稿件不是普通文件：{manuscript}")
    return workspace, manuscript


def strip_tex_comments(src: str) -> str:
    out = []
    for line in src.split("\n"):
        match = re.search(r"(?<!\\)%", line)
        out.append(line[: match.start()] if match else line)
    return "\n".join(out)


def count_sections(src: str, is_tex: bool) -> dict:
    if is_tex:
        chapters = len(re.findall(r"\\chapter\*?\s*\{", src))
        sections = len(re.findall(r"\\section\*?\s*\{", src))
        if chapters:
            return {"unit": "章", "count": chapters, "detail": f"另含 {sections} 个 section"}
        return {"unit": "节", "count": sections, "detail": ""}
    h2 = len(re.findall(r"^##\s+\S", src, re.M))
    h1 = len(re.findall(r"^#\s+\S", src, re.M))
    if h2:
        return {"unit": "节", "count": h2, "detail": f"另含 {h1} 个一级标题"}
    return {"unit": "节", "count": h1, "detail": ""}


def count_word_stats(src: str) -> dict:
    cjk = len(CJK_RE.findall(src))
    latin = len(re.findall(r"[A-Za-z][A-Za-z'\-]*", src))
    return {"cjk": cjk, "latin": latin, "total": cjk + latin}


def count_refs(src: str, is_tex: bool, workspace: Path) -> dict:
    bibitems = len(re.findall(r"\\bibitem\b", src))
    if bibitems:
        return {"count": bibitems, "source": "\\bibitem"}
    bib_entries = 0
    bib_files = sorted(workspace.glob("**/*.bib"))[:20]
    for bib in bib_files:
        try:
            bib_entries += len(re.findall(r"^@\w+\s*[({]", bib.read_text(encoding="utf-8", errors="replace"), re.M))
        except OSError:
            continue
    if bib_entries:
        return {"count": bib_entries, "source": "; ".join(b.name for b in bib_files[:3])}
    if not is_tex:
        m = re.search(r"^#+\s*(?:参考文献|References|REFERENCES)\s*$", src, re.M)
        if m:
            tail = src[m.end():]
            entries = len(re.findall(r"^\s*(?:\[\d+\]|\d+\.\s|-\s+\[)", tail, re.M))
            return {"count": entries, "source": "markdown 参考文献列表"}
    return {"count": 0, "source": "未找到"}


def count_figures_tables(src: str, is_tex: bool) -> dict:
    if is_tex:
        figs = len(re.findall(r"\\begin\s*\{figure\*?\}", src))
        tabs = len(re.findall(r"\\begin\s*\{table\*?\}", src))
        return {"figures": figs, "tables": tabs}
    figs = len(re.findall(r"!\[[^\]]*\]\([^)]*\)", src))
    tabs = len(re.findall(r"^\s*\|?[\s:-]*\|[\s:|-]*$", src, re.M))
    return {"figures": figs, "tables": tabs}


def collect_facts(manuscript: Path, src: str, workspace: Path) -> list[dict]:
    is_tex = manuscript.suffix.lower() in TEX_SUFFIXES
    body = strip_tex_comments(src) if is_tex else src
    sections = count_sections(body, is_tex)
    words = count_word_stats(body)
    refs = count_refs(body, is_tex, workspace)
    ft = count_figures_tables(body, is_tex)
    facts = [
        {"key": "sections",
         "text": f"共 {sections['count']} {sections['unit']}" + (f"（{sections['detail']}）" if sections["detail"] else "")},
        {"key": "references", "text": f"参考文献 {refs['count']} 篇（来源：{refs['source']}）"},
        {"key": "words",
         "text": f"正文约 {words['total']} 字（中文 {words['cjk']} 字 + 英文 {words['latin']} 词）"},
        {"key": "figures", "text": f"图 {ft['figures']} 幅"},
        {"key": "tables", "text": f"表 {ft['tables']} 个"},
        {"key": "manuscript", "text": f"稿件 {manuscript.name}，源码 {len(src)} 字符"},
    ]
    for idx, fact in enumerate(facts, 1):
        fact["n"] = idx
        fact["line"] = f"事实{idx}：{fact['text']}"
    return facts


def fingerprint(doc: dict, form: dict, src: str, focus: str) -> str:
    """指纹 = sha256(表 id + 规则版本 + focus + 稿件归一化正文)。稿件或 focus 变了才变。"""
    canonical = "\n".join([
        "simulated_review/fingerprint/v1",
        form["id"],
        str(len(doc.get("constants", {}).get("rules") or [])),
        focus.strip(),
        sha256_hex(norm_newlines(src)),
    ])
    return "sha256:" + sha256_hex(canonical)


# ---------------------------------------------------------------- 任务包


def build_task_pack(doc: dict, form: dict, facts: list[dict], src: str, limit: int,
                    manuscript: Path, result_path: Path, report_path: Path,
                    focus: str) -> tuple[str, bool]:
    const = doc.get("constants", {})
    rules: list[str] = const.get("rules") or []
    truncated = len(src) > limit
    body = src[:limit]
    if truncated:
        body += f"\n\n（稿件过长，已截断：完整 {len(src)} 字符，此处给出前 {limit} 字符）"

    lines = [
        f"【{form['title']}（系统生成）】",
        f"你是{form['reviewer']}。请按下面的评审表审一篇{form['description']}：严格、具体、有建设性，像真正的审稿人那样指出问题。",
        "",
        "【评审表】",
        "评价项（各打 1–5 分：5 很好，4 较好，3 一般，2 较差，1 很差）：",
    ]
    for c in form["criteria"]:
        lines.append(f"- {c['key']}（{c['label']}）：{c['desc']}")
    dec = "、".join(f"{d['key']}＝{d['label']}" for d in form["decisions"])
    lines.append(f"结论只能从这几项里选（从好到差）：{dec}")
    if form["defense"]:
        dopt = "、".join(f"{d['key']}＝{d['label']}" for d in const.get("defenseOptions") or [])
        lines.append(f"是否同意答辩：{dopt}")
    lines.append("")
    if focus.strip():
        lines += ["【本次关注点】", focus.strip(), ""]
    lines.append("规则：")
    for idx, rule in enumerate(rules, 1):
        lines.append(f"{idx}. {rule}")
    lines.append("")
    lines.append("【已知事实（系统统计，可信）】")
    for fact in facts:
        lines.append(f"- {fact['line']}")
    lines += [
        "",
        "【输出要求】",
        "只输出一个 JSON 对象（不要代码块标记，不要别的文字）。字段：",
        "{",
        '  "summary": "总评（200 字以内）：这篇稿件做了什么、主要贡献、最大的问题",',
        f'  "decision": "结论，必须是 {"/".join(d["key"] for d in form["decisions"])} 之一",',
    ]
    if form["defense"]:
        lines.append('  "defense": "是否同意答辩，必须是 agree/revise/disagree 之一",')
    else:
        lines.append('  "defense": "（本表不评答辩，留空字符串）",')
    lines += [
        '  "scores": {"' + '": 1到5的整数, "'.join(c["key"] for c in form["criteria"]) + '": 1到5的整数},',
        '  "strengths": ["写得好的地方（2–4 条，每条 60 字以内）"],',
        '  "issues": [{"severity": "major/minor/nit 三选一", "aspect": "对应评价项 key",',
        '              "quote": "稿件原文，逐字连续摘抄，60 字以内", "location": "章节号或小节标题",',
        '              "problem": "问题是什么（120 字以内）", "suggestion": "具体怎么改（120 字以内）",',
        '              "needs_new_data": false}],',
        '  "questions": ["可能被问到的问题（0–5 个）"],',
        '  "integrity": [{"concern": "学术诚信疑点（80 字以内）", "quote": "相关原文，逐字，60 字以内", "location": "位置"}],',
        '  "confidence": 1到5的整数',
        "}",
        "",
        f"把结果 JSON 写到：{result_path}",
        "然后运行 finalize 生成报告：",
        f'  python tools/simulated_review.py --form {form["id"]} --target "{manuscript}" '
        f'--result "{result_path}"',
        "",
        "【稿件】",
        body,
        "",
    ]
    return "\n".join(lines), truncated


# ---------------------------------------------------------------- 引文回查


def locate_quote(doc_norm: str, quote: str) -> dict:
    """逐字连续匹配；允许行尾归一（norm_newlines 已做 CRLF→LF、去行尾空白）。

    三档：
      located   稿件里能逐字找到这段连续原文
      inexact   只差空白（引文抄了换行/多空格，或原文此处有空白而引文没有）——
                用 \\s* 连接各 token，两个方向都容忍，内容字符必须逐字一致
      unlocated 找不到，报告里标注「未定位」并保留该条，不丢弃
    """
    probe = norm_newlines(quote).strip("\n").strip()
    if not probe:
        return {"state": "empty", "line": None, "detail": "空引文"}
    idx = doc_norm.find(probe)
    if idx >= 0:
        return {"state": "located", "line": doc_norm.count("\n", 0, idx) + 1, "detail": "逐字命中"}
    parts = [re.escape(p) for p in probe.split()]
    if not parts:
        return {"state": "unlocated", "line": None, "detail": "只有空白，无法定位"}
    match = re.search(r"\s*".join(parts), doc_norm)
    if match:
        return {"state": "inexact", "line": doc_norm.count("\n", 0, match.start()) + 1,
                "detail": "仅空白/换行差异"}
    return {"state": "unlocated", "line": None, "detail": "稿件中找不到这段原文"}


# ---------------------------------------------------------------- 校验


def _is_int_1_to_5(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool) and 1 <= value <= 5


def _is_str(value) -> bool:
    return isinstance(value, str) and value.strip() != ""


def validate_result(doc: dict, form: dict, result: dict, const: dict) -> tuple[list[str], list[str]]:
    """返回 (errors, warnings)。errors 非空 → 校验失败，退出码 2。"""
    errors: list[str] = []
    warnings: list[str] = []
    max_issues = int(const.get("MAX_ISSUES", 30))
    max_integrity = int(const.get("MAX_INTEGRITY", 8))
    severities = list((doc.get("constants") or {}).get("severities") or ["major", "minor", "nit"])
    decision_keys = [d["key"] for d in form["decisions"]]
    criteria_keys = [c["key"] for c in form["criteria"]]

    if not isinstance(result, dict):
        return ["结果不是 JSON 对象"], []

    if not _is_str(result.get("summary")):
        errors.append("summary 缺失或为空")

    decision = result.get("decision")
    if decision not in decision_keys:
        errors.append(f"decision={decision!r} 不在本表结论选项 {decision_keys} 内")

    defense = result.get("defense", "")
    if form["defense"]:
        allowed = [d["key"] for d in (doc.get("constants") or {}).get("defenseOptions") or []]
        if defense not in allowed:
            errors.append(f"defense={defense!r} 必须是 {allowed} 之一（本表评答辩）")
    elif _is_str(defense):
        warnings.append(f"本表不评答辩，已忽略 defense={defense!r}")

    scores = result.get("scores")
    if not isinstance(scores, dict):
        errors.append("scores 缺失或不是对象")
    else:
        for key in criteria_keys:
            if key not in scores:
                errors.append(f"scores 缺评价项 {key}")
            elif not _is_int_1_to_5(scores[key]):
                errors.append(f"scores[{key}]={scores[key]!r} 不是 1–5 的整数")
        for key in scores:
            if key not in criteria_keys:
                warnings.append(f"scores 含本表没有的评价项 {key}，已忽略")

    strengths = result.get("strengths", [])
    if not isinstance(strengths, list) or any(not _is_str(s) for s in strengths):
        errors.append("strengths 必须是字符串数组")
    elif len(strengths) > 4:
        warnings.append(f"strengths 有 {len(strengths)} 条，规则建议 2–4 条")

    questions = result.get("questions", [])
    if not isinstance(questions, list) or any(not _is_str(q) for q in questions):
        errors.append("questions 必须是字符串数组")
    elif len(questions) > 5:
        warnings.append(f"questions 有 {len(questions)} 条，规则建议 0–5 条")

    issues = result.get("issues", [])
    if not isinstance(issues, list):
        errors.append("issues 必须是数组")
        issues = []
    if len(issues) > max_issues:
        errors.append(f"issues 有 {len(issues)} 条，超过上限 {max_issues}")
    majors = 0
    for idx, issue in enumerate(issues):
        tag = f"issues[{idx}]"
        if not isinstance(issue, dict):
            errors.append(f"{tag} 不是对象")
            continue
        if issue.get("severity") not in severities:
            errors.append(f"{tag}.severity={issue.get('severity')!r} 必须是 {severities} 之一")
        elif issue["severity"] == "major":
            majors += 1
        if issue.get("aspect") not in criteria_keys:
            errors.append(f"{tag}.aspect={issue.get('aspect')!r} 不是本表评价项 {criteria_keys}")
        for field in ("quote", "location", "problem", "suggestion"):
            if not _is_str(issue.get(field)):
                errors.append(f"{tag}.{field} 缺失或为空")
        if "needs_new_data" in issue and not isinstance(issue["needs_new_data"], bool):
            errors.append(f"{tag}.needs_new_data 必须是布尔值")
    if majors > 6:
        errors.append(f"major 有 {majors} 条，规则 5 规定不超过 6 条")
    if len(issues) > 20:
        warnings.append(f"issues 有 {len(issues)} 条，规则 5 建议合并到 20 条以内")

    integrity = result.get("integrity", [])
    if not isinstance(integrity, list):
        errors.append("integrity 必须是数组")
        integrity = []
    if len(integrity) > max_integrity:
        errors.append(f"integrity 有 {len(integrity)} 条，超过上限 {max_integrity}")
    for idx, item in enumerate(integrity):
        tag = f"integrity[{idx}]"
        if not isinstance(item, dict):
            errors.append(f"{tag} 不是对象")
            continue
        for field in ("concern", "quote", "location"):
            if not _is_str(item.get(field)):
                errors.append(f"{tag}.{field} 缺失或为空")

    if not _is_int_1_to_5(result.get("confidence")):
        errors.append(f"confidence={result.get('confidence')!r} 不是 1–5 的整数")

    return errors, warnings


def downgrade(form: dict, decision: str, issues: list[dict]) -> tuple[str, dict]:
    """规则 6：有 major 时结论不能选最高一档。"""
    order = [d["key"] for d in form["decisions"]]
    labels = {d["key"]: d["label"] for d in form["decisions"]}
    majors = [i for i in issues if isinstance(i, dict) and i.get("severity") == "major"]
    top = order[0]
    if majors and decision == top:
        target = order[1]
        return target, {
            "applied": True,
            "from": top,
            "fromLabel": labels.get(top, top),
            "to": target,
            "toLabel": labels.get(target, target),
            "reason": f"存在 {len(majors)} 条 major，规则 6 规定有 major 时不能给最高一档（{top}＝{labels.get(top, top)}），已降一档",
        }
    return decision, {
        "applied": False,
        "from": decision,
        "fromLabel": labels.get(decision, decision),
        "to": decision,
        "toLabel": labels.get(decision, decision),
        "reason": "无 major，或结论本就不在最高一档，无需降档" if not majors else "有 major，但结论已不是最高一档",
    }


# ---------------------------------------------------------------- 报告


SEV_CN = {"major": "重大问题", "minor": "一般问题", "nit": "小问题"}
LOC_CN = {"located": "已定位", "inexact": "引文和原文略有出入", "unlocated": "未定位", "empty": "空引文"}


def render_report(doc: dict, form: dict, ctx: dict, result: dict, checks: dict) -> str:
    const = doc.get("constants", {})
    severity_cn = dict(SEV_CN, **(const.get("severityCn") or {}))
    labels = {d["key"]: d["label"] for d in form["decisions"]}
    crit_labels = {c["key"]: c["label"] for c in form["criteria"]}
    out: list[str] = []

    out.append(f"# 模拟评审 · {form['label']}（{form['id']}）")
    out.append("")
    out.append("> **这是模拟评审，不是真实审稿意见。** 评审内容由 DSH 主 Agent 阅读稿件后产出（result JSON），"
               "本脚本只负责选表、构造任务包、计算指纹、校验结构化结果、引文逐字回查、降档和渲染报告——"
               "脚本自己**不生成任何审稿意见**。不构成任何投稿、录用、答辩结论。")
    out.append("")
    out.append("| 项 | 值 |")
    out.append("| --- | --- |")
    out.append(f"| 评审表 | {form['label']}（{form['id']}） |")
    out.append(f"| 评审人角色 | {form['reviewer']} |")
    out.append(f"| 稿件 | `{ctx['manuscript']}` |")
    out.append(f"| 稿件指纹 | `{ctx['fingerprint_now']}`（prepare 时 `{ctx['fingerprint_prepared'] or '无记录'}`，{ctx['fp_state']}） |")
    out.append(f"| 任务包 | `{ctx['task_path']}` |")
    out.append(f"| 结果文件 | `{ctx['result_path']}` |")
    out.append(f"| 生成时间 | {ctx['generated_at']} |")
    out.append(f"| 脚本版本 | simulated_review.py {SCRIPT_VERSION} |")
    out.append("")

    out.append("## 结论")
    out.append("")
    out.append(f"- 审稿结论：**{labels.get(ctx['decision_final'], ctx['decision_final'])}**（`{ctx['decision_final']}`）")
    dg = checks["downgrade"]
    if dg["applied"]:
        out.append(f"- 原始结论：{dg['fromLabel']}（`{dg['from']}`）→ **已降档**：{dg['reason']}")
    else:
        out.append(f"- 降档检查：{dg['reason']}")
    if form["defense"]:
        dkey = result.get("defense", "")
        dlabel = next((d["label"] for d in const.get("defenseOptions") or [] if d["key"] == dkey), dkey)
        out.append(f"- 是否同意答辩：{dlabel}（`{dkey}`）")
    confidence = result.get("confidence")
    out.append(f"- 评审置信度：{confidence}/5")
    out.append(f"- 问题数：{checks['counts']['total']} 条（重大问题 {checks['counts']['major']} / "
               f"一般问题 {checks['counts']['minor']} / 小问题 {checks['counts']['nit']}）")
    out.append("")

    out.append("## 评分")
    out.append("")
    out.append("| 评价项 | 分数 |")
    out.append("| --- | --- |")
    scores = result.get("scores") or {}
    total = 0
    n = 0
    for c in form["criteria"]:
        score = scores.get(c["key"])
        if isinstance(score, int) and not isinstance(score, bool):
            total += score
            n += 1
        out.append(f"| {c['key']}（{c['label']}） | {score if score is not None else '未给'} |")
    out.append("")
    if n:
        out.append(f"平均分：{total / n:.2f} / 5（{n} 项）")
        out.append("")

    out.append("## 总评")
    out.append("")
    out.append(str(result.get("summary", "")).strip())
    out.append("")

    strengths = result.get("strengths") or []
    if strengths:
        out.append("## 优点")
        out.append("")
        for idx, item in enumerate(strengths, 1):
            out.append(f"{idx}. {item}")
        out.append("")

    out.append("## 问题清单")
    out.append("")
    issues = result.get("issues") or []
    if not issues:
        out.append("（Agent 未列出问题）")
        out.append("")
    for idx, issue in enumerate(issues, 1):
        sev = issue.get("severity", "?")
        loc = issue.get("_loc") or {"state": "unlocated"}
        pos = LOC_CN.get(loc["state"], loc["state"])
        line_hint = f"第 {loc['line']} 行" if loc.get("line") else "行号未知"
        out.append(f"### {idx}. [{severity_cn.get(sev, sev)}] "
                   f"{crit_labels.get(issue.get('aspect'), issue.get('aspect'))} — "
                   f"引文定位：**{pos}**（{line_hint}）")
        out.append("")
        out.append(f"- 引文：「{issue.get('quote', '')}」")
        out.append(f"- 位置：{issue.get('location', '')}")
        out.append(f"- 问题：{issue.get('problem', '')}")
        out.append(f"- 建议：{issue.get('suggestion', '')}")
        if issue.get("needs_new_data"):
            out.append("- 需要补实验/补数据：是（Suggestion 里应写出补不了时怎么收窄结论）")
        if loc["state"] == "unlocated":
            out.append("- ⚠ 引文**未定位**：稿件里找不到这段逐字原文，本条意见的可核查性存疑（保留在清单里，未丢弃）")
        elif loc["state"] == "inexact":
            out.append(f"- 注：{LOC_CN['inexact']}（仅空白/换行差异，内容一致）")
        out.append("")

    integrity = result.get("integrity") or []
    out.append("## 学术诚信疑点")
    out.append("")
    if not integrity:
        out.append("（Agent 未提出诚信疑点）")
        out.append("")
    for idx, item in enumerate(integrity, 1):
        loc = item.get("_loc") or {"state": "unlocated"}
        out.append(f"{idx}. **{item.get('concern', '')}**（引文定位：{LOC_CN.get(loc['state'], loc['state'])}"
                   + (f"，第 {loc['line']} 行" if loc.get("line") else "") + "）")
        out.append(f"   - 引文：「{item.get('quote', '')}」")
        out.append(f"   - 位置：{item.get('location', '')}")
        if loc["state"] == "unlocated":
            out.append("   - ⚠ 引文**未定位**：稿件里找不到这段逐字原文")
        out.append("")

    questions = result.get("questions") or []
    if questions:
        out.append(f"## {form.get('asked') or '可能被问到的问题'}")
        out.append("")
        for idx, q in enumerate(questions, 1):
            out.append(f"{idx}. {q}")
        out.append("")

    out.append("## 校验与规则符合性")
    out.append("")
    out.append(f"- schema 校验：**通过**（warnings {len(checks['warnings'])} 条）")
    for w in checks["warnings"]:
        out.append(f"  - 提示：{w}")
    q = checks["quote"]
    out.append(f"- 引文回查：共 {q['total']} 条，逐字定位 {q['located']} 条、"
               f"仅空白差异 {q['inexact']} 条、**未定位 {q['unlocated']}** 条")
    out.append(f"- 规则 5（major ≤ 6）：{checks['counts']['major']} 条 major —— "
               + ("符合" if checks["counts"]["major"] <= 6 else "不符合"))
    out.append(f"- 规则 6（有 major 时不给最高档）：{checks['downgrade']['reason']}")
    out.append(f"- 规则 13（只输出 JSON）：结果文件为单个 JSON 对象，可解析")
    out.append("")

    out.append("## 已知事实（prepare 时系统统计）")
    out.append("")
    for fact in ctx["facts"]:
        out.append(f"- {fact['line']}")
    out.append("")

    out.append("---")
    out.append("")
    out.append(f"由 `tools/simulated_review.py` 生成。任务包：`{ctx['task_path']}`；"
               f"稿件在生成过程中**未被修改**。")
    out.append("")
    return "\n".join(out)


# ---------------------------------------------------------------- 命令


def cmd_prepare(args, doc: dict, form: dict, const: dict) -> int:
    workspace, manuscript = resolve_target(args.target)
    src = manuscript.read_text(encoding="utf-8", errors="replace")
    focus = args.focus or ""
    fp = fingerprint(doc, form, src, focus)

    review_dir = workspace / ".mathlab" / "review"
    task_path = review_dir / f"{form['id']}.task.md"
    state_path = review_dir / f"{form['id']}.state.json"
    result_path = review_dir / f"{form['id']}.result.json"

    payload = {
        "status": "prepared",
        "form": form["id"],
        "formLabel": form["label"],
        "workspace": str(workspace),
        "manuscript": str(manuscript),
        "fingerprint": fp,
        "taskPath": str(task_path),
        "statePath": str(state_path),
        "resultPath": str(result_path),
        "focus": focus,
        "scriptVersion": SCRIPT_VERSION,
    }

    previous = None
    if state_path.is_file():
        try:
            previous = json.loads(state_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            previous = None

    if previous and previous.get("fingerprint") == fp and not args.force:
        payload.update({"status": "unchanged",
                        "previousFingerprint": previous.get("fingerprint"),
                        "preparedAt": previous.get("preparedAt"),
                        "reusedTask": task_path.is_file()})
        if not task_path.is_file():
            payload["warning"] = "指纹一致但任务包文件缺失，请用 --force 重新生成"
        emit(payload, args.json, f"unchanged：稿件指纹未变（{fp[:19]}…），复用 {task_path}")
        return 0

    limit = int(const.get("DOC_LIMIT", 90000))
    facts = collect_facts(manuscript, src, workspace)
    task, truncated = build_task_pack(doc, form, facts, src, limit, manuscript,
                                      result_path, review_dir / const.get("REPORT_NAME", "SIMULATED_REVIEW.md"),
                                      focus)
    review_dir.mkdir(parents=True, exist_ok=True)
    task_path.write_text(task, encoding="utf-8")
    state = {
        "form": form["id"],
        "formLabel": form["label"],
        "fingerprint": fp,
        "manuscript": str(manuscript),
        "manuscriptSha256": sha256_hex(norm_newlines(src)),
        "manuscriptBytes": len(src.encode("utf-8")),
        "focus": focus,
        "facts": facts,
        "truncated": truncated,
        "taskPath": str(task_path),
        "resultPath": str(result_path),
        "scriptVersion": SCRIPT_VERSION,
        "preparedAt": now_iso(),
    }
    state_path.write_text(json.dumps(state, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    payload.update({
        "status": "prepared",
        "facts": [f["line"] for f in facts],
        "truncated": truncated,
        "taskBytes": len(task.encode("utf-8")),
        "docLimit": limit,
        "previousFingerprint": (previous or {}).get("fingerprint"),
        "forced": bool(args.force),
        "next": f'Agent 阅读稿件并写出 {result_path}，然后运行 --result 生成报告',
    })
    emit(payload, args.json,
         f"prepared：{form['label']}（{form['id']}）\n"
         f"  稿件   {manuscript}\n"
         f"  指纹   {fp}\n"
         f"  任务包 {task_path}（{len(task)} 字符{'，已截断' if truncated else ''}）\n"
         f"  已知事实 {'; '.join(f['text'] for f in facts)}\n"
         f"  下一步 Agent 阅读稿件 → 写 {result_path} → 带 --result 跑 finalize")
    return 0


def cmd_finalize(args, doc: dict, form: dict, const: dict) -> int:
    workspace, manuscript = resolve_target(args.target)
    src = manuscript.read_text(encoding="utf-8", errors="replace")
    doc_norm = norm_newlines(src)
    focus = args.focus or ""

    result_file = Path(args.result).expanduser().resolve()
    if not result_file.is_file():
        die(1, f"结果文件不存在：{result_file}")
    try:
        result = json.loads(result_file.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        die(1, f"结果文件不是合法 JSON：{exc}")

    errors, warnings = validate_result(doc, form, result, const)
    if errors:
        die(2, "结构化结果校验失败：\n  - " + "\n  - ".join(errors),
            {"form": form["id"], "resultPath": str(result_file), "errors": errors, "warnings": warnings})

    # 引文回查
    quote_stat = {"total": 0, "located": 0, "inexact": 0, "unlocated": 0}
    for issue in result.get("issues") or []:
        loc = locate_quote(doc_norm, issue.get("quote", ""))
        issue["_loc"] = loc
    for item in result.get("integrity") or []:
        loc = locate_quote(doc_norm, item.get("quote", ""))
        item["_loc"] = loc
    for bucket in (result.get("issues") or [], result.get("integrity") or []):
        for entry in bucket:
            quote_stat["total"] += 1
            quote_stat[entry["_loc"]["state"]] = quote_stat.get(entry["_loc"]["state"], 0) + 1

    issues = result.get("issues") or []
    counts = {
        "total": len(issues),
        "major": sum(1 for i in issues if i.get("severity") == "major"),
        "minor": sum(1 for i in issues if i.get("severity") == "minor"),
        "nit": sum(1 for i in issues if i.get("severity") == "nit"),
    }
    decision_final, dg_info = downgrade(form, result.get("decision"), issues)

    review_dir = workspace / ".mathlab" / "review"
    state_path = review_dir / f"{form['id']}.state.json"
    task_path = review_dir / f"{form['id']}.task.md"
    fp_now = fingerprint(doc, form, src, focus)
    prepared = None
    if state_path.is_file():
        try:
            prepared = json.loads(state_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            prepared = None
    fp_prepared = (prepared or {}).get("fingerprint")
    if fp_prepared is None:
        fp_state = "未找到 prepare 记录"
    elif fp_prepared == fp_now:
        fp_state = "一致"
    else:
        fp_state = "**稿件在 prepare 之后变过**"

    facts = (prepared or {}).get("facts") or collect_facts(manuscript, src, workspace)
    ctx = {
        "manuscript": str(manuscript),
        "fingerprint_now": fp_now,
        "fingerprint_prepared": fp_prepared,
        "fp_state": fp_state,
        "task_path": str(task_path if task_path.is_file() else "（未找到任务包）"),
        "result_path": str(result_file),
        "generated_at": now_iso(),
        "decision_final": decision_final,
        "facts": facts,
    }
    checks = {"warnings": warnings, "quote": quote_stat, "counts": counts, "downgrade": dg_info}
    report = render_report(doc, form, ctx, result, checks)

    report_path = Path(args.out).expanduser().resolve() if args.out else review_dir / const.get("REPORT_NAME", "SIMULATED_REVIEW.md")
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(report, encoding="utf-8")

    exit_code = 3 if quote_stat.get("unlocated") else 0
    payload = {
        "status": "finalized",
        "form": form["id"],
        "formLabel": form["label"],
        "workspace": str(workspace),
        "manuscript": str(manuscript),
        "manuscriptUnmodified": True,
        "fingerprint": fp_now,
        "fingerprintPrepared": fp_prepared,
        "fingerprintState": fp_state.strip("*"),
        "resultPath": str(result_file),
        "reportPath": str(report_path),
        "decision": result.get("decision"),
        "decisionFinal": decision_final,
        "downgraded": dg_info,
        "defense": result.get("defense") if form["defense"] else None,
        "confidence": result.get("confidence"),
        "counts": counts,
        "quotes": quote_stat,
        "warnings": warnings,
        "exitCode": exit_code,
    }
    if quote_stat.get("unlocated"):
        payload["error"] = f"{quote_stat['unlocated']} 条引文未能在稿件中逐字定位（已在报告里标注「未定位」，未丢弃）"
    emit(payload, args.json,
         f"finalized：报告 {report_path}\n"
         f"  结论 {result.get('decision')}"
         + (f" → {decision_final}（已降档）" if dg_info["applied"] else "")
         + f"\n  问题 {counts['total']} 条（major {counts['major']}）\n"
         f"  引文 定位 {quote_stat.get('located', 0)} / 空白差异 {quote_stat.get('inexact', 0)}"
         f" / 未定位 {quote_stat.get('unlocated', 0)}\n"
         f"  稿件 {manuscript}（未修改）")
    if quote_stat.get("unlocated"):
        for entry in (result.get("issues") or []) + (result.get("integrity") or []):
            if (entry.get("_loc") or {}).get("state") == "unlocated":
                sys.stderr.write(f"warning: 未定位引文「{entry.get('quote', '')}」\n")
    return exit_code


def cmd_fingerprint(args, doc: dict, form: dict) -> int:
    _, manuscript = resolve_target(args.target)
    src = manuscript.read_text(encoding="utf-8", errors="replace")
    fp = fingerprint(doc, form, src, args.focus or "")
    if args.json:
        emit({"status": "ok", "form": form["id"], "manuscript": str(manuscript), "fingerprint": fp,
              "formIds": doc["formIds"]}, True, "")
    else:
        sys.stdout.write(fp + "\n")
    return 0


def emit(payload: dict, as_json: bool, human: str) -> None:
    if as_json:
        sys.stdout.write(json.dumps(payload, ensure_ascii=False, indent=2) + "\n")
    elif human:
        sys.stdout.write(human + "\n")


# ---------------------------------------------------------------- 入口


def build_parser() -> argparse.ArgumentParser:
    ids = ", ".join(("cn_thesis", "cn_journal", "cn_journal_hum", "en_journal", "ml_conf",
                     "en_conf", "nature", "cn_course", "cn_proposal", "cn_review"))
    epilog = f"""可用评审表
  {ids}

退出码
  0  成功：prepare 已写任务包 / status=unchanged（指纹未变，未重写）/
     finalize 成功且所有引文逐字定位（或仅有空白差异）
  1  输入错误：找不到稿件、未知评审表、--result 文件不存在或不是合法 JSON
  2  finalize 结构化结果校验失败（字段缺失、decision 不在表内、scores 非法等），不写报告
  3  finalize 已完成但存在未定位引文：报告已写出，对应条目标注「未定位」（不丢弃）

说明
  本脚本不生成审稿意见。prepare 产出任务包供 Agent 阅读稿件；Agent 写出 result JSON 后
  用同样的 --form/--target 加 --result 跑 finalize。稿件全程只读。

示例
  python tools/simulated_review.py --form cn_thesis --target .
  python tools/simulated_review.py --form cn_thesis --target . --json
  python tools/simulated_review.py --form cn_thesis --target paper/main.tex \\
      --result .mathlab/review/cn_thesis.result.json
  python tools/simulated_review.py --form cn_thesis --target . --fingerprint
  python tools/simulated_review.py --form cn_thesis --target . --force --focus "重点看统计"
"""
    parser = argparse.ArgumentParser(
        prog="simulated_review.py",
        description="模拟审稿两阶段 CLI：prepare 造任务包 → Agent 读稿产出 JSON → finalize 校验/回查/降档/出报告。",
        epilog=epilog,
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--form", required=False, help="评审表 id，例如 cn_thesis、ml_conf、nature")
    parser.add_argument("--target", help="workspace 目录，或直接给稿件路径（.tex / .md）")
    parser.add_argument("--focus", default="", help="本次评审的额外关注点（进入任务包，参与指纹）")
    parser.add_argument("--force", action="store_true", help="指纹未变也重新生成任务包")
    parser.add_argument("--json", action="store_true", help="机器可读输出（UTF-8 JSON）")
    parser.add_argument("--result", help="finalize 模式：Agent 产出的 result JSON 路径")
    parser.add_argument("--out", help="报告输出路径（默认 <workspace>/.mathlab/review/SIMULATED_REVIEW.md）")
    parser.add_argument("--list-forms", action="store_true", help="列出 10 张评审表后退出")
    parser.add_argument("--fingerprint", action="store_true", help="只打印稿件指纹后退出（供宿主使用）")
    return parser


def main(argv: list[str] | None = None) -> int:
    force_utf8()
    args = build_parser().parse_args(argv)
    doc = load_forms()

    if args.list_forms:
        if args.json:
            emit({"status": "ok", "forms": [
                {"id": f["id"], "title": f["title"], "label": f["label"], "reviewer": f["reviewer"],
                 "description": f["description"], "defense": f["defense"],
                 "criteria": len(f["criteria"]), "decisions": len(f["decisions"]),
                 "asked": f["asked"]} for f in doc["forms"]]}, True, "")
        else:
            for f in doc["forms"]:
                sys.stdout.write(
                    f"{f['id']:<16} {f['label']:<24} criteria={len(f['criteria'])} "
                    f"decisions={len(f['decisions'])} defense={f['defense']}\n")
        return 0

    if not args.form:
        die(1, "缺少 --form（用 --list-forms 查看可用评审表）")
    form = get_form(doc, args.form)
    if not args.target:
        die(1, "缺少 --target（workspace 目录或稿件路径）")

    const = modules(doc)
    if args.fingerprint:
        return cmd_fingerprint(args, doc, form)
    if args.result:
        return cmd_finalize(args, doc, form, const)
    return cmd_prepare(args, doc, form, const)


if __name__ == "__main__":
    sys.exit(main())
