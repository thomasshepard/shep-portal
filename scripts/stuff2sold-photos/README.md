# stuff2sold-photos
Inbox: C:\Users\thoma\Google Drive Streaming\My Drive\Stuff2Sold\Inbox (Drive: My Drive > Stuff2Sold > Inbox)
Name files by item tag: 7.jpg, 7-2.jpg, 7-3.png. jpg/png/gif/webp/heic, 4 MB max each.
Done files go to Stuff2Sold\Done\<consignor name>. Unmatched files stay in Inbox and are logged.
Run now:  powershell -File D:\stuff2sold-photos\run-photos.ps1   (add -DryRun to preview)
Nightly: scheduled task "Stuff2Sold photos nightly", 3:00 AM. Logs in D:\stuff2sold-photos\logs.
Only adds to Photos (never replaces). Token comes from the AIRTABLE_TOKEN user variable.
Upload goes through the stuff2sold-prices Supabase function, protected by the user variable S2S_PHOTO_SECRET (same value in Supabase). No Airtable token on this PC. Max 4 MB per file.
