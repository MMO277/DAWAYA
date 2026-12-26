#!/usr/bin/env python3
"""Apply verified exact-variant medicine image replacements.

Policy (Mostafa, 2026-12-26): replace only with a verified correct
variant/concentration/form image. If no verified image is known, keep the
existing image. This script never deletes or blanks an image mapping.
"""
import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
IMAGES = os.path.join(ROOT, "public/data/dawaya_drug_images.json")
VERIFIED = os.path.join(ROOT, "scripts/verified_medicine_image_variants.json")


def main():
    with open(IMAGES, encoding="utf-8") as f:
        store = json.load(f)
    with open(VERIFIED, encoding="utf-8") as f:
        replacements = json.load(f)["replacements"]

    by_id = store.setdefault("byId", {})
    before = len(by_id)
    changed = 0
    for med_id, url in replacements.items():
        if not url.startswith("https://"):
            raise ValueError(f"verified replacement must be https: {med_id}")
        if by_id.get(med_id) != url:
            by_id[med_id] = url
            changed += 1

    if len(by_id) < before:
        raise RuntimeError("image coverage must never decrease")

    tmp = IMAGES + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(store, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, IMAGES)
    print(f"verified replacements applied: {changed}; byId {before} -> {len(by_id)}; deletions: 0")


if __name__ == "__main__":
    main()
