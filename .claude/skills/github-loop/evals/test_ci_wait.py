#!/usr/bin/env python3
"""The Lead's CI wait before a verdict (issue #142, plan docs/plan-loop-ci-wait.md).

- `loop_gh.py ci-wait` reads the checks on the PR's exact head in a bounded loop and says
  ready, failed, pending (exit 4 at the bound) or none; it never writes.
- `loop_gh.py release-ci` posts one `type=ci-pending` note, removes `code-working` and keeps
  `to-review`, so a later Lead run picks the review up.
- triage.py (unchanged) hands that review to the next Lead run once the claim is gone.

Offline: every read comes from a fixture directory, every write is a --dry-run plan, and the
wait's sleep and clock are replaced by a fake clock (no real sleeping). Stdlib only.
Run: python3 -m unittest discover -s .claude/skills/github-loop/evals -p "test_*.py"
"""
import contextlib
import io
import json
import os
import sys
import tempfile
import unittest
from datetime import datetime, timezone
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, "..", "scripts"))
import config as loop_config  # noqa: E402
import loop_gh  # noqa: E402
import route_event  # noqa: E402
import triage  # noqa: E402
from loop_guard import agent_replies, thread  # noqa: E402

OWNER = "lheiiyy"
REPO = "lheiiyy/tdms"
HEAD = "a" * 40
OTHER = "b" * 40
AUTOPILOT = "### Phase 1\nPlan it.\n\n### Phase 2\nBuild it.\n"


def person(login=OWNER):
    return {"login": login}


def comment(body, n):
    return {"id": n, "user": person(), "author_association": "OWNER", "body": body,
            "created_at": "2026-12-10T0%d:00:00Z" % min(n, 9)}


def plan_reply(ci="yes"):
    return comment("<!-- loop:v1 from=lead type=plan phase=1 turn=2 -->\nPlan.\nRisk: high\n"
                   "CI required: %s\nFiles in scope: .claude/skills/github-loop/\nModel: opus\n" % ci, 1)


def result_reply(head=HEAD, n=3, turn=4):
    return comment("<!-- loop:v1 from=code type=result phase=2 pr=7 head=%s turn=%d -->\nReady.\n"
                   "Model: sonnet\n" % (head, turn), n)


def run(case_dir, *argv):
    """Run loop_gh's command line in-process; returns (exit code, parsed JSON output)."""
    out = io.StringIO()
    with contextlib.redirect_stdout(out):
        try:
            loop_gh.main(list(argv) + ["--repo", REPO, "--fixtures", case_dir, "--owner", OWNER,
                                       "--config", os.path.join(case_dir, "settings.json")])
            code = 0
        except SystemExit as e:
            code = e.code
    return code, json.loads(out.getvalue())


class FakeClock:
    """Replaces loop_gh.SLEEP and loop_gh.CLOCK: sleeping only moves the clock."""

    def __init__(self):
        self.now, self.sleeps = 0.0, []

    def sleep(self, seconds):
        self.sleeps.append(seconds)
        self.now += seconds

    def clock(self):
        return self.now


class Fixtures(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.dir = self.tmp.name
        self.fake = FakeClock()
        for name, fake in (("SLEEP", self.fake.sleep), ("CLOCK", self.fake.clock)):
            patcher = mock.patch.object(loop_gh, name, fake, create=True)
            patcher.start()
            self.addCleanup(patcher.stop)
        self.write("settings.json", {})
        self.write("issue.json", {"number": 142, "user": person(), "author_association": "OWNER",
                                  "body": AUTOPILOT, "labels": [{"name": "code-working"}], "state": "open"})
        self.write("comments.json", [plan_reply(), comment("APPROVED", 2), result_reply()])
        self.write("pr.json", {"number": 7, "head": {"sha": HEAD, "ref": "claude/x"}})

    def write(self, name, data):
        with open(os.path.join(self.dir, name), "w", encoding="utf-8") as f:
            json.dump(data, f)

    def checks(self, runs, status_state="pending", total=0):
        self.write("checks.json", {"total_count": len(runs), "check_runs": runs})
        self.write("status.json", {"state": status_state, "total_count": total})


def check_run(name, status="completed", conclusion="success"):
    return {"name": name, "status": status, "conclusion": conclusion if status == "completed" else None}


class CiWait(Fixtures):
    def wait(self, *extra, head=HEAD):
        return run(self.dir, "ci-wait", "--issue", "142", "--pr", "7", "--head", head, *extra)

    def test_all_green_is_ready(self):
        self.checks([check_run("ci"), check_run("e2e", conclusion="skipped")], "success", 1)
        code, out = self.wait()
        self.assertEqual((code, out["state"]), (0, "ready"))
        self.assertEqual(out["head"], HEAD)
        self.assertIn("ci=success", out["checks"])
        self.assertEqual(self.fake.sleeps, [])

    def test_a_failed_check_is_failed(self):
        self.checks([check_run("ci", conclusion="failure"), check_run("e2e", status="in_progress")])
        code, out = self.wait()
        self.assertEqual((code, out["state"]), (0, "failed"))
        self.assertIn("ci=failure", out["checks"])

    def test_a_failed_commit_status_is_failed(self):
        self.checks([check_run("ci")], "failure", 1)
        code, out = self.wait()
        self.assertEqual((code, out["state"]), (0, "failed"))

    def test_queued_or_in_progress_is_pending_until_the_bound(self):
        for status in ("queued", "in_progress"):
            with self.subTest(status):
                self.fake.sleeps.clear()
                self.checks([check_run("ci"), check_run("e2e", status=status)])
                code, out = self.wait("--max-minutes", "2", "--interval", "60")
                self.assertEqual((code, out["state"]), (4, "pending"))
                self.assertIn("e2e=" + status, out["checks"])
                self.assertEqual(self.fake.sleeps, [60, 60])
                self.assertIn("release-ci", out["problem"])

    def test_pending_commit_status_without_check_runs_is_pending(self):
        self.checks([], "pending", 1)
        code, out = self.wait("--max-minutes", "0")
        self.assertEqual((code, out["state"]), (4, "pending"))
        self.assertEqual(self.fake.sleeps, [])

    def test_no_checks_with_ci_not_required_is_none(self):
        self.write("comments.json", [plan_reply(ci="no"), comment("APPROVED", 2), result_reply()])
        self.checks([], "pending", 0)
        code, out = self.wait()
        self.assertEqual((code, out["state"]), (0, "none"))

    def test_no_checks_with_ci_required_is_pending(self):
        self.checks([], "pending", 0)
        code, out = self.wait("--max-minutes", "1", "--interval", "30")
        self.assertEqual((code, out["state"]), (4, "pending"))
        self.assertEqual(self.fake.sleeps, [30, 30])

    def test_the_bound_is_capped_at_15_minutes(self):
        self.checks([check_run("ci", status="in_progress")])
        code, out = self.wait("--max-minutes", "60", "--interval", "60")
        self.assertEqual(code, 4)
        self.assertEqual(out["max_minutes"], 15)
        self.assertEqual(sum(self.fake.sleeps), 15 * 60)

    def test_a_check_that_finishes_during_the_wait_ends_it(self):
        reads = iter([([check_run("ci", status="in_progress")], {"state": "pending", "total_count": 0}),
                      ([check_run("ci", status="queued")], {"state": "pending", "total_count": 0}),
                      ([check_run("ci")], {"state": "success", "total_count": 0})])
        with mock.patch.object(loop_gh, "checks_on", lambda a, sha: next(reads)):
            code, out = self.wait("--interval", "45")
        self.assertEqual((code, out["state"]), (0, "ready"))
        self.assertEqual(self.fake.sleeps, [45, 45])
        self.assertEqual(out["reads"], 3)

    def test_head_mismatch_is_refused(self):
        self.checks([check_run("ci")], "success", 1)
        code, out = self.wait(head=OTHER)
        self.assertEqual(code, 1)
        self.assertFalse(out["ok"])
        self.assertIn(HEAD, out["problem"])

    def test_it_never_writes(self):
        self.checks([check_run("ci", status="in_progress")])
        code, out = self.wait("--max-minutes", "0", "--dry-run")
        self.assertEqual(code, 4)
        self.assertEqual(out["dry_run_calls"], [])


class GraphifyAdvisory(Fixtures):
    """LOOP-GRAPHIFY-ADVISORY (issue #173): Graphify is advice only; test and e2e still decide (D083)."""

    def wait(self):
        return run(self.dir, "ci-wait", "--issue", "142", "--pr", "7", "--head", HEAD, "--max-minutes", "0")

    def test_graphify_queued_does_not_block(self):
        self.checks([check_run("test"), check_run("e2e"), check_run("Graphify", status="queued")])
        code, out = self.wait()
        self.assertEqual((code, out["state"]), (0, "ready"))
        self.assertEqual(out["advisory"], ["Graphify=queued"])
        self.assertNotIn("Graphify=queued", out["checks"])

    def test_graphify_failed_is_not_a_failure(self):
        self.checks([check_run("test"), check_run("e2e"), check_run("graphify", conclusion="failure")])
        code, out = self.wait()
        self.assertEqual((code, out["state"]), (0, "ready"))
        self.assertEqual(out["advisory"], ["graphify=failure"])

    def test_test_pending_is_pending_even_when_graphify_is_green(self):
        self.checks([check_run("test", status="in_progress"), check_run("e2e"), check_run("Graphify")])
        code, out = self.wait()
        self.assertEqual((code, out["state"]), (4, "pending"))

    def test_e2e_failed_is_failed_even_when_graphify_is_green(self):
        self.checks([check_run("test"), check_run("e2e", conclusion="failure"), check_run("Graphify")])
        code, out = self.wait()
        self.assertEqual((code, out["state"]), (0, "failed"))

    def test_only_graphify_reported_with_ci_required_is_pending(self):
        self.checks([check_run("Graphify")])
        code, out = self.wait()
        self.assertEqual((code, out["state"]), (4, "pending"))

    def test_split_checks_selection(self):
        runs = [check_run("test"), check_run("e2e"), check_run(" GRAPHIFY "), check_run("Graphify-extra")]
        required, advisory = loop_gh.split_checks(runs)
        self.assertEqual([r["name"] for r in required], ["test", "e2e", "Graphify-extra"])
        self.assertEqual([r["name"] for r in advisory], [" GRAPHIFY "])


class GraphifyMergeGate(Fixtures):
    def setUp(self):
        super().setUp()
        self.write("comments.json", [plan_reply(), comment("APPROVED", 2), result_reply(),
                                     verdict_reply(verdict="approved")])
        self.write("pr.json", {"number": 7, "state": "open", "draft": False, "mergeable": True,
                               "mergeable_state": "clean", "base": {"ref": "main"},
                               "head": {"sha": HEAD, "ref": "claude/x", "repo": {"full_name": REPO}}})
        self.write("files.json", [{"filename": ".claude/skills/github-loop/scripts/loop_gh.py"}])

    def merge(self):
        return run(self.dir, "merge", "--issue", "142", "--pr", "7", "--dry-run")

    def test_graphify_queued_or_failed_does_not_block_the_merge_gate(self):
        for run_ in (check_run("Graphify", status="queued"), check_run("Graphify", conclusion="failure")):
            with self.subTest(run_):
                self.checks([check_run("test"), check_run("e2e"), run_], "success", 1)
                code, out = self.merge()
                self.assertNotEqual(code, 6, out)  # reaches the risk gate (exit 8), not the checks gate

    def test_test_pending_still_blocks_the_merge_gate(self):
        self.checks([check_run("test", status="in_progress"), check_run("e2e"), check_run("Graphify")], "success", 1)
        code, out = self.merge()
        self.assertEqual(code, 6)
        self.assertIn("test=in_progress", out["problem"])

    def test_only_graphify_reported_blocks_when_ci_is_required(self):
        self.checks([check_run("Graphify")])
        code, out = self.merge()
        self.assertEqual(code, 6)


def ci_pending_note(head=HEAD, n=4, turn=5):
    return comment("<!-- loop:v1 from=lead type=ci-pending phase=2 pr=7 head=%s turn=%d -->\nCI was still "
                   "pending.\n" % (head, turn), n)


def verdict_reply(head=HEAD, n=5, turn=6, verdict="changes"):
    last = "VERDICT: APPROVED" if verdict == "approved" else "VERDICT: CHANGES REQUESTED"
    return comment("<!-- loop:v1 from=lead type=verdict phase=2 pr=7 head=%s verdict=%s turn=%d -->\n- [MAJOR] x\n"
                   "Model: opus. Why: hard stop (risk)\nReviewed head %s\n%s\n" % (head, verdict, turn, head, last), n)


class ReleaseCi(Fixtures):
    def release(self, head=HEAD, turn="5"):
        return run(self.dir, "release-ci", "--issue", "142", "--pr", "7", "--head", head, "--turn", turn,
                   "--from", "lead", "--session", "opus", "--dry-run")

    def test_posts_one_note_releases_the_claim_and_keeps_to_review(self):
        code, out = self.release()
        self.assertEqual(code, 0, out)
        calls = out["dry_run_calls"]
        self.assertEqual(len([c for c in calls if "issues/142/comments" in c]), 1)
        self.assertIn("gh api -X DELETE repos/%s/issues/142/labels/code-working" % REPO, calls)
        self.assertIn("gh api -X POST repos/%s/issues/142/labels -f labels[]=to-review" % REPO, calls)
        self.assertFalse([c for c in calls if "to-code" in c or "needs-leo" in c or "reviewed" in c])
        first = out["comment"].splitlines()[0]
        self.assertEqual(first, "<!-- loop:v1 from=lead type=ci-pending phase=2 pr=7 head=%s turn=5 -->" % HEAD)
        self.assertIn(HEAD, out["comment"].splitlines()[1])
        self.assertNotIn("VERDICT", out["comment"])
        self.assertFalse(out["already_posted"])

    def test_a_second_call_for_the_same_head_posts_nothing(self):
        self.write("comments.json", [plan_reply(), comment("APPROVED", 2), result_reply(), ci_pending_note()])
        for turn in ("5", "6"):
            with self.subTest(turn=turn):
                code, out = self.release(turn=turn)
                self.assertEqual(code, 0, out)
                calls = out["dry_run_calls"]
                self.assertFalse([c for c in calls if "issues/142/comments" in c])
                self.assertIn("gh api -X DELETE repos/%s/issues/142/labels/code-working" % REPO, calls)
                self.assertIn("gh api -X POST repos/%s/issues/142/labels -f labels[]=to-review" % REPO, calls)
                self.assertTrue(out["already_posted"])

    def test_a_note_for_an_older_head_does_not_count(self):
        self.write("comments.json", [plan_reply(), comment("APPROVED", 2), result_reply(OTHER),
                                     ci_pending_note(OTHER), result_reply(HEAD, n=5, turn=6)])
        code, out = self.release(turn="7")
        self.assertEqual(code, 0, out)
        self.assertEqual(len([c for c in out["dry_run_calls"] if "issues/142/comments" in c]), 1)

    def test_refused_when_a_verdict_for_the_head_exists(self):
        for verdict in ("changes", "approved"):
            with self.subTest(verdict):
                self.write("comments.json", [plan_reply(), comment("APPROVED", 2), result_reply(),
                                             verdict_reply(verdict=verdict)])
                code, out = self.release(turn="7")
                self.assertEqual(code, 1)
                self.assertFalse(out["ok"])
                self.assertEqual(out["dry_run_calls"], [])

    def test_refused_when_the_pr_moved(self):
        code, out = self.release(head=OTHER)
        self.assertEqual(code, 1)
        self.assertEqual(out["dry_run_calls"], [])


NOW = datetime(2026, 12, 10, 12, 0, tzinfo=timezone.utc)


class TriageAfterRelease(Fixtures):
    """triage.py is unchanged: a review whose claim was released is picked up by the next Lead run."""

    def triage(self, labels, comments, claimed_at="2026-12-10T11:50:00Z"):
        self.write("issues.json", [{"number": 142, "title": "LOOP-CI-WAIT", "user": person(),
                                    "author_association": "OWNER", "body": AUTOPILOT, "state": "open",
                                    "labels": [{"name": n} for n in labels], "updated_at": "2026-12-10T11:59:00Z"}])
        self.write("142.comments.json", comments)
        self.write("142.events.json", [{"event": "labeled", "label": {"name": "code-working"},
                                        "created_at": claimed_at, "actor": person()}])
        return triage.triage(REPO, OWNER, 90, NOW, self.dir, role="lead", cfg=loop_config.defaults())

    def thread(self, *extra):
        return [plan_reply(), comment("APPROVED", 2), result_reply(), ci_pending_note()] + list(extra)

    def test_to_review_without_claim_or_verdict_is_review_work_for_the_same_head(self):
        out = self.triage(["to-review"], self.thread())
        self.assertEqual(len(out["work"]), 1, out)
        item = out["work"][0]
        self.assertEqual((item["number"], item["work_type"], item["role"]), (142, "review", "lead"))
        self.assertEqual((item["pr"], item["head"]), ("7", HEAD))
        self.assertIn("head=%s" % HEAD, item["reply_header"])
        self.assertEqual(item["next_turn"], 6)

    def test_with_code_working_it_is_claimed_and_still_running(self):
        out = self.triage(["to-review", "code-working"], self.thread())
        self.assertEqual(out["work"], [])
        self.assertEqual(out["summary"], "No new work.")
        self.assertEqual(len(out["ignored"]), 1)
        self.assertRegex(out["ignored"][0]["reason"], r"^claimed \d+ min ago, still running$")

    def test_after_a_verdict_on_the_head_there_is_no_review_work(self):
        for labels in (["reviewed"], ["to-review"]):
            with self.subTest(labels=labels):
                out = self.triage(labels, self.thread(verdict_reply(n=5, turn=6)))
                self.assertEqual(out["work"], [])
                self.assertFalse([e for e in out["stalled"] if e.get("work_type") == "review"])

    def test_the_note_is_not_an_agent_reply(self):
        issue = {"user": person(), "body": AUTOPILOT, "comments": self.thread()}
        types = [h.get("type") for _, h in agent_replies(thread(issue), OWNER)]
        self.assertEqual(types, ["plan", "result"])

    def test_the_note_starts_nobody(self):
        payload = {"action": "created", "issue": {"number": 142, "user": person(), "body": AUTOPILOT},
                   "comment": {"body": ci_pending_note()["body"], "user": person()}}
        self.assertEqual(route_event.route_comment(payload, OWNER), [])


if __name__ == "__main__":
    unittest.main()
