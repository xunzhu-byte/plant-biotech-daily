#!/usr/bin/env python3
"""
PlantBiotech Daily — Daily Issue Builder, RSS Generator, WeChat Markdown Exporter & Webhook Pusher.
Zero external dependencies (Python 3 standard library only).

Optional environment variables:
  LLM_API_KEY     : OpenAI-compatible API key (DeepSeek / OpenAI / Qwen / Moonshot / Gemini OpenAI endpoint)
  LLM_BASE_URL    : Default https://api.openai.com/v1
  LLM_MODEL       : Default gpt-4o-mini
  WEBHOOK_URL     : Optional Feishu / DingTalk / PushPlus / ServerChan webhook URL for daily push alerts
"""

import argparse
import datetime
import json
import os
import re
import time
import urllib.request
from pathlib import Path
from xml.sax.saxutils import escape

ROOT = Path(__file__).resolve().parent.parent
CONFIG_PATH = ROOT / "config" / "journals.json"
ISSUES_PATH = ROOT / "web" / "data" / "issues.json"
FEED_PATH = ROOT / "web" / "feed.xml"
DIGESTS_DIR = ROOT / "digests"
CN_TZ = datetime.timezone(datetime.timedelta(hours=8))


def _llm_config() -> tuple[str, str, str]:
    api_key = (os.getenv("LLM_API_KEY") or "").strip()
    base_url = (os.getenv("LLM_BASE_URL") or "").strip().rstrip("/") or "https://api.deepseek.com/v1"
    model = (os.getenv("LLM_MODEL") or "").strip() or "deepseek-chat"
    return api_key, base_url, model


def _extract_json(content: str, expect_array: bool = False):
    text = (content or "").strip()
    if text.startswith("```"):
        text = text.split("\n", 1)[1] if "\n" in text else text[3:]
        text = text.rsplit("```", 1)[0].strip()
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        open_ch, close_ch = ("[", "]") if expect_array else ("{", "}")
        start = text.find(open_ch)
        end = text.rfind(close_ch)
        if start != -1 and end != -1 and end > start:
            return json.loads(text[start : end + 1])
        raise


def _call_chat_completions(prompt: str, temperature: float, expect_array: bool = False, max_tokens: int = 3500):
    api_key, base_url, model = _llm_config()
    if not api_key:
        return None
    payload = {
        "model": model,
        "temperature": temperature,
        "max_tokens": max_tokens,
        "messages": [{"role": "user", "content": prompt}],
    }
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        f"{base_url}/chat/completions",
        data=body,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {api_key}",
        },
        method="POST",
    )
    last_exc = None
    for attempt in range(2):
        try:
            with urllib.request.urlopen(req, timeout=75) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            content = data["choices"][0]["message"].get("content", "")
            return _extract_json(content, expect_array=expect_array)
        except Exception as exc:
            last_exc = exc
            if attempt == 0:
                time.sleep(2)
    raise last_exc


APPLICATION_SLOTS = [
    ("biotech_combo", "🧬 技术联用"),
    ("cross_discipline", "⚗️ 跨学科碰撞"),
    ("new_tech", "🚀 新技术孵化"),
]


def _normalize_applications(raw_apps, fallback_apps: list[dict]) -> list[dict]:
    if not isinstance(raw_apps, list) or not raw_apps:
        return fallback_apps
    cleaned = []
    for idx, (slot_type, slot_badge) in enumerate(APPLICATION_SLOTS):
        item = raw_apps[idx] if idx < len(raw_apps) and isinstance(raw_apps[idx], dict) else {}
        fb = fallback_apps[idx]
        title = str(item.get("title") or "").strip()
        detail = str(item.get("detail") or "").strip()
        cleaned.append(
            {
                "type": str(item.get("type") or slot_type).strip() if item.get("type") in {s[0] for s in APPLICATION_SLOTS} else slot_type,
                "badge": str(item.get("badge") or slot_badge).strip() or slot_badge,
                "title": title or fb["title"],
                "detail": detail or fb["detail"],
            }
        )
    return cleaned


def _clean_str_list(raw, fallback: list[str], limit: int = 4) -> list[str]:
    if not isinstance(raw, list):
        return fallback
    items = [str(x).strip() for x in raw if str(x).strip()]
    return items[:limit] if items else fallback


def summarize_with_llm(paper: dict, track_label: str) -> dict | None:
    """Use any OpenAI-compatible chat completions endpoint to draft a deep Chinese WeChat-style article."""
    api_key, _, _ = _llm_config()
    if not api_key:
        return None

    prompt = (
        "你是一位资深植物生物技术科研公众号主编兼顶刊审稿人（风格参考 BioArt植物 / Nature Plants Research Briefing，专业、扎实、信息密度高）。"
        "请严格依据下面英文论文信息（切忌编造摘要中不存在的定量数字或实验），输出严格 JSON（不要 markdown 代码块），包含以下完整深度精读字段：\n"
        "title_zh (吸引人且信息量足的中文公众号精读标题，22-38字),\n"
        "one_liner (一句话看懂核心突破与意义，50-80字),\n"
        "background (研究背景与科学痛点：交代领域现状、既有技术瓶颈及为什么该问题重要，100-160字),\n"
        "research_design (研究思路：讲清作者从何切入、核心假说/设计巧思以及从验证到落地的逻辑主线，110-170字),\n"
        "methods (字符串数组，3-4条研究方法与技术路线：写明具体实验材料/物种、编辑或工程载体、组学/算法或表型生化验证手段，每条45-85字),\n"
        "key_results (字符串数组，3-4条关键结果与核心数据：保留准确基因名/工具名与摘要中的真实定量结果，每条60-110字),\n"
        "discussion (字符串数组，2-3条讨论重点与研究边界：涵盖机理升华、与既有方案对比优势，以及论文指出的现存局限、待验证问题或田间转化挑战，每条55-95字),\n"
        "prospect (育种与生物技术产业应用前景，80-120字),\n"
        "applications (对象数组，固定3条，紧扣该论文具体基因/蛋白/机制提出合理应用方向与跨界新技术衍生，切忌空泛套话；每条含 type, badge, title, detail：\n"
        "  第1条 type='biotech_combo', badge='🧬 技术联用' — 结合其他生物技术产生的叠加效应；\n"
        "  第2条 type='cross_discipline', badge='⚗️ 跨学科碰撞' — 与AI/蛋白设计、材料化学、微流控/传感器、光学热力学、表型组学或生态碳汇等其他学科结合的奇妙化学反应；\n"
        "  第3条 type='new_tech', badge='🚀 新技术孵化' — 依据该发现进一步开发的全新生物技术工具、育种平台或工程化产品；\n"
        "  每条 title 12-24字，detail 55-95字),\n"
        "metrics (字符串数组，2-3个简短数据/亮点标签，如 '效率提升30倍'),\n"
        "tags (字符串数组，3-4个中文技术关键词)。\n\n"
        f"Journal: {paper['journal_name']} ({paper['journal_abbr']})\n"
        f"Track: {track_label}\n"
        f"Title: {paper['title_en']}\n"
        f"Abstract: {paper.get('abstract_en', '')[:3000]}"
    )

    try:
        parsed = _call_chat_completions(prompt, temperature=0.35, expect_array=False, max_tokens=3500)
        if not isinstance(parsed, dict) or not parsed.get("title_zh"):
            raise ValueError("Missing required title_zh in LLM JSON output")
        fallback = fallback_chinese_card(paper, track_label)
        key_results = _clean_str_list(parsed.get("key_results") or parsed.get("findings"), fallback["key_results"], limit=4)
        result = {
            "title_zh": str(parsed.get("title_zh") or fallback["title_zh"]).strip(),
            "one_liner": str(parsed.get("one_liner") or fallback["one_liner"]).strip(),
            "background": str(parsed.get("background") or fallback["background"]).strip(),
            "research_design": str(parsed.get("research_design") or fallback["research_design"]).strip(),
            "methods": _clean_str_list(parsed.get("methods"), fallback["methods"], limit=4),
            "key_results": key_results,
            "findings": key_results,
            "discussion": _clean_str_list(parsed.get("discussion"), fallback["discussion"], limit=3),
            "prospect": str(parsed.get("prospect") or fallback["prospect"]).strip(),
            "applications": _normalize_applications(parsed.get("applications"), fallback["applications"]),
            "metrics": _clean_str_list(parsed.get("metrics"), fallback["metrics"], limit=3),
            "tags": _clean_str_list(parsed.get("tags"), fallback["tags"], limit=4),
        }
        print(f"[INFO] LLM summarized [{paper['journal_abbr']}]: {result['title_zh']}")
        return result
    except Exception as exc:
        print(f"[WARN] LLM summary fallback for {paper.get('doi')}: {exc}")
        return None


def fallback_chinese_card(paper: dict, track_label: str) -> dict:
    """Zero-API-key structured editorial fallback."""
    abstract = paper.get("abstract_en", "").strip()
    sentences = [s.strip() for s in abstract.split(". ") if len(s.strip()) > 25]
    findings = sentences[:3] if sentences else [
        f"论文发表于 {paper['journal_name']}，聚焦「{track_label}」前沿进展。",
        "建议点击原文 DOI 链接查看完整实验数据与方法细节。",
    ]
    return {
        "title_zh": f"[{paper['journal_abbr']}] {paper['title_en']}",
        "one_liner": (sentences[0] + ".") if sentences else f"{paper['journal_abbr']} 最新植物生物技术研究进展。",
        "background": abstract[:360] + ("..." if len(abstract) > 360 else "") if abstract else "该研究发表于植物科学权威期刊，聚焦植物生物技术与作物遗传改良前沿。",
        "research_design": f"该研究针对「{track_label}」领域的核心瓶颈展开机理探索与工程化验证，详见原文 DOI 完整实验设计。",
        "methods": [
            f"依托 {paper['journal_name']} 报道的分子遗传、基因组工程或组学分析手段开展系统验证。",
            "建议点击文末原文链接查阅完整实验体系、对照设计与统计细节。",
        ],
        "key_results": findings,
        "findings": findings,
        "discussion": [
            f"研究深化了对「{track_label}」关键分子机制的理解，并展示了向主要农作物转化应用的工程潜力。",
            "其在复杂大田环境下的稳定性、跨基因型普适性及规模化成本仍需后续多点试验验证。",
        ],
        "prospect": f"该成果为「{track_label}」方向提供了新的靶点、工具或理论依据，具备向主要大田与园艺作物拓展应用的潜力。",
        "applications": [
            {
                "type": "biotech_combo",
                "badge": "🧬 技术联用",
                "title": f"耦合精准编辑与高效递送，放大「{track_label}」落地效率",
                "detail": f"可将该研究的核心分子元件与引导编辑、发育调控因子（WUS/BBM）或病毒/纳米递送体系联用，突破基因型限制并加速多性状协同聚合。",
            },
            {
                "type": "cross_discipline",
                "badge": "⚗️ 跨学科碰撞",
                "title": "结合 AI 蛋白设计与多组学建模实现理性升级",
                "detail": "借助蛋白结构预测、图深度学习或智能响应材料，对关键靶点与调控网络进行定向重构，有望在保持稳产的同时提升时空可控性。",
            },
            {
                "type": "new_tech",
                "badge": "🚀 新技术孵化",
                "title": f"模块化封装为跨作物通用「{track_label}」工具箱",
                "detail": "基于其保守作用机理构建标准化可移植元件库与高通量筛选流程，可进一步衍生面向主粮与园艺作物的即插即用型分子育种平台。",
            },
        ],
        "metrics": [paper["journal_abbr"], track_label],
        "tags": (paper.get("biotech_signals") or [track_label])[:4],
    }


def generate_issue_jokes(articles: list[dict], issue_no: int | None = None) -> list[dict]:
    """Generate 3 playful dry jokes linking top mechanisms to love, life, and daily work."""
    api_key, _, _ = _llm_config()
    top3 = articles[:3]
    cats = [
        ("love", "💘 爱情篇", "连植物都在卷精准调控，你谈恋爱却还在随机突变碰运气。"),
        ("life", "🧭 人生篇", "机制越复杂越要找对上游开关，人生别总在下游死磕。"),
        ("daily", "☕ 生活篇", "建议实验室人手一份同款抗逆通路，专抗周一早八和突然改图。"),
    ]
    if api_key and top3:
        briefs = "\n".join(
            f"- id={a['id']} | {a['journal_abbr']} | {a['title_zh']} | {a['one_liner']}"
            for a in top3
        )
        prompt = (
            "你是科研圈最会讲冷笑话的植物学博士公众号主编。请把下面 3 篇顶刊论文的分子机制，"
            "分别巧妙且克制地类比到「爱情」「人生」「生活/科研日常」，输出严格 JSON 数组（3条，不要 markdown 代码块），"
            "每条包含：article_id, category ('love'|'life'|'daily'), category_label ('💘 爱情篇'|'🧭 人生篇'|'☕ 生活篇'), "
            "mechanism (简短机制锚点), title (调侃感强的一句话标题), body (100-140字幽默段子，保留准确分子术语), punchline (20-35字冷结金句)。\n\n"
            + briefs
        )
        try:
            parsed = _call_chat_completions(prompt, temperature=0.8, expect_array=True)
            if isinstance(parsed, dict) and isinstance(parsed.get("jokes"), list):
                parsed = parsed["jokes"]
            if isinstance(parsed, list) and parsed:
                cleaned = []
                for i, j in enumerate(parsed[:3], start=1):
                    if not isinstance(j, dict):
                        continue
                    art = top3[(i - 1) % len(top3)]
                    cid, clabel, punch = cats[(i - 1) % len(cats)]
                    cleaned.append(
                        {
                            "id": f"joke-{issue_no}-{i}" if issue_no else f"joke-auto-{i}",
                            "article_id": str(j.get("article_id") or art["id"]),
                            "category": str(j.get("category") or cid),
                            "category_label": str(j.get("category_label") or clabel),
                            "mechanism": str(j.get("mechanism") or f"{art['journal_abbr']} · {art['track_label']}"),
                            "title": str(j.get("title") or f"看完这篇 {art['journal_abbr']}，才发现植物活得比科研人通透多了"),
                            "body": str(j.get("body") or "").strip(),
                            "punchline": str(j.get("punchline") or punch).strip(),
                        }
                    )
                if cleaned and all(c["body"] for c in cleaned):
                    print(f"[INFO] LLM generated {len(cleaned)} science jokes.")
                    return cleaned
        except Exception as exc:
            print(f"[WARN] LLM joke generator fallback: {exc}")

    # Offline witty fallback
    jokes = []
    for idx, art in enumerate(top3):
        cid, clabel, punch = cats[idx % len(cats)]
        jokes.append(
            {
                "id": f"joke-{issue_no}-{idx + 1}" if issue_no else f"joke-{art['id']}",
                "article_id": art["id"],
                "category": cid,
                "category_label": clabel,
                "mechanism": f"{art['journal_abbr']} · {art['track_label']}",
                "title": f"看完这篇 {art['journal_abbr']}，才发现植物活得比科研人通透多了",
                "body": f"人家刚在 {art['journal_abbr']} 上把「{art['track_label']}」这套机制跑通（{art['one_liner']}），反观我们自己每天在实验台前反复重做对照——植物都知道及时切换调控通路，打工人还在硬扛野生型命运。",
                "punchline": punch,
            }
        )
    return jokes


def export_wechat_markdown(issue: dict) -> str:
    lines = [
        f"# 植生前沿 · 第 {issue['issue_no']} 期（{issue['date']}）",
        f"> {issue['theme']}",
        "",
        "---",
        "",
    ]
    for idx, art in enumerate(issue["articles"], start=1):
        role = "🔥 今日头条" if idx == 1 else f"📌 次条 {idx}"
        lines.extend(
            [
                f"## {role} | {art['title_zh']}",
                f"**期刊**：`{art['journal_abbr']}`（{art['journal_name']}） | **赛道**：{art['track_label']} | **日期**：{art['pub_date']}",
                "",
                f"> **一句话看懂**：{art['one_liner']}",
                "",
                f"**🔬 研究背景**：{art['background']}",
            ]
        )
        if art.get("research_design"):
            lines.extend(["", f"**🧭 研究思路**：{art['research_design']}"])
        if art.get("methods"):
            lines.extend(["", "**🧪 研究方法与技术路线**："])
            for m_item in art["methods"]:
                lines.append(f"- {m_item}")
        results = art.get("key_results") or art.get("findings") or []
        if results:
            lines.extend(["", "**📊 关键结果与核心数据**："])
            for r_item in results:
                lines.append(f"- {r_item}")
        if art.get("discussion"):
            lines.extend(["", "**💬 讨论重点与研究边界**："])
            for d_item in art["discussion"]:
                lines.append(f"- {d_item}")
        lines.extend(
            [
                "",
                f"**🌱 育种与应用前景**：{art['prospect']}",
            ]
        )
        if art.get("applications"):
            lines.extend(["", "**💡 应用方向与跨界新技术衍生**："])
            for app in art["applications"]:
                lines.append(f"- **{app.get('badge', '💡 应用方向')}｜{app.get('title', '')}**：{app.get('detail', '')}")
        lines.extend(
            [
                "",
                f"**原文标题**：*{art['title_en']}*",
                f"**原文链接**：{art['url']}",
                "",
                "---",
                "",
            ]
        )
    if issue.get("jokes"):
        lines.extend(["## 🧊 文末彩蛋 · 科研人间清醒（冷笑话 3 则）", ""])
        for idx, j in enumerate(issue["jokes"], start=1):
            lines.extend(
                [
                    f"### {idx}. {j['category_label']} | {j['title']}",
                    f"*关联机理：{j['mechanism']}*",
                    "",
                    j["body"],
                    "",
                    f"> **一句话冷结**：{j['punchline']}",
                    "",
                ]
            )
        lines.extend(["---", ""])
    lines.append("*本文由「植生前沿 · PlantBiotech Daily」自动文献追踪流水线整理，点击原文链接阅读全文。*")
    return "\n".join(lines)


def build_rss(data: dict, site_url: str) -> str:
    now_rfc = datetime.datetime.now(datetime.timezone.utc).strftime("%a, %d %b %Y %H:%M:%S +0000")
    items_xml = []
    for issue in data.get("issues", [])[:10]:
        for art in issue.get("articles", []):
            title = escape(f"[{art['journal_abbr']}] {art['title_zh']}")
            link = escape(art.get("url") or site_url)
            desc = escape(f"{art['one_liner']} — 原文：{art['title_en']}")
            guid = escape(art.get("doi") or art["id"])
            items_xml.append(
                f"    <item>\n"
                f"      <title>{title}</title>\n"
                f"      <link>{link}</link>\n"
                f"      <guid isPermaLink=\"false\">{guid}</guid>\n"
                f"      <description>{desc}</description>\n"
                f"      <category>{escape(art['track_label'])}</category>\n"
                f"    </item>"
            )
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<rss version="2.0">\n'
        "  <channel>\n"
        f"    <title>{escape(data.get('site_name', '植生前沿 · PlantBiotech Daily'))}</title>\n"
        f"    <link>{escape(site_url)}</link>\n"
        f"    <description>{escape(data.get('tagline', '每日植物生物技术顶刊精选'))}</description>\n"
        "    <language>zh-cn</language>\n"
        f"    <lastBuildDate>{now_rfc}</lastBuildDate>\n"
        + "\n".join(items_xml)
        + "\n  </channel>\n</rss>\n"
    )


def send_webhook(issue: dict):
    webhook = os.getenv("WEBHOOK_URL", "").strip()
    if not webhook:
        return
    lead = issue["articles"][0]
    summary_lines = [f"• [{a['journal_abbr']}] {a['title_zh']}" for a in issue["articles"]]
    text = (
        f"🌱 植生前沿 第{issue['issue_no']}期（{issue['date']}）\n"
        f"🔥 头条：{lead['title_zh']}\n\n"
        + "\n".join(summary_lines)
    )
    # Supports Feishu / DingTalk generic text JSON payload
    payload = json.dumps({"msg_type": "text", "content": {"text": text}, "text": {"content": text}}).encode("utf-8")
    req = urllib.request.Request(webhook, data=payload, headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            print(f"[INFO] Webhook pushed (HTTP {resp.status})")
    except Exception as exc:
        print(f"[WARN] Webhook push failed: {exc}")


def _norm_title(title: str) -> str:
    return re.sub(r"[^a-z0-9]", "", (title or "").lower())[:80]


def main():
    parser = argparse.ArgumentParser(description="Build today's PlantBiotech Daily issue")
    parser.add_argument("--raw", type=str, default=str(ROOT / "data" / "raw_latest.json"))
    parser.add_argument("--max-articles", type=int, default=5)
    parser.add_argument("--site-url", type=str, default="https://xunzhu-byte.github.io/plant-biotech-daily/")
    parser.add_argument("--dry-run", action="store_true", help="Export RSS and Markdown without adding a duplicate issue")
    parser.add_argument("--force", action="store_true", help="Allow adding another issue even if today's date already exists")
    args = parser.parse_args()

    config = json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    track_map = {t["id"]: t["label"] for t in config["tracks"]}

    if ISSUES_PATH.exists():
        store = json.loads(ISSUES_PATH.read_text(encoding="utf-8"))
    else:
        store = {"site_name": config["site_name"], "tagline": config["tagline"], "issues": []}

    existing_dois = {
        a.get("doi", "").lower().strip()
        for issue in store.get("issues", [])
        for a in issue.get("articles", [])
        if a.get("doi")
    }
    existing_titles = {
        _norm_title(a.get("title_en", ""))
        for issue in store.get("issues", [])
        for a in issue.get("articles", [])
        if a.get("title_en")
    }

    today = datetime.datetime.now(CN_TZ).date().isoformat()
    already_published_today = any(i.get("date") == today for i in store.get("issues", []))
    if not args.dry_run and already_published_today and not args.force:
        print(f"[INFO] Issue for {today} already exists; skipping duplicate generation (use --force to override).")
    elif not args.dry_run and Path(args.raw).exists():
        raw = json.loads(Path(args.raw).read_text(encoding="utf-8"))
        fresh = [
            p
            for p in raw.get("papers", [])
            if ((p.get("doi") or "").lower().strip() not in existing_dois)
            and (_norm_title(p.get("title_en", "")) not in existing_titles)
        ]
        selected = fresh[: args.max_articles]

        if selected:
            next_no = max((i["issue_no"] for i in store["issues"]), default=340) + 1
            articles = []
            for idx, p in enumerate(selected, start=1):
                track_label = track_map.get(p["track_id"], "基因编辑与递送")
                editorial = summarize_with_llm(p, track_label) or fallback_chinese_card(p, track_label)
                articles.append(
                    {
                        "id": f"issue-{next_no}-{idx}",
                        "is_lead": idx == 1,
                        "journal_id": p["journal_id"],
                        "journal_abbr": p["journal_abbr"],
                        "journal_name": p["journal_name"],
                        "tier": p["tier"],
                        "track_id": p["track_id"],
                        "track_label": track_label,
                        "pub_date": p["pub_date"],
                        "doi": p["doi"],
                        "pmid": p.get("pmid", ""),
                        "url": p["url"],
                        "title_en": p["title_en"],
                        "authors": ", ".join(p.get("authors", [])[:4]) or "Research Team",
                        "institution": p.get("affiliation", "")[:90] or p["journal_name"],
                        "read_min": 4 if idx == 1 else 3,
                        **editorial,
                    }
                )
            for prev in store.get("issues", []):
                if prev.get("label", "").endswith("昨日回顾"):
                    prev["label"] = f"第 {prev['issue_no']} 期 · {prev['date']}"
                elif prev.get("label", "").endswith("今日推送"):
                    prev["label"] = f"第 {prev['issue_no']} 期 · 昨日回顾"
            new_issue = {
                "issue_no": next_no,
                "date": today,
                "label": f"第 {next_no} 期 · 今日推送",
                "theme": f"每日新发现 · 覆盖 {', '.join(sorted({a['journal_abbr'] for a in articles}))}",
                "articles": articles,
                "jokes": generate_issue_jokes(articles, issue_no=next_no),
            }
            store["issues"].insert(0, new_issue)
            store["updated_at"] = datetime.datetime.now(CN_TZ).isoformat(timespec="seconds")
            ISSUES_PATH.write_text(json.dumps(store, ensure_ascii=False, indent=2), encoding="utf-8")
            print(f"[INFO] Added Issue #{next_no} with {len(articles)} new papers.")
            send_webhook(new_issue)
        else:
            print("[INFO] No brand-new unseen papers found in raw feed; keeping existing issues.")

    # Always regenerate RSS feed & latest WeChat markdown digest
    FEED_PATH.parent.mkdir(parents=True, exist_ok=True)
    FEED_PATH.write_text(build_rss(store, args.site_url), encoding="utf-8")
    if store.get("issues"):
        DIGESTS_DIR.mkdir(parents=True, exist_ok=True)
        latest = store["issues"][0]
        md_path = DIGESTS_DIR / f"{latest['date']}-issue-{latest['issue_no']}.md"
        md_path.write_text(export_wechat_markdown(latest), encoding="utf-8")
        print(f"[INFO] Updated RSS ({FEED_PATH}) and WeChat digest ({md_path}).")


if __name__ == "__main__":
    main()
