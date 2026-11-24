#!/usr/bin/env python3
"""Prepare a local reader packet or release a verified executive client email.

The coordinator supplies a registered client intake, capture, host result and the
exact reviewer reply. Obtain the decision digest directly from the independent
reader's handoff. The coordinator authenticates the reader outside this tool.
"""
import argparse
import json
import os
from pathlib import Path
import re
import runpy
import sys
import tempfile
from types import SimpleNamespace

HOST = Path(__file__).with_name("e5-proxy-document-edits.py")
host = SimpleNamespace(**runpy.run_path(str(HOST)))
scan = SimpleNamespace(**runpy.run_path(str(HOST.with_name("e5-proxy-stage.py"))))
require = host.require
ATTESTATION = "independent-reader-checked-all-cutoff-and-authority-occurrences-v1"


def pinned(path, digest):
    require(isinstance(digest, str) and re.fullmatch("[0-9a-f]{64}", digest), "invalid_digest")
    return host.payload(Path(path), digest)


def object_fields(pairs):
    obj = dict(pairs)
    require(len(pairs) == len(obj), "duplicate_field")
    return obj


def read_json(raw):
    return json.loads(raw, object_pairs_hook=object_fields)


def private_directory(path):
    require(path.is_dir() and path == path.resolve(), "unsafe_directory")
    stat = path.stat()
    require(stat.st_uid == os.getuid() and stat.st_mode & 0o077 == 0, "directory_not_private")


def matches_private_file(path, expected):
    stat = path.lstat()
    return (not path.is_symlink() and path.is_file() and stat.st_uid == os.getuid()
            and stat.st_nlink == 1 and stat.st_mode & 0o077 == 0 and stat.st_size == len(expected)
            and host.payload(path, maximum=len(expected)) == expected)


def publish_if_absent(staged, out):
    try:
        scan.rename_exclusive(staged, out)
    except scan.Refusal as err:
        if str(err) != "destination_exists":
            raise


def save_packet(path, data):
    private_directory(path.parent)
    if not os.path.lexists(path):
        with tempfile.TemporaryDirectory(dir=path.parent, prefix=".reader-packet-") as scratch:
            staged = Path(scratch) / "packet.json"
            host.put(staged, data)
            publish_if_absent(staged, path)
    require(matches_private_file(path, data), "existing_packet_mismatch")


def reconcile(reply, records, sources, result):
    """Account for every proposed edit and flag, including scanner refusals."""
    feedback = host.parse_feedback(reply)
    raw_flags = feedback.get("flags", [])
    require(isinstance(raw_flags, list), "invalid_flag_list")
    proposals, refused = host.plan_edits(reply, records, sources)
    flags, refused_flags = host.plan_flags(raw_flags, records, sources)
    require(result["flags"] == flags and result["refusedFlags"] == refused_flags
            and result["replyError"] is None, "feedback_mismatch")
    require(not refused_flags and all(r["reason"] in ("numeric_change", "protected_target", "no_change")
                                      for r in refused), "unverifiable_feedback")
    accepted = result["accepted"]
    accepted_by_index = {item["index"]: item for item in accepted}
    scan_refusals = []
    for item in proposals:
        index = item["index"]
        if index in accepted_by_index:
            require(accepted_by_index[index] == item, "feedback_mismatch")
        else:
            remaining = [r for r in result["refused"] if r["index"] == index]
            require(len(remaining) == 1, "feedback_mismatch")
            r = remaining[0]
            require(set(r) == {"id", "index", "reason"} and r["id"] == item["id"]
                    and r["reason"] in {"scan_" + s for s in host.CONTENT_REFUSALS},
                    "feedback_mismatch")
            scan_refusals.append(r)
    require(accepted == [p for p in proposals if p["index"] in accepted_by_index]
            and result["refused"] == sorted(refused + scan_refusals, key=lambda r: r["index"])
            and result["localFollowUp"] == flags + [r for r in refused
                                                    if r["reason"] in ("numeric_change", "protected_target")],
            "feedback_mismatch")

    # Reader inputs come only from scanned source and visible candidate text. The
    # pinned private reply retains full suggestions, rejected content and rationale.
    passages = {s["id"]: s["text"] for s in sources}

    def issue(key, proposal, code):
        return {"key": key, "host": {"reason": code, "id": proposal["id"], **host.evidence(proposal, passages)}}

    open_items = [issue("edit:" + str(r["index"]), feedback["edits"][r["index"]], r["reason"])
                  for r in result["refused"]]
    for i, flag in enumerate(raw_flags):
        open_items.append(issue("flag:" + str(i), flag, "source_backed_flag"))

    expected = "no_edits_requested"
    if accepted:
        expected = "partially_applied" if result["refused"] else "applied"
    elif result["refused"]:
        expected = "all_edits_refused"
    elif flags:
        expected = "flags_only"
    require(result["status"] == expected, "feedback_mismatch")
    return feedback, open_items


def scan_new_fields(args, fields, result):
    require(args.scanner and args.policy, "missing_release_scanner")
    args.scanner_pin = result["scannerSha256"]
    args.adapter_pin = result["privacyAdapterSha256"]
    args.policy_pin = result["policySha256"]
    with tempfile.TemporaryDirectory(dir=args.case_dir, prefix="release-scan-") as scratch:
        return host.stage_fields(args, fields, Path(scratch) / "scanned")


def add_editor_notes(args, feedback, items, result):
    """Surface prose outside the edits themselves only after scanning its exact text."""
    sources = [("reply", feedback, {"edits", "flags"})]
    for group, primary in (("edits", {"id", "text", "sourceId", "quote"}),
                           ("flags", {"id", "sourceId", "quote"})):
        for index, proposal in enumerate(feedback.get(group, [])):
            sources.append((f"{group[:-1]}:{index}", proposal, primary))
    existing = {item["key"]: item for item in items}
    notes = []
    for key, proposal, primary in sources:
        for field, value in proposal.items():
            if field in primary or not value.strip():
                continue
            if key.startswith("flag:") and field == "reason":
                item = existing[key]
            else:
                binding = {k: proposal[k] for k in ("id", "sourceId", "quote") if k in proposal}
                item = {"key": f"{key}:{field}", "host": {"reason": "editor_comment", **binding}}
                items.append(item)
            item["editorNote"] = value
            notes.append(value)
    if notes:
        scan_new_fields(args, {"review-notes.txt": "\n\n".join(notes).encode()}, result)


def repair_candidate(args, original, dom, records, sources, result):
    """An explicit repair uses the same anchored edits, scanner and render proof as apply."""
    raw = pinned(*args.repair)
    feedback = host.parse_feedback(raw)
    edits, refused = host.plan_edits(raw, records, sources)
    require(edits and not refused and feedback.get("flags", []) == [], "invalid_repair")
    candidate = host.splice(original, records, edits)
    receipt = scan_new_fields(args, {"report.html": candidate}, result)
    final = host.inspect(candidate, args)
    final_records = host.inventory(candidate, final)
    host.compare_render(dom, final, records, final_records, edits)
    return candidate, final, final_records, {"sha256": host.sha(raw), "edits": edits, "scan": receipt}


def packet_for(args):
    root = args.case_dir
    private_directory(root)
    cap = read_json(pinned(root / "capture/capture.json", args.capture_sha256))
    result = read_json(pinned(root / "edit-evidence/result.json", args.result_sha256))
    intake = read_json(pinned(root / "operator/intake.json", args.intake_sha256))
    require(intake["version"] == 1 and intake["workflow"] == "client"
            and intake["mode"] in ("proxy", "participant", "rehearsal")
            and intake["material"] in ("synthetic", "public")
            and intake["briefSha256"] == cap["briefSha256"] and intake["sourceSha256"] == cap["sourceInputSha256"]
            and intake["inputScan"]["status"] == "staged" and intake["inputScan"]["files"] == 2,
            "client_intake_mismatch")
    implementation = {p.name: host.sha(p.read_bytes()) for p in (HOST, host.RENDERER)}
    require(cap["format"] == result["format"] == 1 and cap["case"] == result["case"] == root.name
            and cap["implementation"] == result["implementation"] == implementation
            and result["captureSha256"] == args.capture_sha256
            and result["nativeSha256"] == cap["nativeSha256"]
            and cap["pageRequests"] == result["pageRequests"] == 0
            and all(cap[k] == result[k] for k in ("browser", "structureSha256", "scannerSha256",
                                                   "privacyAdapterSha256", "policySha256")),
            "host_binding_mismatch")
    native = pinned(root / "role/exported/report.html", cap["nativeSha256"])
    source = pinned(root / "input/source.txt", cap["sourceInputSha256"])
    brief = pinned(root / "input/brief.txt", cap["briefSha256"])
    sources = host.source_passages(source)
    records = read_json(pinned(root / "capture/index.json", cap["targetIndexSha256"]))
    original_render = pinned(root / "sendable/rendered.txt", cap["renderedSha256"])
    require(host.sha(host.as_json(sources)) == cap["sourceSha256"]
            and host.sha(host.as_json(host.model_view(records))) == cap["documentSha256"]
            and cap["fieldSha256"] == {"brief.txt": cap["briefSha256"], "source.json": cap["sourceSha256"],
                                       "document.json": cap["documentSha256"], "rendered.txt": cap["renderedSha256"]},
            "capture_fields_mismatch")
    reply = pinned(args.reply, result["replacementSha256"])
    feedback, open_items = reconcile(reply, records, sources, result)
    require(bool(args.scanner) == bool(args.policy), "incomplete_scanner_arguments")
    add_editor_notes(args, feedback, open_items, result)
    candidate = pinned(root / "edited/report.html", result["editedSha256"])
    require(host.splice(native, records, result["accepted"]) == candidate, "host_candidate_mismatch")
    require(result["bodyScan"]["status"] == "staged" and result["bodyScan"]["files"] == 1,
            "missing_candidate_scan")
    dom = host.inspect(candidate, args)
    final_records = host.inventory(candidate, dom)
    host.compare_render(cap, dom, records, final_records, result["accepted"])
    require(host.sha(dom["rendered"].encode()) == result["renderedSha256"], "render_mismatch")

    repair = None
    if args.repair:
        candidate, dom, final_records, repair = repair_candidate(args, candidate, dom, final_records, sources, result)
    # The original reviewer saw this exact rendering only for a genuinely unedited reply.
    review_required = bool(feedback["edits"] or open_items or repair)
    if not review_required:
        require(candidate == native and original_render == dom["rendered"].encode(), "changed_empty_review")
    packet = {
        "format": 1, "case": root.name, "intakeSha256": args.intake_sha256,
        "captureSha256": args.capture_sha256, "hostResultSha256": args.result_sha256,
        "replySha256": host.sha(reply), "candidateSha256": host.sha(candidate),
        "sourceInputSha256": host.sha(source), "renderedSha256": host.sha(dom["rendered"].encode()),
        "brief": brief.decode(), "source": sources, "rendered": dom["rendered"],
        # DOM child paths place ::before/::after beside the element they qualify.
        "document": [dict(view, path=r["path"]) for view, r in zip(host.model_view(final_records), final_records)],
        "openItems": open_items, "repair": repair, "reviewRequired": review_required,
        "readerInstructions": (
            "Independently compare the supplied source with the full final rendered email and every visible "
            "target, including generated content. Check every occurrence of deadlines, inclusivity, "
            "decision channels, authorization, conditions and commitments. Resolve each open item against "
            "its original evidence. A missing requirement, contradiction or uncertain reading requires a hold."
        ),
    }
    return packet, candidate


def validate_decision(decision, packet):
    require(isinstance(decision, dict) and set(decision) == {"attestation", "reader", "packetSha256", "verdict", "items"}
            and decision["attestation"] == ATTESTATION
            and decision["packetSha256"] == host.sha(host.as_json(packet)), "invalid_reader_decision")
    reader = decision["reader"]
    require(isinstance(reader, dict) and set(reader) == {"role", "id"}
            and reader["role"] in ("independent-proxy", "independent-human")
            and isinstance(reader["id"], str) and re.fullmatch("[a-zA-Z0-9_-]{1,80}", reader["id"]),
            "invalid_reader_provenance")
    require(decision["verdict"] == "pass", "reader_withheld")
    items = decision["items"]
    expected = {item["key"]: item for item in packet["openItems"]}
    require(isinstance(items, list) and len(items) == len(expected), "incomplete_dispositions")
    sources = {p["id"]: p["text"] for p in packet["source"]}
    targets = {n["id"]: n["text"] for n in packet["document"]}
    visible = [packet["rendered"], *targets.values()]
    for item in items:
        require(isinstance(item, dict)
                and set(item) == {"key", "disposition", "sourceId", "sourceQuote", "renderedQuote", "reason"}
                and isinstance(item["key"], str) and item["key"] in expected, "invalid_disposition")
        original = expected.pop(item["key"]).get("host", {})
        sid = item["sourceId"]
        # A matching sentence elsewhere cannot clear this occurrence. For split
        # markup quote the local fragment; the reader still checks the whole email.
        target = original.get("id")
        scope = visible if target is None else [targets.get(target, "")]
        require(item["disposition"] in ("consistent", "out_of_scope")
                and isinstance(sid, str) and sid in sources and sid == original.get("sourceId", sid)
                and host.single_line(item["sourceQuote"], host.MAX_QUOTE) and item["sourceQuote"] in sources[sid]
                and host.single_line(item["renderedQuote"], host.MAX_TEXT)
                and any(item["renderedQuote"] in text for text in scope)
                and host.single_line(item["reason"], host.MAX_TEXT), "unresolved_or_unsupported_item")


def release(args, packet, candidate):
    decision_pin = None
    if args.decision:
        decision_pin = args.decision[1]
        decision = read_json(pinned(*args.decision))
        validate_decision(decision, packet)
    else:
        require(not packet["reviewRequired"], "independent_reader_required")
    receipt = {
        "format": 1, "status": "released", "case": packet["case"],
        "basis": "independent-whole-render-decision" if decision_pin else "unchanged-whole-document-review",
        "packetSha256": host.sha(host.as_json(packet)), "decisionSha256": decision_pin,
        **{key: packet[key] for key in ("intakeSha256", "captureSha256", "hostResultSha256", "replySha256", "sourceInputSha256",
                                        "candidateSha256", "renderedSha256")},
        "repairSha256": packet["repair"]["sha256"] if packet["repair"] else None,
    }
    out = args.out
    private_directory(out.parent)
    files = {"report.html": candidate, "receipt.json": host.as_json(receipt)}
    if not os.path.lexists(out):
        with tempfile.TemporaryDirectory(dir=out.parent, prefix=".client-release-") as scratch:
            staged = Path(scratch) / "delivery"
            staged.mkdir(mode=0o700)
            for name, data in files.items():
                host.put(staged / name, data)
            publish_if_absent(staged, out)
    # A stopped or concurrent caller may already have published exactly this receipt.
    private_directory(out)
    require({p.name for p in out.iterdir()} == set(files)
            and all(matches_private_file(out / n, data) for n, data in files.items()),
            "existing_delivery_mismatch")
    return receipt


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--case-dir", type=Path, required=True)
    common.add_argument("--intake-sha256", required=True)
    common.add_argument("--capture-sha256", required=True)
    common.add_argument("--result-sha256", required=True)
    common.add_argument("--reply", type=Path, required=True)
    common.add_argument("--node", default="node")
    common.add_argument("--browser")
    common.add_argument("--repair", nargs=2, metavar=("FILE", "SHA256"))
    common.add_argument("--scanner", type=Path)
    common.add_argument("--policy", type=Path)
    commands = cli.add_subparsers(dest="action", required=True)
    commands.add_parser("prepare", parents=[common]).add_argument("--packet", type=Path, required=True)
    publish = commands.add_parser("release", parents=[common])
    publish.add_argument("--out", type=Path, required=True)
    publish.add_argument("--decision", nargs=2, metavar=("FILE", "SHA256"))
    args = cli.parse_args()
    os.umask(0o077)
    try:
        packet, candidate = packet_for(args)
        if args.action == "prepare":
            data = host.as_json(packet)
            save_packet(args.packet, data)
            result = {"status": "prepared", "packetSha256": host.sha(data), "reviewRequired": packet["reviewRequired"]}
        else:
            result = release(args, packet, candidate)
        print(json.dumps(result, sort_keys=True))
    except (ValueError, OSError, KeyError, IndexError, TypeError, StopIteration, RuntimeError,
            host.subprocess.SubprocessError, scan.Refusal) as error:
        message = str(error)
        print(message if re.fullmatch("[a-z_]{2,70}", message) else "client_release_failed", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
