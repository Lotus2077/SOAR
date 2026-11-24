#!/usr/bin/env python3
"""Stage a client or vendor pilot case offline. Read the existing private scan policy on stdin."""

import hashlib
import json
import os
from pathlib import Path
import re
import runpy
import sys
import tempfile

# Use the same root admission, descriptor-safe pinned file reads, scanner and atomic
# publication as the existing export and grader operators.
selection = runpy.run_path(str(Path(__file__).with_name("e5-proxy-grader-copy.py")))
scan = selection["scan"]


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def unique_fields(pairs):
    fields = dict(pairs)
    scan.require(len(fields) == len(pairs), "opt_in_scope_mismatch")
    return fields


def intake(args, terms, roots):
    participant = args.mode == "participant"
    scan.require(participant == bool(args.opt_in), "opt_in_required_or_unexpected")
    scan.require(participant or args.material == "synthetic", "rehearsal_requires_synthetic")
    out = selection["admitted_path"](args.out, roots)
    parent = scan.canonical_dir(out.parent)
    info = parent.stat()
    scan.require(info.st_uid == os.getuid() and info.st_mode & 0o077 == 0
                 and not scan.has_git_root(parent), "unsafe_destination")
    scan.scan_text(out.name, terms)
    scan.require(not os.path.lexists(out), "destination_exists")

    budget = [0, 0, 0]
    files = {}
    selected_paths = set()
    for name, pair in (("brief", args.brief), ("source", args.source), ("opt-in", args.opt_in)):
        if pair is None:
            continue
        path = selection["admitted_path"](pair[0], roots)
        scan.require(path not in selected_paths and path != out and out not in path.parents, "invalid_selection")
        selected_paths.add(path)
        extensions = {".json"} if name == "opt-in" else {".txt", ".md"}
        scan.require(path.suffix.lower() in extensions, "unexpected_input_type")
        raw = selection["pinned_file"](path, pair[1], terms, budget)
        scan.require(raw.decode("utf-8-sig").strip(), "empty_input")
        files[name] = raw

    pins = {name + "Sha256": digest(files[name]) for name in ("brief", "source")}
    scope = {"workflow": args.workflow, "material": args.material, **pins}
    reply_pin = None
    if participant:
        receipt = json.loads(files["opt-in"], object_pairs_hook=unique_fields)
        scan.require(isinstance(receipt, dict), "opt_in_scope_mismatch")
        # Only the reference to the human's consent-bearing reply enters the study.
        # The coordinator retains that message separately and keeps it out of the scanner.
        reply_pin = receipt.get("participantReplySha256")
        scan.require(isinstance(reply_pin, str) and re.fullmatch(r"[a-f0-9]{64}", reply_pin),
                     "invalid_participant_reply_pin")
        expected = {
            **scope, "participantReplySha256": reply_pin,
            "attestation": "coordinator-received-participant-opt-in-v1",
        }
        scan.require(receipt == expected, "opt_in_scope_mismatch")

    with tempfile.TemporaryDirectory(dir=parent, prefix=".pilot-intake-") as scratch:
        root = Path(scratch)
        bundle = root / "bundle"
        bundle.mkdir()
        for name in ("brief", "source"):
            (bundle / (name + ".txt")).write_bytes(files[name])
        case = root / "case"
        case.mkdir()
        result = scan.stage(bundle, case / "input", terms, roots)
        record = {
            **scope, "version": 1, "mode": args.mode,
            "optInReceiptSha256": digest(files["opt-in"]) if participant else None,
            "participantReplySha256": reply_pin,
            "inputScan": result,
        }
        operator = case / "operator"
        operator.mkdir()
        data = (json.dumps(record, sort_keys=True, indent=2) + "\n").encode()
        (operator / "intake.json").write_bytes(data)
        scan.rename_exclusive(case, out)
    return {"status": "staged", "mode": args.mode, "receiptSha256": digest(data)}


def main():
    cli = scan.PrivateArguments(description=__doc__)
    cli.add_argument("mode", choices=("rehearsal", "participant"))
    cli.add_argument("--workflow", required=True, choices=("client", "vendor"))
    cli.add_argument("--material", required=True, choices=("synthetic", "public"))
    for name in ("brief", "source", "opt-in"):
        cli.add_argument("--" + name, required=name != "opt-in", nargs=2, metavar=("PATH", "SHA256"))
    cli.add_argument("--out", required=True, help="New case directory in an admitted private root outside Git")
    args = cli.parse_args()
    os.umask(0o077)
    try:
        print(json.dumps(intake(args, *scan.read_policy()), sort_keys=True))
    except scan.Refusal as error:
        sys.exit(str(error))
    except KeyboardInterrupt:
        sys.exit("intake_interrupted")
    except Exception:
        sys.exit("invalid_intake")


if __name__ == "__main__":
    main()
