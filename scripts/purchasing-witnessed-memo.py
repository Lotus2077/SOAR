"""Offline purchasing qualification with two readings and a separately audited witness.

The operator must establish the two readers' independent identities and audit the witness
against the complete source packet. Supply both digests from that independent audit.
Computing fresh pins from replacement files would discard the provenance check.
Quotation checks locate evidence. The witness supplies its meaning, including clearance,
award conditions, signing authority and deadlines. There is no witness on the strict route.
"""

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import stat
import sys
from decimal import Decimal, Inexact, localcontext
from itertools import islice


MAX_BYTES = 1024 * 1024
AMOUNT = re.compile(r"[0-9]{1,12}(?:\.[0-9]{1,2})?")
# Match whole numbers, including properly grouped thousands, without reading part of a
# signed, malformed or scientific amount as a positive operand. Allow sentence punctuation.
SOURCE_NUMBER = re.compile(
    r"(?<![\d.,+−-])(?<![0-9][eE])(?:[0-9]{1,3}(?:,[0-9]{3})+|[0-9]+)"
    r"(?:\.[0-9]+)?(?![0-9]|[.,][0-9]|[eE][+−-]?[0-9])"
)


class Held(ValueError):
    pass


def require(ok, reason):
    if not ok:
        raise Held(reason)


def read_bytes(path, directory=None):
    flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
    with os.fdopen(os.open(path, flags, dir_fd=directory), "rb") as source:
        info = os.fstat(source.fileno())
        require(stat.S_ISREG(info.st_mode) and info.st_size <= MAX_BYTES, "invalid file or size")
        raw = source.read(MAX_BYTES + 1)
        after = os.fstat(source.fileno())
        require(len(raw) == info.st_size and info.st_ctime_ns == after.st_ctime_ns, "file changed during read")
        return raw


def read_packet(path, expected_digest):
    directory = os.open(path, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        with os.scandir(directory) as entries:
            names = [entry.name for entry in islice(entries, 5)]
        require(len(names) == 4 and all(n.endswith(".txt") and n.isprintable() for n in names),
                "expected four plain-text sources")
        sources = {name: read_bytes(name, directory) for name in names}
    finally:
        os.close(directory)
    hashes = {name: hashlib.sha256(raw).hexdigest() for name, raw in sources.items()}
    manifest = json.dumps(hashes, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    require(hashlib.sha256(manifest).hexdigest() == expected_digest, "packet digest mismatch")
    return {name: raw.decode("utf-8").replace("\r\n", "\n").replace("\r", "\n") for name, raw in sources.items()}


def unique_keys(pairs):
    result = dict(pairs)
    require(len(result) == len(pairs), "duplicate JSON field")
    return result


def record(raw):
    obj = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_keys)
    require(isinstance(obj, dict), "expected JSON object")
    return obj


def normalized(value):
    require(isinstance(value, str) and value.strip(), "empty or invalid text")
    return " ".join(value.split()).strip(" .").casefold()


def label(value):
    require(isinstance(value, str) and len(value) <= 1024 and value.isprintable(), "invalid label")
    key = normalized(value)
    require(key, "empty label")
    return key


def decimal(value):
    require(isinstance(value, str) and AMOUNT.fullmatch(value), "unsupported numeric operand")
    return Decimal(value)


def two_rows(rows, field):
    require(isinstance(rows, list) and len(rows) == 2, "two rows required")
    by_key = {label(row[field]): row for row in rows}
    require(len(by_key) == 2, "duplicate supplier or period")
    return by_key


class Evidence:
    def __init__(self, packet):
        self.packet = packet

    def locations(self, refs):
        require(isinstance(refs, list) and 0 < len(refs) <= 64, "missing or excessive evidence")
        found = []
        for ref in refs:
            source, quote = ref["source"], ref["quote"]
            require(source in self.packet and isinstance(quote, str) and quote.strip(), "invalid source or quote")
            body = self.packet[source]
            start = body.find(quote)
            require(start >= 0 and body.find(quote, start + 1) < 0, "missing or ambiguous source quote")
            first = 1 + body.count("\n", 0, start)
            last = first + quote.count("\n")
            found.append(f"{source} L{first}" + (f"–{last}" if first != last else ""))
        return ", ".join(dict.fromkeys(found))

    def words(self, refs):
        self.locations(refs)
        return " ".join(ref["quote"] for ref in refs)

    def citation(self, refs):
        location = self.locations(refs)
        quotes = " ".join(dict.fromkeys(ref["quote"] for ref in refs))
        return f"{quotes} [{location}]"

    def numbers(self, refs):
        return {decimal(token) for match in SOURCE_NUMBER.finditer(self.words(refs))
                if AMOUNT.fullmatch(token := match.group().replace(",", ""))}


def check_reader(reader, expected_reader, witness, evidence, months, bids):
    require(reader["reader"] == expected_reader, "reader identity mismatch")
    require(reader["currency"] == witness["currency"] and label(reader["unit"]) == label(witness["unit"]),
            "currency or unit disagreement")
    periods = two_rows(reader["months"], "month")
    offers = two_rows(reader["bids"], "supplier")
    require(periods.keys() == months.keys() and offers.keys() == bids.keys(), "supplier or period disagreement")

    for key, month in months.items():
        reading = periods[key]
        quantity = decimal(month["quantity"])
        require(quantity == decimal(reading["quantity"]) and quantity == quantity.to_integral_value(),
                "period volume conflict")
        for refs in (month["refs"], reading["evidence"]):
            require(key in normalized(evidence.words(refs)) and quantity in evidence.numbers(refs),
                    "volume or period unsupported")

    for key, bid in bids.items():
        reading = offers[key]
        require(bid["status"] == reading["status"] in ("pending", "cleared"), "clearance conflict")
        evidence.locations(reading["statusEvidence"])
        evidence.locations(bid["clearanceRefs"])
        for refs in (bid["priceRefs"], reading["evidence"]):
            numbers = evidence.numbers(refs)
            require(any(key in normalized(evidence.packet[r["source"]]) for r in refs), "supplier does not own quote")
            for term in ("base", "rate", "included"):
                value = decimal(bid[term])
                require(value == decimal(reading[term]) and value in numbers, f"unsupported quote operand {term}")

    for key in ("next", "signer"):
        role, audit = reader[key], witness[key]
        reader_quote = normalized(evidence.words(role["evidence"]))
        audit_quote = normalized(evidence.words(audit["refs"]))
        for field in ("actor", "action"):
            text = label(audit[field])
            require(label(role[field]) == text and text in reader_quote and text in audit_quote,
                    f"{key} {field} disagreement or missing evidence")

    for key in ("success", "failure"):
        require(label(reader[key]["supplier"]) == label(witness[key]["supplier"]), "branch disagreement")
        evidence.locations(reader[key]["evidence"])
        evidence.locations(witness[key]["refs"])
    require(isinstance(reader["timing"], list), "invalid timing evidence")
    if reader["timing"]:
        evidence.locations(reader["timing"])


def cost_comparison(bids, months, unit, money, evidence):
    totals, table = {}, []
    for key, bid in sorted(bids.items()):
        base, included, rate = (decimal(bid[k]) for k in ("base", "included", "rate"))
        require(included == included.to_integral_value(), "fractional allowance")
        table.extend(["", f"{bid['supplier']} — {money(base)} per month; {included} included; "
                          f"{money(rate)} per excess {unit}. [{evidence.locations(bid['priceRefs'])}]"])
        total = Decimal(0)
        for month in months.values():
            quantity = decimal(month["quantity"])
            excess = max(Decimal(0), quantity - included)
            cost = base + excess * rate
            total += cost
            table.append(f"  {month['month']}: {quantity} forecast, {excess} excess. "
                         f"{money(base)} + {excess} × {money(rate)} = {money(cost)}. "
                         f"[{evidence.locations(month['refs'])}]")
        totals[key] = total
        table.append(f"  Two-month total: {money(total)}.")
    return totals, table


def render(packet, left, right, left_reader, right_reader, witness):
    require(label(left_reader) != label(right_reader), "distinct authenticated readers required")
    require(witness["currency"] in ("GBP", "USD", "EUR"), "unsupported currency")
    evidence = Evidence(packet)
    months = two_rows(witness["months"], "month")
    bids = two_rows(witness["bids"], "supplier")
    for reading, identity in ((left, left_reader), (right, right_reader)):
        check_reader(reading, identity, witness, evidence, months, bids)

    def money(amount):
        return f"{witness['currency']} {amount:,.2f}"

    success, failure = (label(witness[k]["supplier"]) for k in ("success", "failure"))
    require(success in bids and failure in bids and bids[success]["status"] == "pending"
            and bids[failure]["status"] == "cleared", "clearance branch mismatch")
    # Two products of 12-digit quantities and 12-digit rates, plus bases, fit in 25
    # integer digits. Preserve four fractional digits when integer counts are written ".00".
    with localcontext() as ctx:
        ctx.prec = 32
        ctx.traps[Inexact] = True
        totals, table = cost_comparison(bids, months, witness["unit"], money, evidence)
        savings = totals[failure] - totals[success]
    require(savings > 0, "pending supplier must be cheaper for this exercise")
    preferred, fallback = bids[success]["supplier"], bids[failure]["supplier"]
    next_role, signer = witness["next"], witness["signer"]
    lines = [
        "Purchasing decision", "",
        f"Obtain the outstanding clearance before committing to {preferred}. "
        f"{next_role['actor']} must {next_role['action']}. [{evidence.locations(next_role['refs'])}]",
        f"If cleared: recommend {preferred} for both months at {money(totals[success])}, saving {money(savings)}. "
        + evidence.citation(witness["condition"]),
        f"If clearance fails or is missing when required: recommend {fallback} for both months at {money(totals[failure])}. "
        + evidence.citation(witness["failureCondition"]),
        "", f"Order authority: {signer['actor']} may {signer['action']}. [{evidence.locations(signer['refs'])}]",
    ]
    limit = witness["authorityLimit"]
    if limit["amount"] is not None:
        ceiling = decimal(limit["amount"])
        require(ceiling in evidence.numbers(limit["refs"]), "order ceiling unsupported")
        require(all(total <= ceiling for total in totals.values()), "order exceeds delegated ceiling")
        lines.append(f"Both proposed awards are within the {money(ceiling)} delegated limit. "
                     f"[{evidence.locations(limit['refs'])}]")
    lines.append(evidence.citation(witness["orderInstruction"]))
    timing = witness["timing"]
    require(isinstance(timing, list), "invalid timing evidence")
    if timing:
        evidence.locations(timing)
    for ref in timing:
        if ref["quote"] not in " ".join(lines):
            lines.append(evidence.citation([ref]))
    lines.extend(["", "Cost comparison", *table, "", "Selection rule: " + evidence.citation(witness["policy"])])
    result = ("\n".join(lines) + "\n").encode("utf-8")
    require(len(result) <= MAX_BYTES, "memo exceeds qualification limit")
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("inputs", "left", "right", "witness"):
        parser.add_argument(name, type=Path)
    parser.add_argument("--left-reader", required=True, help="externally authenticated left reader label")
    parser.add_argument("--right-reader", required=True, help="externally authenticated right reader label")
    parser.add_argument("--witness-sha", required=True, help="independently recorded SHA-256 of the trusted witness")
    parser.add_argument("--packet-sha", required=True,
                        help="audited SHA-256 of compact sorted UTF-8 JSON mapping each filename to its raw SHA-256 "
                             "(lowercase hex, literal Unicode, no whitespace or final newline)")
    parser.add_argument("--verify", type=Path, help="compare these delivered bytes with a fresh rendering")
    args = parser.parse_args()
    try:
        raw = read_bytes(args.witness)
        require(hashlib.sha256(raw).hexdigest() == args.witness_sha, "witness digest mismatch")
        memo = render(read_packet(args.inputs, args.packet_sha), record(read_bytes(args.left)), record(read_bytes(args.right)),
                      args.left_reader, args.right_reader, record(raw))
        if args.verify is not None:
            require(read_bytes(args.verify) == memo, "changed exported memo")
        else:
            sys.stdout.buffer.write(memo)
    except Held as error:
        print(f"HELD: {error}", file=sys.stderr)
        return 2
    except (ValueError, KeyError, TypeError, ArithmeticError, OSError, RecursionError):
        print("HELD: invalid input or unreadable file", file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
