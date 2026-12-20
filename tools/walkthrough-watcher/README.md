# Walkthrough watcher

Drop an iPhone walkthrough video in the Drive folder **Walkthroughs inbox**, saying the address and type first
("180 Virginia, turnover" or "46 South Harris, deal walkthrough"). Within a few minutes the watcher:

1. Sends the whole video (sound and picture) to Gemini and reads the opening to get the address and type.
2. **Deal walkthrough** (not bought yet): repair list with low/high cost per item (totals added up in code), unknowns,
   and questions to check. Structured copy is in `Repair Items JSON` for the deal check / YFRP calculator.
   **Rental turnover**: handyman punch list, rental listing draft (missing facts flagged, `[rent]` left blank),
   suggested showing slots, and listing photo frames saved in the address folder.
3. Files the video (and frames) in that address's folder under the root folder, creating it if needed.
4. Writes a `Walkthroughs` record in the Property Management Airtable base, linked to the property. If the address
   does not match exactly one property it is marked **Needs property match** (never guessed); link it in the portal.

Nothing is posted, sent or listed, and no Drive file is shared or made public. Records are drafts for review.
The Gemini copy of each video is deleted after processing.

## One-time setup (you do this; the agent has no keys)
1. In Drive create **Walkthroughs inbox**. Note its folder ID, and the ID of your `_Real Estate Investing` folder (root).
2. Google Cloud: create a project, enable the Drive API, create a **service account**, download its JSON key to
   `C:\Users\thoma\WalkthroughWatcher\service-account.json`.
3. Share **Walkthroughs inbox** and the root folder with the service account's email as **Editor** (it can then only see those).
4. Get a Gemini API key (Google AI Studio). Use the PAT you already use for Airtable (needs access to the Property Management base).
5. `python -m venv C:\Users\thoma\WalkthroughWatcher\venv`, activate it, `pip install -r requirements.txt`, install `ffmpeg` (for photo frames).
6. Copy `config.example.env` to `C:\Users\thoma\WalkthroughWatcher\config.env` and fill it in.
7. Test: `python walkthrough_watcher.py --once` with one short test video. Then run it without `--once` at login.

Cost: one video is analysed twice (opening, then the full report) with a Flash-class model; typically cents per video.
Frame links are Drive links only you can open. To retry a failed video, delete its Airtable record.

## Tests
`python -m unittest -q test_walkthrough_core` (no network, no keys).
