#!/usr/bin/env python3
"""Decide which github-loop roles to fire for one GitHub event. No secrets, no network.

Usage: route_event.py --event <name> --payload <file> --owner <login> [--output <file>]
Used by the loop-fire workflow (references/events.md); the decision table lives in KEYWORD_ROLES and HEADER_ROLES,
plus the owner's merge phrase (merge_phrase in the settings, read once per run with config.load()), which starts Code.
Prints the roles (one per line). With --output, also appends "roles=lead,code" for GitHub Actions.
Comment text is only parsed here, never printed, so it cannot reach a shell or a payload.
"""
import argparse
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from loop_guard import KEYWORD, first_header, is_autopilot  # noqa: E402
import config  # noqa: E402

KEYWORD_ROLES = {"APPROVED": ["code"], "REVISE:": ["lead"], "CONTINUE:": ["lead", "code"]}
HEADER_ROLES = {("lead", "approval"): ["code"], ("code", "result"): ["lead"],
                ("lead", "verdict"): ["code"]}


def _login(value):
    return (value or {}).get("login", "") if isinstance(value, dict) else ""


def _is_owner(person, owner):
    return _login(person).lower() == owner.lower() and \
        person.get("author_association") in (None, "", "OWNER")


def route_issue(payload, owner):
    issue = payload.get("issue") or {}
    if "pull_request" in issue or not _is_owner(issue.get("user"), owner):
        return []
    if _login(payload.get("sender")).lower() != owner.lower():
        return []
    if payload.get("action") not in ("opened", "labeled"):
        return []
    if payload.get("action") == "labeled" and (payload.get("label") or {}).get("name") != "to-code":
        return []
    names = {l.get("name") for l in issue.get("labels") or []}
    if "to-code" not in names:
        return []
    return ["lead"] if is_autopilot(issue.get("body")) else ["code"]


def merge_phrase_roles(payload, owner, phrase):
    """["code"] when the owner comments the merge phrase on their own PR (with that PR's number, the
    same test as merge_phrase_given in loop_gh.py) or on their own Autopilot issue (any PR number).
    The merge gate still decides; this only starts Code."""
    issue = payload.get("issue") or {}
    comment = payload.get("comment") or {}
    if not phrase or payload.get("action") != "created":
        return []
    if not _is_owner(issue.get("user"), owner) or not _is_owner(comment.get("user"), owner):
        return []
    body = (comment.get("body") or "").strip()
    if "pull_request" in issue:
        n = issue.get("number")
        ok = isinstance(n, int) and not isinstance(n, bool) and n > 0 and body == phrase.replace("{n}", str(n))
        return ["code"] if ok else []
    if not is_autopilot(issue.get("body")):
        return []
    parts = phrase.split("{n}")  # every {n} must name the same positive number, without a leading zero
    pattern = re.escape(parts[0]) + "".join(
        (r"(?P<n>[1-9][0-9]*)" if i == 0 else r"(?P=n)") + re.escape(p) for i, p in enumerate(parts[1:]))
    return ["code"] if len(parts) > 1 and re.fullmatch(pattern, body) else []


def load_merge_phrase(path=None):
    """The merge phrase from the settings, or None. Unreadable or invalid settings switch only this row
    off, with a message on stderr; the message names the settings problem, never comment text."""
    try:
        return config.load(path).get("merge_phrase")
    except (OSError, ValueError) as e:
        print("merge phrase routing is off: the settings could not be read (%s)" % type(e).__name__,
              file=sys.stderr)
        return None


def route_comment(payload, owner, phrase=None):
    issue = payload.get("issue") or {}
    comment = payload.get("comment") or {}
    merge = merge_phrase_roles(payload, owner, phrase)
    if merge:
        return merge
    if payload.get("action") != "created" or "pull_request" in issue:
        return []
    if not _is_owner(issue.get("user"), owner) or not _is_owner(comment.get("user"), owner):
        return []
    body = comment.get("body") or ""
    head = first_header(body)
    if head is not None:
        if head.get("type") == "result" and head.get("phase") != "2":
            return []
        return list(HEADER_ROLES.get((head.get("from"), head.get("type")), []))
    m = KEYWORD.match(body)
    return list(KEYWORD_ROLES.get(m.group(1), [])) if m else []


def route(event, payload, owner, phrase=None):
    """phrase: the merge phrase from the settings (main reads it once); None switches that row off."""
    if event == "issues":
        return route_issue(payload, owner)
    if event == "issue_comment":
        return route_comment(payload, owner, phrase)
    if event == "workflow_dispatch":
        role = (payload.get("inputs") or {}).get("role")
        ok = _login(payload.get("sender")).lower() == owner.lower()
        return [role] if ok and role in ("lead", "code") else []
    return []


def issue_number(payload):
    n = (payload.get("issue") or {}).get("number")
    return n if isinstance(n, int) and n > 0 else 0


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--event", required=True)
    ap.add_argument("--payload", required=True)
    ap.add_argument("--owner", required=True)
    ap.add_argument("--output")
    a = ap.parse_args(argv)
    with open(a.payload, encoding="utf-8") as f:
        payload = json.load(f)
    phrase = load_merge_phrase() if a.event == "issue_comment" else None
    roles = route(a.event, payload, a.owner, phrase)
    for r in roles:
        print(r)
    if not roles:
        print("nothing to fire", file=sys.stderr)
    if a.output:
        with open(a.output, "a", encoding="utf-8") as f:
            f.write("roles=%s\nissue=%d\n" % (",".join(roles), issue_number(payload)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
