import datetime as dt
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from scripts import collect


class CollectionTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.first = dt.datetime(2026, 12, 31, 23, 43)
        self.calls = []
        self.body = '[[],[]]'

    def request(self, url, body=None):
        if url == collect.PARKING:
            return '[{"parking_sum":"821"}]'
        self.calls.append(json.loads(body)["nowYM"])
        return self.body

    def run_at(self, offset):
        with patch.object(collect, "get", self.request):
            collect.collect(self.root, self.first + dt.timedelta(minutes=offset))

    def test_late_first_run_and_year_rollover(self):
        self.run_at(0)
        self.run_at(11)
        self.assertEqual(self.calls, ["202612", "202701", "202702"])
        self.run_at(34)
        self.assertEqual(self.calls[-3:], ["202701", "202702", "202703"])
        self.assertEqual((self.root / "parking_log.csv").read_text().count("821"), 3)

    def test_invalid_payload_does_not_replace_good_calendar_or_block_retry(self):
        self.run_at(0)
        original = self.root / "events" / "m202701.json"
        for bad in ['{"error": "busy"}', '[[],[{"evtSeq":1}]]', 'null', '[]', '[null,null]']:
            self.body = bad
            self.run_at(34)
            self.assertEqual(original.read_text(), '[[],[]]')
        self.body = json.dumps([[{"evtSeq":1, "title":"A", "beginDt":"2027-01-01",
                                  "endDt":"2027-01-02"}], []])
        self.run_at(35)
        self.assertEqual(original.read_text(), self.body)

    def test_wrong_month_is_rejected_but_spanning_events_are_valid(self):
        body = json.dumps([[{"evtSeq": 2, "title": "A", "beginDt": "2026-12-31",
                             "endDt": "2027-01-01"}], []])
        collect.check_calendar(body, "202612")
        collect.check_calendar(body, "202701")
        with self.assertRaises(ValueError):
            collect.check_calendar(body, "202702")

    def test_invalid_parking_payload_cannot_add_csv_rows(self):
        with patch.object(collect, "get", return_value=json.dumps([{"parking_sum": "1,2\n3,4"}])):
            collect.collect(self.root, self.first)
        self.assertEqual((self.root / "parking_log.csv").read_text().splitlines(),
                         ["ts_kst,parking_sum", "2026-12-31T23:43,NA"])
