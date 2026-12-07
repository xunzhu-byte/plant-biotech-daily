#!/usr/bin/env python3
"""
PlantBiotech Daily — Live Paper Fetcher (PubMed E-utilities + Crossref API)
Zero external dependencies (Python 3 standard library only).

Usage:
    python3 scripts/fetch_papers.py --days 14 --limit-per-journal 8 --out data/raw_latest.json
"""

import argparse
import datetime
import json
import os
import re
import time
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CONFIG_PATH = ROOT / "config" / "journals.json"
USER_AGENT = "PlantBiotechDaily/1.0 (https://github.com/xunzhu-byte/plant-biotech-daily; mailto:digest@plantbiotech.local)"
CN_TZ = datetime.timezone(datetime.timedelta(hours=8))


def http_get(url: str, timeout: int = 15) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read()


def clean_text(text: str) -> str:
    if not text:
        return ""
    text = re.sub(r"<[^>]+>", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def fetch_pubmed_journal(journal: dict, days: int, retmax: int, plant_keywords: list[str]) -> list[dict]:
    """Query PubMed E-utilities for recent papers in a given journal."""
    end_date = datetime.datetime.now(CN_TZ).date()
    start_date = end_date - datetime.timedelta(days=days)
    date_range = f'("{start_date.strftime("%Y/%m/%d")}"[PDAT] : "{end_date.strftime("%Y/%m/%d")}"[PDAT])'
    ta = journal["pubmed_ta"]
    term = f'"{ta}"[ta] AND {date_range}'
    if journal.get("require_plant_filter"):
        core_terms = ["plant", "crop", "rice", "wheat", "maize", "soybean", "arabidopsis", "tomato", "CRISPR", "botany"]
        kw_clause = " OR ".join(f'"{k}"[tiab]' for k in core_terms)
        term = f'"{ta}"[ta] AND ({kw_clause}) AND {date_range}'

    esearch_url = (
        "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi?"
        + urllib.parse.urlencode(
            {
                "db": "pubmed",
                "term": term,
                "retmax": str(retmax),
                "sort": "pub date",
                "retmode": "json",
            }
        )
    )
    try:
        esearch_data = json.loads(http_get(esearch_url).decode("utf-8"))
    except Exception as exc:
        print(f"[WARN] PubMed esearch failed for {journal['abbr']}: {exc}")
        return []

    pmids = esearch_data.get("esearchresult", {}).get("idlist", [])
    if not pmids:
        return []

    time.sleep(0.35)  # Respect NCBI rate limits (3 req/s without API key)
    efetch_url = (
        "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?"
        + urllib.parse.urlencode(
            {
                "db": "pubmed",
                "id": ",".join(pmids),
                "retmode": "xml",
            }
        )
    )
    try:
        xml_bytes = http_get(efetch_url, timeout=20)
    except Exception as exc:
        print(f"[WARN] PubMed efetch failed for {journal['abbr']}: {exc}")
        return []

    root = ET.fromstring(xml_bytes)
    papers = []
    for article in root.findall(".//PubmedArticle"):
        pmid = article.findtext(".//MedlineCitation/PMID", default="").strip()
        title_el = article.find(".//Article/ArticleTitle")
        title = clean_text("".join(title_el.itertext())) if title_el is not None else ""
        if not title:
            continue

        abstract_parts = []
        for ab in article.findall(".//Article/Abstract/AbstractText"):
            label = ab.attrib.get("Label")
            part = clean_text("".join(ab.itertext()))
            if part:
                abstract_parts.append(f"{label}: {part}" if label else part)
        abstract = " ".join(abstract_parts)

        doi = ""
        for aid in article.findall(".//PubmedData/ArticleIdList/ArticleId"):
            if aid.attrib.get("IdType") == "doi":
                doi = (aid.text or "").strip()
                break

        # Publication date (prefer ArticleDate electronic pub date, fallback to Journal PubDate)
        pub_date = ""
        art_date = article.find(".//Article/ArticleDate")
        if art_date is not None:
            y = art_date.findtext("Year", "")
            m = art_date.findtext("Month", "01").zfill(2)
            d = art_date.findtext("Day", "01").zfill(2)
            if y:
                pub_date = f"{y}-{m}-{d}"
        if not pub_date:
            jdate = article.find(".//JournalIssue/PubDate")
            if jdate is not None:
                y = jdate.findtext("Year", str(datetime.date.today().year))
                m_raw = jdate.findtext("Month", "01")
                month_map = {
                    "Jan": "01", "Feb": "02", "Mar": "03", "Apr": "04",
                    "May": "05", "Jun": "06", "Jul": "07", "Aug": "08",
                    "Sep": "09", "Oct": "10", "Nov": "11", "Dec": "12",
                }
                m = month_map.get(m_raw[:3], m_raw.zfill(2) if m_raw.isdigit() else "01")
                d = jdate.findtext("Day", "01").zfill(2)
                pub_date = f"{y}-{m}-{d}"

        authors = []
        affiliations = []
        for auth in article.findall(".//AuthorList/Author"):
            last = auth.findtext("LastName", "")
            fore = auth.findtext("ForeName", "")
            if last:
                authors.append(f"{fore} {last}".strip())
            aff = auth.findtext(".//AffiliationInfo/Affiliation", "")
            if aff and aff not in affiliations:
                affiliations.append(aff)

        keywords = [
            clean_text(kw.text or "")
            for kw in article.findall(".//KeywordList/Keyword")
            if kw.text
        ]

        papers.append(
            {
                "source": "pubmed",
                "pmid": pmid,
                "doi": doi,
                "url": f"https://doi.org/{doi}" if doi else f"https://pubmed.ncbi.nlm.nih.gov/{pmid}/",
                "pubmed_url": f"https://pubmed.ncbi.nlm.nih.gov/{pmid}/",
                "journal_id": journal["id"],
                "journal_abbr": journal["abbr"],
                "journal_name": journal["name"],
                "tier": journal["tier"],
                "pub_date": pub_date,
                "title_en": title,
                "abstract_en": abstract,
                "authors": authors[:6],
                "affiliation": affiliations[0] if affiliations else "",
                "keywords": keywords[:8],
            }
        )
    return papers


def fetch_crossref_fallback(journal: dict, days: int, rows: int) -> list[dict]:
    """Supplementary Crossref query by ISSN for ultra-fresh ahead-of-print items."""
    since = (datetime.datetime.now(CN_TZ).date() - datetime.timedelta(days=days)).isoformat()
    issn = journal["issn"]
    url = (
        f"https://api.crossref.org/journals/{issn}/works?"
        + urllib.parse.urlencode(
            {
                "filter": f"from-pub-date:{since},type:journal-article",
                "rows": str(rows),
                "sort": "published",
                "order": "desc",
            }
        )
    )
    try:
        data = json.loads(http_get(url, timeout=15).decode("utf-8"))
    except Exception as exc:
        print(f"[WARN] Crossref failed for {journal['abbr']}: {exc}")
        return []

    papers = []
    for item in data.get("message", {}).get("items", []):
        titles = item.get("title") or []
        if not titles:
            continue
        title = clean_text(titles[0])
        doi = item.get("DOI", "")
        abstract = clean_text(item.get("abstract", ""))
        date_parts = (
            item.get("published-online", {}).get("date-parts")
            or item.get("published-print", {}).get("date-parts")
            or item.get("issued", {}).get("date-parts")
            or [[datetime.date.today().year, 1, 1]]
        )[0]
        y = str(date_parts[0])
        m = str(date_parts[1]).zfill(2) if len(date_parts) > 1 else "01"
        d = str(date_parts[2]).zfill(2) if len(date_parts) > 2 else "01"
        authors = [
            f"{a.get('given', '')} {a.get('family', '')}".strip()
            for a in (item.get("author") or [])[:6]
            if a.get("family")
        ]
        papers.append(
            {
                "source": "crossref",
                "pmid": "",
                "doi": doi,
                "url": f"https://doi.org/{doi}" if doi else item.get("URL", ""),
                "pubmed_url": "",
                "journal_id": journal["id"],
                "journal_abbr": journal["abbr"],
                "journal_name": journal["name"],
                "tier": journal["tier"],
                "pub_date": f"{y}-{m}-{d}",
                "title_en": title,
                "abstract_en": abstract,
                "authors": authors,
                "affiliation": "",
                "keywords": [],
            }
        )
    return papers


def classify_and_score(paper: dict, config: dict) -> dict | None:
    """Filter plant-biotech relevance, assign primary track, and compute priority score."""
    text = f"{paper['title_en']} {paper['abstract_en']} {' '.join(paper['keywords'])}".lower()
    journal_meta = next((j for j in config["journals"] if j["id"] == paper["journal_id"]), None)
    base_weight = journal_meta["weight"] if journal_meta else 80

    # Strict plant relevance gate for interdisciplinary journals (like NBT)
    if journal_meta and journal_meta.get("require_plant_filter"):
        if not any(kw in text for kw in config["plant_filter_keywords"]):
            return None

    # Exclude purely non-research frontmatter (Correction, Erratum, Retraction, Editorial)
    if re.match(r"^(author correction|publisher correction|erratum|corrigendum|retraction|reply to)\b", paper["title_en"].lower()):
        return None

    biotech_hits = [kw for kw in config["biotech_boost_keywords"] if kw in text]
    score = base_weight + min(len(biotech_hits) * 4, 24)
    if paper.get("abstract_en"):
        score += 5

    # Track classification
    best_track = "editing"
    best_hits = 0
    for track in config["tracks"]:
        hits = sum(1 for kw in track["keywords"] if kw in text)
        if hits > best_hits:
            best_hits = hits
            best_track = track["id"]

    paper["track_id"] = best_track
    paper["biotech_signals"] = biotech_hits[:5]
    paper["score"] = score
    return paper


def main():
    parser = argparse.ArgumentParser(description="Fetch latest plant biotechnology papers")
    parser.add_argument("--days", type=int, default=30, help="Lookback window in days")
    parser.add_argument("--limit-per-journal", type=int, default=6, help="Max items per journal")
    parser.add_argument("--use-crossref", action="store_true", help="Also query Crossref ISSN feeds")
    parser.add_argument("--out", type=str, default=str(ROOT / "data" / "raw_latest.json"))
    args = parser.parse_args()

    config = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    seen_dois = set()
    seen_titles = set()
    collected = []

    for journal in config["journals"]:
        print(f"Fetching {journal['abbr']} ({journal['name']})...")
        items = fetch_pubmed_journal(journal, args.days, args.limit_per_journal, config["plant_filter_keywords"])
        if args.use_crossref or len(items) < 2:
            items.extend(fetch_crossref_fallback(journal, args.days, min(args.limit_per_journal, 4)))

        for p in items:
            doi_key = (p.get("doi") or "").lower().strip()
            title_key = re.sub(r"[^a-z0-9]", "", p["title_en"].lower())[:80]
            if doi_key and doi_key in seen_dois:
                continue
            if title_key in seen_titles:
                continue
            scored = classify_and_score(p, config)
            if not scored:
                continue
            if doi_key:
                seen_dois.add(doi_key)
            seen_titles.add(title_key)
            collected.append(scored)
        time.sleep(0.3)

    collected.sort(key=lambda x: (x["score"], x["pub_date"]), reverse=True)
    out_path = Path(args.out)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    payload = {
        "fetched_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "lookback_days": args.days,
        "count": len(collected),
        "papers": collected,
    }
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"Done! Saved {len(collected)} relevant plant-biotech papers to {out_path}")


if __name__ == "__main__":
    main()
