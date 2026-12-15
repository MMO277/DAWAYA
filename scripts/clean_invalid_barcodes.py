#!/usr/bin/env python3
"""
Remove barcodes that cannot be a medicine GTIN
==============================================

The catalogue inherited barcodes from its source dataset. A few hundred of them
are not medicine barcodes at all: book ISBNs, 7- and 10-digit numbers, codes that
fail the GS1 check digit. A wrong barcode is worse than no barcode, because a
pharmacy system matching on it can land on a different product.

This script blanks the barcode on exactly those records, marks the field
`unavailable`, and keeps the id so the change is reviewable:

  - not a digit string
  - length is not 8, 12, 13 or 14
  - fails the GS1 mod-10 check digit
  - starts with 978 / 979 (bookland ISBN)

Duplicate barcodes are NOT touched: two products genuinely sharing a code needs
a human to decide which one is wrong. The audit reports them.

  python3 scripts/clean_invalid_barcodes.py --dry-run
  python3 scripts/clean_invalid_barcodes.py
"""

from __future__ import annotations

import argparse
import glob
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CHUNKS = sorted(glob.glob(str(ROOT / "public" / "data" / "chunks" / "meds_chunk_*.json")))
INDEX_PATH = ROOT / "public" / "data" / "dawaya_medicines_search_index.json"


def gs1_ok(code: str) -> bool:
    digits = [int(c) for c in code]
    body, check = digits[:-1], digits[-1]
    total = 0
    for i, d in enumerate(reversed(body)):
        total += d * (3 if i % 2 == 0 else 1)
    return (10 - total % 10) % 10 == check


def invalid_reason(code: str):
    if not code.isdigit():
        return "not numeric"
    if len(code) not in (8, 12, 13, 14):
        return f"length {len(code)}"
    if code.startswith(("978", "979")):
        return "ISBN"
    if not gs1_ok(code):
        return "check digit"
    return None


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    removed = {}
    changed_files = []

    for path in CHUNKS:
        records = json.loads(Path(path).read_text(encoding="utf-8"))
        touched = False
        for record in records:
            code = str(record.get("barcode") or "").strip()
            if not code:
                continue
            reason = invalid_reason(code)
            if not reason:
                continue
            removed[record.get("id")] = {"barcode": code, "reason": reason}
            record["barcode"] = None
            record["barcodeStatus"] = "unavailable"
            missing = record.get("missingFields")
            if isinstance(missing, list) and "barcode" not in missing:
                missing.append("barcode")
            touched = True
        if touched:
            changed_files.append(path)
            if not args.dry_run:
                Path(path).write_text(
                    json.dumps(records, ensure_ascii=False, separators=(",", ":")),
                    encoding="utf-8",
                )

    index_changed = 0
    if removed and not args.dry_run:
        index = json.loads(INDEX_PATH.read_text(encoding="utf-8"))
        for item in index:
            if item.get("i") in removed and item.get("b"):
                item["b"] = ""
                index_changed += 1
        INDEX_PATH.write_text(
            json.dumps(index, ensure_ascii=False, separators=(",", ":")),
            encoding="utf-8",
        )

    print(f"{'[dry-run] ' if args.dry_run else ''}records cleaned: {len(removed)}")
    by_reason = {}
    for item in removed.values():
        by_reason[item["reason"]] = by_reason.get(item["reason"], 0) + 1
    for reason, count in sorted(by_reason.items(), key=lambda kv: -kv[1]):
        print(f"  {reason:14} {count}")
    print(f"chunk files touched: {len(changed_files)}  index rows cleared: {index_changed}")
    if removed:
        print("ids:", ", ".join(sorted(removed)[:20]), "…" if len(removed) > 20 else "")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
