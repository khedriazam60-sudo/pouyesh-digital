#!/usr/bin/env python3
"""Collect candidate notices from official Iranian websites (HTML only; no RSS).
Only official-site deep links or links published by the identified official Bale channels are considered.
Dates are left null unless an explicit Gregorian date is found in the source page.
"""
import json, re, time
from datetime import datetime, timezone
from html.parser import HTMLParser
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen

SOURCES = [
    ("سازمان سنجش", "https://www.sanjesh.org/"),
    ("مرکز آزمون جهاد دانشگاهی", "https://hrtc.ir/"),
    ("درگاه ملی مجوزها", "https://mojavez.ir/"),
    ("کانال رسمی سازمان سنجش در بله", "https://ble.ir/s/prnoetir"),
    ("کانال رسمی مرکز آزمون جهاد دانشگاهی در بله", "https://ble.ir/s/hrtcir"),
]
KEYWORDS = (
    "ثبت نام", "ثبت‌نام", "نام نویسی", "نام‌نویسی", "آزمون", "استخدام",
    "فراخوان", "مهلت", "تمدید", "تسهیلات", "وام", "مجوز", "پذیرش",
    "دفترچه", "انتخاب رشته", "کارت ورود", "نتایج"
)
USER_AGENT = "PouyeshOfficialNoticeBot/1.0 (+https://github.com/khedriazam60-sudo/pouyesh-digital)"
MAX_BYTES = 1_500_000

def norm(s):
    return re.sub(r"\s+", " ", (s or "").replace("\u200c", " ").replace("ي", "ی").replace("ك", "ک")).strip()

class AnchorParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links, self.current = [], None
        self.texts = []
    def handle_starttag(self, tag, attrs):
        if tag == "a":
            self.current = {"href": dict(attrs).get("href", ""), "text": ""}
        if tag in ("p","li","h1","h2","h3","article","time"):
            self.texts.append("\n")
    def handle_data(self, data):
        if self.current is not None:
            self.current["text"] += data
        self.texts.append(data)
    def handle_endtag(self, tag):
        if tag == "a" and self.current is not None:
            self.links.append(self.current)
            self.current = None
        if tag in ("p","li","h1","h2","h3","article","time"):
            self.texts.append("\n")

def fetch(url):
    req = Request(url, headers={"User-Agent": USER_AGENT, "Accept": "text/html"})
    with urlopen(req, timeout=18) as res:
        ctype = res.headers.get("Content-Type","")
        if "html" not in ctype.lower():
            return ""
        return res.read(MAX_BYTES).decode(res.headers.get_content_charset() or "utf-8", "replace")

def explicit_date(html):
    patterns = [
        r'<time[^>]+datetime=["\'](\d{4}-\d{2}-\d{2})',
        r'"datePublished"\s*:\s*"([^"]{10})',
        r'<meta[^>]+(?:property|name)=["\'](?:article:published_time|date|publishdate)["\'][^>]+content=["\'](\d{4}-\d{2}-\d{2})'
    ]
    for p in patterns:
        m = re.search(p, html, re.I)
        if m:
            raw = m.group(1)[:10]
            try:
                return datetime.strptime(raw, "%Y-%m-%d").replace(tzinfo=timezone.utc).isoformat()
            except ValueError:
                pass
    return None

def main():
    found, errors = {}, []
    for source_name, base in SOURCES:
        host = urlparse(base).hostname
        try:
            html = fetch(base)
            parser = AnchorParser()
            parser.feed(html)
            page_text = norm(" ".join(parser.texts))
            for a in parser.links:
                title = norm(a["text"])
                if len(title) < 12 or len(title) > 220:
                    continue
                if not any(norm(k) in title for k in KEYWORDS):
                    continue
                target = urljoin(base, a["href"])
                u = urlparse(target)
                trusted_hosts = {"sanjesh.org", "www.sanjesh.org", "hrtc.ir", "www.hrtc.ir", "cbi.ir", "www.cbi.ir", "mojavez.ir", "www.mojavez.ir", "medu.gov.ir", "www.medu.gov.ir"}
                is_bale_source = host == "ble.ir"
                if u.scheme != "https" or target.rstrip("/") == base.rstrip("/"):
                    continue
                if (is_bale_source and u.hostname not in trusted_hosts) or (not is_bale_source and u.hostname != host):
                    continue
                if any(x in u.path.lower() for x in ("/tag/", "/category/", "/login", "/search")):
                    continue
                key = target.split("#")[0]
                if key in found:
                    continue
                try:
                    detail = fetch(key)
                except Exception:
                    continue
                if not detail:
                    continue
                dp = AnchorParser()
                dp.feed(detail)
                detail_text = norm(" ".join(dp.texts))
                # Require the detail page itself to contain a relevant term as well.
                if not any(norm(k) in (title + " " + detail_text) for k in KEYWORDS):
                    continue
                desc = detail_text[:360]
                found[key] = {
                    "title": title,
                    "summary": desc,
                    "source_name": source_name,
                    "source_url": base,
                    "registration_url": key,
                    "published_at": explicit_date(detail),
                    "checked_at": datetime.now(timezone.utc).isoformat()
                }
                time.sleep(0.25)
        except Exception as exc:
            errors.append({"source": source_name, "error": str(exc)[:180]})
    # Publish only notices with an explicit, recent publication date. Unknown dates are held back.
    from datetime import timedelta
    cutoff = datetime.now(timezone.utc) - timedelta(days=120)
    dated = [
        x for x in found.values()
        if x["published_at"] and datetime.fromisoformat(x["published_at"].replace("Z", "+00:00")) >= cutoff
    ]
    items = sorted(dated, key=lambda x: x["published_at"], reverse=True)[:30]
    payload = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "method": "official-html",
        "items": items,
        "source_errors": errors
    }
    with open("data/announcements.json", "w", encoding="utf-8") as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"Collected {len(items)} candidate notices; {len(errors)} source errors.")

if __name__ == "__main__":
    main()
