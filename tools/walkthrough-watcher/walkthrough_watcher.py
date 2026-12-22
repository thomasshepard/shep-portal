"""Walkthrough watcher: Drive inbox -> Gemini (video) -> private Drive filing + Airtable.

Runs on Thomas's PC like the Call Transcriber. See README.md for setup.
Secrets come only from config.env; nothing is printed or logged from it.
Never shares or publishes a Drive file: the only Drive calls are list, download,
create folder, upload (private) and move.
"""
import argparse
import io
import mimetypes
import os
import shutil
import subprocess
import sys
import tempfile
import time
from datetime import date
from pathlib import Path

import requests

import walkthrough_core as core

CONFIG_PATH = Path(os.environ.get("WALKTHROUGH_CONFIG", r"C:\Users\thoma\WalkthroughWatcher\config.env"))
AIRTABLE_BASE = "appeuX9BHNgVXxdYZ"
PROPERTY_TABLE = "tblsFZ6bhUwsnPLaj"
UNITS_TABLE = "tbl2tk7EjtR2k65WR"
DRIVE_SCOPE = ["https://www.googleapis.com/auth/drive"]
FOLDER_MIME = "application/vnd.google-apps.folder"


def load_config(path=CONFIG_PATH):
    cfg = {}
    for line in Path(path).read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if line and not line.startswith("#") and "=" in line:
            k, v = line.split("=", 1)
            cfg[k.strip()] = v.strip().strip('"')
    for key in ("GEMINI_API_KEY", "AIRTABLE_PAT", "GOOGLE_SERVICE_ACCOUNT_FILE", "INBOX_FOLDER_ID", "ROOT_FOLDER_ID"):
        if not cfg.get(key):
            raise SystemExit(f"config.env is missing {key}")
    cfg.setdefault("GEMINI_MODEL", "gemini-2.5-flash")
    return cfg


class Deps:
    """Real implementations of the interface process_video expects."""

    def __init__(self, cfg):
        from google import genai
        from google.oauth2 import service_account
        from googleapiclient.discovery import build

        self.cfg = cfg
        self.model = cfg["GEMINI_MODEL"]
        self.gemini = genai.Client(api_key=cfg["GEMINI_API_KEY"])
        creds = service_account.Credentials.from_service_account_file(cfg["GOOGLE_SERVICE_ACCOUNT_FILE"], scopes=DRIVE_SCOPE)
        self.drive = build("drive", "v3", credentials=creds, cache_discovery=False)
        self.air = requests.Session()
        self.air.headers["Authorization"] = f"Bearer {cfg['AIRTABLE_PAT']}"

    # --- Drive ---------------------------------------------------------------
    def list_inbox(self):
        q = f"'{self.cfg['INBOX_FOLDER_ID']}' in parents and mimeType contains 'video/' and trashed = false"
        files, token = [], None
        while True:
            res = self.drive.files().list(q=q, fields="nextPageToken,files(id,name,webViewLink,mimeType)", orderBy="createdTime",
                                          supportsAllDrives=True, includeItemsFromAllDrives=True, pageSize=100,
                                          pageToken=token).execute()
            files += res.get("files", [])
            token = res.get("nextPageToken")
            if not token:
                return files

    def download(self, file):
        from googleapiclient.http import MediaIoBaseDownload
        tmp = Path(tempfile.mkdtemp(prefix="walkthrough_"))
        path = tmp / (file["id"] + Path(file["name"]).suffix.lower())
        try:
            with open(path, "wb") as fh:
                dl = MediaIoBaseDownload(fh, self.drive.files().get_media(fileId=file["id"], supportsAllDrives=True), chunksize=32 * 1024 * 1024)
                done = False
                while not done:
                    _, done = dl.next_chunk()
        except Exception:
            shutil.rmtree(tmp, ignore_errors=True)  # no partial video left behind
            raise
        self._mime = file.get("mimeType") or mimetypes.guess_type(str(path))[0] or "video/mp4"
        return str(path)

    def cleanup(self, path):
        shutil.rmtree(Path(path).parent, ignore_errors=True)

    def folder_for(self, name):
        root = self.cfg["ROOT_FOLDER_ID"]
        safe = name.replace("\\", " ").replace("'", " ")
        q = f"'{root}' in parents and mimeType = '{FOLDER_MIME}' and name = '{safe}' and trashed = false"
        found = self.drive.files().list(q=q, fields="files(id,webViewLink)", supportsAllDrives=True,
                                        includeItemsFromAllDrives=True).execute().get("files", [])
        if found:
            return found[0]["id"], found[0]["webViewLink"]
        made = self.drive.files().create(body={"name": safe, "mimeType": FOLDER_MIME, "parents": [root]},
                                         fields="id,webViewLink", supportsAllDrives=True).execute()
        return made["id"], made["webViewLink"]

    def drive_upload_jpeg(self, folder_id, name, data):
        from googleapiclient.http import MediaIoBaseUpload
        media = MediaIoBaseUpload(io.BytesIO(data), mimetype="image/jpeg")
        made = self.drive.files().create(body={"name": name, "parents": [folder_id]}, media_body=media,
                                         fields="webViewLink", supportsAllDrives=True).execute()
        return made["webViewLink"]

    def drive_move(self, file_id, folder_id):
        self.drive.files().update(fileId=file_id, addParents=folder_id, removeParents=self.cfg["INBOX_FOLDER_ID"],
                                  fields="id", supportsAllDrives=True).execute()

    # --- Gemini --------------------------------------------------------------
    def gemini_upload(self, path):
        f = self.gemini.files.upload(file=path, config={"mime_type": getattr(self, "_mime", "video/mp4")})
        try:
            for _ in range(120):  # up to ~10 minutes of server-side processing
                if f.state.name != "PROCESSING":
                    break
                time.sleep(5)
                f = self.gemini.files.get(name=f.name)
            if f.state.name != "ACTIVE":
                raise RuntimeError(f"Gemini could not process the video (state {f.state.name})")
        except Exception:
            try:
                self.gemini.files.delete(name=f.name)  # never leave the video on Google's servers
            except Exception:
                pass
            raise
        return f

    def gemini_json(self, handle, prompt):
        from google.genai import types
        r = self.gemini.models.generate_content(
            model=self.model, contents=[handle, prompt],
            config=types.GenerateContentConfig(response_mime_type="application/json", temperature=0.2))
        return r.text

    def gemini_delete(self, handle):
        self.gemini.files.delete(name=handle.name)  # do not leave the video on Google's servers

    # --- Frames (ffmpeg auto-rotates iPhone video) ---------------------------
    def extract_frame(self, path, sec):
        if not shutil.which("ffmpeg"):
            raise RuntimeError("ffmpeg is not installed")
        out = subprocess.run(["ffmpeg", "-v", "error", "-ss", str(sec), "-i", path, "-frames:v", "1", "-q:v", "3",
                              "-f", "image2pipe", "-vcodec", "mjpeg", "-"], capture_output=True, timeout=120)
        if out.returncode != 0 or not out.stdout:
            raise RuntimeError("ffmpeg could not read that frame")
        return out.stdout

    # --- Airtable ------------------------------------------------------------
    def _air_list(self, table, fields):
        recs, offset = [], None
        while True:
            params = [("fields[]", f) for f in fields] + ([("offset", offset)] if offset else [])
            r = self.air.get(f"https://api.airtable.com/v0/{AIRTABLE_BASE}/{table}", params=params, timeout=60)
            r.raise_for_status()
            j = r.json()
            recs += j["records"]
            offset = j.get("offset")
            if not offset:
                return recs

    def property_candidates(self):
        out = [{"propertyId": r["id"], "label": r["fields"].get("Address", "")} for r in self._air_list(PROPERTY_TABLE, ["Address"])]
        for u in self._air_list(UNITS_TABLE, ["Name", "Property"]):
            for pid in u["fields"].get("Property", []):
                out.append({"propertyId": pid, "label": u["fields"].get("Name", "")})
        return [c for c in out if c["label"]]

    def processed_keys(self):
        recs = self._air_list(core.AIRTABLE_TABLE_ID, ["Source Key"])
        return {r["fields"].get("Source Key") for r in recs}

    def airtable_update(self, record_id, fields):
        r = self.air.patch(f"https://api.airtable.com/v0/{AIRTABLE_BASE}/{core.AIRTABLE_TABLE_ID}/{record_id}",
                           json={"fields": fields, "typecast": True}, timeout=60)
        r.raise_for_status()

    def airtable_create(self, fields):
        r = self.air.post(f"https://api.airtable.com/v0/{AIRTABLE_BASE}/{core.AIRTABLE_TABLE_ID}",
                          json={"fields": fields, "typecast": True}, timeout=60)
        r.raise_for_status()
        return r.json()["id"]


def run_once(deps):
    seen = deps.processed_keys()
    todo = [f for f in deps.list_inbox() if f"drive:{f['id']}" not in seen]
    for f in todo:
        print(f"Processing {f['name']} ...", flush=True)
        rec = core.process_video(f, deps, today=date.today(), model=deps.model)
        print(f"  -> Airtable record {rec or 'NOT SAVED, will retry'}", flush=True)
    return len(todo)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--once", action="store_true", help="process the inbox once and exit")
    ap.add_argument("--interval", type=int, default=300, help="seconds between checks when watching")
    args = ap.parse_args()
    deps = Deps(load_config())
    if args.once:
        run_once(deps)
        return
    while True:
        try:
            run_once(deps)
        except Exception as e:  # keep watching; never print config
            print("Run failed:", core.sanitize_error(e), file=sys.stderr, flush=True)
        time.sleep(args.interval)


if __name__ == "__main__":
    main()
