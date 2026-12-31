"""Offline parser tests. No publisher documents or network are required."""

import importlib.util
import io
from pathlib import Path
import unittest
from zipfile import ZipFile

path = Path(__file__).resolve().parents[2] / "scripts" / "authority" / "nist.py"
spec = importlib.util.spec_from_file_location("nist", path)
nist = importlib.util.module_from_spec(spec)
spec.loader.exec_module(nist)


def workbook(value, formula="A1", address="B27"):
    stream = io.BytesIO()
    with ZipFile(stream, "w") as book:
        book.writestr("xl/sharedStrings.xml", "<sst><si><t>Table 1</t></si></sst>")
        book.writestr("xl/worksheets/sheet1.xml", f"""<worksheet><sheetData><row>
        <c r="A27" t="s"><v>0</v></c>
        <c r="{address}"><f>{formula}</f><v>{value}</v></c>
        <c r="C27" t="inlineStr"><is><t>Footnote</t></is></c>
        </row></sheetData></worksheet>""")
    return stream.getvalue()


class TestNist(unittest.TestCase):
    def test_project_discovery_keeps_only_original_csrc_paths(self):
        page = b"""<h1>Page</h1><p>Body</p>
        <p><a href="/News/2026/algorithm-update#more">Notice</a></p>
        <p><a href="/Projects/crypto-transitions/timelines">Timelines</a></p>
        <p><a href="https://example.org/Projects/crypto-transitions">Outside</a></p>
        <p><a href="/Projects/../crypto-transitions">Invalid</a></p>"""
        self.assertEqual(nist.landing(page)["projectLinks"], [
            "/News/2026/algorithm-update", "/Projects/crypto-transitions/timelines"])

    def test_publication_links_are_candidates_only(self):
        page = b"""<h1>Current page</h1><p>Notice</p>
        <p><a href="/pubs/sp/800/123/r1/final#note">Final</a></p>
        <p><a href="https://csrc.nist.gov/pubs/ir/9001/ipd">Public draft</a></p>
        <p><a href="https://example.test/pubs/ir/9002/ipd">Outside</a></p>
        <p><a href="/pubs/ir/../final">Invalid</a></p>"""
        result = nist.landing(page)
        self.assertEqual(result["links"], [])
        self.assertEqual(result["publications"], ["/pubs/ir/9001/ipd", "/pubs/sp/800/123/r1/final"])

    def test_cell_changes_and_formula_changes_have_the_same_address(self):
        units = nist.sheet(workbook("12"))["units"]
        self.assertEqual(len(units), 3)
        for updated in (workbook("13"), workbook("12", formula="A2")):
            new = nist.sheet(updated)["units"]
            self.assertEqual([k for k in units if new[k] != units[k]], ["sheet1/B27"])
        self.assertNotIn("Footnote", str(units))

    def test_ambiguous_or_untrusted_cells_fail(self):
        for address in ("", "A27", "A9%"):
            with self.assertRaises(ValueError):
                nist.sheet(workbook("12", address=address))
        with self.assertRaises(ValueError):
            nist.sheet(workbook("12", formula="<!ENTITY>"))

    def test_duplicate_or_non_document_content_is_not_a_clean_observation(self):
        with self.assertRaises(ValueError):
            nist.landing(b"<html>Login required</html>")
        with self.assertRaises(ValueError):
            nist.pdf(b"<html>TRY LATER</html>")

    def test_volatile_email_tokens_do_not_hide_real_link_or_note_changes(self):
        page = b"""<h1>Publication</h1><p>Contact
        <a href="/cdn-cgi/l/email-protection#01abcd">Support</a></p>
        <p>Notice <a href="/pubs/example#table-1">changes</a></p>"""
        original = nist.landing(page)
        self.assertEqual(original, nist.landing(page.replace(b"01abcd", b"9fba81")))
        self.assertNotEqual(original, nist.landing(page.replace(b"Support", b"Updates")))
        self.assertNotEqual(original, nist.landing(page.replace(b"table-1", b"table-2")))
        self.assertNotEqual(original, nist.landing(page.replace(b"email-protection", b"new-endpoint")))

    def test_sharing_controls_do_not_shift_publication_fields(self):
        html = b"""<h1>Test</h1><div class="page-social-buttons"><a href="/contact">Email</a></div>
        <p>Keep this note</p><p>Effective date 1</p>"""
        original = nist.landing(html)
        self.assertEqual(original, nist.landing(html.replace(b"Email", b"Share via email")))
        self.assertNotEqual(original, nist.landing(html.replace(b"Effective date 1", b"Effective date 2")))

    def test_release_date_planning_note_and_cells_are_independent(self):
        page = b"""<html><head><meta name="og:url" content="https://csrc.nist.gov/pubs/example/final">
        </head><body><h1 id="pub-title">Example</h1><span id="pub-release-date">Jan</span>
        <span id="pub-planning-note"><p>Change <a href="errata.xlsx">Corrections</a></p></span>
        <a href="example.pdf" id="pub-local-download-link">PDF</a>
        <table><tr><td>1</td><td>2</td></tr></table><footer>Dynamic footer</footer></body></html>"""
        original = nist.landing(page)
        self.assertEqual(original["links"], ["errata.xlsx", "example.pdf"])
        self.assertEqual(original["identity"], "https://csrc.nist.gov/pubs/example/final")
        updated = nist.landing(page.replace(b"Jan", b"June").replace(b">2<", b">3<"))
        self.assertEqual([key for key in original["units"] if updated["units"][key] != original["units"][key]],
                         ["pub-release-date", "table 1/row 1/column 2"])
        self.assertEqual(original, nist.landing(page.replace(b"Dynamic", b"Different")))


if __name__ == "__main__":
    unittest.main()
