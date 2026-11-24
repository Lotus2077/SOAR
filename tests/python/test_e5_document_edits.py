import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location(
    "document_edits", ROOT / "scripts/e5-proxy-document-edits.py"
)
edit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(edit)


class DocumentEdits(unittest.TestCase):
    def setUp(self):
        self.records = [
            {"id": "T001", "editable": True, "text": "Approval before drafting.", "numeric": []},
            {"id": "T002", "editable": True, "text": "The $50 cap is unconditional.", "numeric": ["$50"]},
            {"id": "T003", "editable": False, "text": "$50", "numeric": ["$50"]},
        ]
        self.sources = [{"id": "S001", "text": "Approval is needed only before dispatch."}]
        self.first = {
            "id": "T001",
            "text": "Approval before dispatch.",
            "sourceId": "S001",
            "quote": "before dispatch",
        }
        self.second = {
            "id": "T002",
            "text": "The $50 cap is provisional.",
            "sourceId": "S001",
            "quote": "Approval",
        }

    def plan(self, patches):
        raw = json.dumps({"edits": patches}).encode()
        return edit.plan_edits(raw, self.records, self.sources)

    def test_accepted_and_refused_independently(self):
        ok, bad = self.plan([self.first, {**self.second, "text": "The $52 cap is provisional."}])
        self.assertEqual([e["id"] for e in ok], ["T001"])
        self.assertEqual([e["reason"] for e in bad], ["numeric_change"])

    def test_duplicate_target_suppresses_both_versions_only(self):
        ok, bad = self.plan([self.first, self.second, self.first])
        self.assertEqual([e["id"] for e in ok], ["T002"])
        self.assertEqual([e["reason"] for e in bad], ["duplicate_target", "duplicate_target"])

    def test_grounded_protected_and_numeric_issues_survive_without_changing_the_artifact(self):
        readonly = {
            "id": "T003",
            "sourceId": "S001",
            "quote": "before dispatch",
            "reason": "Recheck the figure locally.",
        }
        feedback = edit.parse_feedback(
            json.dumps(
                {"edits": [], "flags": [readonly, {**readonly, "quote": "not in source"}]}
            ).encode()
        )
        valid, refused = edit.plan_flags(feedback["flags"], self.records, self.sources)
        self.assertEqual(valid[0]["quote"], "before dispatch")
        self.assertTrue(valid[0]["protected"])
        self.assertEqual(refused[0]["reason"], "missing_source_evidence")
        _, bad = self.plan([{**self.second, "text": "The $60 cap is provisional."}])
        self.assertEqual(bad[0]["sourceId"], "S001")
        self.assertEqual(bad[0]["quote"], "Approval")

    def test_duplicate_json_fields_are_ambiguous(self):
        one = json.dumps(self.first)
        double = one.replace('"id": "T001"', '"id": "T001", "id": "T001"')
        good, bad = edit.plan_edits(
            ('{"edits":[' + double + "," + json.dumps(self.second) + "]}").encode(),
            self.records,
            self.sources,
        )
        self.assertEqual(good[0]["id"], "T002")
        self.assertEqual(bad[0]["reason"], "edit_shape")
        with self.assertRaisesRegex(ValueError, "invalid_reply"):
            edit.parse_reply(b'{"edits":[1],"edits":[]}')

    def test_source_quote_unknown_id_and_readonly(self):
        for patch, reason in (
            ({**self.first, "quote": "approval"}, "missing_source_evidence"),
            ({**self.first, "sourceId": "S404"}, "missing_source_evidence"),
            ({**self.first, "id": "T999"}, "unknown_target"),
            ({**self.first, "id": "T003"}, "protected_target"),
        ):
            with self.subTest(reason=reason):
                _, bad = self.plan([patch])
                self.assertEqual(bad[0]["reason"], reason)

    def test_sole_fence_bom_and_nonjson(self):
        self.assertEqual(
            edit.parse_reply(b'\xef\xbb\xbf  \x60\x60\x60json\n{"edits":[]}\n\x60\x60\x60'), []
        )
        self.assertEqual(edit.parse_reply(b'{"summary":"No change.", "edits":[]}'), [])
        for raw in (b'Here is the answer {"edits":[]}', b'{"edits":null}', b"x" * 32769):
            with self.assertRaises(ValueError):
                edit.parse_reply(raw)

    def test_plain_text_and_empty(self):
        self.assertEqual(self.plan([]), ([], []))
        for text in (" ", "NEW\nTEXT", "\ud800", "x" * 3001, "12 needs approval."):
            _, bad = self.plan([{**self.first, "text": text}])
            self.assertEqual(len(bad), 1)
        ok, _ = self.plan([{**self.first, "text": "  Approval follows dispatch & review.  "}])
        self.assertEqual(ok[0]["text"], "Approval follows dispatch & review.")

    def test_numbers_in_commentary_are_immutable(self):
        samples = [
            "USD 1,000",
            "−2.50",
            "$1,250.00",
            "$50",
            "17.5%",
            "6 hours",
            "4:30",
            "2026-11-24",
            "two",
            "March 6",
            "minus 12",
            "− 2.50",
        ]
        for s in samples:
            with self.subTest(s=s):
                self.assertEqual(edit.numeric("Forecast " + s + " pending"), [s])
        self.assertTrue(edit.scalar("USD 1,000"))
        self.assertTrue(edit.scalar("6 hours"))
        self.assertFalse(edit.scalar("6 hours may be shifted."))
        self.assertTrue(edit.scalar("32 − 38 = −6"))

    def test_exact_anchors_and_escaping(self):
        doc = b"<p>Old &amp; safe.</p>"
        record = {
            "id": "T001",
            "value": "Old & safe.",
            "start": 3,
            "end": 18,
            "rawSha256": edit.sha(doc[3:18]),
        }
        patch = {"id": "T001", "text": "<em> & yes."}
        self.assertEqual(edit.splice(doc, [record], [patch]), b"<p>&lt;em&gt; &amp; yes.</p>")
        with self.assertRaisesRegex(ValueError, "stale_anchor"):
            edit.splice(doc.replace(b"Old", b"New"), [record], [patch])

    @unittest.skipUnless(
        os.environ.get("SOAR_E5_DOCUMENT_TEST_BROWSER"), "requires an explicitly supplied local Chromium"
    )
    def test_offline_render_stage_and_apply(self):
        with tempfile.TemporaryDirectory() as tmp:
            top = Path(tmp).resolve()
            top.chmod(0o700)
            root = top / "work" / "synthetic"
            native_path = root / "role/exported/report.html"
            native_path.parent.mkdir(parents=True)
            root.parent.chmod(0o700)
            root.chmod(0o700)
            (root / "input").mkdir()
            scanner = ROOT / "scripts/e5-proxy-stage.py"
            policy = top / "policy.json"
            policy.write_bytes(
                edit.as_json(
                    {
                        "ownerNames": ["Fictional Alias"],
                        "endpointHosts": ["fixture.invalid"],
                        "materialRoots": [str(root.parent)],
                    }
                )
            )
            native = (
                "<!doctype html><html><head><title>Report</title></head><body>"
                "<h1>Decision required</h1><p>Approved &amp; ready.</p><ul><li>Contact immediately.</li></ul>"
                "<table><tr><th>Approval required.</th><td>$50</td><td>Any increase exceeds $50.</td></tr></table>"
                "<p>Already reviewed <strong>by management.</strong></p><aside>Draft is filed.</aside>"
                "<code>cost := 50</code><p hidden>Hidden words.</p></body></html>"
            ).encode()
            native_path.write_bytes(native)
            brief = b"Write the executive summary."
            source = b"Approval is only required before purchase.\nAn increase under $50 can fit."
            (root / "input/brief.txt").write_bytes(brief)
            (root / "input/source.txt").write_bytes(source)
            args = SimpleNamespace(
                case_dir=root,
                node=shutil.which("node"),
                browser=os.environ["SOAR_E5_DOCUMENT_TEST_BROWSER"],
                scanner=scanner,
                scanner_pin=edit.sha(scanner.read_bytes()),
                adapter_pin=edit.sha((ROOT / "runtime/privacy-filter/adapter.py").read_bytes()),
                policy=policy,
                policy_pin=edit.sha(policy.read_bytes()),
                native_sha256=edit.sha(native),
                brief_sha256=edit.sha(brief),
                source_input_sha256=edit.sha(source),
                source_freeze_sha256="a" * 64,
                registration_commit="b" * 40,
            )

            def cli(action):
                command = [sys.executable, "-IB", edit.__file__, action]
                for key, value in vars(args).items():
                    command.extend(("--" + key.replace("_", "-"), str(value)))
                process = subprocess.run(command, capture_output=True)
                self.assertEqual(process.returncode, 0, process.stderr)
                return json.loads(process.stdout)

            cap = cli("capture")
            inventory = json.loads((root / "sendable/document.json").read_bytes())
            targets = {r["text"]: r for r in inventory}
            self.assertFalse(targets["$50"]["editable"])
            self.assertFalse(targets["cost := 50"]["editable"])
            self.assertTrue(targets["Any increase exceeds $50."]["editable"])
            self.assertTrue(targets["Approval required."]["editable"])
            self.assertIn("by management.", targets)
            self.assertNotIn("Hidden words.", targets)
            feedback = [
                {
                    "id": targets["Approval required."]["id"],
                    "text": "Approval before purchase.",
                    "sourceId": "S001",
                    "quote": "before purchase",
                },
                {
                    "id": targets["Any increase exceeds $50."]["id"],
                    "text": "An increase under $50 can fit.",
                    "sourceId": "S002",
                    "quote": "under $50",
                },
                {
                    "id": targets["Draft is filed."]["id"],
                    "text": "Reach fixture.invalid",
                    "sourceId": "S001",
                    "quote": "Approval",
                },
                {
                    "id": targets["Decision required"]["id"],
                    "text": "Wrong",
                    "sourceId": "S002",
                    "quote": "never appears",
                },
            ]
            args.capture_sha256 = cap["captureSha256"]
            args.replacement = top / "edits.json"
            args.replacement.write_bytes(edit.as_json({"edits": feedback}))
            args.replacement_sha256 = edit.sha(args.replacement.read_bytes())
            result = cli("apply")
            self.assertEqual(result["status"], "partially_applied")
            self.assertEqual(result["accepted"], 2)
            self.assertEqual(result["refused"], 2)
            revised = (root / "edited/report.html").read_bytes()
            self.assertEqual(
                revised,
                native.replace(
                    b"<th>Approval required.</th>", b"<th>Approval before purchase.</th>"
                ).replace(b"Any increase exceeds $50.", b"An increase under $50 can fit."),
            )
            self.assertEqual((root / "capture/original/report.html").read_bytes(), native)
            proof = json.loads((root / "edit-evidence/result.json").read_bytes())
            self.assertEqual(
                {r["reason"] for r in proof["refused"]},
                {"scan_sensitive_content", "missing_source_evidence"},
            )
            self.assertEqual(proof["pageRequests"], 0)


if __name__ == "__main__":
    unittest.main()
