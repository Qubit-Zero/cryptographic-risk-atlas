"""Cross-check the three NIST table representations. Return fingerprints only."""

import csv
import hashlib
import io
import json
import sys
from datetime import date, timedelta
from html.parser import HTMLParser

HEADER = ("Function", "Algorithm", "Parameters", "Use", "Through 2027", "2028–2032",
          "2033 and later", "Conditions and notes", "Source", "Specified in")
USES = {
    "encrypt": "Encryption", "decrypt": "Decryption", "encrypt decrypt": "Encryption and decryption",
    "sign": "Signing", "verify": "Verifying", "apply": "Other protection", "process": "Other processing",
    "ke-initiate": "New key establishment", "ke-recompute": "Recomputing keys",
    "sign apply": "Signing and other protection", "verify process": "Verifying and other processing",
    "derive": "Key derivation", "rederive": "Re-deriving keys",
    "derive rederive": "Key derivation and re-deriving keys",
    "mac-generate": "MAC generation", "mac-verify": "MAC verification",
    "mac-generate mac-verify": "MAC generation and MAC verification",
    "generate": "Random bit generation", "wrap": "Wrapping", "unwrap": "Unwrapping",
}
LABELS = {"safe-prime": "Safe-prime group", "FIPS 186-type": "FIPS 186-type parameters",
          "edwards25519": "Ed25519", "edwards448": "Ed448"}


def check(test, message):
    if not test:
        raise ValueError(message)


def compact(value):
    return " ".join(value.split())


def canonical(value):
    return json.dumps(value, sort_keys=True, ensure_ascii=False, separators=(",", ":"))


def digest(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()


def unique(pairs):
    obj = dict(pairs)
    check(len(obj) == len(pairs), "Duplicate key in NIST data")
    return obj


class Table(HTMLParser):
    """Expand group and row spans without using presentation order as an ID."""

    def __init__(self):
        super().__init__()
        self.rows = {}
        self.qualifiers = {}
        self.group = []
        self.timeline = self.cell = self.skip = None
        self.params = self.use = ""
        self.refs = set()
        self.identity = None

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        kind = attrs.get("class")
        if tag == "meta" and attrs.get("name") == "og:url":
            self.identity = attrs.get("content")
        if tag == "a":
            self.refs.add(attrs.get("href", ""))
        if tag == "tbody" and kind == "rec":
            self.group = attrs["data-rids"].split()
            self.params = ""
        if tag == "tr" and self.group and "data-tl" in attrs:
            self.timeline = attrs["data-tl"]
            self.use = ""
            self.status = []
            self.qualifier = ""
        if tag == "td" and self.timeline and "st" in (kind or "").split():
            self.cell = "status"
            self.span = int(attrs.get("colspan", 1))
            check(1 <= self.span <= 3, "Invalid NIST status column span")
            self.parts = []
        if self.timeline and tag == "th" and kind in ("use", "par"):
            self.cell = kind
            self.parts = []
        if self.cell and tag == "span" and kind == "str":
            self.skip = tag

    def handle_data(self, value):
        if self.cell and not self.skip:
            self.parts.append(value)

    def handle_endtag(self, tag):
        if tag == self.skip:
            self.skip = None
        if tag == "td" and self.cell == "status":
            self.status.extend([compact(" ".join(self.parts))] * self.span)
            self.cell = None
        if tag == "th" and self.cell:
            value = compact("".join(self.parts))
            if self.cell == "use":
                # The first text node is followed by an optional help button and notes.
                self.use = compact(self.parts[0])
                self.qualifier = compact(" ".join(self.parts[1:]))
            else:
                self.params = "" if value == "All" else value
            self.cell = None
        if tag == "tr" and self.timeline:
            check(self.use, "Missing NIST use")
            for record in self.group:
                key = (record, self.params, self.use)
                check(key not in self.rows, "Duplicate NIST HTML timeline")
                self.rows[key] = self.timeline, self.status
                self.qualifiers[key] = self.qualifier
            self.timeline = None
        if tag == "tbody":
            self.group = []


def csv_rows(text):
    reader = csv.reader(io.StringIO(text.lstrip("\ufeff"), newline=""), strict=True)
    check(tuple(next(reader)) == HEADER, "Unknown NIST export periods")
    rows = {}
    for row in reader:
        key = tuple(row[1:4])
        check(len(row) == len(HEADER) and key not in rows and row[0] and row[1], "Invalid NIST CSV row")
        rows[key] = row
    return rows


def periods(timeline, terms):
    check("from" not in timeline[0] and "until" not in timeline[-1], "Incomplete NIST timeline")
    for left, right in zip(timeline, timeline[1:]):
        end = date.fromisoformat(left["until"])
        check(end + timedelta(days=1) == date.fromisoformat(right["from"]), "NIST timeline gap or overlap")
        check(left.get("from", "") <= left["until"], "Reversed NIST interval")
    changes = {t["from"]: terms[t["status"]] for t in timeline[1:]}
    check(all("2028" <= start[:4] <= "2033" and start[4:] == "-01-01" for start in changes)
          and sum("2028" < start[:4] < "2033" for start in changes) <= 1,
          "Review new NIST CSV period boundaries")
    first = terms[timeline[0]["status"]]
    middle = changes.get("2028-01-01", first)
    end = middle
    for start in changes:
        if "2028" < start[:4] < "2033":
            cutoff = "Dec. 31, " + str(int(start[:4]) - 1)
            end = changes[start]
            middle += " through " + cutoff + "; " + end + " after " + cutoff
    return [first, middle, changes.get("2033-01-01", end)]


def visible_periods(cells):
    first, middle, end = cells
    if "; " in middle:
        left, right = middle.split("; ")
        year = int(left[-4:])
        middle = left.replace("Dec. 31, ", "") + " " + right.split(" after ")[0] + " from " + str(year + 1)
    return [first, middle, end]


def display_parameter(name, value):
    if isinstance(value, list):
        return ", ".join(LABELS.get(v, v) for v in value)
    signs = {"gte": "≥", "lt": "<"}
    pieces = [sign + " " + format(value[k], "," if name == "domain_size" else "")
              for k, sign in signs.items() if k in value]
    check(len(pieces) == len(value) and pieces, "Unknown NIST bound")
    return " and ".join(pieces) + ("" if name == "domain_size" else " bits")


def display_rows(record, labels):
    # The publisher merges curve lists and two block ciphers for display.
    # Keep the separate source rules and require identical displayed periods.
    grouped = {}
    for rule in record["status"]:
        params = rule.get("parameters", {})
        uses = " ".join(rule["uses"])
        if record["id"] == "ecb" and uses == "other-use":
            check(params == {"block_cipher": ["AES"]} and rule["timeline"] == [{"status": "acceptable"}],
                  "Review the ECB other-use exception")
            continue
        use = "All uses" if len(record["status"]) == 1 else USES[uses]
        check(params.keys() <= labels.keys(), "Unknown NIST parameter")
        if record["id"] == "key-encryption":
            params = {}
        if record["id"] in ("ecdh", "ecmqv") and "curve" in params:
            if "P-224" in params["curve"] or "K-233" in params["curve"]:
                params = {"curve": ["P-224", "P-256", "K-233", "K-283", "B-233", "B-283"]}
        if record["id"] == "ecdsa" and set(params.get("curve", [])) == {"K-233", "K-283", "B-233", "B-283"}:
            params = {"curve": ["K-233", "K-283", "B-233", "B-283"]}
        display = "; ".join(label + ": " + display_parameter(k, params[k])
                            for k, label in labels.items() if k in params)
        if not display and record.get("parameters"):
            display = "All"
        grouped.setdefault((display, use), []).append(rule)
    for (display, use), rules in grouped.items():
        if record["id"] == "key-encryption":
            check(sorted(r["parameters"]["block_cipher"] for r in rules) == [["AES"], ["TDEA"]],
                  "Incomplete key encryption group")
        elif record["id"] in ("ecdh", "ecmqv") and "P-224" in display:
            curves = [v for r in rules for v in r["parameters"]["curve"]]
            check(sorted(curves) == sorted(display.split(": ")[1].split(", ")), "Incomplete ECDH or MQV group")
        else:
            check(len(rules) == 1, "Unexpected NIST display merge")
        yield display, use, rules


def compare(bundle):
    catalog = json.loads(bundle["json"], object_pairs_hook=unique)
    today = date.fromisoformat(bundle["date"]).isoformat()
    terms = unique([(x["id"], x["label"]) for x in catalog["status_terms"]["terms"]])
    labels = unique([(x["id"], x["label"]) for x in catalog["parameters"]])
    records = unique([(x["id"], x) for x in catalog.pop("records")])
    check(records and len({x["name"] for x in records.values()}) == len(records), "Missing or duplicate algorithm")
    page = Table()
    page.feed(bundle["html"])
    page.close()
    check(page.identity == bundle["url"] and set(bundle["links"]) <= page.refs,
          "Missing NIST timeline identity or download")
    rows = csv_rows(bundle["csv"])
    subset = csv_rows(bundle["filtered"])
    check({key: row for key, row in rows.items() if any(x != "Acceptable" for x in row[4:7])} == subset,
          "NIST filtered CSV disagrees with full CSV")
    csv_units, html_units, filtered, active = {}, {}, {}, {}
    units = {"catalog": digest(catalog)}
    for rid, record in records.items():
        units["record/" + rid] = digest({k: v for k, v in record.items() if k != "status"})
        for rule in record["status"]:
            key = rid + "/" + "+".join(sorted(rule["uses"])) + "/" + canonical(rule.get("parameters", {}))
            check("rule/" + key not in units, "Duplicate NIST operation")
            units["rule/" + key] = digest(rule)
        for display, use, rules in display_rows(record, labels):
            row = rows.pop((record["name"], display, use), None)
            check(row, "Missing NIST CSV operation for " + rid)
            param = "" if display == "All" else display.replace(": ", "").replace("; ", "")
            actual = page.rows.pop((rid, param, use), None)
            for rule in rules:
                path = ";".join(",".join([x["status"], x.get("from", ""), x.get("until", "")])
                                for x in rule["timeline"])
                cells = periods(rule["timeline"], terms)
                check((path, visible_periods(cells)) == actual and row[4:7] == cells,
                      "NIST status mismatch for " + rid)
                for item in record.get("conditions", []) + rule.get("conditions", []):
                    check(compact(item["text"]) in compact(row[7]), "NIST condition missing for " + rid)
            if rid == "ecb":
                check("other uses" in row[7] and "explicitly permit" in row[7], "Missing ECB exception")
            key = rid + "/" + use + "/" + display
            # Merged rules have already been checked against the same path.
            active[key] = next(t["status"] for t in rules[0]["timeline"]
                               if t.get("from", "") <= today <= t.get("until", "9999-12-31"))
            csv_units[key] = digest(row)
            html_units[key] = digest([actual, page.qualifiers[(rid, param, use)]])
            if (record["name"], display, use) in subset:
                filtered[key] = csv_units[key]
    check(not rows and not page.rows and csv_units, "Inconsistent NIST row inventory")
    return {"units": units, "active": active, "html": html_units, "csv": csv_units,
            "filtered": filtered}


if __name__ == "__main__":
    try:
        sys.stdout.buffer.write(canonical(compare(json.load(sys.stdin.buffer))).encode("utf-8"))
    except Exception as exc:
        sys.exit(type(exc).__name__ + ": " + str(exc)[:140])
