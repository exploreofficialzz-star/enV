#!/usr/bin/env python3
"""Build training/source-policy.json from the research file, so the rules come from the document and not from retyping.

Reads   docs/scene-studio/research/Dimensional_AI_Training_Data_and_Asset_Sources_Research_2026-11-28.txt   (or --research)
Writes  training/source-policy.json                                                                          (or --out)

When the owner sends a newer research file, put it in docs/scene-studio/research/, run this with --research, and read the diff.
Standard library only.

How a status is chosen (always the stricter reading when a tag lists more than one):
    GREEN < AMBER < DISCOVERY < CONTRACT < RED          "[GREEN/AMBER ...]" is amber, "[RED/AMBER ...]" is red,
    "[CONTRACT/AMBER ...]" is contract. A tag that says GREEN only "for features" is amber (the original media is a separate matter).
The original tag text is kept in `raw_tag` so a person can always see what the document said.
"""
import argparse
import json
import re
import sys

ORDER = ["green", "amber", "discovery", "contract", "red"]
TOKENS = {"GREEN": "green", "AMBER": "amber", "DISCOVERY": "discovery", "CONTRACT": "contract", "RED": "red"}
ENTRY = re.compile(r"^(\d+)\. (.+?) — \[(.+)\]\s*$")
SECTION = re.compile(r"^([A-L])\. (.+?)\s*$")
URL = re.compile(r"https?://[^\s)\]>,;]+")
FIELD = re.compile(r"^([A-Za-z][A-Za-z /&()-]{1,40}):\s*(.*)$")


def slug(name):
    return re.sub(r"[^a-z0-9]+", "", name.lower())


def status_of(tag):
    found = [TOKENS[t] for t in re.findall(r"\b(GREEN|AMBER|CONTRACT|RED|DISCOVERY)\b", tag.upper())]
    if not found:
        return "red", "no status word found; treated as red"
    status = max(found, key=ORDER.index)
    scope = None
    upper = tag.upper()
    if status == "green" and "FOR FEATURES" in upper:
        status, scope = "amber", "green for features only; the original media is separate"
    elif status == "green" and re.search(r"ITEMS? ONLY|SUBSET|VERIFY|WITH SPECIAL RULES", upper):
        scope = "only the items the source marks CC0 or public domain; check every file"
    return status, scope


def parse(text):
    entries, section, section_title = [], None, None
    lines = text.splitlines()
    i = 0
    while i < len(lines):
        line = lines[i]
        m_section = SECTION.match(line)
        if m_section and i + 1 < len(lines) and lines[i + 1].startswith("====") or (m_section and i > 0 and lines[i - 1].startswith("====")):
            section, section_title = m_section.group(1), m_section.group(2)
        m = ENTRY.match(line)
        if m and section is not None and section not in ("J", "K", "L"):
            number, name, tag = int(m.group(1)), m.group(2).strip(), m.group(3).strip()
            block = []
            i += 1
            while i < len(lines) and lines[i].strip() != "" and not ENTRY.match(lines[i]) and not lines[i].startswith("===="):
                block.append(lines[i])
                i += 1
            fields, urls, last = {}, [], None
            for b in block:
                urls += URL.findall(b)
                f = FIELD.match(b)
                if f and not b.startswith("http"):
                    last = f.group(1).strip()
                    fields[last] = (fields.get(last, "") + " " + f.group(2)).strip()
                elif last:
                    fields[last] = (fields[last] + " " + b.strip()).strip()
            status, scope = status_of(tag)
            entry = {
                "number": number,
                "section": section,
                "section_title": section_title,
                "name": name,
                "slug": slug(name),
                "raw_tag": tag,
                "status": status,
                "urls": list(dict.fromkeys(urls)),
                "fields": fields,
            }
            if scope:
                entry["scope"] = scope
            entries.append(entry)
            continue
        i += 1
    return entries


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--research", default="docs/scene-studio/research/Dimensional_AI_Training_Data_and_Asset_Sources_Research_2026-11-28.txt")
    ap.add_argument("--out", default="training/source-policy.json")
    a = ap.parse_args()
    with open(a.research, encoding="utf-8") as fh:
        text = fh.read()
    entries = parse(text)
    if len(entries) < 100:
        sys.exit(f"only {len(entries)} entries were read; the research file's layout may have changed. Not writing.")
    numbers = [e["number"] for e in entries]
    if numbers != sorted(numbers) or len(set(numbers)) != len(numbers):
        sys.exit("entry numbers are not strictly increasing; the research file's layout may have changed. Not writing.")

    # the stricter reading wins when a source is listed more than once (AudioSet, Sonniss, BBC, Pexels, Pixabay, CGTrader ...)
    by_slug = {}
    for e in entries:
        cur = by_slug.get(e["slug"])
        if cur is None or ORDER.index(e["status"]) > ORDER.index(cur):
            by_slug[e["slug"]] = e["status"]
    counts = {s: sum(1 for e in entries if e["status"] == s) for s in ORDER}

    m_snap = re.search(r"Research snapshot: (.+)", text)
    first_pool = re.findall(r"^(\d)\. (.+)$", text.split("FINAL RECOMMENDATION", 1)[1], re.M) if "FINAL RECOMMENDATION" in text else []
    policy = {
        "snapshot": m_snap.group(1).strip() if m_snap else "unknown",
        "source_file": a.research,
        "guidance": "Research guidance, not legal advice. Four separate permissions: commercial project use, raw-file redistribution, AI/ML training, human/data rights. A source being listed here never clears an individual file: every file still needs its own manifest record.",
        "status_key": {
            "green": "Official source states training rights, or the exact assets are CC0 / public domain / unrestricted in copyright terms. Privacy, publicity, trademark and item-specific limits still apply.",
            "amber": "Conditional: use only the clearly eligible subset after item-level licence filtering, with attribution and share-alike handled.",
            "contract": "Only through a paid or written licence. Do not download first and ask later. Needs an executed contract id.",
            "red": "Do not train. May still be a source of finished-scene assets under a separate project licence.",
            "discovery": "A search engine, marketplace or host. It clears nothing; use the underlying source's own terms.",
        },
        "ingestion_ranks": ORDER,
        "counts": counts,
        "strictest_by_slug": by_slug,
        "first_commercial_pool": [f"{n}. {t}" for n, t in first_pool],
        "entries": entries,
    }
    with open(a.out, "w", encoding="utf-8") as fh:
        json.dump(policy, fh, indent=1, ensure_ascii=False)
        fh.write("\n")
    print(f"{len(entries)} sources ({', '.join(f'{k} {v}' for k, v in counts.items())}) -> {a.out}")


if __name__ == "__main__":
    main()
