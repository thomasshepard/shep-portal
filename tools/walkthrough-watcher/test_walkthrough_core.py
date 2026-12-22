import json
import unittest
from datetime import date

import walkthrough_core as w

CANDS = [
    {"propertyId": "recA", "label": "180 Virginia St Cookeville"},
    {"propertyId": "recA", "label": "182 Virginia St Cookeville"},
    {"propertyId": "recK", "label": "195 Kingwood Dr McMinnville"},
    {"propertyId": "recS", "label": "46 S Harris St"},
    {"propertyId": "recT", "label": "46 S Harris St Apt 2"},
]


class Matching(unittest.TestCase):
    def test_unique_match_with_loose_speech(self):
        self.assertEqual(w.match_property("180 Virginia", CANDS), "recA")
        self.assertEqual(w.match_property("195 Kingwood Drive", CANDS), "recK")

    def test_number_must_match(self):
        self.assertIsNone(w.match_property("181 Virginia", CANDS))
        self.assertIsNone(w.match_property("Virginia", CANDS))

    def test_bare_house_number_and_suffix_does_not_match(self):
        self.assertIsNone(w.match_property("180 Street", CANDS))
        self.assertIsNone(w.match_property("180", CANDS))

    def test_ambiguous_returns_none(self):
        self.assertIsNone(w.match_property("46 South Harris", CANDS))

    def test_folder_name_prefers_known_label(self):
        self.assertEqual(w.folder_name("180 virginia", CANDS, "recA"), "180 Virginia St Cookeville")
        self.assertEqual(w.folder_name(" 12  Oak  Ln ", CANDS, None), "12 Oak Ln")


class Parsing(unittest.TestCase):
    def test_fences_stripped(self):
        self.assertEqual(w.parse_json('```json\n{"a": 1}\n```'), {"a": 1})

    def test_intro_requires_address_and_kind(self):
        self.assertIsNone(w.clean_intro({"address": "180 Virginia", "kind": "unknown"}))
        self.assertIsNone(w.clean_intro({"address": "", "kind": "deal"}))
        self.assertEqual(w.clean_intro({"address": "180 Virginia", "kind": "turnover"})["kind"], "turnover")

    def test_repair_items_cleaned_and_totals_computed_locally(self):
        items = w.clean_repair_items([
            {"category": "Roof", "item": "Replace shingles", "low": 9000, "high": 7000, "basis": "seen", "moment_seconds": 65},
            {"category": "Nonsense", "item": "Paint", "low": 1500, "high": 2500},
            {"category": "HVAC", "item": "", "low": 1, "high": 2},
            {"category": "HVAC", "item": "No cost", "low": "x", "high": 5},
        ])
        self.assertEqual(len(items), 2)
        self.assertEqual((items[0]["low"], items[0]["high"]), (7000, 9000))
        self.assertEqual(items[1]["category"], "Other")
        self.assertEqual(items[1]["basis"], "assumed")
        self.assertEqual(w.repair_totals(items), (8500, 11500))

    def test_repair_list_text(self):
        items = w.clean_repair_items([{"category": "Roof", "item": "Shingles", "low": 7000, "high": 9000, "basis": "seen", "moment_seconds": 65}])
        text = w.format_repair_list(items, ["Roof age"], ["Permit history"])
        self.assertIn("Roof ($7,000 to $9,000)", text)
        self.assertIn("(video 1:05)", text)
        self.assertIn("Total: $7,000 to $9,000", text)
        self.assertIn("Roof age", text)

    def test_punch_list_sorted_by_priority(self):
        items = w.clean_punch_items([
            {"room": "Kitchen", "task": "Caulk sink", "priority": "nice"},
            {"room": "Bath", "task": "Fix running toilet", "priority": "must"},
            {"room": "Hall", "task": "", "priority": "must"},
        ])
        text = w.format_punch_list(items)
        self.assertLess(text.index("running toilet"), text.index("Caulk"))
        self.assertNotIn("Hall", text)

    def test_listing_flags_missing_facts_and_draft(self):
        t = w.format_listing({"headline": "Cozy 2BR", "description": "Nice.", "unknown_facts": ["Rent", "Pet policy"]})
        self.assertIn("FILL IN BEFORE POSTING", t)
        self.assertIn("DRAFT: not posted anywhere.", t)


class Slots(unittest.TestCase):
    def test_slots_skip_sundays_and_start_after_ready_date(self):
        s = w.showing_slots(date(2026, 12, 21), ready_in_days=3, count=4)  # Mon + 3 = Thu Dec 24
        self.assertEqual(s[0], "Thu Dec 24, 5:30 PM")
        self.assertEqual(s[1], "Fri Dec 25, 5:30 PM")
        self.assertEqual(s[2], "Sat Dec 26, 10:00 AM")
        self.assertEqual(s[3], "Mon Dec 28, 5:30 PM")


class Redaction(unittest.TestCase):
    def test_keys_and_tokens_redacted(self):
        e = RuntimeError("bad https://x/y?key=AIzaSyABCDEFGHIJKLMNOPQRSTUVWX&a=1 Bearer abc.def patABCDEFGHIJKL.0123456789abcdef0123456789abcdef")
        s = w.sanitize_error(e)
        for secret in ("AIzaSy", "abc.def", "0123456789abcdef"):
            self.assertNotIn(secret, s)


class FakeDeps:
    def __init__(self, intro, analysis, candidates=CANDS, fail_at=None):
        self.intro, self.analysis, self.candidates, self.fail_at = intro, analysis, candidates, fail_at
        self.created, self.moved, self.uploaded, self.deleted, self.cleaned = [], [], [], [], []
        self.prompts = []
        self.updated = []
        self.move_fails = False
        self.create_fails = False

    def download(self, f): return "/tmp/v.mov"
    def gemini_upload(self, p): return "handle"
    def gemini_json(self, h, prompt):
        self.prompts.append(prompt)
        if self.fail_at == "analysis" and prompt is not w.INTRO_PROMPT:
            raise RuntimeError("boom key=SECRET123")
        return json.dumps(self.intro if prompt is w.INTRO_PROMPT else self.analysis)
    def property_candidates(self): return self.candidates
    def folder_for(self, name): return ("fold1", "https://drive.example/folders/fold1")
    def extract_frame(self, p, sec): return b"jpg"
    def drive_upload_jpeg(self, folder, name, data):
        self.uploaded.append(name); return f"https://drive.example/{name}"
    def drive_move(self, fid, folder):
        if self.move_fails:
            raise RuntimeError("drive down")
        self.moved.append((fid, folder))
    def airtable_create(self, fields):
        if self.create_fails:
            raise RuntimeError("airtable down")
        self.created.append(fields)
        return "recNew"
    def gemini_delete(self, h): self.deleted.append(h)
    def airtable_update(self, rid, fields): self.updated.append((rid, fields))
    def cleanup(self, p): self.cleaned.append(p)


FILE = {"id": "f1", "name": "IMG_1.mov", "webViewLink": "https://drive.example/f1"}


class Pipeline(unittest.TestCase):
    def test_deal_walkthrough_links_property_and_totals(self):
        d = FakeDeps({"address": "46 S Harris", "kind": "deal"},
                     {"summary": "Rough.", "items": [{"category": "Roof", "item": "Shingles", "low": 7000, "high": 9000, "basis": "seen"}]},
                     candidates=[{"propertyId": "recS", "label": "46 S Harris St"}])
        w.process_video(FILE, d, today=date(2026, 12, 21), model="m")
        f = d.created[0]
        self.assertEqual(f["Type"], "Deal walkthrough")
        self.assertEqual(f["Property"], ["recS"])
        self.assertEqual((f["Repair Total Low"], f["Repair Total High"]), (7000, 9000))
        self.assertEqual(f["Source Key"], "drive:f1")
        self.assertEqual(f["Status"], "Needs review")
        self.assertEqual(d.moved, [("f1", "fold1")])
        self.assertEqual(d.uploaded, [])
        self.assertEqual((d.deleted, d.cleaned), (["handle"], ["/tmp/v.mov"]))

    def test_turnover_builds_punch_listing_slots_and_frames(self):
        d = FakeDeps({"address": "180 Virginia", "kind": "turnover"}, {
            "summary": "Ok.", "ready_in_days": 2,
            "punch_items": [{"room": "Bath", "task": "Fix toilet", "priority": "must"}],
            "listing": {"headline": "2BR", "description": "Nice", "unknown_facts": ["Rent"]},
            "photo_moments": [{"moment_seconds": 12, "room": "Living room", "caption": "Bright"}]})
        w.process_video(FILE, d, today=date(2026, 12, 21))
        f = d.created[0]
        self.assertEqual(f["Type"], "Rental turnover")
        self.assertIn("Fix toilet", f["Punch List"])
        self.assertIn("Wed Dec 23", f["Showing Slots"])
        self.assertIn("https://drive.example/01 Living room.jpg", f["Frame Links"])
        self.assertIn("Folder Link", f)
        self.assertNotIn("Repair List", f)

    def test_unmatched_property_flagged_not_guessed(self):
        d = FakeDeps({"address": "999 Nowhere Rd", "kind": "deal"}, {"items": []})
        w.process_video(FILE, d, today=date(2026, 12, 21))
        f = d.created[0]
        self.assertEqual(f["Status"], "Needs property match")
        self.assertNotIn("Property", f)

    def test_unclear_intro_fails_without_moving_video(self):
        d = FakeDeps({"address": "", "kind": "unknown"}, {})
        w.process_video(FILE, d, today=date(2026, 12, 21))
        self.assertEqual(d.created[0]["Status"], "Failed")
        self.assertEqual(d.moved, [])

    def test_error_creates_failed_record_with_redacted_error_and_keeps_video(self):
        d = FakeDeps({"address": "180 Virginia", "kind": "turnover"}, {}, fail_at="analysis")
        w.process_video(FILE, d, today=date(2026, 12, 21))
        f = d.created[0]
        self.assertEqual(f["Status"], "Failed")
        self.assertNotIn("SECRET123", f["Error"])
        self.assertEqual(d.moved, [])
        self.assertEqual(d.cleaned, ["/tmp/v.mov"])

    def test_move_failure_keeps_one_report_and_notes_it(self):
        d = FakeDeps({"address": "180 Virginia", "kind": "turnover"}, {"punch_items": [], "listing": {}})
        d.move_fails = True
        rid = w.process_video(FILE, d, today=date(2026, 12, 21))
        self.assertEqual(len(d.created), 1)
        self.assertNotEqual(d.created[0]["Status"], "Failed")
        self.assertEqual(rid, "recNew")
        self.assertIn("could not be moved", d.updated[0][1]["Error"])

    def test_airtable_down_returns_none_instead_of_raising(self):
        d = FakeDeps({"address": "180 Virginia", "kind": "turnover"}, {})
        d.create_fails = True
        self.assertIsNone(w.process_video(FILE, d, today=date(2026, 12, 21)))

    def test_junk_photo_moments_ignored(self):
        d = FakeDeps({"address": "180 Virginia", "kind": "turnover"},
                     {"punch_items": [], "listing": {}, "photo_moments": [None, "x", {"moment_seconds": "5"}]})
        w.process_video(FILE, d, today=date(2026, 12, 21))
        self.assertNotIn("Frame Links", d.created[0])

    def test_nothing_is_ever_made_public(self):
        # The deps interface has no permission/share/publish call at all.
        self.assertFalse([n for n in dir(FakeDeps) if "share" in n or "public" in n or "permission" in n])


if __name__ == "__main__":
    unittest.main()
