"""Regression tests for narrow historical synthetic-fixture classification."""
import importlib.util
from pathlib import Path
import unittest

SPEC = importlib.util.spec_from_file_location(
    "d12_compliance_audit", Path(__file__).with_name("d12-compliance-audit.py")
)
audit = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(audit)


class HistoryFixtureTests(unittest.TestCase):
    fixture = audit.REVIEWED_TEST_FIXTURE

    def setUp(self):
        self.oid = self.fixture["blob"]
        self.synthetic = b"ctm_v1_" + b"0123456789abcdef" * 2
        self.content = b"manualCode: '" + self.synthetic + b"'"

    def test_reviewed_exact_object_and_single_fixture(self):
        finding, reviewed = audit.classify_blob(self.oid, self.content)
        self.assertIsNone(finding)
        self.assertEqual(reviewed, {**self.fixture, "count": 1})
        self.assertNotIn(self.synthetic.decode(), str(reviewed))

    def test_same_value_in_different_blob_is_blocked(self):
        finding, reviewed = audit.classify_blob("0" * 40, self.content)
        self.assertEqual(finding["patterns"], ["manual-ticket-code"])
        self.assertIsNone(reviewed)

    def test_other_manual_code_is_blocked(self):
        finding, reviewed = audit.classify_blob(self.oid, b"ctm_v1_" + b"a" * 32)
        self.assertEqual(finding["patterns"], ["manual-ticket-code"])
        self.assertIsNone(reviewed)

    def test_second_occurrence_is_blocked(self):
        finding, reviewed = audit.classify_blob(self.oid, self.content + b" " + self.content)
        self.assertEqual(finding["patterns"], ["manual-ticket-code"])
        self.assertIsNone(reviewed)

    def test_other_pattern_in_same_blob_is_blocked(self):
        finding, reviewed = audit.classify_blob(self.oid, self.content + b" ghp_" + b"A" * 36)
        self.assertEqual(set(finding["patterns"]), {"manual-ticket-code", "github-token"})
        self.assertIsNone(reviewed)

    def test_clean_blob(self):
        self.assertEqual(audit.classify_blob("0" * 40, b"ordinary source"), (None, None))

    def test_actual_historical_blob_when_available(self):
        # After the historical ref is removed, the object may no longer exist
        # in a fresh checkout. Classification remains covered by tests above.
        try:
            content = audit.git("cat-file", "blob", self.oid)
        except audit.subprocess.CalledProcessError:
            self.skipTest("Historical fixture object not present in checkout")
        self.assertEqual(audit.git("hash-object", "--stdin", data=content).decode().strip(), self.oid)
        finding, reviewed = audit.classify_blob(self.oid, content)
        self.assertIsNone(finding)
        self.assertEqual(reviewed["count"], 1)


class B11HistoryFixtureTests(HistoryFixtureTests):
    fixture = audit.REVIEWED_B11_TEST_FIXTURE


class ReviewedFixtureRegistryTests(unittest.TestCase):
    def test_registry_contains_only_individually_reviewed_objects(self):
        self.assertEqual(
            [(f["blob"], f["pattern"]) for f in audit.REVIEWED_TEST_FIXTURES],
            [
                ("4270ef4fa20852e0e82a198c6498cffae524a4bd", "manual-ticket-code"),
                ("39fcc12a898fe2316c7e17c0df1c9ab3baccc2e4", "manual-ticket-code"),
            ],
        )


if __name__ == "__main__":
    unittest.main()
