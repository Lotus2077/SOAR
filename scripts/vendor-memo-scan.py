"""Check in-memory vendor text using the desktop trial's local E5 scanner."""

import json
from pathlib import Path
import runpy
import sys


def main():
    scanner = runpy.run_path(str(Path(__file__).with_name("e5-proxy-stage.py")))
    # First line contains JSON-encoded material. The remaining bytes are the
    # existing private policy, consumed by its original strict parser.
    line = sys.stdin.buffer.readline(2 * 1024 * 1024 + 1)
    if not line.endswith(b"\n") or len(line) > 2 * 1024 * 1024:
        raise ValueError("invalid material")
    fields = json.loads(line)
    if not isinstance(fields, list) or not fields or not all(isinstance(s, str) for s in fields):
        raise ValueError("invalid material")
    terms, _ = scanner["read_policy"]()
    for text in fields:
        scanner["scan_plain"](text.encode("utf-8"), ".txt", terms)
    print("clear")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        sys.exit("vendor_material_scan_refused")
