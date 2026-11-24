"""Finish an approved, source-bound staffing review locally.

The register must state line quantities and time per unit, plus additive booked
time for the same pool. Unrecognized quantitative rows require a manual check.
"""

import argparse
from collections import Counter
from decimal import Decimal
from importlib.util import module_from_spec, spec_from_file_location
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
spec = spec_from_file_location("document_edits", HERE / "e5-proxy-document-edits.py")
edits = module_from_spec(spec)
spec.loader.exec_module(edits)
need = edits.require
LAYOUT = HERE / "e5-proxy-staffing-layout.mjs"
NUM = r"(?:0|[1-9]\d{0,7})(?:\.\d{1,3})?"
UNIT = r"(?:hours?|hrs?|h|minutes?|mins?|min|m)"
DURATION = re.compile(rf"({NUM})\s*({UNIT})(?=\s|\d|$)", re.I)
ITEM = re.compile(
    rf"(\d{{1,7}})(?:\s+[a-z][\w -]*?)?\s*(?:at\s+|[×x*@]\s*)({NUM})\s+"
    rf"(?:(?:bench|staff|labor|labour|work|crew|production|operator)\s+)?({UNIT})"
    rf"(?:\s*(?:each|per\s+[a-z][\w -]*|/\s*[a-z][\w -]*))?",
    re.I,
)
CAPACITY_LABEL = re.compile(
    r"\b(?:mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?"
    r"|shift|block|session|day|morning|afternoon|evening|booked|available|capacity)\b",
    re.I,
)
UNCERTAIN = re.compile(
    r"\b(?:optional|unconfirmed|tentative|provisional|estimated|possible|up to|around|about|roughly|total|subtotal|balance)\b",
    re.I,
)
TABLE_QTY = re.compile(r"^(?:qty|quantity|units|pieces|volume|count)$", re.I)
TABLE_RATE = re.compile(r"^(minutes?|mins?|hours?|hrs?)(?:\s*(?:/|per)\s*[a-z][\w -]*|\s+each)$", re.I)
TABLE_TIME = re.compile(
    r"^(?:net\s+)?(?:booked|available|capacity|scheduled)(?:\s+time)?(?:\s*\(?\s*(minutes?|mins?|hours?|hrs?)\s*\)?)?$",
    re.I,
)


def minutes(amount, unit):
    return Decimal(amount) * (60 if unit.lower().startswith("h") else 1)


def duration(text):
    """Accept only a complete ordered quantity, optionally hours followed by minutes."""
    text = text.strip()
    pos = 0
    total = Decimal(0)
    units = []
    for m in DURATION.finditer(text):
        if text[pos : m.start()].strip():
            return None
        unit = "h" if m[2].lower().startswith("h") else "m"
        units.append(unit)
        total += minutes(m[1], unit)
        pos = m.end()
    if units not in (["h"], ["m"], ["h", "m"]) or text[pos:].strip():
        return None
    return total


def display(value):
    return format(value.normalize(), "f")


def read_register(raw):
    workload = []
    capacity = []
    seen = set()
    table = None
    source = raw.decode("utf-8-sig")
    # Demand and capacity must concern the same interchangeable resource. Record
    # the source line establishing that scope alongside the calculated totals.
    pool = re.compile(
        r"\b(?:one|single|shared|pooled|common)\s+(?:(?:shared|production|packing|work|staffing|working|labor|labour|"
        r"available|booked|capacity|operator|technician|processing|finishing|time)\s+){0,3}"
        r"(?:pool|team|crew|resource|bench|station|workstation|operator|line|budget|capacity|worker|machine)\b"
        r"|\b(?:pool|team|crew|resource|bench|station|capacity)\s+(?:is\s+)?shared\s+(?:by|across|between)\b",
        re.I,
    )
    pools = [(i, line) for i, line in enumerate(source.splitlines(), 1) if pool.search(line)]
    need(
        pools
        and not re.search(
            r"\b(?:separate|different|independent|non[- ]interchangeable|unshared|dedicated)\s+"
            r"(?:pools?|teams?|benches|crews?|stations?|machines?|operators?)\b|\bnot shared\b",
            source,
            re.I,
        ),
        "ambiguous_capacity_pools",
    )
    for index, line in enumerate(source.splitlines(), 1):
        text = line.strip().strip("|").strip()
        if not text:
            table = None
            continue
        split = "|" in text or "\t" in text
        if split:
            fields = [c.strip() for c in re.split(r"\||\t", text)]
        else:
            fields = re.split(r"\s+[—–-]\s+|:\s+", text, maxsplit=1)
        if split and all(re.fullmatch(r":?-+:?", c) for c in fields):
            continue
        quantities = [i for i, c in enumerate(fields) if TABLE_QTY.fullmatch(c)]
        rates = [(i, TABLE_RATE.fullmatch(c)) for i, c in enumerate(fields) if TABLE_RATE.fullmatch(c)]
        times = [(i, TABLE_TIME.fullmatch(c)) for i, c in enumerate(fields) if TABLE_TIME.fullmatch(c)]
        if split and (quantities or rates or times):
            if len(fields) == 3 and len(quantities) == len(rates) == 1 and not times:
                qi = quantities[0]
                ri, match = rates[0]
                table = ("work", next(i for i in range(3) if i not in (qi, ri)), qi, ri, match[1])
            elif len(fields) == 2 and len(times) == 1 and not quantities and not rates:
                ti, match = times[0]
                table = ("capacity", 1 - ti, ti, match[1])
            else:
                raise ValueError("ambiguous_register_header")
            continue
        is_demand = False
        qty = None
        rate = None
        available = None
        label = fields[0]
        if split and table:
            _, label_index, *cols = table
            need(len(fields) == (3 if table[0] == "work" else 2), "invalid_register_row")
            label = fields[label_index]
            if table[0] == "work":
                qi, ri, unit = cols
                need(
                    re.fullmatch(r"\d{1,7}", fields[qi]) and re.fullmatch(NUM, fields[ri]),
                    "invalid_work_row",
                )
                qty, rate = int(fields[qi]), minutes(fields[ri], unit)
                is_demand = True
            else:
                ti, unit = cols
                available = (
                    minutes(fields[ti], unit)
                    if unit and re.fullmatch(NUM, fields[ti])
                    else duration(fields[ti])
                )
                need(available is not None, "invalid_capacity_row")
        elif len(fields) == 2:
            item = ITEM.fullmatch(fields[1])
            if item:
                qty, rate = int(item[1]), minutes(item[2], item[3])
                is_demand = True
            elif CAPACITY_LABEL.search(label):
                available = duration(fields[1])
        if not is_demand and available is None:
            # Never sum a partial register if another quantitative row is unparsed.
            row_like = split or bool(
                re.search(rf"\b{NUM}\s*(?:(?:staff|labor|labour|work|bench)\s+)?{UNIT}\b", text, re.I)
            )
            rate_like = re.search(r"\b(?:minutes?|hours?)\s+(?:each|per\b)", text, re.I)
            word_duration = re.search(
                r"\b(?:an?|another|one|two|three|four|five|six|seven|eight|nine|ten|half)\s+"
                r"(?:(?:additional|extra|more|booked|staff|bench|a)\s+)*(?:minutes?|hours?)\b",
                text,
                re.I,
            )
            added_work = re.search(
                r"\b(?:another|additional|extra|add(?:ed)?|plus|also)\s+(?:an?\s+)?(?:\d+|one|two|three|four|five|six)\s+"
                r"[a-z]",
                text,
                re.I,
            )
            need(
                not (
                    word_duration or added_work or (re.search(r"\d", text) and (row_like or rate_like))
                ),
                "unrecognized_register_row",
            )
            continue
        need(bool(label) and not UNCERTAIN.search(label), "ambiguous_register_row")
        key = (is_demand, " ".join(label.casefold().split()))
        need(key not in seen, "duplicate_register_row")
        seen.add(key)
        if is_demand:
            need(rate > 0, "invalid_work_rate")
            workload.append(
                {
                    "sourceLine": index,
                    "label": label,
                    "quantity": qty,
                    "minutesPerUnit": display(rate),
                    "minutes": display(qty * rate),
                }
            )
        else:
            capacity.append({"sourceLine": index, "label": label, "minutes": display(available)})
    need(workload and capacity, "incomplete_staffing_register")
    demand = sum(Decimal(row["minutes"]) for row in workload)
    booked = sum(Decimal(row["minutes"]) for row in capacity)
    balance = booked - demand
    clause = (
        f"a shortfall of {display(-balance)} minutes"
        if balance < 0
        else f"{display(balance)} minutes of spare capacity" if balance > 0 else "no capacity gap"
    )
    sentence = f"The work needs {display(demand)} minutes against {display(booked)} minutes booked, leaving {clause}."
    return {
        "sharedPoolSourceLine": pools[0][0],
        "work": workload,
        "capacity": capacity,
        "demandMinutes": display(demand),
        "bookedMinutes": display(booked),
        "balanceMinutes": display(balance),
        "statement": sentence,
    }


def layout(raw, args):
    cp = subprocess.run([args.node, str(LAYOUT)], input=raw, capture_output=True, timeout=20)
    if cp.returncode:
        reason = cp.stderr.decode("ascii", errors="replace").strip()
        raise ValueError(reason if re.fullmatch(r"[a-z_]{2,64}", reason) else "staffing_layout_failed")
    return json.loads(cp.stdout)


def finish(args):
    root = args.case_dir
    src = root / "input/source.txt"
    result_raw = edits.payload(root / "edit-evidence/result.json", args.result_sha256)
    result = json.loads(result_raw)
    cap = json.loads(edits.payload(root / "capture/capture.json", result["captureSha256"]))
    need(
        cap["case"] == result["case"] == root.name
        and result["bodyScan"]["status"] == "staged"
        and result["replyError"] is None
        and not result["pageRequests"],
        "invalid_review_chain",
    )
    original = edits.payload(root / "edited/report.html", result["editedSha256"])
    source = edits.payload(src, cap["sourceInputSha256"])
    edits.payload(root / "input/brief.txt", cap["briefSha256"])
    ledger = read_register(source)
    with tempfile.TemporaryDirectory(prefix="staffing-check-", dir=root) as tmp:
        base = Path(tmp)
        edits.stage_fields(args, {"report.html": original}, base / "review")
        dom = edits.inspect(original, args)
        loc = layout(original, args)
        a, b = loc["decision"]
        anchor = loc["anchorEnd"]
        need(0 < anchor <= a < b <= len(original), "ambiguous_html_range")
        decisions = [
            n["text"].strip() for n in dom["nodes"] if n["start"] is not None and a <= n["start"] < b
        ]
        _, heading_end = loc["heading"]
        need(
            any(n["start"] is not None and heading_end <= n["start"] < b for n in dom["nodes"]),
            "empty_visible_decision",
        )
        summary = ledger["statement"]
        addition = ("\n<p>" + summary + "</p>\n").encode()
        # Explicit source byte splices keep every reviewed byte, including table markup.
        artifact = (
            original[:anchor] + b"\n" + original[a:b] + addition + original[anchor:a] + original[b:]
        )
        edits.stage_fields(args, {"report.html": artifact}, base / "candidate")
        final = edits.inspect(artifact, args)
        expected = [
            n["text"].strip() for n in dom["nodes"] if n["start"] is not None and n["start"] < anchor
        ]
        expected += decisions + [summary]
        expected += [
            n["text"].strip()
            for n in dom["nodes"]
            if n["start"] is not None and (anchor <= n["start"] < a or b <= n["start"])
        ]
        actual = [n["text"].strip() for n in final["nodes"]]
        need(
            final["browser"] == dom["browser"]
            and final["cells"] == dom["cells"]
            and actual == expected
            and Counter(n["content"] for n in final["generated"])
            == Counter(n["content"] for n in dom["generated"]),
            "staffing_visible_content_changed",
        )
    receipt = edits.stage_fields(args, {"report.html": artifact}, root / "staffing-final")
    record = {
        "format": 1,
        "case": root.name,
        "sourceSha256": cap["sourceInputSha256"],
        "briefSha256": cap["briefSha256"],
        "inputResultSha256": args.result_sha256,
        "captureSha256": result["captureSha256"],
        "reviewedSha256": result["editedSha256"],
        "finalSha256": edits.sha(artifact),
        "register": ledger,
        "originalDecisionBytes": [a, b],
        "decisionSha256": edits.sha(original[a:b]),
        "movedAfterByte": anchor,
        "browser": final["browser"],
        "pageRequests": final["requests"],
        "bodyScan": receipt,
        "visibleTextVerified": True,
        "unchangedTableCells": len(final["cells"]),
        **edits.pins(args),
    }
    for path in (Path(__file__), LAYOUT):
        record["implementation"][path.name] = edits.sha(path.read_bytes())
    out = root / "staffing-final-evidence"
    out.mkdir(mode=0o700, exist_ok=True)
    raw = edits.as_json(record)
    edits.put(out / "result.json", raw)
    return {"status": "finalized", "finalSha256": record["finalSha256"], "resultSha256": edits.sha(raw)}


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    for field in ("case-dir", "scanner", "policy"):
        cli.add_argument("--" + field, type=Path, required=True)
    for field in ("result-sha256", "scanner-pin", "adapter-pin", "policy-pin"):
        cli.add_argument("--" + field, required=True)
    cli.add_argument("--node", default="node")
    cli.add_argument("--browser")
    args = cli.parse_args()
    os.umask(0o077)
    try:
        need(
            args.case_dir.is_dir() and args.case_dir.resolve() == args.case_dir, "invalid_case_directory"
        )
        need(
            all(
                re.fullmatch(r"[0-9a-f]{64}", x)
                for x in (args.result_sha256, args.scanner_pin, args.adapter_pin, args.policy_pin)
            ),
            "invalid_digest",
        )
        print(json.dumps(finish(args)))
    except (ValueError, OSError, KeyError, TypeError, subprocess.SubprocessError) as error:
        message = str(error)
        print(
            message if re.fullmatch(r"[a-z_]{2,70}", message) else "staffing_finalization_failed",
            file=sys.stderr,
        )
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
