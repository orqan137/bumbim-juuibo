import datetime as dt
import json
import unittest
from pathlib import Path

from scripts.build_data import hour_of, start_times


def schedule(month, event_id):
    path = Path(__file__).resolve().parents[1] / "data" / "events" / f"m{month}.json"
    groups = json.loads(path.read_text(encoding="utf-8"))
    item = next(e for group in groups for e in group or [] if str(e["evtSeq"]) == str(event_id))
    first = dt.date.fromisoformat(item["beginDt"][:10])
    last = dt.date.fromisoformat(item["endDt"][:10])
    days = [first + dt.timedelta(days=i) for i in range((last - first).days + 1)]
    return start_times(item["tm"], days)[0]


class ScheduleTests(unittest.TestCase):
    def test_clock_formats(self):
        for raw, expected in [
            ("9:00:00PM(KST)", "21:00"), ("12:15 AM", "00:15"), ("12PM", "12:00"),
            ("18:35", "18:35"), ("9:30PM", "21:30"), ("19:60", None),
            ("24:00", None), ("10:00:71PM", None), ("00:30", "00:30"),
        ]:
            with self.subTest(raw=raw):
                self.assertEqual(hour_of(raw), expected)

    def test_year_boundary(self):
        self.assertEqual(list(schedule("202612", 5177).values()),
                         ["21:00", "19:00", "18:00", "18:00"])

    def test_explicit_dates_and_gaps(self):
        times = schedule("202610", 5155)
        self.assertEqual([t for t in times.values() if t], ["18:00", "17:00", "18:00", "17:00"])
        self.assertEqual(list(schedule("202610", 5152).values()), [None, "18:00", None])
        self.assertEqual(list(schedule("202611", 5166).values()), ["18:00", "17:00"])

    def test_weekdays_after_date_range(self):
        self.assertEqual(list(schedule("202702", 5187).values()), ["18:00", "17:00"])
        self.assertEqual(list(schedule("202611", 5167).values()), ["18:00", "16:00"])

    def test_grouped_weekdays(self):
        times = schedule("202612", 5136)
        self.assertEqual(list(times.values())[:7],
                         ["15:00", "14:00", None, None, "19:30", "19:30", "19:30"])

    def test_specific_date_does_not_repeat_on_other_weekends(self):
        days = [dt.date(2026, 12, day) for day in (5, 6, 12, 13)]
        times, explicit = start_times("2026.12.05.(SAT) 7:30PM", days)
        self.assertTrue(explicit)
        self.assertEqual(list(times.values()), ["19:30", None, None, None])

    def test_listing_ends_after_hour(self):
        self.assertEqual(schedule("202612", 5174)["2026-12-20"], "17:00")
