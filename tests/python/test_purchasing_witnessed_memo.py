import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest


COMMAND = Path(__file__).resolve().parents[2] / "scripts" / "purchasing-witnessed-memo.py"


class WitnessedMemoTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.sources = self.root / "sources"
        self.sources.mkdir()

        def source(name, *lines):
            (self.sources / name).write_text("\n".join(lines) + "\n", encoding="utf-8")
            return [[{"source": name, "quote": line}] for line in lines]

        march, april = source("forecast.txt", "March forecast: 7 trays.", "April forecast: 10 trays.")
        audit_months = [dict(month=month, quantity=count, refs=refs)
                        for month, count, refs in (("March", "7", march), ("April", "10", april))]
        audit_bids = []
        for supplier, base, included, rate, status in (
            ("Elm", "12.13", "8", "0.15", "pending"), ("Fir", "12.96", "9", "0.02", "cleared")
        ):
            price, clearance = source(f"{supplier}.txt",
                                      f"{supplier} charges USD {base} for {included} trays and USD {rate} per excess tray.",
                                      f"{supplier} clearance is {status}.")
            audit_bids.append(dict(supplier=supplier, base=base, included=included, rate=rate,
                                   status=status, priceRefs=price, clearanceRefs=clearance))
        policy, action, authority, success, failure, ceiling, timing = source(
            "orders.txt", "Choose the cheaper eligible bid.", "Buyer must request clearance.",
            "Director may sign the order.", "Use Elm if cleared.", "Otherwise order from Fir.",
            "The limit is USD 30.", "Request clearance by Monday.")
        self.witness = dict(currency="USD", unit="tray", months=audit_months, bids=audit_bids,
                            next=dict(actor="Buyer", action="request clearance", refs=action),
                            signer=dict(actor="Director", action="sign the order", refs=authority),
                            success=dict(supplier="Elm", refs=success), failure=dict(supplier="Fir", refs=failure),
                            policy=policy, condition=success, failureCondition=failure, orderInstruction=authority,
                            authorityLimit=dict(amount="30", refs=ceiling), timing=timing)
        self.left, self.right = (self.reading(name) for name in ("one", "two"))

    def reading(self, name):
        witness = self.witness
        reader = dict(reader=name, currency=witness["currency"], unit=witness["unit"], timing=witness["timing"])
        reader["months"] = [dict(month=m["month"], quantity=m["quantity"], evidence=m["refs"]) for m in witness["months"]]
        reader["bids"] = [{**{k: b[k] for k in ("supplier", "base", "included", "rate", "status")},
                           "evidence": b["priceRefs"], "statusEvidence": b["clearanceRefs"]} for b in witness["bids"]]
        for key in ("next", "signer", "success", "failure"):
            fields = witness[key].copy()
            fields["evidence"] = fields.pop("refs")
            reader[key] = fields
        return reader

    def packet_pin(self):
        hashes = {p.name: hashlib.sha256(p.read_bytes()).hexdigest() for p in self.sources.iterdir()}
        manifest = json.dumps(hashes, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
        return hashlib.sha256(manifest).hexdigest()

    def run_cli(self, *extra, pin=None, packet_pin=None, left_id="one", right_id="two", held=None):
        args = [self.sources]
        for name, content in (("left", self.left), ("right", self.right), ("witness", self.witness)):
            path = self.root / (name + ".json")
            path.write_text(json.dumps(content), encoding="utf-8")
            args.append(path)
        if pin is None:
            pin = hashlib.sha256(args[-1].read_bytes()).hexdigest()
        run = subprocess.run([sys.executable, COMMAND, *args, "--witness-sha", pin, "--packet-sha",
                              packet_pin or self.packet_pin(), "--left-reader", left_id,
                              "--right-reader", right_id, *extra], capture_output=True, timeout=5)
        if held:
            self.assertEqual(run.returncode, 2, run.stderr)
            self.assertIn(held.encode(), run.stderr)
            self.assertEqual(run.stdout, b"")
        else:
            self.assertEqual(run.returncode, 0, run.stderr)
            self.assertEqual(run.stderr, b"")
        return run.stdout

    def test_recomputes_monthly_charges_totals_savings_and_verifies_exact_export(self):
        memo = self.run_cli()
        for fragment in (
            "If cleared: recommend Elm for both months at USD 24.56, saving USD 1.38. Use Elm if cleared. [orders.txt L4]",
            "If clearance fails or is missing when required: recommend Fir for both months at USD 25.94.",
            "March: 7 forecast, 0 excess. USD 12.13 + 0 × USD 0.15 = USD 12.13. [forecast.txt L1]",
            "April: 10 forecast, 2 excess. USD 12.13 + 2 × USD 0.15 = USD 12.43. [forecast.txt L2]",
            "Two-month total: USD 24.56.", "Two-month total: USD 25.94.",
            "Order authority: Director may sign the order. [orders.txt L3]",
            "Both proposed awards are within the USD 30.00 delegated limit.",
            "Request clearance by Monday. [orders.txt L7]",
        ):
            self.assertIn(fragment.encode(), memo)
        export = self.root / "delivered.txt"
        export.write_bytes(memo)
        self.assertEqual(self.run_cli("--verify", export), b"")
        for old, new in ((b"2 excess.", b"3 excess."), (b"Director may sign", b"Buyer may sign"), (b"Fir for both", b"Elm for both")):
            with self.subTest(old=old):
                export.write_bytes(memo.replace(old, new))
                self.run_cli("--verify", export, held="changed exported memo")

    def test_withholds_unsupported_or_ambiguous_source_and_field_disagreements(self):
        for group, field, changed, reason in (
            ("months", "quantity", "8", "volume conflict"), ("bids", "status", "cleared", "clearance conflict"),
            ("bids", "base", "0.15", "unsupported quote operand"), ("success", "supplier", "Fir", "branch"),
            ("signer", "actor", "Buyer", "signer actor"),
        ):
            with self.subTest(field=field):
                self.right = self.reading("two")
                row = self.right[group][0] if group in ("months", "bids") else self.right[group]
                row[field] = changed
                self.run_cli(held=reason)
        self.right = self.reading("two")
        self.right["months"][0]["evidence"] = self.right["months"][1]["evidence"]
        self.run_cli(held="period unsupported")
        self.right = self.reading("two")
        forecast = self.sources / "forecast.txt"
        original = forecast.read_text(encoding="utf-8")
        for altered in (original.replace("7 trays", "8 trays"), original + "March forecast: 7 trays."):
            forecast.write_text(altered, encoding="utf-8")
            self.run_cli(held="missing or ambiguous")

    def test_reprices_a_changed_forecast_and_checks_the_delegated_limit(self):
        # Seven more trays in April add USD 1.05 to Elm and USD 0.14 to Fir.
        original = self.run_cli()
        month = self.witness["months"][1]
        month["quantity"] = "17"
        ref = month["refs"][0]
        forecast = self.sources / ref["source"]
        contents = forecast.read_text(encoding="utf-8").replace("10 trays", "17 trays")
        forecast.write_text(contents, encoding="utf-8")
        ref["quote"] = "April forecast: 17 trays."
        self.left, self.right = self.reading("one"), self.reading("two")
        revised = self.run_cli()
        self.assertIn(b"USD 25.61, saving USD 0.47", revised)
        self.assertIn(b"Fir for both months at USD 26.08", revised)
        export = self.root / "original.txt"
        export.write_bytes(original)
        self.run_cli("--verify", export, held="changed exported memo")
        limit = self.witness["authorityLimit"]
        limit["amount"] = "26"
        limit_ref = limit["refs"][0]
        order_file = self.sources / limit_ref["source"]
        old_quote = limit_ref["quote"]
        limit_ref["quote"] = "The limit is USD 26."
        order_file.write_text(order_file.read_text(encoding="utf-8").replace(old_quote, limit_ref["quote"]), encoding="utf-8")
        self.run_cli(held="order exceeds delegated ceiling")

    def test_two_readers_cannot_assign_an_adjacent_booking_instruction_to_the_signer(self):
        authority = self.witness["signer"]["refs"][0]
        booking = {"source": authority["source"], "quote": "Book the unloading bay."}
        source = self.sources / authority["source"]
        text = source.read_text(encoding="utf-8")
        source.write_text(text.replace(authority["quote"], authority["quote"] + " " + booking["quote"]), encoding="utf-8")
        self.witness["orderInstruction"] = [booking]
        packet_pin = self.packet_pin()
        witness_pin = hashlib.sha256(json.dumps(self.witness).encode("utf-8")).hexdigest()
        self.run_cli(pin=witness_pin, packet_pin=packet_pin)

        # The combined action occurs verbatim, but only its first clause names the signer.
        for reader in (self.left, self.right):
            reader["signer"]["action"] = "sign the order. Book the unloading bay."
            reader["signer"]["evidence"] = [authority, booking]
        self.run_cli(pin=witness_pin, packet_pin=packet_pin, held="signer action disagreement")

    def test_withholds_malformed_numeric_fields_and_partial_source_numbers(self):
        for malformed in ("1e2", "-1", "12.130", "NaN", "1234567890123", 12.13):
            with self.subTest(malformed=malformed):
                self.witness["bids"][0]["base"] = self.left["bids"][0]["base"] = self.right["bids"][0]["base"] = malformed
                self.run_cli(held="unsupported numeric operand")
        self.witness["bids"][0]["base"] = self.left["bids"][0]["base"] = self.right["bids"][0]["base"] = "12.13"
        reference = self.witness["bids"][0]["priceRefs"][0]
        saved = reference["quote"]
        price_file = self.sources / reference["source"]
        file_text = price_file.read_text(encoding="utf-8")
        for malformed in ("-12.13", "12.131", "0,12.13", "12.13e2", "12.13.7"):
            with self.subTest(source=malformed):
                reference["quote"] = saved.replace("12.13", malformed)
                price_file.write_text(file_text.replace(saved, reference["quote"]), encoding="utf-8")
                self.run_cli(held="unsupported quote operand")

    def test_enforces_operator_provenance_pin_and_packet_shape(self):
        self.run_cli(held="witness digest mismatch", pin="0" * 64)
        self.run_cli(held="identity mismatch", right_id="reader-three")
        self.right["reader"] = "ONE"
        self.run_cli(held="distinct authenticated readers", right_id="ONE")
        self.right["reader"] = "two"
        with (self.sources / "extra.txt").open("w"):
            self.run_cli(held="four plain-text")
        (self.sources / "extra.txt").unlink()
        forecast = self.sources / "forecast.txt"
        moved = forecast.rename(self.root / "original.txt")
        forecast.symlink_to(moved)
        self.run_cli(held="unreadable file")

    def test_audited_packet_hash_rejects_append_even_if_all_original_quotes_remain(self):
        pin = self.packet_pin()
        memo = self.run_cli(packet_pin=pin)
        delivered = self.root / "delivered.txt"
        delivered.write_bytes(memo)
        with (self.sources / "Elm.txt").open("ab") as offer:
            offer.write(b"A mandatory handling fee of USD 50 now applies.\n")
        self.run_cli("--verify", delivered, packet_pin=pin, held="packet digest mismatch")


if __name__ == "__main__":
    unittest.main()
