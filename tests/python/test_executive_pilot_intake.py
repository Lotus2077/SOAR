import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


SCRIPT = Path(__file__).resolve().parents[2] / "scripts/executive-pilot-intake.py"


def pin(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


class ExecutivePilotIntake(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name).resolve()
        self.brief = self.root / "brief.md"
        self.source = self.root / "source.txt"
        self.brief.write_text("Prepare this for a customer.\n")
        self.source.write_text("One sample is available.\n")
        self.out = self.root / "new-case"
        self.policy = {"materialRoots": [str(self.root)], "ownerNames": ["Fixture Blocked Name"],
                       "endpointHosts": ["fixture.invalid"]}

    def stage(self, mode="rehearsal", workflow="client", material="synthetic", extra=(), source_pin=None):
        return subprocess.run([
            sys.executable, "-IB", str(SCRIPT), mode, "--workflow", workflow, "--material", material,
            "--brief", str(self.brief), pin(self.brief), "--source", str(self.source), source_pin or pin(self.source),
            "--out", str(self.out), *extra,
        ], input=json.dumps(self.policy), text=True, capture_output=True)

    def opt_in(self, **overrides):
        record = {"workflow": "vendor", "material": "public", "briefSha256": pin(self.brief),
                  "sourceSha256": pin(self.source), "attestation": "coordinator-received-participant-opt-in-v1",
                  "participantReplySha256": hashlib.sha256(b"synthetic receipt test fixture").hexdigest(),
                  **overrides}
        if record["participantReplySha256"] is None:
            del record["participantReplySha256"]
        path = self.root / "consent.json"
        path.write_text(json.dumps(record))
        return ["--opt-in", str(path), pin(path)]

    def assert_refused(self, result):
        self.assertNotEqual(result.returncode, 0)
        self.assertFalse(result.stdout)
        self.assertNotIn(str(self.root), result.stderr)
        self.assertFalse(self.out.exists())

    def test_rehearsal_stages_exact_bytes_and_no_human_consent(self):
        for workflow in ("client", "vendor"):
            with self.subTest(workflow=workflow):
                self.out = self.root / workflow
                result = self.stage(workflow=workflow)
                self.assertEqual(result.returncode, 0, result.stderr)
                self.assertEqual(sorted(p.name for p in (self.out / "input").iterdir()), ["brief.txt", "source.txt"])
                self.assertEqual((self.out / "input/brief.txt").read_bytes(), self.brief.read_bytes())
                self.assertEqual((self.out / "input/source.txt").read_bytes(), self.source.read_bytes())
                path = self.out / "operator/intake.json"
                receipt = json.loads(path.read_bytes())
                self.assertEqual(pin(path), json.loads(result.stdout)["receiptSha256"])
                self.assertEqual(receipt["mode"], "rehearsal")
                self.assertIsNone(receipt["optInReceiptSha256"])
                self.assertIsNone(receipt["participantReplySha256"])
                self.assertEqual(receipt["inputScan"]["files"], 2)
                self.assertEqual(receipt["sourceSha256"], pin(self.source))
                self.assertEqual(path.stat().st_mode & 0o077, 0)
                original = pin(path)
                self.assertEqual(self.stage(workflow=workflow).stderr.strip(), "destination_exists")
                self.assertEqual(original, pin(path))

    def test_only_participant_accepts_scope_matched_coordinator_receipt(self):
        self.assert_refused(self.stage("participant", "vendor", "public"))
        self.assert_refused(self.stage(material="public"))
        self.assert_refused(self.stage(extra=self.opt_in()))
        for changes in ({"workflow": "client"}, {"sourceSha256": "a" * 64}, {"participantName": "Example"},
                        {"participantReplySha256": None}, {"participantReplySha256": "F" * 64}):
            self.assert_refused(self.stage("participant", "vendor", "public", self.opt_in(**changes)))
        consent = self.opt_in()
        result = self.stage("participant", "vendor", "public", consent)
        self.assertEqual(result.returncode, 0, result.stderr)
        receipt = json.loads((self.out / "operator/intake.json").read_bytes())
        self.assertEqual(receipt["optInReceiptSha256"], consent[-1])
        self.assertEqual(receipt["participantReplySha256"], json.loads(Path(consent[1]).read_bytes())["participantReplySha256"])
        self.assertEqual(receipt["mode"], "participant")

    def test_failed_privacy_scope_and_digest_leave_case_unpublished(self):
        self.assert_refused(self.stage(source_pin="f" * 64))
        self.source.write_text("The Fixture Blocked Name is on the order.")
        result = self.stage()
        self.assert_refused(result)
        self.assertEqual(result.stderr.strip(), "owner_data")
        self.source.write_text("Public sample item.")
        with tempfile.TemporaryDirectory() as another:
            self.source = Path(another).resolve() / "outside.txt"
            self.source.write_text("Public sample item.")
            self.assert_refused(self.stage())
        self.source = self.root / "source.txt"
        self.assertEqual(self.stage().returncode, 0)

    def test_proxy_answer_is_bound_separately_from_writer_and_human_inputs(self):
        route = {"origin": "community_adapted", "workflow": "client", "material": "synthetic",
                 "briefSha256": pin(self.brief), "sourceSha256": pin(self.source),
                 "provenanceSha256": "b" * 64, "answerSha256": "a" * 64,
                 "attestation": "proxy-sponsor-froze-answer-v1"}
        record = self.root / "proxy-record.json"
        def args(data):
            record.write_text(json.dumps(data))
            return ["--proxy-record", str(record), pin(record)]
        self.assert_refused(self.stage("proxy"))
        self.assert_refused(self.stage("rehearsal", extra=args(route)))
        self.assert_refused(self.stage("proxy", extra=args({**route, "answerSha256": ""})))
        self.assert_refused(self.stage("proxy", extra=args({**route, "workflow": "vendor"})))
        self.assert_refused(self.stage("proxy", extra=args({**route, "solution": "sealed"})))
        self.assertEqual(self.stage("proxy", extra=args(route)).returncode, 0)
        self.assertEqual(sorted(p.name for p in (self.out / "input").iterdir()), ["brief.txt", "source.txt"])
        saved = json.loads((self.out / "operator/intake.json").read_text())
        self.assertEqual(saved["mode"], "proxy")
        self.assertEqual(saved["answerSha256"], route["answerSha256"])
        self.assertEqual(saved["proxyRecordSha256"], pin(record))
        self.assertIsNone(saved["participantReplySha256"])


if __name__ == "__main__":
    unittest.main()
