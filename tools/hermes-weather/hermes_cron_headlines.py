#!/usr/bin/env python3
"""Give Hermes's scheduled (cron) Telegram messages a plain first line.

  python3 hermes_cron_headlines.py           list jobs, change nothing
  python3 hermes_cron_headlines.py --apply   back up jobs.json, then for each agent job that
                                             delivers somewhere: add a first-line rule to its
                                             prompt and turn off the "Cronjob Response:" wrapper
Changes wording/format only: no schedules, no new jobs, no restart.
Undo: copy the printed backup file back over jobs.json.
"""
import fcntl
import json
import os
import shutil
import sys
import time

MARKER = "[plain-first-line v1]"
RULE = (
    "\n\n" + MARKER + " Format for Telegram: start your reply with one short plain line that says "
    "what this message is about and the main result, the way you'd text it to me, for example "
    "\"2 new rental leads today, 1 needs a reply\" or \"Nothing new in your inbox this morning\". "
    "Put any details below that line. Don't start with a title, the job name, an id or technical words."
)


def hermes_home():
    return os.environ.get("HERMES_HOME") or os.path.expanduser("~/.hermes")


def cron_dirs():
    home = hermes_home()
    dirs = [os.path.join(home, "cron")]
    prof = os.path.join(home, "profiles")
    if os.path.isdir(prof):
        dirs += [os.path.join(prof, p, "cron") for p in sorted(os.listdir(prof))]
    return [d for d in dirs if os.path.isfile(os.path.join(d, "jobs.json"))]


def per_job_wrap_supported():
    """True if the installed Hermes honors a per-job wrap_response (newer versions)."""
    for root in (os.path.join(hermes_home(), "hermes-agent"), os.path.expanduser("~/hermes-agent")):
        for name in ("scheduler_delivery.py", "scheduler.py"):
            p = os.path.join(root, "cron", name)
            try:
                with open(p, encoding="utf-8") as f:
                    if 'job.get("wrap_response")' in f.read():
                        return True
            except OSError:
                pass
    return False


def delivers(job):
    d = job.get("deliver")
    if isinstance(d, list):
        return any(x and x != "local" for x in d)
    return bool(d) and d != "local"


def jobs_of(data):
    return data.get("jobs", []) if isinstance(data, dict) else data


def main(argv):
    apply = "--apply" in argv
    dirs = cron_dirs()
    if not dirs:
        print("No jobs.json found under", hermes_home())
        return 1
    per_job = per_job_wrap_supported()
    print("Per-job wrapper switch supported by this Hermes:", "yes" if per_job else "no (see INSTALL.md step 7b)")
    for d in dirs:
        path = os.path.join(d, "jobs.json")
        lock_path = os.path.join(d, ".jobs.lock")
        with open(lock_path, "a+") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            with open(path, encoding="utf-8-sig") as f:
                data = json.load(f)
            changed = 0
            print("\n" + path)
            for job in jobs_of(data):
                if not isinstance(job, dict):
                    continue
                prompt = job.get("prompt") or ""
                kind = "agent" if prompt.strip() else ("script only" if job.get("script") else "empty")
                sched = (job.get("schedule") or {}).get("display") if isinstance(job.get("schedule"), dict) else job.get("schedule")
                done = MARKER in prompt
                print("- %s | %s | %s | deliver=%s | %s%s" % (
                    job.get("id"), job.get("name"), sched, job.get("deliver"), kind,
                    " | already has first-line rule" if done else ""))
                if apply and kind == "agent" and delivers(job):
                    before = (job.get("prompt"), job.get("wrap_response"))
                    if not done:
                        job["prompt"] = prompt.rstrip() + RULE
                    if per_job:
                        job["wrap_response"] = False
                    if (job.get("prompt"), job.get("wrap_response")) != before:
                        changed += 1
                elif kind == "script only" and delivers(job):
                    print("    (script output, left as is: its wording lives in the script)")
            if apply and changed:
                backup = path + ".bak-" + time.strftime("%Y%m%d-%H%M%S")
                shutil.copy2(path, backup)
                tmp = path + ".tmp-headlines"
                with open(tmp, "w", encoding="utf-8") as f:
                    json.dump(data, f, indent=2, ensure_ascii=False)
                shutil.copymode(path, tmp)
                os.replace(tmp, path)
                print("Updated %d job(s). Backup: %s" % (changed, backup))
            elif apply:
                print("Nothing to change here.")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
