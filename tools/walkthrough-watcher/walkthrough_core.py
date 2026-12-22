"""Walkthrough video -> repair list / punch list / listing draft.

Pure logic plus one injected-dependency pipeline, so everything here is testable
without Google, Gemini or Airtable. Nothing in this module posts, sends or
publishes anything: it only builds text and asks the injected deps to file the
video privately and write an Airtable record.
"""
import json
import re
from datetime import date, datetime, timedelta, timezone

AIRTABLE_TABLE_ID = "tblJpPZcv6YBH6NFT"  # Walkthroughs table, Property Management base

KINDS = {"deal": "Deal walkthrough", "turnover": "Rental turnover"}

REPAIR_CATEGORIES = [
    "Roof", "Exterior", "Foundation/Structure", "Plumbing", "Electrical", "HVAC",
    "Kitchen", "Bathrooms", "Flooring", "Paint/Interior", "Windows/Doors",
    "Cleanup/Demo", "Other",
]

# --------------------------------------------------------------------------- #
# Address matching
# --------------------------------------------------------------------------- #
_SUFFIX = {
    "street": "st", "drive": "dr", "road": "rd", "avenue": "ave", "lane": "ln",
    "court": "ct", "circle": "cir", "boulevard": "blvd", "highway": "hwy",
    "place": "pl", "north": "n", "south": "s", "east": "e", "west": "w",
}


def address_tokens(text):
    words = re.sub(r"[^a-z0-9 ]+", " ", (text or "").lower()).split()
    return [_SUFFIX.get(w, w) for w in words]


def match_property(heard, candidates):
    """candidates: [{'propertyId','label'}]. Returns propertyId only when exactly
    one distinct property matches (same house number, all spoken words present)."""
    toks = address_tokens(heard)
    if not toks or not toks[0].isdigit():
        return None
    number, rest = toks[0], [t for t in toks[1:] if t != "st"]
    if not rest:  # a bare "180 St" must not match any 180
        return None
    hits = set()
    for c in candidates:
        ct = address_tokens(c["label"])
        if not ct or ct[0] != number:
            continue
        if all(w in ct[1:] for w in rest):
            hits.add(c["propertyId"])
    return next(iter(hits)) if len(hits) == 1 else None


def folder_name(heard, candidates, matched_id):
    """Prefer the matched candidate's own label so the folder matches the portal."""
    if matched_id:
        for c in candidates:
            if c["propertyId"] == matched_id and address_tokens(c["label"])[:1] == address_tokens(heard)[:1]:
                return c["label"].strip()
    return re.sub(r"\s+", " ", (heard or "").strip())


# --------------------------------------------------------------------------- #
# Prompts
# --------------------------------------------------------------------------- #
INTRO_PROMPT = (
    "This is a property walkthrough video. At the very start, the speaker says the street "
    "address and what kind of walkthrough it is, for example '180 Virginia, turnover' or "
    "'46 South Harris, deal walkthrough'. Listen to the opening and return ONLY JSON: "
    '{"address": "<address as spoken, e.g. 180 Virginia>", '
    '"kind": "deal" or "turnover" or "unknown", "heard": "<the exact opening words>"}. '
    "kind is 'deal' for a house not bought yet (deal, offer, buying, looking at, walkthrough "
    "before purchase) and 'turnover' for a rental unit between tenants (turnover, make ready, "
    "vacant unit, move-out). If you are not sure, use 'unknown'. Never guess an address."
)

_COMMON = (
    "Watch the whole video and use BOTH the speaker's narration and what you can see. "
    "Only report what was said or shown; never invent rooms, features, measurements or prices. "
    "Where you are unsure, say so. 'moment_seconds' is where in the video it is visible (integer seconds). "
    "Return ONLY JSON, no markdown fences."
)

DEAL_PROMPT = (
    "This is a walkthrough of a house Thomas has NOT bought yet, for an investment deal check. "
    + _COMMON +
    " Build a repair list with rough contractor-cost ranges in USD for Middle Tennessee (materials and labor). "
    "Include everything the speaker mentions and anything clearly visible that needs work. "
    'JSON shape: {"summary": "<3-5 sentences>", "items": [{"category": one of '
    + json.dumps(REPAIR_CATEGORIES) +
    ', "item": "<what needs doing>", "low": <number>, "high": <number>, '
    '"basis": "said" or "seen" or "assumed", "moment_seconds": <int>}], '
    '"unknowns": ["<things you could not judge from the video, e.g. roof age, crawlspace, HVAC age>"], '
    '"questions": ["<things to check before closing>"]}. '
    "low <= high. Use basis 'assumed' when you are estimating something not directly stated or visible."
)

TURNOVER_PROMPT = (
    "This is a walkthrough of a rental unit between tenants. " + _COMMON +
    " Write (1) a punch list for a handyman and (2) a rental listing draft. "
    "The listing must only use facts that were said or clearly shown; list any missing facts (rent, deposit, "
    "pets, utilities, application link, bed and bath count if not stated) in 'unknown_facts' instead of making "
    "them up, and write '[rent]' where a price belongs. Follow fair housing rules: describe the home, never the "
    "people it is for. "
    'JSON shape: {"summary": "<2-4 sentences>", "ready_in_days": <int days until the unit will be ready, or null>, '
    '"punch_items": [{"room": "<room>", "task": "<specific task>", "priority": "must" or "should" or "nice", '
    '"who": "handyman" or "cleaner" or "other", "moment_seconds": <int>}], '
    '"listing": {"headline": "<short>", "description": "<150-250 words>", "highlights": ["<bullets>"], '
    '"unknown_facts": ["<missing facts>"]}, '
    '"photo_moments": [{"moment_seconds": <int>, "room": "<room>", "caption": "<short>"}]}. '
    "photo_moments: up to 8 well-lit, representative moments for listing photos (one per room, best view). "
    "Do not pick moments showing personal belongings, people, or documents."
)


# --------------------------------------------------------------------------- #
# Output parsing and formatting
# --------------------------------------------------------------------------- #
def parse_json(text):
    """Gemini wraps JSON in ``` fences despite instructions; strip them first."""
    t = (text or "").strip()
    t = re.sub(r"^```(?:json)?\s*", "", t)
    t = re.sub(r"\s*```$", "", t)
    return json.loads(t)


def clean_intro(d):
    kind = str(d.get("kind", "")).lower()
    address = re.sub(r"\s+", " ", str(d.get("address", "")).strip())
    if kind not in KINDS or not address:
        return None
    return {"kind": kind, "address": address, "heard": str(d.get("heard", ""))}


def _money(v):
    try:
        n = float(v)
    except (TypeError, ValueError):
        return None
    return n if n >= 0 else None


def clean_repair_items(items):
    out = []
    for it in items or []:
        low, high = _money(it.get("low")), _money(it.get("high"))
        if low is None or high is None or not str(it.get("item", "")).strip():
            continue
        if low > high:
            low, high = high, low
        cat = it.get("category") if it.get("category") in REPAIR_CATEGORIES else "Other"
        basis = it.get("basis") if it.get("basis") in ("said", "seen", "assumed") else "assumed"
        out.append({
            "category": cat, "item": str(it["item"]).strip(), "low": round(low), "high": round(high),
            "basis": basis, "moment_seconds": int(it.get("moment_seconds") or 0),
        })
    return out


def repair_totals(items):
    """Totals are summed here, never taken from the model."""
    return sum(i["low"] for i in items), sum(i["high"] for i in items)


def _ts(sec):
    return f"{int(sec) // 60}:{int(sec) % 60:02d}"


def format_repair_list(items, unknowns=(), questions=()):
    lo, hi = repair_totals(items)
    lines = []
    for cat in REPAIR_CATEGORIES:
        rows = [i for i in items if i["category"] == cat]
        if not rows:
            continue
        lines.append(f"{cat} (${sum(r['low'] for r in rows):,} to ${sum(r['high'] for r in rows):,})")
        for r in rows:
            tag = "" if r["basis"] != "assumed" else " [estimate]"
            lines.append(f"- {r['item']}: ${r['low']:,} to ${r['high']:,}{tag} (video {_ts(r['moment_seconds'])})")
        lines.append("")
    lines.append(f"Total: ${lo:,} to ${hi:,}")
    if unknowns:
        lines += ["", "Could not judge from the video:"] + [f"- {u}" for u in unknowns]
    if questions:
        lines += ["", "Check before closing:"] + [f"- {q}" for q in questions]
    return "\n".join(lines)


def clean_punch_items(items):
    order = {"must": 0, "should": 1, "nice": 2}
    out = []
    for it in items or []:
        if not str(it.get("task", "")).strip():
            continue
        out.append({
            "room": str(it.get("room") or "General").strip(),
            "task": str(it["task"]).strip(),
            "priority": it.get("priority") if it.get("priority") in order else "should",
            "who": it.get("who") if it.get("who") in ("handyman", "cleaner", "other") else "handyman",
            "moment_seconds": int(it.get("moment_seconds") or 0),
        })
    out.sort(key=lambda i: order[i["priority"]])
    return out


def format_punch_list(items):
    lines = []
    for pr, label in (("must", "Must do before showing"), ("should", "Should do"), ("nice", "Nice to have")):
        rows = [i for i in items if i["priority"] == pr]
        if not rows:
            continue
        lines.append(label)
        for r in rows:
            who = "" if r["who"] == "handyman" else f" [{r['who']}]"
            lines.append(f"- {r['room']}: {r['task']}{who} (video {_ts(r['moment_seconds'])})")
        lines.append("")
    return "\n".join(lines).strip()


def format_listing(listing):
    lines = [listing.get("headline", "").strip(), "", listing.get("description", "").strip()]
    if listing.get("highlights"):
        lines += ["", "Highlights:"] + [f"- {h}" for h in listing["highlights"]]
    if listing.get("unknown_facts"):
        lines += ["", "FILL IN BEFORE POSTING (not in the video):"] + [f"- {u}" for u in listing["unknown_facts"]]
    lines += ["", "DRAFT: not posted anywhere."]
    return "\n".join(lines).strip()


def showing_slots(today, ready_in_days=None, count=6):
    """Suggested slots only: weekdays 5:30pm and Saturdays 10am, starting the day
    after the unit is ready (default 3 days). Does not read any calendar."""
    start = today + timedelta(days=max(1, int(ready_in_days if ready_in_days is not None else 3)))
    slots, d = [], start
    while len(slots) < count:
        if d.weekday() < 5:
            slots.append(f"{d.strftime('%a %b')} {d.day}, 5:30 PM")
        elif d.weekday() == 5:
            slots.append(f"{d.strftime('%a %b')} {d.day}, 10:00 AM")
        d += timedelta(days=1)
    return slots


def sanitize_error(exc):
    """Keep errors useful but strip anything that looks like a key or token."""
    s = f"{type(exc).__name__}: {exc}"
    s = re.sub(r"(key|token|pat|secret|authorization)=[^&\s]+", r"\1=[redacted]", s, flags=re.I)
    s = re.sub(r"AIza[0-9A-Za-z_\-]{20,}", "[redacted]", s)
    s = re.sub(r"pat[0-9A-Za-z]{10,}\.[0-9a-f]{20,}", "[redacted]", s)
    s = re.sub(r"Bearer\s+\S+", "Bearer [redacted]", s)
    return s[:800]


# --------------------------------------------------------------------------- #
# Pipeline
# --------------------------------------------------------------------------- #
def process_video(file, deps, today=None, model=""):
    """file: {'id','name','webViewLink'}. deps: see tests for the interface.
    Creates the Airtable record BEFORE moving the video, so a failure never
    leaves a filed video without a report. Returns the Airtable record id."""
    today = today or date.today()
    source_key = f"drive:{file['id']}"
    base = {"Source Key": source_key, "Video Link": file.get("webViewLink", ""), "Model": model,
            "Processed At": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")}
    path = None
    handle = None
    try:
        path = deps.download(file)
        handle = deps.gemini_upload(path)

        intro = clean_intro(parse_json(deps.gemini_json(handle, INTRO_PROMPT)))
        if not intro:
            return deps.airtable_create({
                **base, "Name": f"Unlabeled walkthrough {file.get('name', '')}".strip(), "Status": "Failed",
                "Error": "Could not hear an address and type at the start (say e.g. '180 Virginia, turnover'). "
                         "Video left in the inbox. Delete this record to retry."})

        candidates = deps.property_candidates()
        pid = match_property(intro["address"], candidates)
        label = folder_name(intro["address"], candidates, pid)
        fields = {
            **base, "Name": f"{label} - {KINDS[intro['kind']]} - {today.isoformat()}",
            "Address Heard": intro["address"], "Type": KINDS[intro["kind"]],
            "Status": "Needs review" if pid else "Needs property match",
        }
        if pid:
            fields["Property"] = [pid]

        if intro["kind"] == "deal":
            data = parse_json(deps.gemini_json(handle, DEAL_PROMPT))
            items = clean_repair_items(data.get("items"))
            lo, hi = repair_totals(items)
            fields.update({
                "Summary": str(data.get("summary", "")),
                "Repair List": format_repair_list(items, data.get("unknowns") or [], data.get("questions") or []),
                "Repair Items JSON": json.dumps({"items": items, "total_low": lo, "total_high": hi}),
                "Repair Total Low": lo, "Repair Total High": hi,
            })
            frames = []
        else:
            data = parse_json(deps.gemini_json(handle, TURNOVER_PROMPT))
            punch = clean_punch_items(data.get("punch_items"))
            fields.update({
                "Summary": str(data.get("summary", "")),
                "Punch List": format_punch_list(punch),
                "Listing Draft": format_listing(data.get("listing") or {}),
                "Showing Slots": "\n".join(showing_slots(today, data.get("ready_in_days"))),
            })
            frames = [m for m in (data.get("photo_moments") or [])
                      if isinstance(m, dict) and isinstance(m.get("moment_seconds"), (int, float))][:8]

        folder_id, folder_url = deps.folder_for(label)
        fields["Folder Link"] = folder_url
        frame_links = []
        for n, m in enumerate(frames, 1):
            try:
                jpg = deps.extract_frame(path, int(m["moment_seconds"]))
                url = deps.drive_upload_jpeg(folder_id, f"{n:02d} {m.get('room', 'frame')}.jpg", jpg)
                frame_links.append(f"{m.get('room', '')}: {m.get('caption', '')} {url}".strip())
            except Exception as e:  # a bad frame must not lose the report
                frame_links.append(f"frame {n} skipped: {sanitize_error(e)}")
        if frame_links:
            fields["Frame Links"] = "\n".join(frame_links)

        rec_id = deps.airtable_create(fields)
    except Exception as e:
        # 2: if even the failure record cannot be written, do not abort the whole run;
        # the video stays in the inbox and is retried on the next check.
        try:
            return deps.airtable_create({**base, "Name": f"Failed: {file.get('name', file['id'])}",
                                         "Status": "Failed", "Error": sanitize_error(e)})
        except Exception:
            return None
    else:
        # 1: the report exists; a move failure must not create a second, Failed record.
        try:
            deps.drive_move(file["id"], folder_id)
        except Exception as e:
            try:
                deps.airtable_update(rec_id, {"Error": "Report saved but the video could not be moved out of the inbox: " + sanitize_error(e)})
            except Exception:
                pass
        return rec_id
    finally:
        if handle is not None:
            try:
                deps.gemini_delete(handle)
            except Exception:
                pass
        if path:
            try:
                deps.cleanup(path)
            except Exception:
                pass
