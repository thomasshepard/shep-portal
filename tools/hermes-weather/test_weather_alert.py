"""Offline tests with recorded NWS sample JSON. Run: python3 test_weather_alert.py"""
import json
import os
import shutil
import sys
import tempfile
import unittest
from datetime import datetime, timezone, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import weather_alert as wa  # noqa: E402

SAMPLES = os.path.join(HERE, "samples")
NOW = datetime(2026, 3, 14, 21, 50, tzinfo=timezone.utc)  # 4:50 PM CDT


def load(name):
    with open(os.path.join(SAMPLES, name)) as f:
        txt = f.read()
    recent = (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()
    return json.loads(txt.replace("__RECENT__", recent))


def fake_fetch(url):
    if "/alerts/active" in url:
        return load("alerts_active.json")
    if "/products/types/LSR/locations/OHX" in url:
        return load("lsr_list_ohx.json")
    if "/products/types/LSR/locations/" in url:
        return {"@graph": []}
    if url.endswith("/products/lsr-ohx-1"):
        return load("lsr_product.json")
    raise AssertionError("unexpected url " + url)


class T(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.mkdtemp()
        for attr, name in (("STATE_FILE", "state.json"), ("CONFIG_FILE", "config.json"),
                           ("LOG_FILE", "log.txt"), ("PAUSE_FILE", "PAUSE")):
            setattr(wa, attr, os.path.join(self.tmp, name))

    def tearDown(self):
        shutil.rmtree(self.tmp)

    def sent_run(self):
        msgs = []
        out = wa.run(fetch=fake_fetch, send=lambda t: msgs.append(t) or True, now=NOW)
        return out, msgs

    def test_headline_first_line(self):
        _, msgs = self.sent_run()
        tor = [m for m in msgs if "Tornado warning" in m.splitlines()[0]][0]
        first = tor.splitlines()[0]
        self.assertEqual(first, "\U0001F32A Tornado warning: Putnam and Jackson counties until 5:15 PM")
        self.assertIn("of Cookeville", tor.splitlines()[1])
        self.assertIn("At 4:42 PM, a severe thunderstorm capable of producing a tornado was located near Baxter", tor)
        self.assertIn("Nearest reported tornado: 2 mi N of Baxter (Putnam County) at 4:48 PM", tor)
        self.assertNotIn("Columbia", tor)  # outside 60 mi

    def test_watch_lists_only_area_counties_and_uses_ends(self):
        _, msgs = self.sent_run()
        watch = [m for m in msgs if "Tornado watch" in m][0]
        self.assertEqual(watch.splitlines()[0],
                         "\U0001F32A Tornado watch: Putnam, White, DeKalb and 2 more counties until 10 PM")
        self.assertNotIn("Davidson", watch)

    def test_severe_and_filters(self):
        _, msgs = self.sent_run()
        svr = [m for m in msgs if "Severe thunderstorm warning" in m][0]
        self.assertTrue(svr.startswith("\u26C8 Severe thunderstorm warning: DeKalb County until 5:30 PM"))
        self.assertIn("Expect wind 60 mph, hail 1 in.", svr)
        self.assertFalse(any("Flood" in m for m in msgs))
        self.assertEqual(sum("Tornado warning" in m.splitlines()[0] for m in msgs), 1)  # Test status skipped

    def test_dedupe(self):
        _, first = self.sent_run()
        self.assertEqual(len(first), 3)  # tor (with touchdown), watch, svr; no duplicate report
        _, second = self.sent_run()
        self.assertEqual(second, [])

    def test_failed_send_retries(self):
        wa.run(fetch=fake_fetch, send=lambda t: False, now=NOW)
        _, msgs = self.sent_run()
        self.assertEqual(len(msgs), 3)

    def test_severe_switch_off(self):
        with open(wa.CONFIG_FILE, "w") as f:
            json.dump({"include_severe_thunderstorm": False}, f)
        _, msgs = self.sent_run()
        self.assertFalse(any("thunderstorm warning" in m.lower().splitlines()[0] for m in msgs))

    def test_cancel_and_confirmed(self):
        feat = load("alerts_active.json")["features"][0]
        feat["properties"]["parameters"]["tornadoDetection"] = ["OBSERVED"]
        self.assertIn("Tornado warning, tornado confirmed: Putnam", wa.build_message(feat, wa.DEFAULT_CONFIG, now=NOW))
        feat["properties"]["messageType"] = "Cancel"
        self.assertEqual(wa.build_message(feat, wa.DEFAULT_CONFIG, now=NOW),
                         "\U0001F32A Cancelled: tornado warning for Putnam and Jackson counties")

    def test_dry_run_sends_and_saves_nothing(self):
        out = wa.run(dry_run=True, fetch=fake_fetch, now=NOW)
        self.assertEqual(len([o for o in out if o[1]]), 3)
        self.assertFalse(os.path.exists(wa.STATE_FILE))

    def test_watch_says_cookeville_inside(self):
        _, msgs = self.sent_run()
        watch = [m for m in msgs if "Tornado watch" in m][0]
        self.assertIn("Cookeville is inside the watch.", watch)

    def test_new_touchdown_during_warning_sends_once(self):
        self.sent_run()
        state = wa.load_state()
        state["lsr_sent"] = {}
        state["lsr_checked"] = 0
        wa.save_state(state)
        _, msgs = self.sent_run()
        self.assertEqual(msgs, ["\U0001F32A Tornado reported: 2 mi N of Baxter (Putnam County) at 4:48 PM, about 8 mi W of Cookeville"])
        _, again = self.sent_run()
        self.assertEqual(again, [])

    def test_distance(self):
        self.assertEqual(wa.where_from_home((36.1628, -85.65)), "about 8 mi W of Cookeville")
        self.assertEqual(wa.where_from_home((36.17, -85.50)), "right at Cookeville")

    def test_env_reading_never_needs_values_printed(self):
        env = os.path.join(self.tmp, ".env")
        with open(env, "w") as f:
            f.write('export TELEGRAM_BOT_TOKEN="123:abc"\nTELEGRAM_ALLOWED_USERS=555\n')
        os.environ["HERMES_ENV_FILE"] = env
        try:
            tok, chat, note = wa.telegram_creds(dict(wa.DEFAULT_CONFIG))
        finally:
            del os.environ["HERMES_ENV_FILE"]
        self.assertEqual((tok, chat), ("123:abc", "555"))
        self.assertNotIn("123:abc", note)
        self.assertNotIn("555", note.replace(env, ""))


if __name__ == "__main__":
    unittest.main(verbosity=1)
