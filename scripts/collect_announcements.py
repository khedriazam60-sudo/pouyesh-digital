#!/usr/bin/env python3
"""Collect dated candidate notices from official Iranian websites.

Manually curated entries in public/data/announcements.json are preserved.
Automatically discovered entries are marked as candidates and require review
before being promoted to verified/active notices.
"""
import json, re, time
from datetime import datetime, timezone, timedelta
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen

OUTPUT = Path("public/data/announcements.json")
SOURCES = [
    ("سازمان سنجش", "https://www.sanjesh.org/"),
    ("مرکز آزمون جهاد دانشگاهی", "https://hrtc.ir/"),
    ("درگاه ملی مجوزها", "https://mojavez.ir/"),
    ("سازمان امور مالیاتی کشور", "https://www.intamedia.ir/"),
    ("سازمان تأمین اجتماعی", "https://www.tamin.ir/"),
    ("سامانه تدارکات الکترونیکی دولت", "https://www.setadiran.ir/"),
    ("وزارت آموزش و پرورش", "https://www.medu.gov.ir/"),
]
KEYWORDS = (
    "ثبت نام", "ثبت‌نام", "نام نویسی", "نام‌نویسی", "آزمون", "استخدام",
    "فراخوان", "مهلت", "تمدید", "تسهیلات", "وام", "مجوز", "پذیرش",
    "دفترچه", "انتخاب رشته", "کارت ورود", "نتایج", "مناقصه", "مزایده",
    "مالیات", "بیمه", "حق بیمه", "صورتحساب"
)
USER_AGENT = "PouyeshOfficialNoticeBot/1.1 (+https://github.com/khedriazam60-sudo/pouyesh-digital)"
MAX_BYTES = 1_500_000
TRUSTED_HOSTS = {
    "sanjesh.org", "www.sanjesh.org", "hrtc.ir", "www.hrtc.ir",
    "mojavez.ir", "www.mojavez.ir", "intamedia.ir", "www.intamedia.ir",
    "tamin.ir", "www.tamin.ir", "setadiran.ir", "www.setadiran.ir",
    "medu.gov.ir", "www.medu.gov.ir"
}

def norm(s):
    return re.sub(r"\\s+", " ", (s or "").replace("\u200c", " ").replace("ي", "ی").replace("ك", "ک")).strip()

class AnchorParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links, self.current, self.texts = [], None, []
    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self.current = {"href": dict(attrs).get("href", ""), "text": ""}
        if tag in ("p", "li", "h1", "h2", "h3", "article", "time"):
            self.texts.append("\\n")
    def handle_data(self, data):
        if self.current is not None:
            self.current["text"] += data
        self.texts.append(data)
    def handle_endtag(self, tag):
        if tag == "a" and self.current is not None:
            self.links.append(self.current)
            self.current = None
        if tag in ("p", "li", "h1", "h2", "h3", "article", "time"):
            self.texts.append("\\n")

def fetch(url):
    req = Request(url, headers={"User-Agent": USER_AGENT, "Accept": "text/html"})
    with urlopen(req, timeout=18) as res:
        if "html" not in res.headers.get("Content-Type", "").lower():
            return ""
        return res.read(MAX_BYTES).decode(res.headers.get_content_charset() or "utf-8", "replace")

def explicit_date(html):
    patterns = [
        r'<time[^>]+datetime=["\\'](\\d{4}-\\d{2}-\\d{2})',
        r'"datePublished"\\s*:\\s*"([^"]{10})',
        r'<meta[^>]+(?:property|name)=["\\'](?:article:published_time|date|publishdate)["\\'][^>]+content=["\\'](\\d{4}-\\d{2}-\\d{2})'
    ]
    for pattern in patterns:
        match = re.search(pattern, html, re.I)
        if match:
            try:
                return datetime.strptime(match.group(1)[:10], "%Y-%m-%d").replace(tzinfo=timezone.utc).isoformat()
            except ValueError:
                pass
    return None

def category_for(title, body):
    text = norm(title + " " + body)
    rules = [
        ("مالیات", ("مالیات", "مودیان", "صورتحساب", "ارزش افزوده")),
        ("تأمین اجتماعی", ("تأمین اجتماعی", "حق بیمه", "بیمه‌شدگان")),
        ("مناقصات و مزایدات", ("مناقصه", "مزایده", "تدارکات")),
        ("استخدام و آزمون", ("استخدام", "آزمون", "جذب نیرو", "ثبت نام")),
        ("مجوزها و کسب‌وکار", ("مجوز", "درگاه ملی مجوزها")),
        ("آموزش و دانشجویی", ("دانشگاه", "دانشجو", "پذیرش", "انتخاب رشته")),
    ]
    for category, terms in rules:
        if any(term in text for term in terms):
            return category
    return "اطلاعیه عمومی"

def main():
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    try:
        existing = json.loads(OUTPUT.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        existing = {"items": []}

    # Keep manually curated and previously reviewed entries intact.
    curated = {
        item.get("registration_url"): item
        for item in existing.get("items", [])
        if item.get("registration_url")
    }
    found, errors = {}, []
    cutoff = datetime.now(timezone.utc) - timedelta(days=120)

    for source_name, base in SOURCES:
        host = urlparse(base).hostname
        try:
            html = fetch(base)
            parser = AnchorParser()
            parser.feed(html)
            for anchor in parser.links:
                title = norm(anchor["text"])
                if len(title) < 12 or len(title) > 220:
                    continue
                if not any(norm(word) in title for word in KEYWORDS):
                    continue
                target = urljoin(base, anchor["href"]).split("#")[0]
                parsed = urlparse(target)
                if parsed.scheme != "https" or parsed.hostname not in TRUSTED_HOSTS or target.rstrip("/") == base.rstrip("/"):
                    continue
                if any(part in parsed.path.lower() for part in ("/tag/", "/category/", "/login", "/search")):
                    continue
                if target in curated or target in found:
                    continue
                try:
                    detail = fetch(target)
                except Exception:
                    continue
                if not detail:
                    continue
                detail_parser = AnchorParser()
                detail_parser.feed(detail)
                detail_text = norm(" ".join(detail_parser.texts))
                if not any(norm(word) in (title + " " + detail_text) for word in KEYWORDS):
                    continue
                published = explicit_date(detail)
                if not published or datetime.fromisoformat(published) < cutoff:
                    continue
                found[target] = {
                    "id": "auto-" + str(abs(hash(target))),
                    "title": title,
                    "summary": detail_text[:360],
                    "category": category_for(title, detail_text),
                    "status": "نیازمند بررسی",
                    "published_at": published,
                    "deadline_at": None,
                    "source_name": source_name,
                    "registration_url": target,
                    "source_type": "auto_discovered_candidate",
                    "review_required": True,
                    "checked_at": datetime.now(timezone.utc).isoformat()
                }
                time.sleep(0.2)
        except Exception as exc:
            errors.append({"source": source_name, "error": str(exc)[:180]})

    # Curated records take precedence; unreviewed candidates are appended but never
    # labelled as active/verified by the collector.
    merged = dict(curated)
    for url, item in found.items():
        merged.setdefault(url, item)
    items = sorted(merged.values(), key=lambda item: item.get("published_at") or "", reverse=True)[:60]
    payload = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "method": "official-html-with-manual-review",
        "items": items,
        "source_errors": errors
    }
    OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\\n", encoding="utf-8")
    print(f"Preserved {len(curated)} curated items; discovered {len(found)} review candidates; {len(errors)} source errors.")

if __name__ == "__main__":
    main()
