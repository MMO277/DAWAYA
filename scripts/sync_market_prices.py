#!/usr/bin/env python3
"""
DAWAYA weekly price refresh
===========================
Pulls the current Egyptian Drug Database (eg-drugs) CSV, compares it with the
prices baked into the site, and writes the differences into
`public/data/dawaya_live_price_deltas.json` in the shape the client already
applies (dawayaDrugDatabaseService.ts -> applyLivePriceDeltaMap).

Source: https://github.com/mahmoudfalous/eg-drugs (data: CC BY 4.0)
The source publishes no per-record price date, so `u` on each override is the
date DAWAYA observed that price, never a claim about when the pharmacy changed it.

Runs from `.github/workflows/refresh-prices.yml` (weekly) or by hand:
    python3 scripts/sync_market_prices.py
    python3 scripts/sync_market_prices.py --csv /path/to/eg_drugs.csv --offline
"""

import argparse
import csv
import io
import json
import os
import re
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
INDEX_PATH = ROOT_DIR / "public" / "data" / "dawaya_medicines_search_index.json"
CHUNKS_DIR = ROOT_DIR / "public" / "data" / "chunks"
DELTAS_PATH = ROOT_DIR / "public" / "data" / "dawaya_live_price_deltas.json"
REVIEW_PATH = ROOT_DIR / "public" / "data" / "dawaya_price_review.json"

SOURCE_CSV_URL = os.environ.get(
    "PRICE_SOURCE_CSV_URL",
    "https://raw.githubusercontent.com/mahmoudfalous/eg-drugs/main/data/eg_drugs.csv",
)
SOURCE_REPO = "https://github.com/mahmoudfalous/eg-drugs"
SOURCE_NAME = "Egyptian Drug Database (eg-drugs) by Mahmoud Mohamed"
SOURCE_LICENCE = "CC BY 4.0"
PRICE_SOURCE_LABEL = f"{SOURCE_NAME} ({SOURCE_LICENCE})"

# A price only moves by a factor of three, up or down, in one refresh before we
# stop trusting the source. Anything outside that band is held for review with
# both numbers, and the catalogue keeps the price it already shows.
MAX_PRICE_UP_FACTOR = 3.0
MAX_PRICE_DOWN_FACTOR = 3.0
# An old price only makes sense on the page when it is lower than the new one
# and within a believable range.
MAX_OLD_PRICE_FACTOR = 20.0


def normalize_name(val: str) -> str:
    return re.sub(r"[^a-z0-9\u0600-\u06FF]+", "", str(val or "").lower())


def fetch(url: str) -> str:
    req = urllib.request.Request(
        url, headers={"User-Agent": "DAWAYA-PriceRefresh/2.0 (+https://dawaya.online)"}
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        return resp.read().decode("utf-8-sig", errors="replace")


def source_commit() -> str:
    """Best-effort provenance: the eg-drugs commit the CSV came from."""
    try:
        req = urllib.request.Request(
            "https://api.github.com/repos/mahmoudfalous/eg-drugs/commits?path=data/eg_drugs.csv&per_page=1",
            headers={
                "User-Agent": "DAWAYA-PriceRefresh/2.0",
                "Accept": "application/vnd.github+json",
            },
        )
        with urllib.request.urlopen(req, timeout=30) as resp:
            rows = json.loads(resp.read().decode("utf-8", errors="replace"))
        if rows:
            return str(rows[0].get("sha", ""))[:12]
    except Exception as exc:  # noqa: BLE001 - provenance is nice to have, not required
        print(f"[WARN] Could not read source commit: {exc}")
    return ""


def to_price(raw) -> float | None:
    try:
        value = round(float(str(raw).replace(",", "").strip()), 2)
    except (TypeError, ValueError):
        return None
    return value if value > 0 else None


def clean_chunk_old_prices(chunks: dict) -> int:
    """Same rule on the full records: drop an old price that is not lower than
    the current one, and stop crediting EDA for numbers it never published."""
    fixed = 0
    for records in chunks.values():
        for rec in records:
            p, op = rec.get("priceEgp"), rec.get("oldPriceEgp")
            if isinstance(op, (int, float)) and isinstance(p, (int, float)) and (op <= 0 or op >= p):
                rec["oldPriceEgp"] = None
                fixed += 1
            if rec.get("priceSource") != PRICE_SOURCE_LABEL:
                rec["priceSource"] = PRICE_SOURCE_LABEL
    return fixed


def clean_index_old_prices(items: list) -> int:
    """Drop old prices that make no sense on the page: a crossed-out price that
    is higher than the current one, or equal to it. A lower old price is real
    history and stays."""
    fixed = 0
    for item in items:
        p, op = item.get("p"), item.get("op")
        if not isinstance(op, (int, float)) or not isinstance(p, (int, float)):
            continue
        if op <= 0 or op >= p:
            item["op"] = None
            fixed += 1
    return fixed


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--csv", help="Use a local eg_drugs.csv instead of downloading")
    parser.add_argument("--offline", action="store_true", help="Do not read the source commit")
    args = parser.parse_args()

    if not INDEX_PATH.exists():
        print(f"[WARN] Master index not found at {INDEX_PATH}")
        return

    index_items = json.loads(INDEX_PATH.read_text(encoding="utf-8"))
    chunk_paths = sorted(CHUNKS_DIR.glob("meds_chunk_*.json"))
    chunks = {path: json.loads(path.read_text(encoding="utf-8")) for path in chunk_paths}
    chunk_records = {}
    for records in chunks.values():
        for rec in records:
            if rec.get("id"):
                chunk_records[str(rec["id"])] = rec
    now = datetime.now(timezone.utc)
    today = now.strftime("%Y-%m-%d")

    if args.csv:
        raw = Path(args.csv).read_text(encoding="utf-8-sig")
        commit = ""
    else:
        print(f"[INFO] Fetching {SOURCE_CSV_URL}")
        raw = fetch(SOURCE_CSV_URL)
        commit = "" if args.offline else source_commit()
    rows = list(csv.DictReader(io.StringIO(raw)))
    print(f"[INFO] Source rows: {len(rows)}")

    by_id, by_name = {}, {}
    for row in rows:
        rid = str(row.get("id", "")).strip()
        if rid:
            by_id[rid] = row
        for key in (row.get("name"), row.get("arabic")):
            norm = normalize_name(key)
            if norm:
                by_name.setdefault(norm, row)

    manifest = {
        "schemaVersion": "2.0",
        "lastSyncedAt": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "lastFullCheckAt": today,
        "source": SOURCE_NAME,
        "sourceUrl": SOURCE_REPO,
        "sourceLicence": SOURCE_LICENCE,
        "sourceCommit": commit,
        "sourceRows": len(rows),
        "dateSemantics": (
            "u is the date DAWAYA observed this price in the source; "
            "the source publishes no per-record price date"
        ),
        "feedUrls": [],
        "totalMonitoredDrugs": len(index_items),
        "matchedRecords": 0,
        "unmatchedRecords": 0,
        "priceOverrides": {},
    }
    previous = {}
    if DELTAS_PATH.exists():
        try:
            loaded = json.loads(DELTAS_PATH.read_text(encoding="utf-8"))
            if isinstance(loaded, dict):
                previous = loaded.get("priceOverrides") or {}
                manifest["feedUrls"] = loaded.get("feedUrls") or []
        except Exception as exc:  # noqa: BLE001
            print(f"[WARN] Could not parse existing deltas: {exc}")

    overrides, changed, skipped, matched, unmatched = {}, 0, 0, 0, 0
    held = []
    for item in index_items:
        item_id = str(item.get("i", ""))
        row = by_id.get(item_id[3:]) if item_id.startswith("eg-") else None
        if row is not None:
            norm = normalize_name(item.get("n"))
            source_norm = normalize_name(row.get("name"))
            if norm and source_norm and norm != source_norm:
                row = None  # same id, different medicine: do not trust it
        if row is None:
            row = by_name.get(normalize_name(item.get("n")))
        if row is None:
            unmatched += 1
            continue
        matched += 1

        new_price = to_price(row.get("price"))
        if new_price is None:
            continue

        base_price = item.get("p") if isinstance(item.get("p"), (int, float)) else None
        prior = previous.get(item_id) or {}
        prior_price = prior.get("p") if isinstance(prior.get("p"), (int, float)) else None
        current = prior_price or base_price

        if current and current > 0 and abs(current - new_price) < 0.01:
            continue
        if current and current > 0 and (
            new_price / current > MAX_PRICE_UP_FACTOR or current / new_price > MAX_PRICE_DOWN_FACTOR
        ):
            skipped += 1
            held.append(
                {
                    "id": item_id,
                    "name": item.get("n"),
                    "arabic": item.get("a"),
                    "currentPrice": current,
                    "sourcePrice": new_price,
                    "sourceOldPrice": to_price(row.get("oldprice")),
                    "sourceRowId": str(row.get("id", "")),
                    "sourceName": row.get("name"),
                    "ratio": round(new_price / current, 2),
                    "heldOn": today,
                }
            )
            print(f"[HELD] {item_id} {item.get('n')}: {current} -> {new_price} outside the band")
            continue

        old_price = to_price(row.get("oldprice"))
        if not (old_price and old_price < new_price and old_price * MAX_OLD_PRICE_FACTOR >= new_price):
            old_price = current if current and current > 0 else None

        overrides[item_id] = {"p": new_price, "op": old_price, "u": today}
        changed += 1

        rec = chunk_records.get(item_id)
        if rec is not None:
            rec["priceEgp"] = new_price
            rec["oldPriceEgp"] = old_price
            rec["lastPriceUpdate"] = today
            rec["priceSource"] = PRICE_SOURCE_LABEL
        item["p"] = new_price
        item["op"] = old_price

    cleaned = clean_index_old_prices(index_items)
    clean_chunk_old_prices(chunks)
    chunks_written = 0
    for path, records in chunks.items():
        original = path.read_text(encoding="utf-8")
        updated = json.dumps(records, ensure_ascii=False, separators=(",", ":"))
        if updated != original:
            path.write_text(updated, encoding="utf-8")
            chunks_written += 1
    INDEX_PATH.write_text(
        json.dumps(index_items, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    print(
        f"[INFO] Cleared {cleaned} impossible old prices from the index; "
        f"rewrote {chunks_written} of {len(chunks)} chunk files"
    )

    manifest["priceOverrides"] = dict(sorted(overrides.items()))
    manifest["heldForReview"] = len(held)
    manifest["matchedRecords"] = matched
    manifest["unmatchedRecords"] = unmatched
    manifest["changedThisRun"] = changed
    DELTAS_PATH.write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8"
    )
    REVIEW_PATH.write_text(
        json.dumps(
            {
                "generatedAt": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "source": SOURCE_NAME,
                "sourceUrl": SOURCE_REPO,
                "rule": (
                    "A source price more than 3x higher, or more than 3x lower, than the price "
                    "on the site is not applied. The site keeps its price and the record lands here."
                ),
                "count": len(held),
                "items": sorted(held, key=lambda h: -abs(h["ratio"] - 1)),
            },
            ensure_ascii=False,
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )

    print(
        f"[DONE] matched {matched}, unmatched {unmatched}, "
        f"prices changed {changed}, held for review {skipped}, old prices cleared {cleaned}, "
        f"chunk files rewritten {chunks_written}"
    )


if __name__ == "__main__":
    main()
