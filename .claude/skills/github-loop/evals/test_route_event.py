#!/usr/bin/env python3
"""Replays the routing table of scripts/route_event.py (references/events.md, "What starts whom").

Each case runs the router's command line as the loop-fire workflow does: a payload file, --owner,
and the settings file named by GITHUB_LOOP_CONFIG (read with config.load()). Stdlib only.
Run: python3 -m unittest discover -s .claude/skills/github-loop/evals -p "test_*.py"
"""
import contextlib
import io
import json
import os
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "scripts"))
import route_event  # noqa: E402

OWNER = "lheiiyy"
PHRASE = "OK i-merge #{n}"
AUTOPILOT = "## Phase 1\nPlan the change.\n\n## Phase 2\nBuild it.\n"
PLAIN = "A note without the two phase headings."


def person(login=OWNER, association="OWNER"):
    return {"login": login, "author_association": association}


def comment_payload(body, number=40, on_pr=False, issue_body=AUTOPILOT, issue_author=OWNER,
                    commenter=OWNER, action="created"):
    issue = {"number": number, "user": person(issue_author), "body": issue_body, "labels": []}
    if on_pr:
        issue["pull_request"] = {"url": "https://example.invalid/pulls/%d" % number}
    return {"action": action, "issue": issue, "comment": {"body": body, "user": person(commenter)},
            "sender": {"login": commenter}}


def header(**fields):
    return "<!-- loop:v1 %s -->\nbody" % " ".join("%s=%s" % kv for kv in fields.items())


class Router(unittest.TestCase):
    settings = {"merge_phrase": PHRASE}

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.cfg_path = os.path.join(self.tmp.name, "github-loop.json")
        self.write_settings(self.settings)
        old = os.environ.get("GITHUB_LOOP_CONFIG")
        os.environ["GITHUB_LOOP_CONFIG"] = self.cfg_path
        self.addCleanup(lambda: os.environ.__setitem__("GITHUB_LOOP_CONFIG", old) if old is not None
                        else os.environ.pop("GITHUB_LOOP_CONFIG", None))

    def write_settings(self, data, raw=None):
        with open(self.cfg_path, "w", encoding="utf-8") as f:
            f.write(raw if raw is not None else json.dumps(data))

    def run_router(self, payload, event="issue_comment"):
        path = os.path.join(self.tmp.name, "payload.json")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(payload, f)
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            code = route_event.main(["--event", event, "--payload", path, "--owner", OWNER])
        self.assertEqual(code, 0)
        body = ((payload.get("comment") or {}).get("body") or "").strip()
        if body:  # comment text is parsed, never printed (events.md, security section)
            self.assertNotIn(body, out.getvalue() + err.getvalue())
        return [line for line in out.getvalue().splitlines() if line], err.getvalue()

    def roles(self, payload, event="issue_comment"):
        return self.run_router(payload, event)[0]

    def check(self, cases):
        for name, payload, want in cases:
            with self.subTest(name):
                self.assertEqual(self.roles(payload), want)


class MergePhrase(Router):
    def test_a_exact_phrase_on_the_pr(self):
        self.check([("PR 40", comment_payload("OK i-merge #40", on_pr=True), ["code"]),
                    ("PR 7", comment_payload("OK i-merge #7", number=7, on_pr=True), ["code"])])

    def test_b_whitespace_around_the_phrase(self):
        self.check([("newline", comment_payload("OK i-merge #40\n", on_pr=True), ["code"]),
                    ("spaces", comment_payload("  OK i-merge #40  ", on_pr=True), ["code"]),
                    ("crlf and tab", comment_payload("\t\r\nOK i-merge #40\r\n", on_pr=True), ["code"])])

    def test_c_other_number_on_the_pr(self):
        self.check([("#41", comment_payload("OK i-merge #41", on_pr=True), []),
                    ("#400", comment_payload("OK i-merge #400", on_pr=True), []),
                    ("#040", comment_payload("OK i-merge #040", on_pr=True), []),
                    ("#4", comment_payload("OK i-merge #4", on_pr=True), []),
                    ("no number", comment_payload("OK i-merge #", on_pr=True), [])])

    def test_d_autopilot_issue_names_any_pr(self):
        self.check([("#42 on issue 41", comment_payload("OK i-merge #42", number=41), ["code"]),
                    ("#1 on issue 41", comment_payload("OK i-merge #1\n", number=41), ["code"]),
                    ("#41 on issue 41", comment_payload("OK i-merge #41", number=41), ["code"])])

    def test_d_issue_number_must_be_a_positive_integer(self):
        self.check([("#0", comment_payload("OK i-merge #0", number=41), []),
                    ("#042", comment_payload("OK i-merge #042", number=41), []),
                    ("#-4", comment_payload("OK i-merge #-4", number=41), []),
                    ("#4x", comment_payload("OK i-merge #4x", number=41), []),
                    ("#N", comment_payload("OK i-merge #N", number=41), [])])

    def test_e_issue_that_is_not_autopilot(self):
        self.check([("plain issue", comment_payload("OK i-merge #42", number=41, issue_body=PLAIN), []),
                    ("empty body", comment_payload("OK i-merge #42", number=41, issue_body=None), [])])

    def test_f_not_the_owner(self):
        self.check([("PR commenter", comment_payload("OK i-merge #40", on_pr=True, commenter="someone"), []),
                    ("PR author", comment_payload("OK i-merge #40", on_pr=True, issue_author="someone"), []),
                    ("issue commenter", comment_payload("OK i-merge #42", number=41, commenter="someone"), []),
                    ("issue author", comment_payload("OK i-merge #42", number=41, issue_author="someone"), [])])

    def test_f_owner_login_without_owner_association(self):
        p = comment_payload("OK i-merge #40", on_pr=True)
        p["comment"]["user"]["author_association"] = "CONTRIBUTOR"
        self.assertEqual(self.roles(p), [])

    def test_g_extra_text_or_wrong_case(self):
        cases = []
        for where, kw in (("PR", {"on_pr": True}), ("issue", {"number": 40})):
            cases += [("%s before" % where, comment_payload("Sige. OK i-merge #40", **kw), []),
                      ("%s after" % where, comment_payload("OK i-merge #40 salamat", **kw), []),
                      ("%s second line" % where, comment_payload("OK i-merge #40\nthanks", **kw), []),
                      ("%s lower case" % where, comment_payload("ok i-merge #40", **kw), []),
                      ("%s upper case" % where, comment_payload("OK I-MERGE #40", **kw), [])]
        self.check(cases)

    def test_i_action_other_than_created(self):
        self.check([("edited PR", comment_payload("OK i-merge #40", on_pr=True, action="edited"), []),
                    ("deleted issue", comment_payload("OK i-merge #42", number=41, action="deleted"), [])])


class PhraseFromSettings(Router):
    def test_h_merge_phrase_unset(self):
        for name, data in (("no key", {}), ("null", {"merge_phrase": None})):
            with self.subTest(name):
                self.write_settings(data)
                self.assertEqual(self.roles(comment_payload("OK i-merge #40", on_pr=True)), [])
                self.assertEqual(self.roles(comment_payload("OK i-merge #42", number=41)), [])

    def test_h_no_settings_file(self):
        os.remove(self.cfg_path)
        self.assertEqual(self.roles(comment_payload("OK i-merge #40", on_pr=True)), [])

    def test_h_custom_phrase(self):
        self.write_settings({"merge_phrase": "Ship it #{n}"})
        self.check([("custom on PR", comment_payload("Ship it #40", on_pr=True), ["code"]),
                    ("custom on issue", comment_payload("Ship it #42", number=41), ["code"]),
                    ("old phrase on PR", comment_payload("OK i-merge #40", on_pr=True), []),
                    ("old phrase on issue", comment_payload("OK i-merge #42", number=41), [])])

    def test_h_phrase_with_regex_characters(self):
        self.write_settings({"merge_phrase": "Merge (yes) #{n}."})
        self.check([("literal", comment_payload("Merge (yes) #40.", on_pr=True), ["code"]),
                    ("dot is not a wildcard", comment_payload("Merge (yes) #40x", on_pr=True), []),
                    ("issue literal", comment_payload("Merge (yes) #42.", number=41), ["code"])])

    def test_j_settings_unreadable_or_invalid(self):
        cases = (("not JSON", None, "{not json"), ("unknown key", {"merge_phrse": PHRASE}, None),
                 ("bad phrase", {"merge_phrase": "OK i-merge"}, None), ("not an object", None, "[1]"))
        for name, data, raw in cases:
            with self.subTest(name):
                self.write_settings(data, raw)
                roles, err = self.run_router(comment_payload("OK i-merge #40", on_pr=True))
                self.assertEqual(roles, [])
                self.assertTrue(err.strip())

    def test_j_settings_path_is_a_directory(self):
        os.remove(self.cfg_path)
        os.mkdir(self.cfg_path)
        roles, err = self.run_router(comment_payload("OK i-merge #40", on_pr=True))
        self.assertEqual(roles, [])
        self.assertTrue(err.strip())


class ExistingRows(Router):
    def test_k_keyword_and_header_rows(self):
        self.check([
            ("APPROVED", comment_payload("APPROVED"), ["code"]),
            ("APPROVED with notes", comment_payload("APPROVED, go ahead"), ["code"]),
            ("REVISE:", comment_payload("REVISE: smaller scope"), ["lead"]),
            ("CONTINUE:", comment_payload("CONTINUE: merged"), ["lead", "code"]),
            ("approval relay", comment_payload(header(**{"from": "lead", "type": "approval"})), ["code"]),
            ("result phase 2", comment_payload(header(**{"from": "code", "type": "result", "phase": "2"})),
             ["lead"]),
            ("result phase 1", comment_payload(header(**{"from": "code", "type": "result", "phase": "1"})), []),
            ("verdict", comment_payload(header(**{"from": "lead", "type": "verdict"})), ["code"]),
            ("other header", comment_payload(header(**{"from": "code", "type": "hold"})), []),
            ("other text", comment_payload("Salamat po"), []),
            ("lower-case keyword", comment_payload("approved"), []),
            ("keyword on plain issue", comment_payload("APPROVED", issue_body=PLAIN), ["code"]),
            ("keyword by a stranger", comment_payload("APPROVED", commenter="someone"), []),
            ("keyword on a stranger's issue", comment_payload("APPROVED", issue_author="someone"), []),
            ("keyword edited", comment_payload("APPROVED", action="edited"), []),
        ])

    def test_k_rows_hold_without_settings(self):
        self.write_settings(None, "{not json")
        self.check([("APPROVED", comment_payload("APPROVED"), ["code"]),
                    ("CONTINUE:", comment_payload("CONTINUE: merged"), ["lead", "code"])])

    def test_k_other_pr_comments_route_to_nobody(self):
        self.check([
            ("APPROVED on PR", comment_payload("APPROVED", on_pr=True), []),
            ("REVISE: on PR", comment_payload("REVISE: x", on_pr=True), []),
            ("CONTINUE: on PR", comment_payload("CONTINUE: merged", on_pr=True), []),
            ("verdict header on PR", comment_payload(header(**{"from": "lead", "type": "verdict"}), on_pr=True), []),
            ("text on PR", comment_payload("Looks good", on_pr=True), []),
        ])

    def test_k_issue_events_and_manual_runs(self):
        def issue_event(body, action="opened", labels=("to-code",), label=None, author=OWNER):
            p = {"action": action, "sender": {"login": OWNER},
                 "issue": {"number": 9, "user": person(author), "body": body,
                           "labels": [{"name": n} for n in labels]}}
            if label:
                p["label"] = {"name": label}
            return p
        cases = [("autopilot opened", issue_event(AUTOPILOT), "issues", ["lead"]),
                 ("plain opened", issue_event(PLAIN), "issues", ["code"]),
                 ("labeled to-code", issue_event(AUTOPILOT, "labeled", label="to-code"), "issues", ["lead"]),
                 ("labeled other", issue_event(AUTOPILOT, "labeled", label="bug"), "issues", []),
                 ("no to-code", issue_event(AUTOPILOT, labels=()), "issues", []),
                 ("stranger", issue_event(AUTOPILOT, author="someone"), "issues", []),
                 ("dispatch lead", {"inputs": {"role": "lead"}, "sender": {"login": OWNER}},
                  "workflow_dispatch", ["lead"]),
                 ("dispatch stranger", {"inputs": {"role": "code"}, "sender": {"login": "someone"}},
                  "workflow_dispatch", []),
                 ("other event", comment_payload("OK i-merge #40", on_pr=True), "pull_request", [])]
        for name, payload, event, want in cases:
            with self.subTest(name):
                self.assertEqual(self.roles(payload, event), want)


if __name__ == "__main__":
    unittest.main()
