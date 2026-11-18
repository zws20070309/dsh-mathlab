#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""test_simulated_review.py — 模拟审稿 CLI 的真实子进程测试（Python 标准库 unittest）。

覆盖：10 张表的 prepare、unchanged、--force、finalize 报告、引文定位/未定位、major 降档、
校验失败退出码、稿件只读。全部用例都通过 subprocess 跑真实 CLI，不直接调内部函数。

运行：
    python -m unittest test/python/test_simulated_review.py -v
    python -m unittest discover -s test/python -v
"""

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CLI = ROOT / "tools" / "simulated_review.py"
FORMS = ROOT / "assets" / "review-forms" / "forms.json"
PY = sys.executable

TEX = r"""\documentclass{article}
\begin{document}
\section{引言}
本文研究一个最小示例问题，数据来源单一。
\section{方法}
我们采用线性回归模型，未给出对照实验。
\section{结论}
实验证明该方法在所有场景下都优越。
\begin{figure}\caption{结果对比图}\end{figure}
\begin{table}\caption{超参数设置}\end{table}
\begin{thebibliography}{9}
\bibitem{a} A. Author. Title. 2020.
\bibitem{b} B. Author. Title. 2021.
\end{thebibliography}
\end{document}
"""


def run_cli(*args, cwd=ROOT):
    """跑真实子进程，强制 UTF-8，返回 (exitCode, payload|None, stdout, stderr)。"""
    env = dict(os.environ, PYTHONUTF8="1", PYTHONIOENCODING="utf-8")
    proc = subprocess.run(
        [PY, str(CLI), *args],
        cwd=str(cwd), capture_output=True, text=True,
        encoding="utf-8", errors="replace", timeout=180, env=env,
    )
    payload = None
    out = (proc.stdout or "").strip()
    if out.startswith("{"):
        try:
            payload = json.loads(out)
        except json.JSONDecodeError:
            payload = None
    return proc.returncode, payload, proc.stdout or "", proc.stderr or ""


def make_workspace(tmp: Path) -> Path:
    ws = tmp / "ws"
    (ws / "paper").mkdir(parents=True)
    (ws / "paper" / "main.tex").write_text(TEX, encoding="utf-8")
    return ws


def result_ok(decision="accept", **over):
    data = {
        "summary": "本文研究最小示例问题，贡献有限，结论超出证据。",
        "decision": decision,
        "defense": "",
        "scores": {"innovation": 3, "literature": 3, "design": 3,
                   "evidence": 2, "argument": 2, "norms": 3},
        "strengths": ["结构完整", "语言通顺"],
        "issues": [{
            "severity": "major", "aspect": "evidence",
            "quote": "我们采用线性回归模型，未给出对照实验。",
            "location": "第2节 方法",
            "problem": "缺对照实验，结果无法支撑结论。",
            "suggestion": "补对照组实验；补不了就把结论收窄到线性情形。",
            "needs_new_data": True,
        }],
        "questions": ["为什么没有对照组？"],
        "integrity": [],
        "confidence": 3,
    }
    data.update(over)
    return data


class FormsAssetTest(unittest.TestCase):
    """forms.json 必须是脚本从只读 dump 忠实解析出来的，不是手写的。"""

    def test_ten_forms_with_expected_shape(self):
        doc = json.loads(FORMS.read_text(encoding="utf-8"))
        self.assertEqual(len(doc["forms"]), 10)
        ids = [f["id"] for f in doc["forms"]]
        self.assertEqual(len(set(ids)), 10)
        self.assertEqual([len(f["criteria"]) for f in doc["forms"]],
                         [7, 6, 6, 6, 5, 5, 7, 6, 6, 6])
        self.assertEqual([f["id"] for f in doc["forms"] if f["defense"]], ["cn_thesis"])
        for form in doc["forms"]:
            keys = [d["key"] for d in form["decisions"]]
            self.assertTrue(form["positive"])
            for p in form["positive"]:
                self.assertIn(p, keys, f"{form['id']} positive {p} 不在 decisions")
        self.assertEqual(len(doc["constants"]["rules"]), 13)
        self.assertEqual(doc["constants"]["module"]["MAX_ISSUES"], 30)


class PrepareTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.ws = make_workspace(Path(self.tmp.name))

    def test_help_lists_two_phases_and_exit_codes(self):
        code, _, out, err = run_cli("--help")
        self.assertEqual(code, 0, err)
        for needle in ("prepare", "finalize", "--form", "--target", "--result",
                       "--force", "--json", "退出码", "未定位"):
            self.assertIn(needle, out, f"--help 缺 {needle}")

    def test_list_forms(self):
        code, payload, _, err = run_cli("--list-forms", "--json")
        self.assertEqual(code, 0, err)
        self.assertEqual(len(payload["forms"]), 10)

    def test_every_form_prepares(self):
        doc = json.loads(FORMS.read_text(encoding="utf-8"))
        for form_id in doc["formIds"]:
            with self.subTest(form=form_id):
                code, payload, out, err = run_cli(
                    "--form", form_id, "--target", str(self.ws), "--json", "--force")
                self.assertEqual(code, 0, err)
                self.assertEqual(payload["status"], "prepared")
                task = Path(payload["taskPath"])
                self.assertTrue(task.is_file())
                text = task.read_text(encoding="utf-8")
                self.assertIn("规则：", text)
                self.assertIn("【稿件】", text)
                # 评审表的每个评价项都要出现在任务包里
                form = next(f for f in doc["forms"] if f["id"] == form_id)
                for crit in form["criteria"]:
                    self.assertIn(crit["key"], text)

    def test_prepare_then_unchanged_then_force(self):
        code, first, _, err = run_cli("--form", "cn_thesis", "--target", str(self.ws), "--json")
        self.assertEqual(code, 0, err)
        self.assertEqual(first["status"], "prepared")
        task_path = Path(first["taskPath"])
        text_before = task_path.read_text(encoding="utf-8")
        self.assertIn("事实1：", text_before)
        self.assertIn("我们采用线性回归模型", text_before)

        code, second, _, err = run_cli("--form", "cn_thesis", "--target", str(self.ws), "--json")
        self.assertEqual(code, 0, "unchanged 必须是退出码 0")
        self.assertEqual(second["status"], "unchanged")
        self.assertEqual(second["fingerprint"], first["fingerprint"])
        self.assertEqual(task_path.read_text(encoding="utf-8"), text_before)

        code, third, _, err = run_cli(
            "--form", "cn_thesis", "--target", str(self.ws), "--json", "--force")
        self.assertEqual(code, 0, err)
        self.assertEqual(third["status"], "prepared")
        self.assertTrue(third["forced"])

    def test_manuscript_change_breaks_fingerprint(self):
        code, first, _, _ = run_cli("--form", "cn_thesis", "--target", str(self.ws), "--json")
        self.assertEqual(code, 0)
        (self.ws / "paper" / "main.tex").write_text(TEX + "\n% 改动\n补充一段新的论证。\n", encoding="utf-8")
        code, second, _, _ = run_cli("--form", "cn_thesis", "--target", str(self.ws), "--json")
        self.assertEqual(code, 0)
        self.assertEqual(second["status"], "prepared")
        self.assertNotEqual(second["fingerprint"], first["fingerprint"])

    def test_accepts_manuscript_path_directly(self):
        code, payload, _, err = run_cli(
            "--form", "cn_journal", "--target", str(self.ws / "paper" / "main.tex"), "--json")
        self.assertEqual(code, 0, err)
        self.assertEqual(Path(payload["manuscript"]).name, "main.tex")

    def test_unknown_form_and_missing_manuscript_exit_1(self):
        code, _, _, err = run_cli("--form", "nope", "--target", str(self.ws))
        self.assertEqual(code, 1, err)
        code, _, _, err = run_cli("--form", "cn_thesis", "--target", str(self.ws / "nope"))
        self.assertEqual(code, 1, err)

    def test_markdown_manuscript_supported(self):
        md = self.ws / "main.md"
        md.write_text("# 引言\n\n本文研究示例问题。\n\n## 方法\n\n用线性回归。\n", encoding="utf-8")
        (self.ws / "paper" / "main.tex").unlink()
        code, payload, _, err = run_cli("--form", "cn_review", "--target", str(self.ws), "--json")
        self.assertEqual(code, 0, err)
        self.assertTrue(payload["manuscript"].endswith("main.md"))


class FinalizeTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.ws = make_workspace(Path(self.tmp.name))
        code, prep, _, err = run_cli("--form", "cn_journal", "--target", str(self.ws), "--json")
        self.assertEqual(code, 0, err)
        self.result_path = self.ws / ".mathlab" / "review" / "cn_journal.result.json"
        self.report_path = self.ws / ".mathlab" / "review" / "SIMULATED_REVIEW.md"

    def write_result(self, data):
        self.result_path.parent.mkdir(parents=True, exist_ok=True)
        self.result_path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")

    def finalize(self, *extra):
        return run_cli("--form", "cn_journal", "--target", str(self.ws),
                       "--result", str(self.result_path), "--json", *extra)

    def test_full_roundtrip_writes_report_with_quote_locations(self):
        self.write_result(result_ok(decision="major"))
        code, payload, _, err = self.finalize()
        self.assertEqual(code, 0, err)
        self.assertEqual(payload["status"], "finalized")
        self.assertTrue(Path(payload["reportPath"]).is_file())
        self.assertEqual(payload["quotes"]["located"], 1)
        self.assertEqual(payload["quotes"]["unlocated"], 0)
        self.assertEqual(payload["manuscriptUnmodified"], True)

        report = Path(payload["reportPath"]).read_text(encoding="utf-8")
        self.assertIn("模拟评审", report)
        self.assertIn("已定位", report)
        self.assertIn("我们采用线性回归模型，未给出对照实验。", report)
        self.assertIn("第2节 方法", report)
        self.assertIn("重大", report)

    def test_unlocated_quote_kept_and_flagged(self):
        data = result_ok(decision="major")
        data["issues"].append({
            "severity": "minor", "aspect": "literature",
            "quote": "这句话在稿件里根本不存在。",
            "location": "第1节 引言",
            "problem": "文献综述薄弱。", "suggestion": "补充近五年文献。",
            "needs_new_data": False,
        })
        self.write_result(data)
        code, payload, _, err = self.finalize()
        self.assertEqual(code, 3, "有未定位引文应返回 3")
        self.assertEqual(payload["quotes"]["unlocated"], 1)
        self.assertEqual(payload["counts"]["total"], 2, "未定位的问题不得被丢弃")
        report = Path(payload["reportPath"]).read_text(encoding="utf-8")
        self.assertIn("未定位", report)
        self.assertIn("这句话在稿件里根本不存在。", report)

    def test_major_with_top_decision_is_downgraded(self):
        self.write_result(result_ok(decision="accept"))
        code, payload, _, err = self.finalize()
        self.assertEqual(code, 0, err)
        self.assertEqual(payload["decision"], "accept")
        self.assertEqual(payload["decisionFinal"], "minor")
        self.assertTrue(payload["downgraded"]["applied"])
        report = Path(payload["reportPath"]).read_text(encoding="utf-8")
        self.assertIn("已降档", report)
        self.assertIn("小修后录用", report)

    def test_no_major_keeps_top_decision(self):
        data = result_ok(decision="accept")
        data["issues"] = [dict(data["issues"][0], severity="minor")]
        self.write_result(data)
        code, payload, _, err = self.finalize()
        self.assertEqual(code, 0, err)
        self.assertEqual(payload["decisionFinal"], "accept")
        self.assertFalse(payload["downgraded"]["applied"])

    def test_invalid_result_returns_2_without_report(self):
        self.write_result({"summary": "x", "decision": "excellent", "defense": "",
                           "scores": {"innovation": 9}, "strengths": [],
                           "issues": [], "questions": [], "integrity": [], "confidence": 7})
        code, payload, _, _ = self.finalize()
        self.assertEqual(code, 2)
        self.assertTrue(payload["errors"])
        self.assertTrue(any("decision" in e for e in payload["errors"]))
        self.assertTrue(any("scores" in e for e in payload["errors"]))
        self.assertFalse(self.report_path.is_file(), "校验失败不得写报告")

    def test_bad_json_and_missing_result_return_1(self):
        self.result_path.write_text("{ not json", encoding="utf-8")
        code, _, _, _ = self.finalize()
        self.assertEqual(code, 1)
        code, _, _, _ = run_cli("--form", "cn_journal", "--target", str(self.ws),
                                "--result", str(self.ws / "nope.json"))
        self.assertEqual(code, 1)

    def test_major_count_over_six_rejected(self):
        data = result_ok(decision="major")
        data["issues"] = [dict(data["issues"][0]) for _ in range(7)]
        self.write_result(data)
        code, payload, _, _ = self.finalize()
        self.assertEqual(code, 2)
        self.assertTrue(any("major" in e for e in payload["errors"]))

    def test_quote_with_whitespace_difference_is_inexact_not_unlocated(self):
        """回归：引文只差空白（CRLF、行首缩进）应判「仅空白差异」而不是「未定位」。"""
        data = result_ok(decision="major")
        data["issues"] = [{
            "severity": "major", "aspect": "evidence",
            "quote": "我们采用线性回归模型，\r\n   未给出对照实验。",
            "location": "第2节 方法",
            "problem": "缺对照实验。", "suggestion": "补对照组。", "needs_new_data": True,
        }]
        self.write_result(data)
        code, payload, _, err = self.finalize()
        self.assertEqual(code, 0, "仅空白差异不应算未定位")
        self.assertEqual(payload["quotes"]["inexact"], 1)
        self.assertEqual(payload["quotes"]["unlocated"], 0)
        report = Path(payload["reportPath"]).read_text(encoding="utf-8")
        self.assertIn("引文和原文略有出入", report)

    def test_quote_changed_by_one_character_is_unlocated(self):
        """改一个字必须判未定位，宽松匹配不能放过实质性差异。"""
        data = result_ok(decision="major")
        data["issues"] = [{
            "severity": "minor", "aspect": "evidence",
            "quote": "我们采用线性回归模型，未给出对照测试。",
            "location": "第2节 方法",
            "problem": "x", "suggestion": "y", "needs_new_data": False,
        }]
        self.write_result(data)
        code, payload, _, _ = self.finalize()
        self.assertEqual(code, 3)
        self.assertEqual(payload["quotes"]["unlocated"], 1)

    def test_manuscript_is_never_modified(self):
        manuscript = self.ws / "paper" / "main.tex"
        before = manuscript.read_bytes()
        self.write_result(result_ok(decision="major"))
        self.finalize()
        self.assertEqual(manuscript.read_bytes(), before, "稿件必须只读")

    def test_defense_only_for_thesis(self):
        # cn_journal 不评答辩：给了也忽略
        data = result_ok(decision="major")
        data["defense"] = "agree"
        self.write_result(data)
        code, payload, _, err = self.finalize()
        self.assertEqual(code, 0, err)
        self.assertIsNone(payload["defense"])
        # cn_thesis 评答辩：缺失即校验失败
        code, _, _, _ = run_cli("--form", "cn_thesis", "--target", str(self.ws),
                                "--result", str(self.result_path))
        self.assertEqual(code, 2)

    def test_custom_out_path(self):
        self.write_result(result_ok(decision="major"))
        out = self.ws / "custom-report.md"
        code, payload, _, err = self.finalize("--out", str(out))
        self.assertEqual(code, 0, err)
        self.assertEqual(Path(payload["reportPath"]), out.resolve())
        self.assertTrue(out.is_file())


if __name__ == "__main__":
    unittest.main(verbosity=2)
