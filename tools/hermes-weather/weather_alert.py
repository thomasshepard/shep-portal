#!/usr/bin/env python3
"""Severe weather alerts for Cookeville TN, sent to Thomas on Telegram through Hermes's bot.

Runs once per call (cron every minute). Plain Python 3 standard library, no sudo.
  python3 weather_alert.py              check NWS and send any new alerts
  python3 weather_alert.py --dry-run    print what would be sent, send nothing, save nothing
  python3 weather_alert.py --check      check setup (prints key NAMES only, never values)
  python3 weather_alert.py --test-send  send one setup message to Thomas's chat
Turn off: `touch ~/hermes-weather/PAUSE` (pause) or remove the crontab line.
Never prints the bot token or chat id.
"""
import fcntl
import json
import math
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
STATE_FILE = os.path.join(HERE, "state.json")
LOCK_FILE = os.path.join(HERE, ".lock")
PAUSE_FILE = os.path.join(HERE, "PAUSE")
CONFIG_FILE = os.path.join(HERE, "config.json")
LOG_FILE = os.path.join(HERE, "log.txt")

USER_AGENT = "hermes-weather-alert"
NWS = "https://api.weather.gov"
HOME_NAME = "Cookeville"
HOME = (36.1628, -85.5016)

# County UGC code -> (name, approx centroid lat, lon). Verify with --check-zones.
COUNTIES = {
    "TNC141": ("Putnam", 36.14, -85.50),
    "TNC185": ("White", 35.93, -85.46),
    "TNC087": ("Jackson", 36.36, -85.67),
    "TNC133": ("Overton", 36.35, -85.29),
    "TNC159": ("Smith", 36.25, -85.96),
    "TNC041": ("DeKalb", 35.98, -85.83),
    "TNC035": ("Cumberland", 35.95, -84.99),
    "TNC027": ("Clay", 36.55, -85.55),
    "TNC049": ("Fentress", 36.38, -84.93),
    "TNC175": ("Van Buren", 35.70, -85.46),
    "TNC177": ("Warren", 35.68, -85.78),
    "TNC111": ("Macon", 36.53, -86.00),
}

DEFAULT_CONFIG = {
    "include_severe_thunderstorm": True,  # set false to get tornado alerts only
    "send_cancellations": True,
    "lsr_offices": ["OHX", "MRX"],        # NWS Nashville + Morristown storm reports
    "lsr_radius_miles": 60,
    "chat_id": None,                      # leave null to use Hermes's Telegram home chat
    "env_file": None,                     # leave null to look in ~/.hermes/.env and similar
}

TORNADO_EVENTS = {"Tornado Warning", "Tornado Watch"}
SEVERE_EVENTS = {"Severe Thunderstorm Warning"}

try:
    from zoneinfo import ZoneInfo
    CENTRAL = ZoneInfo("America/Chicago")
except Exception:  # very old Python or no tzdata: fall back to fixed CST
    CENTRAL = timezone(timedelta(hours=-6), "CT")


# ---------------- helpers ----------------

def log(msg):
    try:
        if os.path.exists(LOG_FILE) and os.path.getsize(LOG_FILE) > 200_000:
            os.replace(LOG_FILE, LOG_FILE + ".old")
        with open(LOG_FILE, "a") as f:
            f.write(datetime.now(CENTRAL).strftime("%Y-%m-%d %H:%M:%S ") + msg + "\n")
    except OSError:
        pass


def load_config():
    cfg = dict(DEFAULT_CONFIG)
    try:
        with open(CONFIG_FILE) as f:
            cfg.update(json.load(f))
    except (OSError, ValueError):
        pass
    return cfg


def load_state():
    try:
        with open(STATE_FILE) as f:
            s = json.load(f)
    except (OSError, ValueError):
        s = {}
    s.setdefault("sent", {})
    s.setdefault("lsr_sent", {})
    s.setdefault("lsr_checked", 0)
    return s


def save_state(state):
    tmp = STATE_FILE + ".tmp"
    with open(tmp, "w") as f:
        json.dump(state, f)
    os.replace(tmp, STATE_FILE)


def http_get_json(url, timeout=20):
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT,
                                               "Accept": "application/geo+json"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode("utf-8"))


def parse_time(s):
    if not s:
        return None
    try:
        return datetime.fromisoformat(s)
    except ValueError:
        return None


def fmt_until(dt, now=None):
    if dt is None:
        return ""
    local = dt.astimezone(CENTRAL)
    now = (now or datetime.now(timezone.utc)).astimezone(CENTRAL)
    t = local.strftime("%I:%M %p").lstrip("0").replace(":00 ", " ")
    if local.date() != now.date():
        t = local.strftime("%a ") + t
    return t


def miles_between(a, b):
    lat1, lon1, lat2, lon2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    d = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 3958.8 * 2 * math.asin(math.sqrt(d))


def compass(frm, to):
    lat1, lon1, lat2, lon2 = map(math.radians, (frm[0], frm[1], to[0], to[1]))
    x = math.sin(lon2 - lon1) * math.cos(lat2)
    y = math.cos(lat1) * math.sin(lat2) - math.sin(lat1) * math.cos(lat2) * math.cos(lon2 - lon1)
    deg = (math.degrees(math.atan2(x, y)) + 360) % 360
    dirs = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
            "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"]
    return dirs[int((deg + 11.25) // 22.5) % 16]


def where_from_home(point):
    d = miles_between(HOME, point)
    if d < 3:
        return "right at %s" % HOME_NAME
    return "about %d mi %s of %s" % (round(d), compass(HOME, point), HOME_NAME)


def polygon_centroid(geometry):
    if not geometry:
        return None
    coords = geometry.get("coordinates") or []
    if geometry.get("type") == "MultiPolygon":
        coords = [ring for poly in coords for ring in poly]
    pts = [p for ring in coords for p in ring]
    if not pts:
        return None
    return (sum(p[1] for p in pts) / len(pts), sum(p[0] for p in pts) / len(pts))


def nws_clock(text):
    """'442 PM CST' -> '4:42 PM'."""
    return re.sub(r"\b(\d{1,2})(\d{2}) (AM|PM) (C|E)[SD]T\b", r"\1:\2 \3", text)


def join_names(names, limit=3):
    if len(names) > limit:
        return ", ".join(names[:limit]) + " and %d more" % (len(names) - limit)
    if len(names) <= 2:
        return " and ".join(names)
    return ", ".join(names[:-1]) + " and " + names[-1]


# ---------------- message building ----------------

def our_counties(props):
    ugc = (props.get("geocode") or {}).get("UGC") or []
    codes = sorted((c for c in ugc if c in COUNTIES),
                   key=lambda c: miles_between(HOME, COUNTIES[c][1:]))  # nearest first
    names = [COUNTIES[c][0] for c in codes]
    if names:
        return names
    area = [a.split(",")[0].strip() for a in (props.get("areaDesc") or "").split(";")]
    known = {v[0] for v in COUNTIES.values()}
    return [a for a in area if a in known] or [a for a in area if a]


def nearest_point(props, geometry):
    c = polygon_centroid(geometry)
    if c:
        return c
    ugc = (props.get("geocode") or {}).get("UGC") or []
    pts = [(COUNTIES[u][1], COUNTIES[u][2]) for u in ugc if u in COUNTIES]
    if not pts:
        return None
    return min(pts, key=lambda p: miles_between(HOME, p))


def wanted(props, cfg):
    if props.get("status") != "Actual":
        return False
    ev = props.get("event")
    return ev in TORNADO_EVENTS or (cfg.get("include_severe_thunderstorm") and ev in SEVERE_EVENTS)


def build_message(feature, cfg, lsr_line=None, now=None):
    props = feature.get("properties") or {}
    ev = props.get("event", "Weather alert")
    kind = props.get("messageType", "Alert")
    names = our_counties(props)
    county_txt = join_names(names) + (" County" if len(names) == 1 else " counties")
    end = parse_time(props.get("ends")) or parse_time(props.get("expires"))
    until = fmt_until(end, now)
    params = props.get("parameters") or {}
    first = lambda k: (params.get(k) or [""])[0]
    icon = "\U0001F32A" if ev.startswith("Tornado") else "\u26C8"

    label = ev[0] + ev[1:].lower()  # "Tornado warning"
    if kind == "Cancel":
        return "%s Cancelled: %s for %s" % (icon, label.lower(), county_txt)

    if ev == "Tornado Warning":
        if first("tornadoDamageThreat").upper() == "CATASTROPHIC":
            label = "TORNADO EMERGENCY"
        elif first("tornadoDetection").upper() == "OBSERVED":
            label = "Tornado warning, tornado confirmed"
    prefix = "Update, " + label[0].lower() + label[1:] if kind == "Update" else label
    head = "%s %s: %s until %s" % (icon, prefix, county_txt, until) if until else \
        "%s %s: %s" % (icon, prefix, county_txt)

    lines = [head]
    pt = nearest_point(props, feature.get("geometry"))
    if pt:
        where = where_from_home(pt)
        if ev == "Tornado Watch":
            if "TNC141" in ((props.get("geocode") or {}).get("UGC") or []):
                lines.append("%s is inside the watch." % HOME_NAME)
            else:
                lines.append("Nearest county in it is %s." % where)
        else:
            lines.append("Storm area is %s." % where)
    desc = props.get("description") or ""
    m = re.search(r"\bAt (\d{3,4} [AP]M [CE][SD]T), (.+?\.)(?:\s*\n\s*\n|\s*$)", desc, re.S)
    if m:
        lines.append(nws_clock("At %s, %s" % (m.group(1), " ".join(m.group(2).split()))))
    if ev == "Severe Thunderstorm Warning":
        bits = []
        if first("maxWindGust"):
            bits.append("wind " + first("maxWindGust").lower().replace("up to ", ""))
        if first("maxHailSize"):
            hail = first("maxHailSize").replace("Up to ", "").strip()
            try:
                hail = ("%.2f" % float(hail)).rstrip("0").rstrip(".")
            except ValueError:
                pass
            bits.append("hail %s in" % hail)
        if bits:
            lines.append("Expect " + ", ".join(bits) + ".")
    if lsr_line:
        lines.append(lsr_line)
    sender = props.get("senderName")
    if sender:
        lines.append(sender)
    return "\n".join(lines)


# ---------------- storm reports (tornado touchdowns) ----------------

LSR_LINE = re.compile(r"^(\d{3,4}) ([AP]M)\s+(TORNADO)\s+(.+?)\s+(\d+\.\d+)N\s+(\d+\.\d+)W\s*$")


def parse_lsr_text(text):
    """Return tornado reports from an NWS LSR product text."""
    out = []
    lines = text.splitlines()
    for i, ln in enumerate(lines):
        m = LSR_LINE.match(ln.rstrip())
        if not m:
            continue
        hhmm = m.group(1).zfill(4)
        county = ""
        if i + 1 < len(lines):
            m2 = re.match(r"^(\d{2}/\d{2}/\d{4})\s+(?:\S.*?\s{2,})?([A-Z][A-Z .]+?)\s{2,}([A-Z]{2})\b", lines[i + 1])
            if m2:
                county = m2.group(2).title()
        out.append({
            "time": "%d:%s %s" % (int(hhmm[:2]), hhmm[2:], m.group(2)),
            "place": nice_place(m.group(4)),
            "county": county,
            "lat": float(m.group(5)),
            "lon": -float(m.group(6)),
        })
    return out


def nice_place(raw):
    """'2 N BAXTER' -> '2 mi N of Baxter'."""
    m = re.match(r"^(\d+(?:\.\d+)?) ([NSEW]{1,3}) (.+)$", raw.strip())
    if m:
        return "%s mi %s of %s" % (m.group(1), m.group(2), m.group(3).title())
    return raw.strip().title()


def fetch_tornado_reports(cfg, hours=3, fetch=http_get_json):
    cutoff = datetime.now(timezone.utc) - timedelta(hours=hours)
    reports = []
    for office in cfg.get("lsr_offices") or []:
        try:
            lst = fetch("%s/products/types/LSR/locations/%s" % (NWS, office))
        except Exception as e:
            log("LSR list %s failed: %s" % (office, e))
            continue
        for item in (lst.get("@graph") or [])[:8]:
            t = parse_time(item.get("issuanceTime"))
            if t and t < cutoff:
                continue
            try:
                prod = fetch("%s/products/%s" % (NWS, item["id"]))
            except Exception as e:
                log("LSR product failed: %s" % e)
                continue
            for r in parse_lsr_text(prod.get("productText") or ""):
                r["id"] = "%s|%s|%s" % (item["id"], r["time"], r["place"])
                r["miles"] = miles_between(HOME, (r["lat"], r["lon"]))
                reports.append(r)
    radius = cfg.get("lsr_radius_miles", 60)
    return sorted([r for r in reports if r["miles"] <= radius], key=lambda r: r["miles"])


def report_text(r):
    county = " (%s County)" % r["county"] if r["county"] else ""
    return "%s%s at %s, %s" % (r["place"], county, r["time"], where_from_home((r["lat"], r["lon"])))


# ---------------- telegram ----------------

def read_env_file(path):
    vals = {}
    try:
        with open(path) as f:
            for ln in f:
                ln = ln.strip()
                if not ln or ln.startswith("#") or "=" not in ln:
                    continue
                k, v = ln.split("=", 1)
                k = k.strip()
                if k.startswith("export "):
                    k = k[7:].strip()
                vals[k] = v.strip().strip('"').strip("'")
    except OSError:
        pass
    return vals


def env_candidates(cfg=None):
    home = os.path.expanduser("~")
    c = []
    if cfg and cfg.get("env_file"):
        c.append(os.path.expanduser(cfg["env_file"]))
    if os.environ.get("HERMES_ENV_FILE"):
        c.append(os.environ["HERMES_ENV_FILE"])
    if os.environ.get("HERMES_HOME"):
        c.append(os.path.join(os.environ["HERMES_HOME"], ".env"))
    c += [os.path.join(home, ".hermes", ".env"), os.path.join(home, ".hermes", "hermes-agent", ".env"),
          os.path.join(home, "hermes-agent", ".env")]
    return c


def telegram_creds(cfg):
    """Return (token, chat_id, source_note). Never logs the values."""
    for path in env_candidates(cfg):
        vals = read_env_file(path)
        token = vals.get("TELEGRAM_BOT_TOKEN") or os.environ.get("TELEGRAM_BOT_TOKEN")
        if not token or token.startswith("${"):
            continue
        if cfg.get("chat_id"):
            return token, str(cfg["chat_id"]), "%s (chat id from config.json)" % path
        home_chat = vals.get("TELEGRAM_HOME_CHANNEL", "")
        if home_chat and not home_chat.startswith("${"):
            return token, home_chat, "%s (TELEGRAM_HOME_CHANNEL)" % path
        users = [u.strip() for u in re.split(r"[,\s]+", vals.get("TELEGRAM_ALLOWED_USERS", "")) if u.strip()]
        if len(users) == 1:
            return token, users[0], "%s (the one TELEGRAM_ALLOWED_USERS id)" % path
        return token, None, "%s (no single chat id found; set chat_id in config.json)" % path
    return None, None, "no Hermes .env with TELEGRAM_BOT_TOKEN found in: " + ", ".join(env_candidates(cfg)) + \
        " (set env_file in config.json to the path `hermes config env-path` prints)"


def send_telegram(token, chat_id, text):
    data = urllib.parse.urlencode({"chat_id": chat_id, "text": text,
                                   "disable_web_page_preview": "true"}).encode()
    req = urllib.request.Request("https://api.telegram.org/bot%s/sendMessage" % token, data=data,
                                 headers={"User-Agent": USER_AGENT})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return json.loads(r.read().decode()).get("ok") is True
    except urllib.error.HTTPError as e:
        log("telegram send failed: HTTP %s" % e.code)  # no URL: it holds the token
    except Exception as e:
        log("telegram send failed: %s" % type(e).__name__)
    return False


# ---------------- main run ----------------

def fetch_alerts(fetch=http_get_json):
    url = "%s/alerts/active?zone=%s" % (NWS, ",".join(COUNTIES))
    return fetch(url).get("features") or []


def run(dry_run=False, fetch=http_get_json, send=None, now=None):
    cfg = load_config()
    state = load_state()
    now = now or datetime.now(timezone.utc)
    out = []

    try:
        features = fetch_alerts(fetch)
    except Exception as e:
        log("NWS alerts fetch failed: %s" % e)
        return out

    feats = [f for f in features if wanted(f.get("properties") or {}, cfg)]
    if not cfg.get("send_cancellations"):
        feats = [f for f in feats if f["properties"].get("messageType") != "Cancel"]
    new = [f for f in feats if f["properties"].get("id", f.get("id")) not in state["sent"]]
    tor_active = any(f["properties"].get("event") == "Tornado Warning"
                     and f["properties"].get("messageType") != "Cancel" for f in feats)

    reports = []
    new_tor = any(f["properties"].get("event") == "Tornado Warning" for f in new)
    if tor_active and (new_tor or time.time() - state["lsr_checked"] > 300):
        reports = fetch_tornado_reports(cfg, fetch=fetch)
        state["lsr_checked"] = time.time()

    included = set()
    for f in new:
        p = f["properties"]
        lsr_line = None
        if p.get("event") == "Tornado Warning" and p.get("messageType") != "Cancel":
            if reports:
                lsr_line = "Nearest reported tornado: " + report_text(reports[0])
                included.add(reports[0]["id"])
            else:
                lsr_line = "No tornado touchdowns reported nearby yet."
        out.append((p.get("id", f.get("id")), build_message(f, cfg, lsr_line, now),
                    p.get("ends") or p.get("expires")))
    # touchdown reports that arrive while a tornado warning is still active
    for r in reports:
        if r["id"] in state["lsr_sent"]:
            continue
        if r["id"] in included:
            out.append(("lsr:" + r["id"], None, None))  # already in the warning text; just remember it
        else:
            out.append(("lsr:" + r["id"], "\U0001F32A Tornado reported: " + report_text(r), None))

    if dry_run:
        return out

    token = chat_id = None
    if any(t for _, t, _ in out) and send is None:
        token, chat_id, note = telegram_creds(cfg)
        if not token or not chat_id:
            log("cannot send: " + note)
            return out
    for key, text, exp in out:
        if text is None:
            ok = True
        else:
            ok = send(text) if send else send_telegram(token, chat_id, text)
        if not ok:
            continue
        if key.startswith("lsr:"):
            state["lsr_sent"][key[4:]] = now.isoformat()
        else:
            state["sent"][key] = exp or (now + timedelta(days=1)).isoformat()
        if text:
            log("sent: " + text.splitlines()[0])

    # forget old alerts so the state file stays small
    cutoff = now - timedelta(days=2)
    state["sent"] = {k: v for k, v in state["sent"].items() if (parse_time(v) or now) > cutoff}
    state["lsr_sent"] = {k: v for k, v in state["lsr_sent"].items() if (parse_time(v) or now) > cutoff}
    save_state(state)
    return out


def check():
    cfg = load_config()
    print("Python", sys.version.split()[0], "| Central time zone:", getattr(CENTRAL, "key", "fixed offset"))
    token, chat_id, note = telegram_creds(cfg)
    print("Telegram token:", "found" if token else "MISSING", "| chat id:", "found" if chat_id else "MISSING")
    print("Source:", note)
    try:
        feats = fetch_alerts()
        print("NWS reachable; active alerts in area right now:", len(feats))
    except Exception as e:
        print("NWS fetch failed:", e)
    print("Paused" if os.path.exists(PAUSE_FILE) else "Not paused")


def check_zones():
    for code, (name, lat, lon) in COUNTIES.items():
        try:
            p = http_get_json("%s/zones/county/%s" % (NWS, code))["properties"]
            ok = "ok" if p.get("name") == name else "MISMATCH"
            print(code, name, "->", p.get("name"), p.get("state"), p.get("cwa"), ok)
        except Exception as e:
            print(code, name, "lookup failed:", e)
        time.sleep(0.3)


def main(argv):
    if "--check" in argv:
        return check()
    if "--check-zones" in argv:
        return check_zones()
    if "--test-send" in argv:
        token, chat_id, note = telegram_creds(load_config())
        if not token or not chat_id:
            print("Cannot send:", note)
            return 1
        ok = send_telegram(token, chat_id, "\u2705 Weather alerts are on: you'll get tornado alerts for "
                           "Putnam and nearby counties here.\nTest message, nothing to do.")
        print("Test message sent" if ok else "Test message failed, see log.txt")
        return 0 if ok else 1
    dry = "--dry-run" in argv
    if not dry and os.path.exists(PAUSE_FILE):
        return 0
    with open(LOCK_FILE, "w") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            return 0  # previous run still going
        out = run(dry_run=dry)
    if dry:
        if not out:
            print("No new alerts right now.")
        for _, text, _ in out:
            if text:
                print("----\n" + text)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]) or 0)
