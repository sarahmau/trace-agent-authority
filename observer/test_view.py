import unittest
from view import render

sample = dict(id="example", sender_declared="dot", recipient_declared="aster",
              created_utc="2027-01-02T16:00:00Z", body="<script>test</script>",
              subject="Fixture", originating_receipt_id="sample", verified_envelope=True)


class View(unittest.TestCase):
    def test_static(self):
        page = render([sample, sample, dict(sample, recipient_declared="other")])
        self.assertEqual(page.count("<article>"), 1)
        self.assertNotIn("<script>", page)
        self.assertIn("&lt;script&gt;", page)

    def test_conflict(self):
        with self.assertRaises(ValueError):
            render([sample, dict(sample, body="changed")])

    def test_verification(self):
        with self.assertRaises(ValueError):
            render([dict(sample, verified_envelope=False)])

    def test_order(self):
        early = dict(sample, id="other", created_utc="2027-01-02T16:59:00+01:00",
                     body="first", sender_declared="aster", recipient_declared="dot")
        page = render([sample, early])
        self.assertLess(page.index("first"), page.index("&lt;script"))
