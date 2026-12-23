# Hermes weather alert: install steps (run on the Hermes VPS)

Connect from the PC: `ssh hermes@145.79.2.152` (no sudo needed for any step).
Never print, paste or log the Telegram bot token or chat id.

```bash
# 1. Get the files (pinned to the reviewed commit)
mkdir -p ~/hermes-weather/samples && cd ~/hermes-weather
B=https://raw.githubusercontent.com/thomasshepard/shep-portal/f5491d390bcd516ec4b7aa03b8eb4f86412da103/tools/hermes-weather
for f in weather_alert.py test_weather_alert.py hermes_cron_headlines.py samples/alerts_active.json samples/lsr_list_ohx.json samples/lsr_product.json; do curl -fsSL "$B/$f" -o "$f" || echo "FAILED $f"; done

# 2. Offline tests (expect "OK", 12 tests)
python3 test_weather_alert.py

# 3. Confirm the county codes against the live Weather Service (expect "ok" on each line)
python3 weather_alert.py --check-zones

# 4. Setup check: prints only "found"/"MISSING", never values
python3 weather_alert.py --check
#    If token or chat id is MISSING: run `hermes config env-path` and put that path in
#    ~/hermes-weather/config.json as {"env_file": "<that path>"}, then re-run --check.

# 5. Live dry run: prints any alert text that would go out right now, sends nothing
python3 weather_alert.py --dry-run

# 6. One test message to Thomas's own Telegram chat, then turn it on (every minute)
python3 weather_alert.py --test-send
(crontab -l 2>/dev/null | grep -v hermes-weather/weather_alert.py; echo "* * * * * cd \$HOME/hermes-weather && $(command -v python3) weather_alert.py >/dev/null 2>&1") | crontab -
crontab -l | grep hermes-weather
```

If `crontab` isn't available, report that instead of working around it.

## 7. Plain first line on Hermes's own scheduled messages

Wording/format only: no schedules, no new jobs, no restart.

```bash
# 7a. List the jobs (changes nothing), then apply. --apply backs up jobs.json first and prints the backup path.
python3 ~/hermes-weather/hermes_cron_headlines.py
python3 ~/hermes-weather/hermes_cron_headlines.py --apply
```

What --apply does to each AI (prompt) job that sends to Telegram:
- adds a first-line rule to the end of its prompt: open with one plain line saying what the message is about and the main result, details below, no title/job name/id;
- sets `wrap_response: false` on the job, which removes Hermes's "Cronjob Response: <name> / (job_id: ...) / -------------" header and the "To stop or manage this job..." footer. That header is what shows on the iPhone notification today.
Script-only jobs are listed but left alone (their wording lives in the script).

7b. Only if the helper printed "Per-job wrapper switch supported by this Hermes: no":
```bash
cp ~/.hermes/config.yaml ~/.hermes/config.yaml.bak-$(date +%Y%m%d)
hermes config set cron.wrap_response false
```
This turns the header off for all scheduled jobs. Newer Hermes reads it at each delivery; if this
older version only reads it at startup, do NOT restart Hermes: report that a restart is needed.

## Turning things off
- Pause weather alerts: `touch ~/hermes-weather/PAUSE` (resume: `rm ~/hermes-weather/PAUSE`)
- Remove completely: `crontab -l | grep -v hermes-weather | crontab -`
- Tornado alerts only (no severe thunderstorms): `echo '{"include_severe_thunderstorm": false}' > ~/hermes-weather/config.json`
- Undo the cron headline change: copy the backup path that --apply printed over `~/.hermes/cron/jobs.json`
  (and for 7b: copy config.yaml.bak-* back).

Log of sends and errors: `~/hermes-weather/log.txt` (no tokens in it).
