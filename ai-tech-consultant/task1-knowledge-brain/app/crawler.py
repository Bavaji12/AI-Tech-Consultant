import hashlib
import html
import ipaddress
import re
import socket
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from typing import Any, Dict, List, Optional, Tuple

ALLOWED_HOSTS = {
    "support.brilliantdirectories.com",
    "brilliantdirectories.com",
    "www.brilliantdirectories.com",
    "cdn.freshdesk.com",
    "s3.amazonaws.com",
}

IGNORED_IMAGE_PATTERNS = (
    "countdownmail",
    "black-friday",
    "cyber-monday",
    "brilliant-directories-logo.svg",
    "pixel",
    "spacer",
    "favicon",
)


def is_safe_public_url(url: str, allowed_hosts: Optional[set] = None) -> bool:
    try:
        parsed = urllib.parse.urlparse(url)
        if parsed.scheme not in ("http", "https"):
            return False
        host = (parsed.hostname or "").lower()
        if not host or host in ("localhost", "127.0.0.1", "0.0.0.0", "169.254.169.254"):
            return False
        if allowed_hosts and host not in allowed_hosts:
            return False
        try:
            ip = ipaddress.ip_address(host)
            if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
                return False
        except ValueError:
            try:
                resolved = socket.gethostbyname(host)
                ip = ipaddress.ip_address(resolved)
                if ip.is_private or ip.is_loopback or ip.is_link_local or ip.is_reserved:
                    return False
            except Exception:
                # Allow domain check even if offline during unit tests when host is explicitly allowlisted
                if not allowed_hosts or host not in allowed_hosts:
                    return False
        return True
    except Exception:
        return False


class _ArticleHTMLParser(HTMLParser):
    """Extracts title, category, headings, prose, tables, and article screenshots."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.in_title_h1 = False
        self.title = ""
        self.in_breadcrumb = False
        self.breadcrumbs: List[str] = []

        self.article_depth = 0
        self.skip_depth = 0
        self.current_heading_tag: Optional[str] = None
        self.current_heading_buf: List[str] = []
        self.last_heading = "Overview"

        self.headings: List[str] = []
        self.sections: List[Dict[str, str]] = []
        self._buf: List[str] = []

        self.in_table = False
        self.in_row = False
        self.in_cell = False
        self.current_table: List[List[str]] = []
        self.current_row: List[str] = []
        self.current_cell_buf: List[str] = []
        self.tables: List[Dict[str, Any]] = []

        self.screenshots: List[Dict[str, str]] = []

    def _flush_section(self) -> None:
        text = re.sub(r"\s+", " ", " ".join(self._buf)).strip()
        if text:
            self.sections.append({"heading": self.last_heading, "text": text})
        self._buf = []

    def handle_starttag(self, tag: str, attrs: List[Tuple[str, Optional[str]]]) -> None:
        attr_map = {k.lower(): (v or "") for k, v in attrs}
        cls = attr_map.get("class", "")

        if tag in ("script", "style", "noscript", "svg"):
            self.skip_depth += 1
            return

        if tag == "h1" and ("post-title" in cls or not self.title):
            self.in_title_h1 = True
            return

        if "breadcrumb" in cls:
            self.in_breadcrumb = True

        if tag in ("article", "div", "section") and (
            "article-body" in cls or "article__body" in cls or tag == "article"
        ):
            self.article_depth += 1

        if self.article_depth > 0 and self.skip_depth == 0:
            if tag in ("h2", "h3", "h4"):
                self._flush_section()
                self.current_heading_tag = tag
                self.current_heading_buf = []
            elif tag == "table":
                self._flush_section()
                self.in_table = True
                self.current_table = []
            elif self.in_table and tag == "tr":
                self.in_row = True
                self.current_row = []
            elif self.in_row and tag in ("th", "td"):
                self.in_cell = True
                self.current_cell_buf = []
            elif tag == "img":
                src = attr_map.get("src") or attr_map.get("data-src") or ""
                alt = attr_map.get("alt", "").strip()
                if src and not any(p in src.lower() for p in IGNORED_IMAGE_PATTERNS):
                    if src.startswith("//"):
                        src = "https:" + src
                    elif src.startswith("/"):
                        src = "https://support.brilliantdirectories.com" + src
                    self.screenshots.append(
                        {
                            "url": src,
                            "alt": alt or f"Screenshot in section: {self.last_heading}",
                            "section": self.last_heading,
                        }
                    )
            elif tag in ("p", "li", "br"):
                self._buf.append("\n")

    def handle_endtag(self, tag: str) -> None:
        if tag in ("script", "style", "noscript", "svg") and self.skip_depth > 0:
            self.skip_depth -= 1
            return

        if tag == "h1" and self.in_title_h1:
            self.in_title_h1 = False
            return

        if self.in_breadcrumb and tag in ("nav", "ol", "ul"):
            self.in_breadcrumb = False

        if self.article_depth > 0 and self.skip_depth == 0:
            if self.current_heading_tag == tag:
                heading = re.sub(r"\s+", " ", "".join(self.current_heading_buf)).strip()
                if heading:
                    self.last_heading = heading
                    self.headings.append(heading)
                self.current_heading_tag = None
                self.current_heading_buf = []
            elif self.in_cell and tag in ("th", "td"):
                cell_text = re.sub(r"\s+", " ", "".join(self.current_cell_buf)).strip()
                self.current_row.append(cell_text)
                self.in_cell = False
            elif self.in_row and tag == "tr":
                if any(self.current_row):
                    self.current_table.append(self.current_row)
                self.in_row = False
            elif self.in_table and tag == "table":
                if self.current_table:
                    self.tables.append(
                        {
                            "section": self.last_heading,
                            "rows": self.current_table,
                            "markdown": table_to_markdown(self.current_table),
                        }
                    )
                self.in_table = False
            elif tag in ("article", "div", "section"):
                if tag == "article":
                    self._flush_section()
                    self.article_depth = max(0, self.article_depth - 1)

    def handle_data(self, data: str) -> None:
        if self.skip_depth > 0:
            return
        if self.in_title_h1:
            self.title += data
        if self.in_breadcrumb:
            cleaned = data.strip()
            if cleaned and cleaned not in (">", "/", "Home", "Solutions"):
                self.breadcrumbs.append(cleaned)
        if self.article_depth > 0:
            if self.current_heading_tag:
                self.current_heading_buf.append(data)
            elif self.in_cell:
                self.current_cell_buf.append(data)
            elif not self.in_table:
                self._buf.append(data)


def table_to_markdown(rows: List[List[str]]) -> str:
    if not rows:
        return ""
    width = max(len(r) for r in rows)
    normalized = [r + [""] * (width - len(r)) for r in rows]
    header = "| " + " | ".join(normalized[0]) + " |"
    sep = "| " + " | ".join(["---"] * width) + " |"
    body = ["| " + " | ".join(r) + " |" for r in normalized[1:]]
    return "\n".join([header, sep, *body])


def parse_article_html(raw_html: str, url: str) -> Dict[str, Any]:
    parser = _ArticleHTMLParser()
    parser.feed(raw_html)
    parser._flush_section()

    # Fallback if <article> wrapper wasn't matched directly
    if not parser.sections:
        body_match = re.search(
            r'<div[^>]*class=["\'][^"\']*article-body[^"\']*["\'][^>]*>(.*?)</div>',
            raw_html,
            re.S | re.I,
        )
        if body_match:
            text = re.sub(r"<[^>]+>", " ", body_match.group(1))
            text = re.sub(r"\s+", " ", html.unescape(text)).strip()
            if text:
                parser.sections.append({"heading": "Overview", "text": text})

    title = re.sub(r"\s+", " ", parser.title).strip()
    if not title:
        m = re.search(r"<title[^>]*>(.*?)</title>", raw_html, re.S | re.I)
        title = re.sub(r"\s+", " ", html.unescape(m.group(1))).strip() if m else url.split("/")[-1]
        title = title.split(" : ")[0].strip()

    category = parser.breadcrumbs[0] if parser.breadcrumbs else "Brilliant Directories Docs"
    content_text = "\n\n".join(
        f"## {s['heading']}\n{s['text']}" for s in parser.sections if s.get("text")
    ).strip()

    # Deduplicate screenshots
    seen_imgs = set()
    unique_screenshots = []
    for img in parser.screenshots:
        if img["url"] not in seen_imgs:
            seen_imgs.add(img["url"])
            unique_screenshots.append(img)

    digest_payload = f"{title}|{content_text}|{len(parser.tables)}|{len(unique_screenshots)}"
    content_hash = hashlib.sha256(digest_payload.encode("utf-8")).hexdigest()

    return {
        "url": url,
        "title": title,
        "category": category,
        "content_text": content_text,
        "sections": parser.sections,
        "headings": parser.headings,
        "tables": parser.tables,
        "screenshots": unique_screenshots[:10],
        "content_hash": content_hash,
    }


def fetch_sitemap_article_urls(
    sitemap_url: str = "https://support.brilliantdirectories.com/support/sitemap.xml",
    limit: Optional[int] = None,
) -> List[str]:
    if not is_safe_public_url(sitemap_url, {"support.brilliantdirectories.com"}):
        raise ValueError(f"Blocked untrusted sitemap URL: {sitemap_url}")
    req = urllib.request.Request(sitemap_url, headers={"User-Agent": "AITechConsultant-Bot/1.0"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        xml_bytes = resp.read()
    root = ET.fromstring(xml_bytes)
    urls = [
        el.text.strip()
        for el in root.iter()
        if el.tag.endswith("loc") and el.text and "/support/solutions/articles/" in el.text
    ]
    return urls[:limit] if limit else urls


def fetch_and_parse_article(url: str) -> Dict[str, Any]:
    if not is_safe_public_url(url, {"support.brilliantdirectories.com"}):
        raise ValueError(f"Blocked untrusted article URL: {url}")
    req = urllib.request.Request(url, headers={"User-Agent": "AITechConsultant-Bot/1.0"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        raw_html = resp.read().decode("utf-8", "ignore")
    return parse_article_html(raw_html, url)
