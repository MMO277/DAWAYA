#!/usr/bin/env python3
"""
DAWAYA catalogue audit
======================

Checks the medicine catalogue in `public/data/` for the kinds of error that
mislead a user: records that cannot be trusted to identify the medicine, its
strength, its form, its barcode or its price.

What it reads
-------------
  public/data/chunks/meds_chunk_*.json          full records (what a medicine page shows)
  public/data/dawaya_medicines_search_index.json search/listing index
  public/data/ssr/med-*.json                     pre-rendered page data
  public/data/dawaya_live_price_deltas.json      price sync manifest

What it writes
--------------
  public/data/catalogue_audit_report.json        machine-readable report (counts + samples)
  stdout                                         one line per check + a summary

Usage
-----
  python3 scripts/audit_catalogue.py
  python3 scripts/audit_catalogue.py --baseline public/data/catalogue_audit_baseline.json --fail-on-regression
  python3 scripts/audit_catalogue.py --write-baseline public/data/catalogue_audit_baseline.json

Exit codes: 0 = clean (or no regression), 1 = regression against baseline,
2 = critical check failed.

No network access is used. External verification (comparing against EDA, a
pharmacy site or another dataset) is deliberately out of scope here: it cannot
run in CI and its answers change daily. See the report's `provenance` block for
where the records came from.
"""

from __future__ import annotations

import argparse
import glob
import json
import os
import re
import statistics
import sys
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "public" / "data"
CHUNKS = sorted(glob.glob(str(DATA / "chunks" / "meds_chunk_*.json")))
INDEX_PATH = DATA / "dawaya_medicines_search_index.json"
SSR_GLOB = str(DATA / "ssr" / "med-*.json")
DELTAS_PATH = DATA / "dawaya_live_price_deltas.json"
REPORT_PATH = DATA / "catalogue_audit_report.json"

SAMPLES = 8  # example record ids kept per failing check

PLACEHOLDER_ACTIVE = "غير متوفر في السجل المرفوع"
PLACEHOLDER_MFR = "غير متوفر (يتطلب التحقق)"
PLACEHOLDER_INDICATIONS = "لا توجد دواعي استعمال مسجلة"

# A solid oral form whose strength is a volume is a misclassified product
# (oils, cleansers, sunscreens and similar cosmetics typed as tablets).
SOLID_FORMS = {"tablet", "capsule", "sachet"}

# Canonical route for forms where any other route is certainly an error.
# Creams are left out on purpose: vaginal creams are legitimately rectal_vaginal.
FORM_ROUTES = {
    "tablet": {"oral"},
    "capsule": {"oral"},
    "sachet": {"oral"},
    "oral_drops": {"oral"},
    "suspension": {"oral"},
    "eye_ear_drops": {"ophthalmic_otic"},
    "vial_iv_im": {"parenteral_iv_im"},
    "ampoule": {"parenteral_iv_im"},
    "infusion": {"parenteral_iv_im"},
    "suppository": {"rectal_vaginal"},
}

REQUIRED_TEXT_FIELDS = [
    "brandNameEn",
    "brandNameAr",
    "strength",
    "dosageForm",
    "route",
    "manufacturer",
    "packageUnits",
    "indicationsAr",
    "contraindicationsAr",
    "warningsSummaryAr",
    "storageInfoAr",
]

CANONICAL_KEYS = {
    "id",
    "csvNumericId",
    "slug",
    "brandNameEn",
    "brandNameAr",
    "genericName",
    "activeIngredients",
    "matchedFdaIngredients",
    "strength",
    "dosageForm",
    "route",
    "pharmaceuticalCategory",
    "therapeuticClass",
    "packageUnits",
    "manufacturer",
    "barcode",
    "barcodeStatus",
    "priceEgp",
    "oldPriceEgp",
    "priceSource",
    "lastPriceUpdate",
    "indicationsAr",
    "indicationsEn",
    "usesSummaryAr",
    "usesSummaryEn",
    "warningsFlags",
    "warningsSummaryAr",
    "warningsSummaryEn",
    "contraindicationsAr",
    "contraindicationsEn",
    "storageInfoAr",
    "storageInfoEn",
    "verificationStatus",
    "missingFields",
    "lastVerifiedDate",
    "referenceSources",
    "category",
    "safetyStates",
    "safetySubstances",
    "safetyResidual",
}

# Active ingredients that make a product an antibiotic / antibacterial.
# Used to find products filed under "antibiotics" that contain none of them.
ANTIBACTERIALS = {
    "amoxicillin", "ampicillin", "azithromycin", "aztreonam", "bacitracin",
    "benzylpenicillin", "cefaclor", "cefadroxil", "cefdinir", "cefepime",
    "cefixime", "cefoperazone", "cefotaxime", "cefotetan", "cefoxitin",
    "cefpodoxime", "cefprozil", "ceftazidime", "ceftriaxone", "cefuroxime",
    "cephalexin", "chloramphenicol", "ciprofloxacin", "clarithromycin",
    "clindamycin", "cloxacillin", "colistin", "dicloxacillin", "dirithromycin",
    "doxycycline", "erythromycin", "ethambutol", "fosfomycin", "furazolidone",
    "fucidic acid", "fusidic acid", "gentamicin", "imipenem", "isoniazid",
    "josamycin", "levofloxacin", "lincomycin", "linezolid", "meropenem",
    "metronidazole", "minocycline", "moxifloxacin", "neomycin", "netilmicin",
    "nitrofurantoin", "norfloxacin", "ofloxacin", "oxacillin", "penicillin",
    "piperacillin", "polymyxin", "prulifloxacin", "pyrazinamide", "rifampicin",
    "rifamycin", "roxithromycin", "spiramycin", "streptomycin", "sulfadiazine",
    "sulfamethoxazole", "sulfasalazine", "teicoplanin", "tetracycline",
    "tobramycin", "trimethoprim", "vancomycin", "amikacin", "clarithromycin",
    "ceftaroline", "dalbavancin", "daptomycin", "tigecycline", "oritavancin",
}

NUM_UNIT = re.compile(
    r"(\d+(?:[.,]\d+)?)\s*(mg|mcg|gm|g|ml|iu|%|مجم|ملجم|جم|جرام|مل|i\.u\.)",
    re.I,
)


def load_json(path):
    with open(path, "r", encoding="utf-8") as fh:
        return json.load(fh)


def norm(text) -> str:
    return re.sub(r"\s+", " ", str(text or "").strip().lower())


def gs1_ok(code: str):
    """GS1 mod-10 check digit. Returns True/False, or None when not applicable."""
    if not code.isdigit():
        return None
    if len(code) not in (8, 12, 13, 14):
        return None
    digits = [int(c) for c in code]
    body, check = digits[:-1], digits[-1]
    total = 0
    for i, d in enumerate(reversed(body)):
        total += d * (3 if i % 2 == 0 else 1)
    return (10 - total % 10) % 10 == check


def volume_only_strength(strength: str) -> bool:
    """True when the strength states only a volume ('120 ml') and no mass."""
    s = str(strength or "")
    if not re.search(r"\d\s*(ml|مل|لتر)", s, re.I):
        return False
    return not re.search(r"\d\s*(mg|mcg|gm|g|iu|%|مجم|جم)", s, re.I)


def is_antibacterial(ingredient: str) -> bool:
    """True when an ingredient name is, or plainly looks like, an antibacterial.

    The catalogue spells ingredients freely ('cefalexin', 'povidone- iodine'), so
    this matches known names and the suffixes/roots that only antibacterials carry.
    """
    ing = norm(ingredient)
    if not ing:
        return False
    if ing in ANTIBACTERIALS:
        return True
    roots = (
        "floxacin", "cycline", "cillin", "cef", "ceph", "mycin", "micin",
        "penem", "sulfa", "trimethoprim", "metronidazole", "nitrofuran",
        "furazolid", "isoniazid", "rifamp", "ethambutol", "pyrazinamide",
        "vancomycin", "linezolid", "daptomycin", "colistin", "polymyxin",
        "fosfomycin", "fusidic", "fucidic", "bacitracin", "mupirocin",
        "chloramphenicol", "clindamycin", "lincomycin", "pristinamycin",
        "teicoplanin", "tigecycline", "aztreonam", "antibiotic",
    )
    return any(root in ing for root in roots)


def numbers_with_units(text: str):
    """Numbers carrying a strength unit, with Arabic and Latin spellings folded together."""
    unit_map = {
        "mg": "mg",
        "مجم": "mg",
        "ملجم": "mg",
        "mcg": "mcg",
        "gm": "g",
        "g": "g",
        "جم": "g",
        "جرام": "g",
        "ml": "ml",
        "مل": "ml",
        "iu": "iu",
        "i.u.": "iu",
        "%": "%",
    }
    out = Counter()
    for m in NUM_UNIT.finditer(str(text or "")):
        number = m.group(1).replace(",", ".").rstrip("0").rstrip(".") or "0"
        unit = unit_map.get(m.group(2).lower(), m.group(2).lower())
        out[(number, unit)] += 1
    return out


class Audit:
    def __init__(self, records, index, ssr, deltas):
        self.records = records
        self.by_id = {r.get("id"): r for r in records}
        self.index = index
        self.index_by_id = {r.get("i"): r for r in index}
        self.ssr = ssr
        self.ssr_by_id = {r.get("i"): r for r in ssr}
        self.deltas = deltas
        self.checks = []

    def add(self, check_id, title, severity, failing, total, detail=None):
        self.checks.append(
            {
                "id": check_id,
                "title": title,
                "severity": severity,
                "count": len(failing),
                "total": total,
                "rate": round(len(failing) / total, 5) if total else 0.0,
                "samples": [str(x) for x in failing[:SAMPLES]],
                "detail": detail or {},
            }
        )

    # ---------------------------------------------------------------- structure
    def check_structure(self):
        n = len(self.records)

        ids = [r.get("id") for r in self.records]
        dup = [k for k, v in Counter(ids).items() if v > 1]
        self.add("duplicate_ids", "Same record id used twice", "critical", dup, n)

        groups = Counter(
            (
                norm(r.get("brandNameEn")),
                norm(r.get("strength")),
                norm(r.get("dosageForm")),
                norm(r.get("manufacturer")),
            )
            for r in self.records
        )
        dup_groups = [g[0] for g, v in groups.items() if v > 1]
        self.add(
            "duplicate_product",
            "Two records for the same product (brand + strength + form + maker)",
            "high",
            dup_groups,
            n,
        )

        for field in REQUIRED_TEXT_FIELDS:
            empty = [r.get("id") for r in self.records if not norm(r.get(field))]
            self.add(
                f"empty_{field}",
                f"Empty required field: {field}",
                "high" if field in ("brandNameAr", "brandNameEn", "strength", "dosageForm") else "medium",
                empty,
                n,
            )

        bad_id = [r.get("id") for r in self.records if not re.fullmatch(r"eg-[0-9a-zA-Z-]+", str(r.get("id") or ""))]
        self.add("malformed_id", "Record id is not in the eg-… form", "critical", bad_id, n)

        bad_slug = [
            r.get("id")
            for r in self.records
            if not re.fullmatch(r"[0-9a-zA-Z._-]*", str(r.get("slug") or ""))
        ]
        self.add("malformed_slug", "Slug has characters that break the URL", "medium", bad_slug, n)

        drift = [r.get("id") for r in self.records if set(r.keys()) - CANONICAL_KEYS]
        self.add(
            "schema_drift",
            "Record carries fields outside the canonical schema",
            "low",
            drift,
            n,
        )

    # -------------------------------------------------------------------- price
    def check_price(self):
        n = len(self.records)
        missing = [r.get("id") for r in self.records if r.get("priceEgp") is None]
        self.add("price_missing", "No price at all", "high", missing, n)

        nonpos = [
            r.get("id")
            for r in self.records
            if isinstance(r.get("priceEgp"), (int, float)) and r["priceEgp"] <= 0
        ]
        self.add("price_not_positive", "Price is zero or negative", "critical", nonpos, n)

        absurd = [
            r.get("id")
            for r in self.records
            if isinstance(r.get("priceEgp"), (int, float)) and r["priceEgp"] >= 1000000
        ]
        self.add(
            "price_absurd",
            "Price above 1,000,000 EGP (verify: a few specialty drugs really cost this)",
            "low",
            absurd,
            n,
        )

        # A price far above the median for the same first ingredient and form.
        peers = defaultdict(list)
        for r in self.records:
            ing = norm((r.get("activeIngredients") or [""])[0])
            price = r.get("priceEgp")
            if ing and isinstance(price, (int, float)) and 0 < price < 100000:
                peers[(ing, r.get("dosageForm"))].append(price)
        medians = {k: statistics.median(v) for k, v in peers.items() if len(v) >= 5}
        outliers = []
        for r in self.records:
            ing = norm((r.get("activeIngredients") or [""])[0])
            price = r.get("priceEgp")
            key = (ing, r.get("dosageForm"))
            med = medians.get(key)
            if med and isinstance(price, (int, float)) and price > 200 and price > 25 * med:
                outliers.append(r.get("id"))
        self.add(
            "price_outlier",
            "Price more than 25x the median for the same ingredient and form",
            "medium",
            outliers,
            n,
        )

        old_gt = [
            r.get("id")
            for r in self.records
            if isinstance(r.get("oldPriceEgp"), (int, float))
            and isinstance(r.get("priceEgp"), (int, float))
            and r["oldPriceEgp"] > 0
            and r["priceEgp"] > 0
            and r["oldPriceEgp"] > r["priceEgp"] * 1.5
        ]
        self.add(
            "old_price_inconsistent",
            "Previous price is more than 1.5x the current price (looks like a rise recorded backwards)",
            "medium",
            old_gt,
            n,
        )

        stale = [r.get("id") for r in self.records if str(r.get("lastPriceUpdate") or "") < "2026-09-01"]
        self.add(
            "price_stale",
            "Price last updated before 2026-09-01",
            "high",
            stale,
            n,
        )

    # ----------------------------------------------------------------- barcode
    def check_barcode(self):
        n = len(self.records)
        codes = [r for r in self.records if str(r.get("barcode") or "").strip()]
        missing = [r.get("id") for r in self.records if not str(r.get("barcode") or "").strip()]
        self.add("barcode_missing", "No barcode", "low", missing, n)

        bad_format = []
        for r in codes:
            code = str(r["barcode"]).strip()
            if not code.isdigit() or len(code) not in (8, 12, 13, 14):
                bad_format.append(r.get("id"))
        self.add(
            "barcode_bad_format",
            "Barcode is not an 8/12/13/14 digit number",
            "high",
            bad_format,
            len(codes),
        )

        checksum = [r.get("id") for r in codes if gs1_ok(str(r["barcode"]).strip()) is False]
        self.add(
            "barcode_checksum",
            "Barcode fails the GS1 check digit",
            "high",
            checksum,
            len(codes),
        )

        isbn = [
            r.get("id")
            for r in codes
            if str(r["barcode"]).strip().startswith(("978", "979"))
        ]
        self.add(
            "barcode_isbn",
            "Barcode is a book ISBN, not a medicine GTIN",
            "high",
            isbn,
            len(codes),
        )

        seen = Counter(str(r["barcode"]).strip() for r in codes)
        dup = [r.get("id") for r in codes if seen[str(r["barcode"]).strip()] > 1]
        self.add(
            "barcode_duplicate",
            "Barcode shared by more than one product",
            "high",
            dup,
            len(codes),
            {"distinct_codes": len(seen), "duplicated_codes": sum(1 for v in seen.values() if v > 1)},
        )

        # A barcode flagged verified that is also flagged missing is a contradiction.
        contradict = [
            r.get("id")
            for r in self.records
            if str(r.get("barcodeStatus") or "") == "verified"
            and not str(r.get("barcode") or "").strip()
        ]
        self.add(
            "barcode_status_contradiction",
            "Barcode marked verified but no barcode stored",
            "high",
            contradict,
            n,
        )

    # ------------------------------------------------- clinical / consistency
    def check_consistency(self):
        n = len(self.records)

        placeholder_active = [
            r.get("id") for r in self.records if PLACEHOLDER_ACTIVE in str(r.get("genericName") or "")
        ]
        self.add(
            "active_ingredient_placeholder",
            "Active ingredient is a placeholder, not a substance",
            "critical",
            placeholder_active,
            n,
        )

        no_active = [
            r.get("id")
            for r in self.records
            if not [a for a in (r.get("activeIngredients") or []) if norm(a) and PLACEHOLDER_ACTIVE not in str(a)]
        ]
        self.add(
            "active_ingredient_missing",
            "No usable active ingredient",
            "critical",
            no_active,
            n,
        )

        placeholder_mfr = [
            r.get("id") for r in self.records if PLACEHOLDER_MFR in str(r.get("manufacturer") or "")
        ]
        self.add(
            "manufacturer_placeholder",
            "Manufacturer is a placeholder, not a company",
            "medium",
            placeholder_mfr,
            n,
        )

        no_ind = [
            r.get("id")
            for r in self.records
            if PLACEHOLDER_INDICATIONS in str(r.get("indicationsAr") or "")
            or not norm(r.get("indicationsAr"))
        ]
        self.add(
            "indications_missing",
            "No recorded indication (page shows 'no indication registered')",
            "high",
            no_ind,
            n,
        )

        shared = Counter(norm(r.get("indicationsAr")) for r in self.records if norm(r.get("indicationsAr")))
        generic = {t for t, c in shared.items() if c >= 100}
        generic_ids = [r.get("id") for r in self.records if norm(r.get("indicationsAr")) in generic]
        self.add(
            "indications_generic",
            "Indication text is a generic template shared by 100+ products",
            "medium",
            generic_ids,
            n,
            {"distinct_shared_texts": len(generic)},
        )

        form_mismatch = [
            r.get("id")
            for r in self.records
            if r.get("dosageForm") in SOLID_FORMS and volume_only_strength(r.get("strength"))
        ]
        self.add(
            "form_strength_mismatch",
            "Solid form (tablet/capsule/sachet) with a volume strength",
            "high",
            form_mismatch,
            n,
        )

        route_mismatch = [
            r.get("id")
            for r in self.records
            if r.get("dosageForm") in FORM_ROUTES
            and r.get("route") not in FORM_ROUTES[r.get("dosageForm")]
        ]
        self.add(
            "route_form_mismatch",
            "Route of use contradicts the dosage form",
            "high",
            route_mismatch,
            n,
        )

        # Strength stated in the Arabic name but absent from the English one, or vice versa.
        name_mismatch = []
        for r in self.records:
            ar = numbers_with_units(r.get("brandNameAr"))
            en = numbers_with_units(r.get("brandNameEn"))
            if ar and en and ar != en:
                name_mismatch.append(r.get("id"))
        self.add(
            "name_strength_mismatch",
            "Arabic and English names state different strengths",
            "medium",
            name_mismatch,
            n,
        )

        # Antibiotic category holding products with no antibacterial ingredient.
        ab_ids = []
        for r in self.records:
            if r.get("category") != "antibiotics":
                continue
            ingredients = [norm(a) for a in (r.get("activeIngredients") or [])]
            if not any(is_antibacterial(ing) for ing in ingredients if ing):
                ab_ids.append(r.get("id"))
        self.add(
            "category_ingredient_conflict",
            "Filed as an antibiotic but contains no antibacterial ingredient",
            "medium",
            ab_ids,
            sum(1 for r in self.records if r.get("category") == "antibiotics"),
        )

        # A safety layer that says "safe" while the legacy flags warn, or the reverse.
        conflicts = []
        for r in self.records:
            states = r.get("safetyStates") or {}
            flags = r.get("warningsFlags") or {}
            for flag, state in (
                ("pregnancy", "pregnancy"),
                ("diabetes", "diabetes"),
                ("highBloodPressure", "blood_pressure"),
                ("kidney", "kidneys"),
                ("heart", "heart"),
                ("liver", "liver"),
                ("lactation", "breastfeeding"),
            ):
                value = states.get(state)
                if value in (None, "", "undeclared"):
                    continue
                warns = bool(flags.get(flag))
                # A sourced "not safe" the legacy flag leaves unflagged, or a
                # sourced "safe" the legacy flag still warns about.
                if (value == "not_safe" and not warns) or (value == "safe" and warns):
                    conflicts.append(r.get("id"))
                    break
        self.add(
            "safety_flag_conflict",
            "Sourced safety verdict contradicts the legacy warning flag on the same record",
            "medium",
            conflicts,
            n,
        )

    # ------------------------------------------------------------- cross-file
    def check_cross_file(self):
        chunk_ids = set(self.by_id)
        index_ids = set(self.index_by_id)
        ssr_ids = set(self.ssr_by_id)

        self.add(
            "index_without_record",
            "In the search index but has no full record (search result leads nowhere)",
            "critical",
            sorted(index_ids - chunk_ids),
            len(index_ids),
        )
        self.add(
            "record_without_index",
            "Full record missing from the search index (cannot be found by search)",
            "high",
            sorted(chunk_ids - index_ids),
            len(chunk_ids),
        )
        self.add(
            "record_without_ssr",
            "Full record has no pre-rendered page (not indexable by Google)",
            "medium",
            sorted(chunk_ids - ssr_ids),
            len(chunk_ids),
        )

        price_diff = []
        name_diff = []
        for rid in sorted(chunk_ids & index_ids):
            rec, idx = self.by_id[rid], self.index_by_id[rid]
            p1, p2 = rec.get("priceEgp"), idx.get("p")
            if (p1 is None) != (p2 is None) or (
                isinstance(p1, (int, float)) and isinstance(p2, (int, float)) and abs(p1 - p2) > 0.009
            ):
                price_diff.append(rid)
            if norm(rec.get("brandNameAr")) != norm(idx.get("a")):
                name_diff.append(rid)
        self.add(
            "index_price_mismatch",
            "Price in the search index differs from the full record",
            "critical",
            price_diff,
            len(chunk_ids & index_ids),
        )
        self.add(
            "index_name_mismatch",
            "Arabic name in the search index differs from the full record",
            "high",
            name_diff,
            len(chunk_ids & index_ids),
        )

    # ---------------------------------------------------------------- manifest
    def check_price_sync(self):
        deltas = self.deltas or {}
        feeds = deltas.get("feedUrls") or []
        overrides = deltas.get("priceOverrides") or {}
        self.checks.append(
            {
                "id": "price_feed_configured",
                "title": "A live price feed is wired up",
                "severity": "info",
                "count": 0 if feeds else 1,
                "total": 1,
                "rate": 0.0 if feeds else 1.0,
                "samples": [],
                "detail": {
                    "feed_urls": feeds,
                    "price_overrides": len(overrides),
                    "last_synced_at": deltas.get("lastSyncedAt"),
                    "monitored": deltas.get("totalMonitoredDrugs"),
                },
            }
        )

    # ------------------------------------------------------------------- run
    def run(self):
        self.check_structure()
        self.check_price()
        self.check_barcode()
        self.check_consistency()
        self.check_cross_file()
        self.check_price_sync()
        return self.checks


def main() -> int:
    parser = argparse.ArgumentParser(description="Audit the DAWAYA medicine catalogue")
    parser.add_argument("--baseline", help="baseline report to compare against")
    parser.add_argument("--fail-on-regression", action="store_true")
    parser.add_argument("--write-baseline", help="write this run's counts to a baseline file")
    parser.add_argument("--quiet", action="store_true")
    args = parser.parse_args()

    records = []
    for path in CHUNKS:
        records.extend(load_json(path))

    index = load_json(INDEX_PATH) if INDEX_PATH.exists() else []
    ssr = []
    for path in sorted(glob.glob(SSR_GLOB)):
        ssr.extend(load_json(path))
    deltas = load_json(DELTAS_PATH) if DELTAS_PATH.exists() else {}

    audit = Audit(records, index, ssr, deltas)
    checks = audit.run()

    critical = [c for c in checks if c["severity"] == "critical" and c["count"] > 0]
    report = {
        "generatedAt": __import__("datetime").datetime.now(
            __import__("datetime").timezone.utc
        ).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "counts": {
            "records": len(records),
            "index": len(index),
            "ssr": len(ssr),
            "chunks": len(CHUNKS),
        },
        "summary": {
            "checks": len(checks),
            "critical_failing": len(critical),
            "high_failing": sum(1 for c in checks if c["severity"] == "high" and c["count"] > 0),
        },
        "provenance": {
            "price_source": sorted({str(r.get("priceSource")) for r in records if r.get("priceSource")}),
            "verification_status": dict(Counter(str(r.get("verificationStatus")) for r in records)),
            "last_price_update": dict(Counter(str(r.get("lastPriceUpdate")) for r in records).most_common(5)),
        },
        "checks": checks,
    }

    REPORT_PATH.write_text(json.dumps(report, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    if not args.quiet:
        print(f"records={len(records)} index={len(index)} ssr={len(ssr)} chunks={len(CHUNKS)}")
        for c in checks:
            flag = "FAIL" if c["count"] else "ok  "
            if c["severity"] == "info":
                flag = "info"
            print(f"{flag} {c['id']:34} {c['count']:6} / {c['total']:6}  {c['title']}")
        print(f"\nreport written to {REPORT_PATH.relative_to(ROOT)}")

    if args.write_baseline:
        baseline = {c["id"]: c["count"] for c in checks}
        Path(args.write_baseline).write_text(
            json.dumps({"generatedAt": report["generatedAt"], "counts": baseline}, indent=2) + "\n",
            encoding="utf-8",
        )
        print(f"baseline written to {args.write_baseline}")

    if args.baseline and args.fail_on_regression:
        base = load_json(args.baseline).get("counts", {})
        regressions = [
            (c["id"], base.get(c["id"], 0), c["count"])
            for c in checks
            if c["count"] > base.get(c["id"], 0)
        ]
        if regressions:
            print("\nREGRESSION against baseline:")
            for cid, before, after in regressions:
                print(f"  {cid}: {before} -> {after}")
            return 1
        # With a baseline, known errors are accepted and only new ones fail the run.
        return 0

    if critical:
        return 2
    return 0


if __name__ == "__main__":
    sys.exit(main())
