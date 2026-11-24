"""Capture and apply evidence-bound edits to visible text in an approved synthetic HTML export.

The caller supplies a scanner policy and its expected hashes. This experiment operator
has no provider client or model credentials. See --help for the capture/apply inputs.
"""

import argparse
from collections import Counter
import hashlib
import html
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unicodedata

RENDERER = Path(__file__).with_name("e5-proxy-document-render.mjs")
MAX_FILE = 8 * 1024 * 1024
MAX_REPLY = 32768
MAX_EDITS = 32
MAX_TEXT = 3000
MAX_QUOTE = 500
CURRENCY = r"(?:USD|EUR|GBP|CNY|RMB|JPY|CAD|AUD|HKD|[$€£¥₹])"
UNITS = r"(?:hours?|hrs?|minutes?|mins?|days?|weeks?|months?|years?|people|persons?|units?|percent(?:age)?|per\s+cent|percentage\s+points?|million|billion|thousand|basis\s+points?|FTEs?|kg|km|lbs?|oz|bps)"
MONTH = r"(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)"
NUMBER = re.compile(
    r"(?:(?<!\w)(?:"
    + MONTH
    + r"\.?\s+|"
    + CURRENCY
    + r"\s*))?(?:\(\s*(?=[\d$€£¥₹])|(?<!\w)(?:plus|minus|negative)\s+)?"
    r"(?:[+−-]\s*)?(?:" + CURRENCY + r"\s*)?(?:[+−-]\s*)?"
    r"(?:\d+(?:[.,:/–−-]\d+)*(?:[ \u00a0]\d{3}(?!\d))*|\.\d+)"
    r"(?:st|nd|rd|th)?(?:\s*(?:[%‰]|" + CURRENCY + r"\b|" + UNITS + r"\b)|\s+" + MONTH + r"\b)?",
    re.I,
)
NUMBER_WORD = re.compile(
    r"\b(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion)\b",
    re.I,
)
NUMERIC_TOKEN = re.compile("(?:" + NUMBER.pattern + "|" + NUMBER_WORD.pattern + ")", re.I)
FORMULA_SIGNS = re.compile(r"^[ \t\r\n,.:;(){}\[\]≈≠=+*/×÷−–—%‰$€£¥₹-]*$")
FORBIDDEN_CATEGORIES = {"Cc", "Cf", "Cs", "Zl", "Zp"}


def require(test, reason):
    if not test:
        raise ValueError(reason)


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def utf8(raw):
    return raw.decode("utf-8", errors="strict")


def as_json(obj):
    return (
        json.dumps(obj, ensure_ascii=False, sort_keys=True, indent=2, allow_nan=False) + "\n"
    ).encode()


def payload(path, expected=None, maximum=MAX_FILE):
    require(path.is_file() and not path.is_symlink() and path.stat().st_size <= maximum, "invalid_file")
    raw = path.read_bytes()
    require(len(raw) <= maximum and (expected is None or sha(raw) == expected), "digest_mismatch")
    return raw


def put(path, raw):
    if path.exists():
        require(payload(path) == raw, "existing_result_mismatch")
    else:
        with path.open("xb") as f:
            f.write(raw)
        path.chmod(0o400)


def numeric(text):
    """Preserve number spelling, sign, grouped money, units, percentages and order."""
    return [match.group() for match in NUMERIC_TOKEN.finditer(text)]


def scalar(text):
    if text is None or not numeric(text):
        return False
    return bool(FORMULA_SIGNS.fullmatch(NUMBER_WORD.sub("", NUMBER.sub("", text))))


def inspect(raw, args):
    command = [args.node, str(RENDERER)]
    if args.browser:
        command.append(args.browser)
    run = subprocess.run(command, input=raw, capture_output=True, timeout=60)
    require(run.returncode == 0, "document_render_failed")
    dom = json.loads(run.stdout)
    require(dom["requests"] == 0, "unexpected_browser_request")
    return dom


def source_passages(raw):
    lines = [line for line in utf8(raw).splitlines() if line.strip()]
    require(lines, "empty_source")
    return [{"id": f"S{i:03d}", "text": s} for i, s in enumerate(lines, 1)]


def inventory(raw, dom):
    """Ranges always refer to native bytes, independent of CSS or the model's response."""
    scalar_cells = {i for i, cell_text in enumerate(dom["cells"]) if scalar(cell_text)}
    spans = []
    for n in dom["nodes"]:
        a, b = n["start"], n["end"]
        if a is not None and b is not None:
            require(0 <= a < b <= len(raw), "invalid_source_location")
            spans.append((a, b))
    overlaps = set()
    previous = None
    for a, b in sorted(spans):
        if previous and previous[1] > a:
            overlaps.update((previous, (a, b)))
        if previous is None or b > previous[1]:
            previous = (a, b)
    records = []
    for i, n in enumerate(dom["nodes"], 1):
        a, b = n["start"], n["end"]
        # Delimit original text with HTML5 source locations. Browser and jsdom must
        # agree; parser-created or ambiguous ranges are represented read-only.
        reason = None
        text = n["text"]
        if a is None or b is None or (a, b) in overlaps:
            reason = "ambiguous_source"
        else:
            fragment = utf8(raw[a:b]).replace("\r\n", "\n").replace("\r", "\n")
            if html.unescape(fragment) != text or re.search(r"<[a-z!/?]", fragment, re.I):
                reason = "ambiguous_source"
        if n["code"]:
            reason = "code"
        elif n["cell"] in scalar_cells or scalar(text):
            reason = "numeric_or_formula"
        record = {
            "id": f"T{i:03d}",
            "text": text.strip(),
            "context": n["context"],
            "editable": reason is None,
            "reason": reason,
            "start": a,
            "end": b,
            "path": n["path"],
            "value": text,
            "rawSha256": None if a is None or b is None else sha(raw[a:b]),
            "numeric": numeric(text),
        }
        records.append(record)
    # CSS-generated words are visible, but do not occupy independent editable HTML text.
    for pseudo in dom["generated"]:
        records.append(
            {
                "id": f"T{len(records) + 1:03d}",
                "text": pseudo["content"],
                "context": pseudo["side"],
                "editable": False,
                "reason": "generated_content",
                "path": pseudo["path"],
            }
        )
    require(records and dom["rendered"].strip(), "empty_visible_document")
    return records


def model_view(records):
    return [{k: r[k] for k in ("id", "text", "context", "editable")} for r in records]


class JsonObject(dict):
    def __init__(self, pairs):
        super().__init__(pairs)
        self.duplicate = len(self) != len(pairs)


def parse_feedback(raw):
    require(0 < len(raw) <= MAX_REPLY, "reply_size")
    text = utf8(raw).strip().removeprefix("\ufeff").strip()
    if text.startswith("\x60\x60\x60"):
        fenced = re.fullmatch(r"\x60{3}(?:json)?[ \t]*\r?\n(.*?)\r?\n\x60{3}", text, re.S | re.I)
        require(fenced is not None, "invalid_reply")
        text = fenced[1]
    try:
        obj = json.loads(
            text,
            object_pairs_hook=JsonObject,
            parse_constant=lambda _: (_ for _ in ()).throw(ValueError()),
        )
    except (ValueError, RecursionError):
        raise ValueError("invalid_reply") from None
    require(
        isinstance(obj, JsonObject)
        and not obj.duplicate
        and harmless_metadata(obj, {"edits", "flags"} if "flags" in obj else {"edits"})
        and isinstance(obj["edits"], list),
        "invalid_reply",
    )
    return obj


def parse_reply(raw):
    return parse_feedback(raw)["edits"]


def harmless_metadata(obj, required):
    optional = {"reason", "rationale", "summary", "notes", "explanation"}
    return required <= obj.keys() and all(
        k in optional and isinstance(obj[k], str) for k in obj.keys() - required
    )


def single_line(value, limit):
    return (
        isinstance(value, str)
        and value.strip()
        and all(unicodedata.category(ch) not in FORBIDDEN_CATEGORIES for ch in value)
        and len(value.encode("utf-8")) <= limit
    )


def evidence(entry, sources):
    sid, quote = entry.get("sourceId"), entry.get("quote")
    if (
        isinstance(sid, str)
        and sid in sources
        and single_line(quote, MAX_QUOTE)
        and quote in sources[sid]
    ):
        return {"sourceId": sid, "quote": quote}
    return {}


def plan_flags(flags, records, passages):
    by_id = {r["id"]: r for r in records}
    sources = {s["id"]: s["text"] for s in passages}
    valid, refused = [], []
    if not isinstance(flags, list):
        return [], [{"reason": "invalid_flag_list"}]
    for index, flag in enumerate(flags):
        try:
            require(index < MAX_EDITS, "flag_count")
            require(
                isinstance(flag, JsonObject)
                and not flag.duplicate
                and harmless_metadata(flag, {"id", "sourceId", "quote", "reason"}),
                "flag_shape",
            )
            target = flag["id"]
            require(isinstance(target, str) and target in by_id, "unknown_target")
            ref = evidence(flag, sources)
            require(ref, "missing_source_evidence")
            require(single_line(flag["reason"], MAX_QUOTE), "invalid_flag_reason")
            valid.append(
                {
                    "id": target,
                    "reason": flag["reason"],
                    "protected": not by_id[target]["editable"],
                    **ref,
                }
            )
        except ValueError as error:
            refused.append({"index": index, "reason": str(error)})
    return valid, refused


def plan_edits(raw, records, passages):
    edits = parse_reply(raw)
    by_id = {r["id"]: r for r in records}
    sources = {s["id"]: s["text"] for s in passages}
    counts = Counter(e["id"] for e in edits if isinstance(e, dict) and isinstance(e.get("id"), str))
    valid, refused = [], []
    for i, e in enumerate(edits):
        safe_id = (
            e.get("id")
            if isinstance(e, dict) and isinstance(e.get("id"), str) and e["id"] in by_id
            else None
        )
        try:
            require(i < MAX_EDITS, "edit_count")
            require(
                isinstance(e, JsonObject)
                and not e.duplicate
                and harmless_metadata(e, {"id", "text", "sourceId", "quote"}),
                "edit_shape",
            )
            require(safe_id is not None, "unknown_target")
            require(counts[safe_id] == 1, "duplicate_target")
            node = by_id[safe_id]
            ref = evidence(e, sources)
            require(ref, "missing_source_evidence")
            require(node["editable"], "protected_target")
            text = e["text"]
            require(single_line(text, MAX_TEXT), "invalid_text")
            text = text.strip()
            require(numeric(text) == node["numeric"], "numeric_change")
            require(text != node["text"], "no_change")
            valid.append({"index": i, "id": safe_id, "text": text, **ref})
        except ValueError as err:
            item = {"index": i, "id": safe_id, "reason": str(err)}
            if str(err) in ("protected_target", "numeric_change"):
                item.update(evidence(e, sources))
            refused.append(item)
    return valid, refused


def insert_text(node, new):
    value = node["value"]
    lead = value[: len(value) - len(value.lstrip())]
    tail = value[len(value.rstrip()) :]
    return html.escape(lead + new + tail, quote=False).encode()


def splice(raw, records, edits):
    by_id = {r["id"]: r for r in records}
    parts = []
    cursor = 0
    for e in sorted(edits, key=lambda e: by_id[e["id"]]["start"]):
        n = by_id[e["id"]]
        a, b = n["start"], n["end"]
        require(cursor <= a and sha(raw[a:b]) == n["rawSha256"], "stale_anchor")
        parts.extend((raw[cursor:a], insert_text(n, e["text"])))
        cursor = b
    parts.append(raw[cursor:])
    return b"".join(parts)


def compare_render(original, final, records, final_records, edits):
    require(
        original["browser"] == final["browser"]
        and original["structureSha256"] == final["structureSha256"],
        "render_structure_changed",
    )
    require(len(records) == len(final_records), "render_scope_changed")
    changed = {e["id"]: e for e in edits}
    for a, b in zip(records, final_records):
        require(
            a["id"] == b["id"] and a["path"] == b["path"] and a["context"] == b["context"],
            "render_scope_changed",
        )
        if a["id"] in changed:
            require(
                b["text"] == changed[a["id"]]["text"] and numeric(a["text"]) == numeric(b["text"]),
                "edit_render_changed",
            )
        else:
            require(
                a["text"] == b["text"] and a.get("rawSha256") == b.get("rawSha256"),
                "unaffected_text_changed",
            )


CONTENT_REFUSALS = {"opaque_content", "sensitive_content", "owner_data", "unsupported_format", "oversize"}


def scan_policy(args):
    payload(args.scanner, args.scanner_pin)
    payload(args.scanner.resolve().parents[1] / "runtime/privacy-filter/adapter.py", args.adapter_pin)
    return payload(args.policy, args.policy_pin, 1024 * 1024)


def stage_fields(args, fields, out):
    policy = scan_policy(args)
    with tempfile.TemporaryDirectory(dir=args.case_dir, prefix="doc-review-") as tmp:
        root = Path(tmp)
        source = root / "source"
        source.mkdir(mode=0o700)
        for name, content in fields.items():
            put(source / name, content)
        dest = root / "rescanned" if out.exists() else out
        run = subprocess.run(
            [sys.executable, "-IB", str(args.scanner), "--source", str(source), "--out", str(dest)],
            input=policy,
            capture_output=True,
            timeout=60,
        )
        if run.returncode:
            msg = run.stderr.decode("ascii", errors="replace").strip()
            raise ValueError("scan_" + msg if re.fullmatch(r"[a-z_]{2,65}", msg) else "scan_failed")
        receipt = json.loads(run.stdout)
        require(receipt["status"] == "staged" and receipt["files"] == len(fields), "stage_copy_mismatch")
        require(set(fields) == {f.name for f in out.iterdir()}, "stage_copy_mismatch")
        for name, content in fields.items():
            require(payload(out / name) == content, "stage_copy_mismatch")
    return receipt


def pins(args):
    return {
        "scannerSha256": args.scanner_pin,
        "privacyAdapterSha256": args.adapter_pin,
        "policySha256": args.policy_pin,
        "implementation": {p.name: sha(p.read_bytes()) for p in (Path(__file__), RENDERER)},
    }


def read_prior(args):
    return payload(args.case_dir / "role/exported/report.html", args.native_sha256)


def capture(args):
    source = payload(args.case_dir / "input/source.txt", args.source_input_sha256)
    brief = payload(args.case_dir / "input/brief.txt", args.brief_sha256)
    utf8(brief)
    native = read_prior(args)
    out = args.case_dir / "capture"
    out.mkdir(mode=0o700, exist_ok=True)
    original_scan = stage_fields(args, {"report.html": native}, out / "original")
    dom = inspect(native, args)
    records = inventory(native, dom)
    passages = source_passages(source)
    fields = {
        "source.json": as_json(passages),
        "brief.txt": brief,
        "document.json": as_json(model_view(records)),
        "rendered.txt": dom["rendered"].encode(),
    }
    sendable = stage_fields(args, fields, args.case_dir / "sendable")
    field_hashes = {name: sha(raw) for name, raw in fields.items()}
    r = {
        "format": 1,
        "case": args.case_dir.name,
        "nativeSha256": sha(native),
        "briefSha256": field_hashes["brief.txt"],
        "sourceInputSha256": sha(source),
        "sourceSha256": field_hashes["source.json"],
        "renderedSha256": field_hashes["rendered.txt"],
        "documentSha256": field_hashes["document.json"],
        "fieldSha256": field_hashes,
        "sourceFreezeSha256": args.source_freeze_sha256,
        "registrationCommit": args.registration_commit,
        "pageRequests": 0,
        "browser": dom["browser"],
        "bodyScan": original_scan,
        "sendableScan": sendable,
        "targetCount": len(records),
        "editableCount": sum(r["editable"] for r in records),
        "targetIndexSha256": sha(as_json(records)),
        "structureSha256": dom["structureSha256"],
        **pins(args),
    }
    put(out / "index.json", as_json(records))
    data = as_json(r)
    put(out / "capture.json", data)
    return {
        "status": "captured",
        "case": r["case"],
        "captureSha256": sha(data),
        "targets": len(records),
        "editable": r["editableCount"],
    }


def apply(args):
    root = args.case_dir
    stored = payload(root / "capture/capture.json", args.capture_sha256)
    prior = json.loads(stored)
    require(all(prior[k] == v for k, v in pins(args).items()), "runtime_changed")
    require(prior["case"] == root.name, "wrong_case")
    native = payload(root / "role/exported/report.html", prior["nativeSha256"])
    payload(root / "capture/original/report.html", prior["nativeSha256"])
    records = json.loads(payload(root / "capture/index.json", prior["targetIndexSha256"]))
    fields = {k: payload(root / "sendable" / k, v) for k, v in prior["fieldSha256"].items()}
    passages = json.loads(fields["source.json"])
    reply = payload(args.replacement, args.replacement_sha256)
    out = root / "edit-evidence"
    out.mkdir(mode=0o700, exist_ok=True)
    reason = None
    flags, refused_flags = [], []
    try:
        feedback = parse_feedback(reply)
        flags, refused_flags = plan_flags(feedback.get("flags", []), records, passages)
        proposals, refused = plan_edits(reply, records, passages)
    except (ValueError, UnicodeError) as error:
        proposals, refused = [], []
        reason = str(error) if re.fullmatch(r"[a-z_]{2,50}", str(error)) else "invalid_reply"
    accepted = []
    for patch in proposals:
        with tempfile.TemporaryDirectory(dir=root, prefix="patch-") as tmp:
            candidate = splice(native, records, [*accepted, patch])
            try:
                stage_fields(args, {"report.html": candidate}, Path(tmp) / "staged")
            except ValueError as ex:
                refuse = str(ex).removeprefix("scan_")
                if refuse not in CONTENT_REFUSALS:
                    raise
                refused.append({"index": patch["index"], "id": patch["id"], "reason": "scan_" + refuse})
                continue
        accepted.append(patch)
    final = splice(native, records, accepted)
    # Read both true bytes, through the same engine. No fixture view or DOM reserializer
    # becomes the exported file. The proof compares every untouched raw span and visible value.
    with tempfile.TemporaryDirectory(dir=root, prefix="proof-") as tmp:
        receipt = stage_fields(args, {"report.html": final}, Path(tmp) / "staged")
        final_dom = inspect(final, args)
    final_records = inventory(final, final_dom)
    compare_render(
        {"structureSha256": prior["structureSha256"], "browser": prior["browser"]},
        final_dom,
        records,
        final_records,
        accepted,
    )
    final_receipt = stage_fields(args, {"report.html": final}, root / "edited")
    require(receipt == final_receipt, "scan_changed")
    accepted_ids = {e["id"] for e in accepted}
    if reason is not None:
        status = "invalid_reply"
    elif accepted and refused:
        status = "partially_applied"
    elif accepted:
        status = "applied"
    elif refused:
        status = "all_edits_refused"
    elif flags or refused_flags:
        status = "flags_only"
    else:
        status = "no_edits_requested"
    r = {
        "format": 1,
        "status": status,
        "case": root.name,
        "captureSha256": sha(stored),
        "nativeSha256": sha(native),
        "editedSha256": sha(final),
        "replacementSha256": sha(reply),
        "accepted": accepted,
        "refused": sorted(refused, key=lambda item: item["index"]),
        "flags": flags,
        "refusedFlags": refused_flags,
        "localFollowUp": flags
        + [r for r in refused if r["reason"] in ("protected_target", "numeric_change")],
        "replyError": reason,
        "editedNodes": len(accepted),
        "untouchedNodes": len(records) - len(accepted),
        "protectedNodes": len(records) - prior["editableCount"],
        "pageRequests": 0,
        "browser": final_dom["browser"],
        "structureSha256": final_dom["structureSha256"],
        "renderedSha256": sha(final_dom["rendered"].encode()),
        "bodyScan": final_receipt,
        "untouchedNodeHash": sha(
            as_json(
                [
                    {k: v for k, v in n.items() if k in {"id", "rawSha256", "text"}}
                    for n in records
                    if n["id"] not in accepted_ids
                ]
            )
        ),
        **pins(args),
    }
    data = as_json(r)
    put(out / "result.json", data)
    return {
        "status": status,
        "case": root.name,
        "resultSha256": sha(data),
        "editedSha256": sha(final),
        "accepted": len(accepted),
        "refused": len(refused),
        "flags": len(flags),
        "replyError": reason,
    }


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("action", choices=("capture", "apply"))
    cli.add_argument("--case-dir", type=Path, required=True)
    cli.add_argument("--scanner", required=True, type=Path)
    cli.add_argument("--policy", required=True, type=Path)
    for key in ("scanner-pin", "adapter-pin", "policy-pin"):
        cli.add_argument("--" + key, required=True)
    cli.add_argument("--node", default="node")
    cli.add_argument("--browser")
    for key in (
        "native-sha256",
        "brief-sha256",
        "source-input-sha256",
        "source-freeze-sha256",
        "registration-commit",
        "capture-sha256",
        "replacement-sha256",
    ):
        cli.add_argument("--" + key)
    cli.add_argument("--replacement", type=Path)
    args = cli.parse_args()
    os.umask(0o077)
    required = (
        (args.native_sha256, args.brief_sha256, args.source_input_sha256, args.source_freeze_sha256)
        if args.action == "capture"
        else (args.capture_sha256, args.replacement_sha256)
    )
    try:
        require(
            all(
                isinstance(v, str) and re.fullmatch(r"[a-f0-9]{64}", v)
                for v in (*required, args.scanner_pin, args.adapter_pin, args.policy_pin)
            ),
            "invalid_digest",
        )
        if args.action == "capture":
            require(
                isinstance(args.registration_commit, str)
                and re.fullmatch(r"[a-f0-9]{40}", args.registration_commit),
                "invalid_registration",
            )
        else:
            require(args.replacement is not None, "missing_reply")
        require(
            args.case_dir.is_dir() and args.case_dir.resolve() == args.case_dir, "invalid_case_directory"
        )
        result = (capture if args.action == "capture" else apply)(args)
        print(json.dumps(result))
    except (ValueError, OSError, subprocess.SubprocessError) as err:
        msg = str(err)
        print(msg if re.fullmatch(r"[a-z_]{2,70}", msg) else "document_edit_failed", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
