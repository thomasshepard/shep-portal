# stuff2sold-photos
Runs on Thomas's PC from D:\stuff2sold-photos (this folder is the source; copy it there after a change).
Inbox: C:\Users\thoma\Google Drive Streaming\My Drive\Stuff2Sold\Inbox (Drive: My Drive > Stuff2Sold > Inbox)

A photo reaches an item two ways:
- Name the file by item tag: 7.jpg, 7-2.jpg, 7-3.png.
- Or list file names in the item's "Photo files" field, comma separated: IMG_4172, IMG_4173.

Listed JPG/PNG files are sent as upright JPEGs, 2000 x 2666 at most, under the same name. A file is never added
twice to an item (matched by name without extension). It moves to Done\<consignor name> once every item that wants
it has it; listing a file that is already in Done works too. Photos are only added, never replaced or removed.
Do not list a photo that is already on the item under its tag name (24.jpg), or it is added again.

Run now:  powershell -File D:\stuff2sold-photos\run-photos.ps1   (add -DryRun to preview)
Schedule: task "Stuff2Sold photos nightly", every 15 minutes. One log a day in D:\stuff2sold-photos\logs.
Everything goes through the stuff2sold-prices Supabase function, protected by the user variable S2S_PHOTO_SECRET
(same value in Supabase). No Airtable token is needed on this PC.
