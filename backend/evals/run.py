"""Compare current dense retrieval against lexical reranking without DB or API keys."""
import argparse
import json
from pathlib import Path
from time import perf_counter

import numpy as np

from services.document_processor import chunk_text
from services.embedding_service import MODEL_NAME, _embedding_backend, generate_embedding
from services.retrieval import passes_tutor_gate, rerank

HERE = Path(__file__).resolve().parent


def summarize(rows, variant, k):
    positives = [row for row in rows if row["relevant"]]
    negatives = [row for row in rows if not row["relevant"]]
    recall, rr = [], []
    for row in positives:
        ranked_pages = list(dict.fromkeys(row[variant]))
        eligible = ranked_pages[:k]
        relevance = set(row["relevant"])
        recall.append(len(set(eligible) & relevance) / len(relevance))
        rr.append(next((1/i for i, p in enumerate(eligible, 1) if p in relevance), 0))
    return dict(recall=round(sum(recall)/len(recall), 4),
                mrr=round(sum(rr)/len(rr), 4),
                false_accepts=sum(bool(row[variant]) for row in negatives),
                negatives=len(negatives))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    corpus = json.loads((HERE / "corpus.json").read_text())
    queries = json.loads((HERE / "questions.json").read_text())
    chunks = [(page, chunk) for page, text in corpus for chunk in chunk_text(text)]
    embeddings = np.array([generate_embedding(chunk) for _, chunk in chunks])
    rows = []
    for q, relevant in queries:
        scores = embeddings @ np.array(generate_embedding(q))
        indices = np.argsort(-scores, kind="stable")[:8]
        eligible = [i for i in indices if passes_tutor_gate(scores[i])]
        start = perf_counter()
        ranked = rerank(q, eligible, lambda i: chunks[i][1])
        elapsed = (perf_counter() - start) * 1000
        rows.append(dict(query=q, relevant=relevant,
                         dense=[chunks[i][0] for i in eligible],
                         reranked=[chunks[i][0] for i in ranked],
                         max_similarity=round(float(scores.max()), 4), rerank_ms=round(elapsed, 4)))
    result = dict(model=MODEL_NAME, backend=_embedding_backend(), pages=len(corpus),
                  chunks=len(chunks), answerable=sum(bool(rel) for _, rel in queries),
                  variants={v: {str(k): summarize(rows, v, k) for k in (1, 3, 5)}
                            for v in ("dense", "reranked")},
                  median_rerank_ms=round(float(np.median([row["rerank_ms"] for row in rows])), 4),
                  queries=rows)
    if args.out:
        args.out.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps({k: v for k, v in result.items() if k != "queries"}, indent=2))


if __name__ == "__main__":
    main()
