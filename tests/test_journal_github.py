import datetime as dt
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parents[1] / "scripts"))
import journal_github as j

NOW = dt.datetime(2026, 12, 17, 22, tzinfo=dt.timezone.utc)
OWNER = "test-owner"


def operation(identifier="sample-id-123456", action="confirme", kind="sortie"):
    return {"id": identifier, "action": action, "type": kind, "date": "2026-12-17", "produit": None}


def issue(items, number=1, login=OWNER, association="OWNER", created="2026-12-17T21:00:00Z"):
    return {"number": number, "user": {"login": login}, "author_association": association,
            "title": j.TITLE, "created_at": created, "body": json.dumps({"version": 1, "operations": items})}


class JournalGitHubTests(unittest.TestCase):
    def test_two_operations_receipts_and_idempotency(self):
        batch = issue([operation(), operation("sample-id-345678", kind="epandage")])
        log, ok = j.apply_issue({}, batch, OWNER, NOW)
        self.assertTrue(ok)
        self.assertEqual(set(log["confirmes"]), {"2026-12-17:sortie", "2026-12-17:epandage"})
        self.assertEqual(len(log["recus"]), 2)
        again, ok = j.apply_issue(log, batch, OWNER, NOW)
        self.assertTrue(ok)
        self.assertEqual(again, log)

    def test_untrusted_author_and_malformed_batch_rejected(self):
        for item in (issue([operation()], login="someone-else"),
                     issue([operation()], association="NONE"),
                     issue([operation(), {**operation("sample-id-999999"), "date": "2026-99-99"}]),
                     issue([operation(), operation("sample-id-999999")]),
                     issue([{**operation(), "date": "2026-12-18"}])):
            self.assertEqual(j.apply_issue({}, item, OWNER, NOW), ({}, False))

    def test_late_duplicate_does_not_undo_newer_action(self):
        newer = issue([operation("sample-id-222222", action="annule")], 2, created="2026-12-17T21:01:00Z")
        log, ok = j.apply_issue({}, newer, OWNER, NOW)
        self.assertTrue(ok)
        log, ok = j.apply_issue(log, issue([operation()]), OWNER, NOW)
        self.assertTrue(ok)
        self.assertNotIn("2026-12-17:sortie", log["confirmes"])
        self.assertIn("sample-id-123456", log["recus"])
        altered = issue([operation(action="refuse")], 3)
        self.assertEqual(j.apply_issue(log, altered, OWNER, NOW), (log, False))


if __name__ == "__main__":
    unittest.main()
