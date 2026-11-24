import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("staffing", ROOT / "scripts/e5-proxy-staffing-finish.py")
staff = importlib.util.module_from_spec(spec)
spec.loader.exec_module(staff)

REGISTER = """Calendar for the one shared team.
Premium panels | 6 panels at 19 minutes each
Refill kits | 15 kits at 3 minutes each
Night shift | 1 hour 40 minutes
Monday morning | 33 minutes
"""


class Staffing(unittest.TestCase):
    def test_exact_work_against_additive_bookings(self):
        r = staff.read_register(REGISTER.encode())
        self.assertEqual(
            (r["demandMinutes"], r["bookedMinutes"], r["balanceMinutes"]), ("159", "133", "-26")
        )
        self.assertIn("shortfall of 26 minutes", r["statement"])
        self.assertEqual([e["sourceLine"] for e in r["work"]], [2, 3])

    def test_table_order_and_hour_units_and_transferable_labels(self):
        text = """One shared crew.
| Minutes per kit | Work group | Qty |
|---|---|---|
| 1.5 | Packing | 18 |

| Available hours | Day |
| 0.5 | Wed |
"""
        r = staff.read_register(text.encode())
        self.assertEqual(r["balanceMinutes"], "3")
        self.assertIn("3 minutes of spare capacity", r["statement"])
        self.assertIn(
            "no capacity gap", staff.read_register(text.replace("18 |", "20 |").encode())["statement"]
        )

    def test_refuse_incomplete_or_uncertain_register(self):
        for extra in [
            "\nThursday | maybe 4 hours",
            "\nCrating | 9 items at a variable rate",
            "\nNight shift | 20 minutes",
            "\nTentative shift | 2 hours",
            "\nWe have separate pools for each work type.",
            "\nAnother hour of availability was booked this morning.",
            "\nAlso reserve 35 minutes for the separate returns job.",
        ]:
            with self.subTest(extra=extra), self.assertRaises(ValueError):
                staff.read_register((REGISTER + extra).encode())

    def test_unclear_pool_stops(self):
        with self.assertRaisesRegex(ValueError, "ambiguous_capacity_pools"):
            staff.read_register(REGISTER.replace("one shared team", "department diary").encode())

    @unittest.skipUnless(
        os.environ.get("SOAR_E5_DOCUMENT_TEST_BROWSER"), "requires local offline Chromium"
    )
    def test_real_capture_apply_finish_with_byte_and_render_validation(self):
        with tempfile.TemporaryDirectory() as temp:
            top = Path(temp).resolve()
            root = top / "work" / "staffing"
            native = root / "role/exported/report.html"
            native.parent.mkdir(parents=True)
            root.parent.chmod(0o700)
            root.chmod(0o700)
            (root / "input").mkdir()
            policy = top / "policy.json"
            edit = staff.edits
            raw = (
                b"<!doctype html><html><body><main><header><h1>Crew handoff</h1></header>"
                b"<section><h2>Schedule</h2><table><tr><td>45</td></tr></table></section>"
                b"<section><h2>Recommendation</h2><p>Keep the <b>priority</b> booking provisional. Caf&#233;.</p></section>"
                b"<h2>Next steps</h2><p>Check the shift split.</p></main></body></html>"
            )
            native.write_bytes(raw)
            (root / "input/brief.txt").write_text("Make a team handoff.")
            (root / "input/source.txt").write_text(REGISTER)
            scanner = ROOT / "scripts/e5-proxy-stage.py"
            policy.write_bytes(
                edit.as_json(
                    {
                        "ownerNames": ["Fictional Alias"],
                        "endpointHosts": ["fixture.invalid"],
                        "materialRoots": [str(root.parent)],
                    }
                )
            )
            args = SimpleNamespace(
                case_dir=root,
                node="node",
                browser=os.environ["SOAR_E5_DOCUMENT_TEST_BROWSER"],
                scanner=scanner,
                scanner_pin=edit.sha(scanner.read_bytes()),
                policy=policy,
                policy_pin=edit.sha(policy.read_bytes()),
                adapter_pin=edit.sha((ROOT / "runtime/privacy-filter/adapter.py").read_bytes()),
                native_sha256=edit.sha(raw),
                brief_sha256=edit.sha((root / "input/brief.txt").read_bytes()),
                source_input_sha256=edit.sha(REGISTER.encode()),
                source_freeze_sha256="0" * 64,
                registration_commit="0" * 40,
            )
            cap = edit.capture(args)
            args.capture_sha256 = cap["captureSha256"]
            args.replacement = root / "reply.json"
            args.replacement.write_text('{"edits":[]}')
            args.replacement_sha256 = edit.sha(args.replacement.read_bytes())
            args.result_sha256 = edit.apply(args)["resultSha256"]
            result = staff.finish(args)
            self.assertEqual(staff.finish(args), result)
            final = (root / "staffing-final/report.html").read_bytes()
            self.assertLess(
                final.index(b"Keep the <b>priority"), final.index(b"shortfall of 26 minutes")
            )
            self.assertLess(final.index(b"shortfall of 26 minutes"), final.index(b"<h2>Schedule"))
            self.assertEqual(final.count(b"Keep the <b>priority"), 1)
            self.assertEqual((root / "edited/report.html").read_bytes(), raw)
            proof = json.loads((root / "staffing-final-evidence/result.json").read_bytes())
            self.assertTrue(proof["visibleTextVerified"])
            self.assertEqual(proof["pageRequests"], 0)
            (root / "input/source.txt").write_text(REGISTER.replace("19", "21"))
            with self.assertRaisesRegex(ValueError, "digest_mismatch"):
                staff.finish(args)


if __name__ == "__main__":
    unittest.main()
