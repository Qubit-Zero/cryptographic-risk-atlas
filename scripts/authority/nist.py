"""Read a single publisher file from stdin. Return structural field digests only."""

import hashlib
import io
import json
import re
import sys
import zipfile
import xml.etree.ElementTree as ET
from html.parser import HTMLParser


def field(value):
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def clean(value):
    return " ".join(value.split())


class Landing(HTMLParser):
    """Exclude shared site navigation and keep the publication's own notices."""

    def __init__(self):
        super().__init__()
        self.block = ""
        self.hidden = None
        self.done = False
        self.position = 0
        self.table = self.row = self.column = 0
        self.parts = []
        self.units = {}
        self.links = set()
        self.publications = set()
        self.project_links = set()
        self.headings = 0
        self.identity = None

    def flush(self):
        value = clean("".join(self.parts))
        self.parts = []
        if not value or not self.block:
            return
        name = self.block
        if name in self.units:
            self.position += 1
            name += "/" + str(self.position)
        self.units[name] = field(value)

    def handle_starttag(self, tag, attrs):
        if self.done or self.hidden:
            return
        if tag in ("script", "style", "noscript", "svg", "nav"):
            self.hidden = tag
            return
        values = dict(attrs)
        if tag == "div" and "page-social-buttons" in (values.get("class") or "").split():
            self.hidden = tag
            return
        key = values.get("id") or ""
        if tag == "meta" and values.get("name") == "og:url":
            self.identity = values.get("content")
        if tag == "h1":
            self.headings += 1
        if key == "pub-header-display-container" or tag == "h1" or key.startswith("pub-"):
            self.flush()
            self.block = key or "title"
        if not self.block:
            return
        if tag == "footer" or key in ("footer", "footer-container", "page-footer"):
            self.flush()
            self.done = True
            return
        if tag == "a" and values.get("href"):
            href = values["href"].strip()
            # Record publication identifiers for review without following links.
            publication = re.fullmatch(
                r"(?:https://csrc\.nist\.gov)?(/pubs/(?:sp|fips|ir|cswp)/[a-z0-9/-]{1,130}/"
                r"(?:final|ipd|[a-z0-9]{1,6}pd))/?(?:[?#].*)?", href, re.I)
            if publication:
                self.publications.add(publication.group(1).lower())
            # Only list original CSRC paths for human review. This never
            # expands the set of hosts or follows publisher-provided links.
            project = re.fullmatch(
                r"(?:https://csrc\.nist\.gov)?(/(?:projects/|news/[0-9]{4}/)[a-z0-9-]{1,130}"
                r"(?:/[a-z0-9-]{1,100})?)/?(?:[?#].*)?", href, re.I)
            if project and re.search(r"crypt|quantum|pqc|transition|algorithm|signature|key-establishment",
                                     project.group(1), re.I):
                self.project_links.add(project.group(1))
            # Per-request email obfuscation fragments vary even within a single
            # day. Keep the endpoint and surrounding text, including notices.
            if re.fullmatch(r"/cdn-cgi/l/email-protection#[0-9a-fA-F]+", href):
                href = href.split("#", 1)[0]
            if re.search(r"\.(?:xlsx|pdf)(?:$|[?#])", href, re.I) and (
                    key == "pub-local-download-link" or
                    re.search(r"potential[-_ ]?updates|errata|correction|change[-_]notice", href, re.I)):
                self.links.add(href)
            self.parts += [" ", href, " "]
        if tag == "table":
            self.table += 1
            self.row = 0
        elif tag == "tr":
            self.row += 1
            self.column = 0
        elif tag in ("td", "th"):
            self.flush()
            self.column += 1
            self.block = f"table {self.table}/row {self.row}/column {self.column}"
        elif tag in ("p", "ul", "li", "h2", "h3", "h4", "br"):
            self.flush()
            if key or not self.block.startswith("pub-"):
                self.block = key or tag

    def handle_endtag(self, tag):
        if tag == self.hidden:
            self.hidden = None
        elif not self.hidden and tag in ("tr", "td", "th", "p", "h1", "li", "h2", "h3"):
            self.flush()

    def handle_data(self, data):
        if self.block and not self.hidden and not self.done:
            self.parts.append(data)


def landing(data):
    page = Landing()
    page.feed(data.decode("utf-8-sig"))
    page.close()
    page.flush()
    if not page.headings or len(page.units) < 3:
        raise ValueError("Missing NIST page content")
    return {"units": page.units, "links": sorted(page.links), "identity": page.identity,
            "publications": sorted(page.publications), "projectLinks": sorted(page.project_links)}


def sheet(data):
    # XML only. Never open external links or evaluate spreadsheet formulas.
    units = {}
    with zipfile.ZipFile(io.BytesIO(data)) as book:
        names = book.namelist()
        if len(names) != len(set(names)) or len(names) > 2500 or sum(
                x.file_size for x in book.infolist()) > 48 * 1024 * 1024:
            raise ValueError("Invalid workbook size or duplicate member")

        def parse(name):
            raw = book.read(name)
            if re.search(rb"<!DOCTYPE|<!ENTITY", raw, re.I):
                raise ValueError("Unexpected workbook declaration")
            return ET.fromstring(raw)

        strings = []
        if "xl/sharedStrings.xml" in names:
            strings = ["".join(x.itertext()) for x in parse("xl/sharedStrings.xml").findall("{*}si")]
        for path in sorted(names):
            if not re.fullmatch(r"xl/worksheets/sheet\d+\.xml", path):
                continue
            for cell in parse(path).iterfind(".//{*}c"):
                address = cell.get("r", "")
                if not re.fullmatch(r"[A-Z]+\d+", address):
                    raise ValueError("Unresolved cell")
                kind = cell.get("t", "n")
                value = cell.findtext("{*}v", "")
                formula = cell.findtext("{*}f", "")
                if kind == "s":
                    if not value.isdecimal():
                        raise ValueError("Missing shared string")
                    value = strings[int(value)]
                if kind == "inlineStr":
                    value = "".join(t.text or "" for t in cell.iterfind(".//{*}t"))
                if not value and not formula:
                    continue
                key = path.split("/")[-1][:-4] + "/" + address
                if key in units:
                    raise ValueError("Repeated cell")
                units[key] = field(json.dumps([kind, value, formula, cell.get("s")]))
        if not units:
            raise ValueError("No worksheet values")
        for name in ["xl/workbook.xml", "xl/styles.xml"]:
            if name in names:
                units[name] = field(ET.tostring(parse(name), encoding="unicode"))
    return {"units": units}


def pdf(data):
    if not data.startswith(b"%PDF") or b"%%EOF" not in data[-2048:]:
        raise ValueError("Unrecognized or incomplete PDF")
    import pdfplumber

    units, uncertain = {}, []
    with pdfplumber.open(io.BytesIO(data)) as document:
        if not 1 <= len(document.pages) <= 1000:
            raise ValueError("Unexpected PDF page count")
        for number, page in enumerate(document.pages, 1):
            base = f"page {number}"
            rows = []
            for word in page.extract_words():
                y = word["top"]
                if not rows or abs(rows[-1][0] - y) > 3:
                    rows.append((y, []))
                rows[-1][1].append(word["text"])
            if not rows and page.images:
                if page.width > 2400 or page.height > 2400:
                    raise ValueError("Oversized scanned page")
                image = io.BytesIO()
                page.to_image(resolution=96).save(image, format="PNG", quantize=False)
                units[f"{base}/image"] = hashlib.sha256(image.getvalue()).hexdigest()
                uncertain.append(number)
            for n, (_, words) in enumerate(rows, 1):
                units[f"{base}/line {n}"] = field(" ".join(words))
            # Unruled tables and footnotes remain covered by text lines.
            if 4 <= len(page.edges) <= 1200:
                for t, table in enumerate(page.extract_tables(), 1):
                    for r, row in enumerate(table, 1):
                        for c, value in enumerate(row, 1):
                            if value is not None:
                                units[f"{base}/table {t}/row {r}/column {c}"] = field(value)
            page.close()
    if not units and not uncertain:
        raise ValueError("No PDF text or images")
    return {"units": units, "imagePages": uncertain}


if __name__ == "__main__":
    try:
        parser = {"pdf": pdf, "html": landing, "xlsx": sheet}[sys.argv[1]]
        print(json.dumps(parser(sys.stdin.buffer.read()), separators=(",", ":")))
    except Exception as exc:
        sys.exit(type(exc).__name__ + ": " + str(exc)[:150])
