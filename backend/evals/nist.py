"""Retrieval-only evaluation on two public NIST PDFs. Run from backend/.

python -m evals.nist --rmf /path/to/rmf.pdf --profile /path/to/profile.pdf --out evals/nist_results.json
"""
import argparse
import hashlib
import json
from pathlib import Path
from time import perf_counter

import numpy as np

from services.document_processor import chunk_text, extract_pdf_pages
from services.embedding_service import MODEL_NAME, _embedding_backend, generate_embedding
from services.retrieval import passes_tutor_gate, rerank

HERE = Path(__file__).resolve().parent


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    for name in ("rmf", "profile", "out"):
        cli.add_argument(f"--{name}", type=Path, required=True)
    args = cli.parse_args()
    chunks, docs = [], {}
    for name in ("rmf", "profile"):
        path = getattr(args, name)
        pages = extract_pdf_pages(str(path))
        docs[name] = {"text_pages": len(pages), "sha256": hashlib.sha256(path.read_bytes()).hexdigest()}
        chunks.extend((f"{name}:{p['page_number']}", chunk)
                      for p in pages for chunk in chunk_text(p["text"]))
    queries = json.loads((HERE / "nist_questions.json").read_text())
    embeddings = np.array([generate_embedding(chunk) for _, chunk in chunks])
    rows = []
    for question, groups in queries:
        scores = embeddings @ np.array(generate_embedding(question))
        top = [int(i) for i in np.argsort(-scores, kind="stable")[:8] if passes_tutor_gate(scores[i])]
        start = perf_counter()
        lexical = rerank(question, top, lambda i: chunks[i][1])
        ms = (perf_counter() - start) * 1000
        picks = {"dense": top, "rerank": lexical}
        rankings = {}
        for variant, shortlist in picks.items():
            rankings[variant] = [chunks[i][0] for i in shortlist[:5]]
        rows.append(dict(question=question, required_page_groups=groups, rankings=rankings,
                         max_similarity=round(float(scores.max()), 4), rerank_ms=round(ms, 4)))

    def metrics(variant):
        from statistics import mean
        positives = [r for r in rows if r["required_page_groups"]]
        negatives = [r for r in rows if not r["required_page_groups"]]
        def first(r):
            gold = set().union(*map(set, r["required_page_groups"]))
            return next((i for i, p in enumerate(r["rankings"][variant], 1) if p in gold), 0)
        return dict(
            hit_at_1=sum(first(r) == 1 for r in positives),
            hit_at_5=sum(bool(first(r)) for r in positives),
            all_required_at_5=sum(all(set(g) & set(r["rankings"][variant])
                                      for g in r["required_page_groups"]) for r in positives),
            mrr_at_5=round(mean(1/first(r) if first(r) else 0 for r in positives), 3),
            gate_false_accepts=sum(bool(r["rankings"][variant]) for r in negatives),
        )

    summary = dict(model=MODEL_NAME, embedding_backend=_embedding_backend(), docs=docs,
                   chunks=len(chunks), answerable=sum(bool(g) for _,g in queries),
                   unanswerable=sum(not g for _,g in queries),
                   metrics={v:metrics(v) for v in ("dense","rerank")},
                   median_rerank_ms=round(float(np.median([r["rerank_ms"] for r in rows])), 4))
    args.out.write_text(json.dumps({**summary, "queries": rows}, indent=2) + "\n")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
