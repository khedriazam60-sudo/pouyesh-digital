#!/usr/bin/env python3
"""Collect and automatically publish relevant dated notices from trusted official sources.

Curated entries are preserved. Automated discoveries are published only when
they match a supported Poyesh service category and come from a trusted HTTPS host.
"""
import json
import re
import html as html_lib
import time
import hashlib
import email.utils
import xml.etree.ElementTree as ET
from datetime import datetime, timezone, timedelta
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlparse
from urllib.request import Request, urlopen
from urllib.error import HTTPError, URLError

OUTPUT = Path("public/data/announcements.json")
SOURCES = [
    ("سازمان سنجش", "https://www.sanjesh.org/"),
    ("مرکز آزمون جهاد دانشگاهی", "https://hrtc.ir/"),
    ("درگاه ملی مجوزها", "https://mojavez.ir/"),
    ("سازمان امور مالیاتی کشور", "https://www.intamedia.ir/"),
    ("سازمان تأمین اجتماعی", "https://www.tamin.ir/"),
    ("کانال رسمی سازمان تأمین اجتماعی", "https://t.me/s/tamin_media"),
    ("سامانه تدارکات الکترونیکی دولت", "https://www.setadiran.ir/"),
    ("وزارت آموزش و پرورش", "https://www.medu.gov.ir/"),
]

RSS_NEWS_SOURCES = [
    ("خبرگزاری ایسنا", "https://www.isna.ir/rss"),
    ("خبرگزاری مهر", "https://www.mehrnews.com/rss"),
    ("خبرگزاری خبرآنلاین", "https://www.khabaronline.ir/rss"),
    ("خبرگزاری ایرنا", "https://www.irna.ir/rss"),
    ("باشگاه خبرنگاران جوان", "https://www.yjc.ir/fa/rss/allnews"),
    ("تابناک", "https://www.tabnak.ir/fa/rss/allnews"),
    ("عصر ایران", "https://www.asriran.com/fa/rss/allnews"),
]
SOURCES = RSS_NEWS_SOURCES + SOURCES
KEYWORDS = (
    "ثبت نام", "ثبت‌نام", "نام نویسی", "نام‌نویسی", "آزمون", "استخدام",
    "فراخوان", "مهلت", "تمدید", "تسهیلات", "وام", "مجوز", "پذیرش",
    "دفترچه", "انتخاب رشته", "کارت ورود", "نتایج", "مناقصه", "مزایده",
    "مالیات", "بیمه", "حق بیمه", "صورتحساب"
)
NEWS_KEYWORDS = (
    "استخدام", "آزمون استخدامی", "ثبت نام آزمون", "ثبت‌نام آزمون",
    "مناقصه", "مزایده", "خرید دولتی", "مالیات", "تأمین اجتماعی",
    "تامین اجتماعی", "حق بیمه", "درگاه ملی مجوزها", "پروانه کسب",
    "ثبت شرکت", "ثبت نام دانشگاه", "ثبت‌نام دانشگاه", "پذیرش دانشجو",
    "انتخاب رشته", "کنکور", "آزمون سراسری", "ثبت نام مدارس",
    "ثبت‌نام مدارس", "آموزش و پرورش", "یارانه", "کالابرگ",
    "تسهیلات بانکی", "وام مسکن", "وام", "دهک درآمدی", "کمک معیشتی",
    "تعویض پلاک", "سامانه سخا", "سخا", "شماره گذاری", "املاک و اسکان",
    "خودنویس", "نهضت ملی مسکن", "کارت ملی", "گذرنامه", "سربازی",
    "کارت سوخت", "فراخوان"
)
AUTO_PUBLISH_CATEGORIES = {
    "مالیات", "تأمین اجتماعی", "مناقصات و مزایدات",
    "استخدام و آزمون", "مجوزها و کسب‌وکار", "آموزش و دانشجویی",
    "یارانه و تسهیلات", "خدمات خودرو", "مسکن و املاک",
    "خدمات دولتی و اداری"
}
USER_AGENT = "PouyeshOfficialNoticeBot/1.4 (+https://github.com/khedriazam60-sudo/pouyesh-digital)"
MAX_BYTES = 800_000
MAX_DETAIL_LINKS_PER_SOURCE = 2
MAX_HTTP_REQUESTS = 50
REQUEST_COUNT = 0
TRUSTED_HOSTS = {
    "sanjesh.org", "www.sanjesh.org", "hrtc.ir", "www.hrtc.ir",
    "mojavez.ir", "www.mojavez.ir", "intamedia.ir", "www.intamedia.ir",
    "tamin.ir", "www.tamin.ir", "t.me", "setadiran.ir", "www.setadiran.ir",
    "medu.gov.ir", "www.medu.gov.ir",
    "isna.ir", "www.isna.ir", "mehrnews.com", "www.mehrnews.com",
    "khabaronline.ir", "www.khabaronline.ir", "irna.ir", "www.irna.ir",
    "yjc.ir", "www.yjc.ir", "tabnak.ir", "www.tabnak.ir",
    "asriran.com", "www.asriran.com"
}
FEED_TYPES = ("application/rss+xml", "application/atom+xml", "application/xml", "text/xml")

def norm(s):
    return re.sub(r"\s+", " ", (s or "").replace("\u200c", " ").replace("ي", "ی").replace("ك", "ک")).strip()

def telegram_title(body):
    # Prefer the first meaningful headline segment, not a generic channel
    # intro or a long body excerpt. Keep the final title on a word boundary.
    parts = [norm(part) for part in re.split(r"[🔷🔶📹🗓️]", body or "")]
    parts = [part for part in parts if len(part) >= 20]
    parts = [
        part for part in parts
        if not re.match(r"^امروز با تأمین اجتماعی$", part)
        and not re.match(r"^امروز با تامین اجتماعی$", part)
    ]
    title = parts[0] if parts else norm(body)
    title = re.sub(r"^[^\wآ-ی]+", "", title).strip(" .،؛:|-")
    limit = 140
    if len(title) > limit:
        shortened = title[:limit]
        # Prefer a complete sentence when punctuation is nearby.
        sentence_end = max(shortened.rfind("؛"), shortened.rfind("؟"), shortened.rfind("!"), shortened.rfind("."))
        if sentence_end >= 55:
            shortened = shortened[:sentence_end + 1]
        else:
            shortened = shortened.rsplit(" ", 1)[0]
        title = shortened
    return title.rstrip(" .،؛:|-")

def trusted_https(url):
    p = urlparse(url)
    return p.scheme == "https" and p.hostname in TRUSTED_HOSTS

class AnchorParser(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links, self.current, self.texts, self.feed_links = [], None, [], []
    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "a":
            self.current = {"href": attrs.get("href", ""), "text": ""}
        if tag == "link" and "rss" in (attrs.get("type", "") + attrs.get("rel", "")).lower():
            self.feed_links.append(attrs.get("href", ""))
        if tag in ("p", "li", "h1", "h2", "h3", "article", "time"):
            self.texts.append("\n")
    def handle_data(self, data):
        if self.current is not None:
            self.current["text"] += data
        self.texts.append(data)
    def handle_endtag(self, tag):
        if tag == "a" and self.current is not None:
            self.links.append(self.current)
            self.current = None
        if tag in ("p", "li", "h1", "h2", "h3", "article", "time"):
            self.texts.append("\n")

class TelegramMessageParser(HTMLParser):
    """Extract only the actual text body and timestamp of public channel posts."""
    def __init__(self):
        super().__init__()
        self.messages = []
        self.current = None
        self.in_message_text = False
        self.text_depth = 0

    def _finish(self):
        if self.current:
            body = norm(" ".join(self.current["parts"]))
            post = self.current.get("post", "")
            published = self.current.get("published", "")
            noise = ("forwarded from", "view in telegram", "media is too big",
                     "this media is not supported", "استیضاح", "گردهمایی آموزشی")
            if post and body and published and not any(x in body.lower() for x in noise):
                body = re.sub(r"^(سازمان تأمین اجتماعی\s*)+", "", body).strip()
                body = re.sub(r"\b\d{1,2}:\d{2}\b", "", body).strip()
                body = norm(body)
                if body:
                    self.messages.append({
                        "url": "https://t.me/" + post.lstrip("/"),
                        "title": telegram_title(body),
                        "summary": body,
                        "published": published
                    })
        self.current = None
        self.in_message_text = False
        self.text_depth = 0

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        classes = attrs.get("class", "").split()
        if tag == "div" and "tgme_widget_message" in classes:
            self._finish()
            self.current = {"post": attrs.get("data-post", ""), "published": "", "parts": []}
        elif self.current and tag == "time":
            self.current["published"] = attrs.get("datetime", "")
        if self.current and tag == "div" and "tgme_widget_message_text" in classes:
            self.in_message_text = True
            self.text_depth = 1
        elif self.in_message_text and tag == "div":
            self.text_depth += 1

    def handle_endtag(self, tag):
        if self.in_message_text and tag == "div":
            self.text_depth -= 1
            if self.text_depth <= 0:
                self.in_message_text = False
                self.text_depth = 0

    def handle_data(self, data):
        if self.current and self.in_message_text:
            self.current["parts"].append(data)

    def close(self):
        super().close()
        self._finish()


def fetch(url):
    global REQUEST_COUNT
    last_error = None
    for attempt in range(2):
        if REQUEST_COUNT >= MAX_HTTP_REQUESTS:
            raise RuntimeError("Global HTTP request budget reached")
        REQUEST_COUNT += 1
        try:
            req = Request(url, headers={
                "User-Agent": USER_AGENT,
                "Accept": "text/html,application/rss+xml,application/atom+xml,application/xml,text/xml;q=0.9,*/*;q=0.5"
            })
            with urlopen(req, timeout=5) as res:
                content_type = res.headers.get("Content-Type", "").lower()
                if not any(t in content_type for t in ("html",) + FEED_TYPES):
                    return "", content_type
                data = res.read(MAX_BYTES)
                charset = res.headers.get_content_charset() or "utf-8"
                return data.decode(charset, "replace"), content_type
        except HTTPError as exc:
            last_error = exc
            if exc.code not in (408, 425, 429, 500, 502, 503, 504):
                break
        except (URLError, TimeoutError, OSError) as exc:
            last_error = exc
        if attempt == 0:
            time.sleep(1.0)
    raise last_error

def explicit_date(document):
    patterns = [
        r"<time[^>]+datetime=['\"](\d{4}-\d{2}-\d{2})",
        r'"datePublished"\s*:\s*"([^"]{10})',
        r"<meta[^>]+(?:property|name)=['\"](?:article:published_time|date|publishdate)['\"][^>]+content=['\"](\d{4}-\d{2}-\d{2})"
    ]
    for pattern in patterns:
        match = re.search(pattern, document, re.I)
        if match:
            try:
                return datetime.strptime(match.group(1)[:10], "%Y-%m-%d").replace(tzinfo=timezone.utc).isoformat()
            except ValueError:
                pass
    return None

def parse_feed(document, base):
    entries = []
    try:
        root = ET.fromstring(document)
    except ET.ParseError:
        # Some publisher feeds contain unescaped ampersands or HTML fragments.
        # Fall back to a bounded RSS/Atom tag parser instead of dropping the feed.
        def tag_text(block, tag):
            match = re.search(r"<" + re.escape(tag) + r"\b[^>]*>(.*?)</" + re.escape(tag) + r"\s*>", block, flags=re.I | re.S)
            if not match:
                return ""
            value = re.sub(r"<!\[CDATA\[(.*?)\]\]>", r"\1", match.group(1), flags=re.I | re.S)
            value = re.sub(r"<[^>]+>", " ", value)
            return norm(html_lib.unescape(value))
        blocks = re.findall(r"<(?:item|entry)\b[^>]*>(.*?)</(?:item|entry)\s*>", document, flags=re.I | re.S)
        for block in blocks:
            title = tag_text(block, "title")
            link = tag_text(block, "link")
            if not link:
                atom_link = re.search(r"<link\b[^>]*href=[\"']([^\"']+)[\"']", block, flags=re.I)
                link = atom_link.group(1) if atom_link else ""
            summary = tag_text(block, "description") or tag_text(block, "summary") or tag_text(block, "content")
            raw_date = tag_text(block, "pubDate") or tag_text(block, "published") or tag_text(block, "updated") or tag_text(block, "date")
            published = None
            if raw_date:
                try:
                    parsed = email.utils.parsedate_to_datetime(raw_date)
                    if parsed.tzinfo is None:
                        parsed = parsed.replace(tzinfo=timezone.utc)
                    published = parsed.astimezone(timezone.utc).isoformat()
                except (TypeError, ValueError, OverflowError):
                    try:
                        parsed = datetime.fromisoformat(raw_date.replace("Z", "+00:00"))
                        if parsed.tzinfo is None:
                            parsed = parsed.replace(tzinfo=timezone.utc)
                        published = parsed.astimezone(timezone.utc).isoformat()
                    except ValueError:
                        pass
            if title and link:
                entries.append({"title": title, "url": urljoin(base, html_lib.unescape(link)), "summary": summary, "published": published})
        return entries
    for node in root.iter():
        tag = node.tag.rsplit("}", 1)[-1].lower()
        if tag not in ("item", "entry"):
            continue
        fields = {}
        for child in list(node):
            key = child.tag.rsplit("}", 1)[-1].lower()
            value = child.attrib.get("href") if key == "link" else "".join(child.itertext())
            if key == "link" and not value:
                value = child.attrib.get("href", "")
            fields[key] = value.strip() if value else ""
        link = fields.get("link", "")
        if not link:
            continue
        title = norm(fields.get("title", ""))
        summary = norm(fields.get("description") or fields.get("summary") or fields.get("content", ""))
        raw_date = fields.get("pubdate") or fields.get("published") or fields.get("updated") or fields.get("date")
        published = None
        if raw_date:
            try:
                parsed = email.utils.parsedate_to_datetime(raw_date)
                if parsed.tzinfo is None:
                    parsed = parsed.replace(tzinfo=timezone.utc)
                published = parsed.astimezone(timezone.utc).isoformat()
            except (TypeError, ValueError, OverflowError):
                try:
                    parsed = datetime.fromisoformat(raw_date.replace("Z", "+00:00"))
                    if parsed.tzinfo is None:
                        parsed = parsed.replace(tzinfo=timezone.utc)
                    published = parsed.astimezone(timezone.utc).isoformat()
                except ValueError:
                    pass
        entries.append({"title": title, "url": urljoin(base, link), "summary": summary, "published": published})
    return entries

def category_for(title, body):
    text = norm(title + " " + body)
    rules = [
        ("مالیات", ("مالیات", "مودیان", "صورتحساب", "ارزش افزوده")),
        ("تأمین اجتماعی", ("تأمین اجتماعی", "تامین اجتماعی", "حق بیمه", "بیمه‌شدگان")),
        ("مناقصات و مزایدات", ("مناقصه", "مزایده", "تدارکات", "خرید دولتی")),
        ("استخدام و آزمون", ("استخدام", "آزمون استخدامی", "جذب نیرو", "کنکور", "آزمون سراسری")),
        ("مجوزها و کسب‌وکار", ("درگاه ملی مجوزها", "پروانه کسب", "ثبت شرکت", "مجوز کسب و کار", "صدور مجوز کسب")),
        ("خدمات خودرو", ("تعویض پلاک", "سامانه سخا", "سخا", "شماره گذاری", "ثبت نام خودرو")),
        ("مسکن و املاک", ("املاک و اسکان", "خودنویس", "نهضت ملی مسکن", "ثبت نام مسکن", "وام مسکن")),
        ("یارانه و تسهیلات", ("یارانه", "کالابرگ", "تسهیلات بانکی", "وام", "دهک درآمدی", "کمک معیشتی", "سبد کالا")),
        ("خدمات دولتی و اداری", ("کارت ملی", "گذرنامه", "سربازی", "کارت سوخت", "خدمات دولتی", "سامانه خدمات دولت")),
        ("آموزش و دانشجویی", ("ثبت نام دانشگاه", "ثبت‌نام دانشگاه", "پذیرش دانشجو", "انتخاب رشته", "کنکور", "آزمون سراسری", "ثبت نام مدارس", "ثبت‌نام مدارس", "آموزش و پرورش")),
    ]
    for category, terms in rules:
        if any(term in text for term in terms):
            return category
    return "اطلاعیه عمومی"


PERSIAN_DIGITS = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")

def jalali_to_gregorian(jy, jm, jd):
    jy += 1595
    days = -355668 + 365 * jy + (jy // 33) * 8 + ((jy % 33 + 3) // 4) + jd
    days += (jm - 1) * 31 if jm < 7 else (jm - 7) * 30 + 186
    gy = 400 * (days // 146097)
    days %= 146097
    if days > 36524:
        gy += 100 * ((days - 1) // 36524)
        days = (days - 1) % 36524
        if days >= 365:
            days += 1
    gy += 4 * (days // 1461)
    days %= 1461
    if days > 365:
        gy += (days - 1) // 365
        days = (days - 1) % 365
    gd = days + 1
    leap = gy % 4 == 0 and (gy % 100 != 0 or gy % 400 == 0)
    month_days = [31, 29 if leap else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    gm = 1
    while gm <= 12 and gd > month_days[gm - 1]:
        gd -= month_days[gm - 1]
        gm += 1
    return gy, gm, gd

def extract_deadline(text):
    value = norm(text).translate(PERSIAN_DIGITS)
    cue = re.search(r"(?:آخرین مهلت|مهلت ثبت.?نام|مهلت ارسال|مهلت دریافت|ثبت.?نام تا|تا تاریخ|تا روز|پایان ثبت.?نام|مهلت)[^0-9]{0,55}((?:14[0-9]{2}|20[0-9]{2})[/-][0-9]{1,2}[/-][0-9]{1,2})", value, re.I)
    if not cue:
        return None
    try:
        year, month, day = [int(part) for part in cue.group(1).replace("/", "-").split("-")]
        if 1300 <= year <= 1499:
            year, month, day = jalali_to_gregorian(year, month, day)
        return datetime(year, month, day, 23, 59, 59, tzinfo=timezone.utc).isoformat()
    except (ValueError, OverflowError):
        return None

REGISTRATION_TERMS = ("ثبت نام", "ثبت‌نام", "نام نویسی", "نام‌نویسی", "استخدام", "آزمون استخدامی", "جذب نیرو", "پذیرش", "انتخاب رشته", "فراخوان جذب", "ثبت درخواست")

def is_active_registration(item, now=None):
    now = now or datetime.now(timezone.utc)
    text = norm(item.get("title", "") + " " + item.get("summary", ""))
    deadline = item.get("deadline_at")
    if not deadline or not any(term in text for term in REGISTRATION_TERMS):
        return False
    try:
        parsed = datetime.fromisoformat(str(deadline).replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed > now
    except (TypeError, ValueError):
        return False


def is_active_setad_procurement(item, now=None):
    """Keep only verified Setad public-board notices for Shiraz with a live deadline."""
    now = now or datetime.now(timezone.utc)
    if item.get("source_type") != "setad_public_api" or item.get("city_name") != "شیراز":
        return False
    if item.get("procurement_type") not in ("مناقصه", "خرید", "مزایده") or item.get("review_required") is True:
        return False
    deadline = item.get("deadline_at")
    if not deadline:
        return False
    try:
        parsed = datetime.fromisoformat(str(deadline).replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        return parsed > now
    except (TypeError, ValueError):
        return False



def is_recent_rss_news(item, now=None):
    """Allow recent, topic-matched publisher RSS stories without a deadline."""
    now = now or datetime.now(timezone.utc)
    if item.get("source_type") != "rss_news_auto_published" or item.get("review_required") is True:
        return False
    published = item.get("published_at")
    if not published:
        return False
    try:
        parsed = datetime.fromisoformat(str(published).replace("Z", "+00:00"))
        if parsed.tzinfo is None:
            parsed = parsed.replace(tzinfo=timezone.utc)
        if parsed < now - timedelta(days=30) or parsed > now + timedelta(hours=12):
            return False
    except (TypeError, ValueError):
        return False
    text = norm(item.get("title", "") + " " + item.get("summary", ""))
    return any(norm(word) in text for word in NEWS_KEYWORDS)


def main():
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    try:
        existing = json.loads(OUTPUT.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        existing = {"items": []}

    # Rebuild Telegram auto-published entries on every run so improved quality
    # rules can retract earlier false positives instead of preserving them forever.
    curated = {
        item.get("registration_url"): item
        for item in existing.get("items", [])
        if item.get("registration_url")
        and item.get("source_type") != "official_telegram_auto_published"
    }
    found, errors = {}, []
    cutoff = datetime.now(timezone.utc) - timedelta(days=120)

    for source_name, base in SOURCES:
        source_errors = []
        try:
            home, content_type = fetch(base)
            if not home:
                raise ValueError("Homepage returned unsupported content type: " + content_type)

            # Publisher-operated Persian RSS feeds are used instead of Google's
            # personal/non-commercial News RSS endpoint.
            if (source_name in {name for name, _ in RSS_NEWS_SOURCES}
                    or any(feed_type in content_type for feed_type in FEED_TYPES)):
                entries = parse_feed(home, base)
                print(f"RSS source {source_name}: content_type={content_type}; parsed_entries={len(entries)}; body_chars={len(home)}")
                if not entries:
                    source_errors.append("RSS feed parsed zero entries (content-type: " + content_type[:60] + ")")
                for entry in entries:
                    target = entry["url"].split("#")[0]
                    title = norm(entry.get("title", ""))
                    body = norm(re.sub(r"<[^>]+>", " ", entry.get("summary", "")))
                    published = entry.get("published")
                    if (not trusted_https(target) or target in curated or target in found
                            or len(title) < 12 or len(title) > 220
                            or not any(norm(word) in norm(title) for word in NEWS_KEYWORDS)
                            or not published):
                        continue
                    try:
                        published_dt = datetime.fromisoformat(published.replace("Z", "+00:00"))
                        if published_dt.tzinfo is None:
                            published_dt = published_dt.replace(tzinfo=timezone.utc)
                    except (TypeError, ValueError):
                        continue
                    if published_dt < datetime.now(timezone.utc) - timedelta(days=30):
                        continue
                    category = category_for(title, body)
                    if category not in AUTO_PUBLISH_CATEGORIES:
                        continue
                    if category == "مناقصات و مزایدات" and not any(term in norm(title + " " + body) for term in ("شیراز", "استان فارس", "فارس")):
                        continue
                    if "تعطیلی مدارس" in norm(title) and not any(term in norm(title + " " + body) for term in ("شیراز", "استان فارس", "فارس")):
                        continue
                    found[target] = {
                        "id": "auto-" + hashlib.sha256(target.encode()).hexdigest()[:16],
                        "title": title,
                        "summary": body[:240],
                        "category": category,
                        "status": "خبر تازه",
                        "published_at": published_dt.astimezone(timezone.utc).isoformat(),
                        "deadline_at": extract_deadline(title + " " + body),
                        "source_name": source_name,
                        "source_url": base,
                        "registration_url": target,
                        "source_type": "rss_news_auto_published",
                        "review_required": False,
                        "is_active": True,
                        "checked_at": datetime.now(timezone.utc).isoformat()
                    }
                if not entries:
                    source_errors.append("RSS feed returned no entries")
                continue

            parser = AnchorParser()
            parser.feed(home)
            feed_urls = [urljoin(base, u) for u in parser.feed_links if u]
            # Telegram channel previews are HTML pages, not RSS endpoints.
            if urlparse(base).hostname != "t.me":
                feed_urls.extend(urljoin(base, p) for p in ("/rss.xml", "/feed", "/rss"))
            feed_seen = set()
            for feed_url in feed_urls[:2]:
                if feed_url in feed_seen or not trusted_https(feed_url):
                    continue
                feed_seen.add(feed_url)
                try:
                    feed_doc, _ = fetch(feed_url)
                    for entry in parse_feed(feed_doc, base):
                        target = entry["url"].split("#")[0]
                        title = entry["title"]
                        published = entry["published"]
                        if (not trusted_https(target) or target in curated or target in found
                                or len(title) < 12 or len(title) > 220
                                or not any(norm(w) in title for w in KEYWORDS)
                                or not published or datetime.fromisoformat(published) < cutoff):
                            continue
                        body = entry["summary"]
                        category = category_for(title, body)
                        if category not in AUTO_PUBLISH_CATEGORIES:
                            continue
                        found[target] = {
                            "id": "auto-" + hashlib.sha256(target.encode()).hexdigest()[:16],
                            "title": title,
                            "summary": body[:360],
                            "category": category,
                            "status": "اطلاع‌رسانی",
                            "published_at": published,
                            "deadline_at": extract_deadline(title + " " + body),
                            "source_name": source_name,
                            "source_url": base,
                            "registration_url": target,
                            "source_type": "official_rss_auto_published",
                            "review_required": False,
                            "is_active": True,
                            "checked_at": datetime.now(timezone.utc).isoformat()
                        }
                except Exception as exc:
                    source_errors.append("feed " + urlparse(feed_url).path + ": " + str(exc)[:100])

            if urlparse(base).hostname == "t.me":
                telegram_parser = TelegramMessageParser()
                telegram_parser.feed(home)
                for post in telegram_parser.messages:
                    target = post["url"].split("#")[0]
                    title = post["title"]
                    published = post["published"]
                    try:
                        parsed_date = datetime.fromisoformat(published.replace("Z", "+00:00"))
                        if parsed_date.tzinfo is None:
                            parsed_date = parsed_date.replace(tzinfo=timezone.utc)
                        published = parsed_date.astimezone(timezone.utc).isoformat()
                    except ValueError:
                        continue
                    body = post["summary"]
                    # Publish only actionable employer/insured-service notices.
                    # General statistics, political posts, pension-credit promotions,
                    # and broad policy commentary stay out of the public feed.
                    social_terms = (
                        "حق بیمه", "بخشودگی جرایم", "جرایم بیمه",
                        "دستمزد مقطوع", "سهم یک درهزار", "سهم یک در هزار",
                        "سامانه خدمات غیرحضوری", "قطعی برنامه ریزی شده",
                        "قطع برنامه ریزی شده سامانه", "مهلت ثبت",
                        "ثبت نام بیمه", "ثبت‌نام بیمه", "تمدید بیمه",
                        "فراخوان استخدام", "آزمون استخدامی",
                        "لیست هوشمند", "پرداخت حق بیمه"
                    )
                    normalized_body = norm(body)
                    if (not trusted_https(target) or target in curated or target in found
                            or len(title) < 12
                            or not any(term in normalized_body for term in social_terms)
                            or datetime.fromisoformat(published) < cutoff):
                        continue
                    category = "تأمین اجتماعی"
                    if category not in AUTO_PUBLISH_CATEGORIES:
                        continue
                    found[target] = {
                        "id": "auto-" + hashlib.sha256(target.encode()).hexdigest()[:16],
                        "title": title,
                        "summary": body[:360],
                        "category": category,
                        "status": "اطلاع‌رسانی",
                        "published_at": published,
                        "deadline_at": extract_deadline(title + " " + body),
                        "source_name": source_name,
                        "source_url": base,
                        "registration_url": target,
                        "source_type": "official_telegram_auto_published",
                        "review_required": False,
                        "is_active": True,
                        "checked_at": datetime.now(timezone.utc).isoformat()
                    }

            candidate_anchors = []
            for anchor in parser.links:
                title = norm(anchor["text"])
                if len(title) < 12 or len(title) > 220:
                    continue
                if not any(norm(word) in title for word in KEYWORDS):
                    continue
                candidate_url = urljoin(base, anchor["href"]).split("#")[0]
                if not trusted_https(candidate_url):
                    continue
                candidate_anchors.append(anchor)

            for anchor in candidate_anchors[:MAX_DETAIL_LINKS_PER_SOURCE]:
                title = norm(anchor["text"])
                target = urljoin(base, anchor["href"]).split("#")[0]
                if not trusted_https(target) or target.rstrip("/") == base.rstrip("/"):
                    continue
                if any(part in urlparse(target).path.lower() for part in ("/tag/", "/category/", "/login", "/search")):
                    continue
                if target in curated or target in found:
                    continue
                try:
                    detail, _ = fetch(target)
                except Exception as exc:
                    source_errors.append("detail " + urlparse(target).path[:45] + ": " + str(exc)[:80])
                    continue
                if not detail:
                    source_errors.append("detail " + urlparse(target).path[:45] + ": empty or unsupported response")
                    continue
                detail_parser = AnchorParser()
                detail_parser.feed(detail)
                detail_text = norm(" ".join(detail_parser.texts))
                if not any(norm(word) in (title + " " + detail_text) for word in KEYWORDS):
                    continue
                published = explicit_date(detail)
                if not published or datetime.fromisoformat(published) < cutoff:
                    continue
                category = category_for(title, detail_text)
                if category not in AUTO_PUBLISH_CATEGORIES:
                    continue
                found[target] = {
                    "id": "auto-" + hashlib.sha256(target.encode()).hexdigest()[:16],
                    "title": title,
                    "summary": detail_text[:360],
                    "category": category,
                    "status": "اطلاع‌رسانی",
                    "published_at": published,
                    "deadline_at": extract_deadline(title + " " + body),
                    "source_name": source_name,
                    "source_url": base,
                    "registration_url": target,
                    "source_type": "official_html_auto_published",
                    "review_required": False,
                    "is_active": True,
                    "checked_at": datetime.now(timezone.utc).isoformat()
                }
                time.sleep(0.2)
            if source_errors:
                errors.append({"source": source_name, "error": " | ".join(source_errors)[:180]})
        except Exception as exc:
            errors.append({"source": source_name, "error": str(exc)[:180]})

    merged = dict(curated)
    for url, item in found.items():
        merged.setdefault(url, item)
    items = [item for item in merged.values() if is_active_registration(item) or is_active_setad_procurement(item) or is_recent_rss_news(item)]
    for item in items:
        if item.get("source_type") == "setad_public_api":
            item["status"] = "مهلت فعال • " + item.get("procurement_type", "")
        elif item.get("source_type") == "rss_news_auto_published":
            item["status"] = "خبر تازه"
        else:
            item["status"] = "ثبت‌نام فعال"
        item["is_active"] = True
    items = sorted(items, key=lambda item: item.get("deadline_at") or "")[:100]
    payload = {
        "updated_at": datetime.now(timezone.utc).isoformat(),
        "method": "publisher-rss-and-trusted-official-active-registration-and-shiraz-setad-procurement",
        "items": items,
        "source_errors": errors
    }
    OUTPUT.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Preserved {len(curated)} curated items; discovered {len(found)} candidates; active registrations published {len(items)}; {len(errors)} source errors; {REQUEST_COUNT}/{MAX_HTTP_REQUESTS} HTTP attempts used.")

if __name__ == "__main__":
    main()
