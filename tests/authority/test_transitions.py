"""Small, original fixtures for the independent NIST timetable checks."""

import csv
import importlib.util
import io
import json
from pathlib import Path
import unittest

path = Path(__file__).resolve().parents[2] / "scripts" / "authority" / "transitions.py"
spec = importlib.util.spec_from_file_location("transitions", path)
transitions = importlib.util.module_from_spec(spec)
spec.loader.exec_module(transitions)


def bundle():
    stream = io.StringIO(newline="")
    writer = csv.writer(stream)
    writer.writerow(transitions.HEADER)
    writer.writerow(["Example", "First", "", "All uses", "Acceptable",
                     "Acceptable through Dec. 31, 2028; Deprecated after Dec. 31, 2028",
                     "Legacy use", "Only in test.", "Source", "Specification"])
    terms = ["Acceptable", "Deprecated", "Legacy use"]
    timeline = [{"status": "acceptable", "until": "2028-12-31"},
                {"status": "deprecated", "from": "2029-01-01", "until": "2032-12-31"},
                {"status": "legacy-use", "from": "2033-01-01"}]
    catalog = {
        "parameters": [],
        "status_terms": {"terms": [{"id": s.lower().replace(" ", "-"), "label": s} for s in terms]},
        "records": [{"name": "First", "id": "first", "conditions": [{"text": "Only in test."}],
                     "status": [{"uses": ["verify"], "timeline": timeline}]}],
    }
    page = """
    <meta name="og:url" content="https://example.org"><a href="test.csv">Data</a>
    <table><tbody class="rec" data-rids="first">
      <tr data-tl="acceptable,,2028-12-31;deprecated,2029-01-01,2032-12-31;legacy-use,2033-01-01,">
        <th class="use">All uses</th><td class="st">Acceptable</td>
        <td class="st mix">Acceptable through 2028 Deprecated from 2029</td><td class="st">Legacy use</td>
      </tr>
    </tbody></table>"""
    return {"url": "https://example.org", "date": "2028-12-31", "links": ["test.csv"],
            "csv": stream.getvalue(), "filtered": stream.getvalue(), "html": page, "json": json.dumps(catalog)}


class TestTransitions(unittest.TestCase):
    def test_effective_dates_do_not_change_fingerprints(self):
        data = bundle()
        expected = transitions.compare(data)
        for day, status in [("2028-12-31", "acceptable"), ("2029-01-01", "deprecated"),
                            ("2032-12-31", "deprecated"), ("2033-01-01", "legacy-use")]:
            result = transitions.compare(dict(data, date=day))
            self.assertEqual(result["active"], {"first/All uses/": status})
            self.assertEqual(result["units"], expected["units"])
            self.assertNotIn("Only in test.", str(result))

    def test_condition_change_and_reformatting(self):
        data = bundle()
        before = transitions.compare(data)
        formatted = dict(data, json=json.dumps(json.loads(data["json"]), indent=2, sort_keys=True))
        self.assertEqual(before, transitions.compare(formatted))
        for key in ["json", "csv", "filtered"]:
            data[key] = data[key].replace("Only in test.", "Only on Fridays.")
        after = transitions.compare(data)
        self.assertNotEqual(before["units"]["record/first"], after["units"]["record/first"])
        self.assertEqual(before["active"], after["active"])

    def test_visible_qualifier_and_new_or_removed_rule(self):
        data = bundle()
        original = transitions.compare(data)
        page = data["html"].replace("All uses</th>", "All uses<div>Only on Fridays.</div></th>")
        self.assertNotEqual(original["html"], transitions.compare(dict(data, html=page))["html"])
        catalog = json.loads(data["json"])
        catalog["records"].append({**catalog["records"][0], "id": "second", "name": "Second"})
        data["json"] = json.dumps(catalog)
        data["html"] = data["html"].replace('data-rids="first"', 'data-rids="first second"')
        for field in ["csv", "filtered"]:
            data[field] += data[field].splitlines(True)[1].replace("First", "Second")
        expanded = transitions.compare(data)
        self.assertEqual(expanded["active"].keys() - original["active"].keys(), {"second/All uses/"})
        self.assertEqual(len(expanded["units"].keys() - original["units"].keys()), 2)
        del catalog["records"][0]
        with self.assertRaises(ValueError):
            transitions.compare(dict(data, json=json.dumps(catalog)))

    def test_corrupt_or_partial_bundles_cannot_establish_a_baseline(self):
        data = bundle()
        for field, target, replacement in [
            ("html", "test.csv", "other.csv"), ("html", "Acceptable</td>", "Deprecated</td>"),
            ("html", "legacy-use,", "deprecated,"), ("html", "All uses", "Signing"),
            ("json", "2028-12-31", "2028-12-30"), ("json", "2029-01-01", "2028-12-31"),
            ("json", '"parameters":', '"parameters": [], "parameters":'),
            ("json", "Only in test.", "Not in CSV."), ("csv", "First", "Second"),
            ("filtered", "Only in test.", ""), ("csv", "2033 and later", "After 2033"),
        ]:
            with self.subTest(field=field, target=target):
                with self.assertRaises(ValueError):
                    transitions.compare({**data, field: data[field].replace(target, replacement)})
        with self.assertRaises(ValueError):
            transitions.compare(dict(data, csv=data["csv"] + data["csv"].splitlines(True)[1]))
