import json
import unittest
from pathlib import Path

from evals.run import summarize
from services.retrieval import passes_tutor_gate, rerank


class RetrievalTests(unittest.TestCase):
    def test_preserves_empty_shortlist(self):
        self.assertEqual(rerank("bitmap index", [], str), [])

    def test_does_not_invent_candidates(self):
        items = ["trees and graphs", "database bitmap index", "transactions"]
        reranked = rerank("bitmap index", items, str)
        self.assertCountEqual(reranked, items)
        self.assertEqual(reranked[0], items[1])

    def test_preserves_order_without_overlap(self):
        items = ["bacon", "bread", "butter"]
        self.assertEqual(rerank("tree search", items, str), items)

    def test_dense_gate_is_unchanged(self):
        self.assertTrue(passes_tutor_gate(0.35))
        self.assertFalse(passes_tutor_gate(0.3499))

    def test_page_metrics(self):
        rows = [
            {"relevant": ["b", "c"], "dense": ["a", "a", "b"]},
            {"relevant": [], "dense": ["a"]},
            {"relevant": [], "dense": []},
        ]
        self.assertEqual(summarize(rows, "dense", 2),
                         dict(recall=0.5, mrr=0.5, false_accepts=1, negatives=2))

    def test_dataset(self):
        root = Path(__file__).resolve().parent
        pages = {x[0] for x in json.loads((root / "corpus.json").read_text())}
        questions = json.loads((root / "questions.json").read_text())
        self.assertEqual(len(questions), len({q for q, _ in questions}))
        self.assertTrue(all(set(rel) <= pages for _, rel in questions))
        self.assertTrue(any(not rel for _, rel in questions))


if __name__ == "__main__":
    unittest.main()
