# StudyingMadeEasy retrieval benchmark

This benchmark compares the tutor's existing MiniLM cosine retrieval against
the same shortlist plus optional lexical reranking. It uses the app's actual
embedding and chunking functions. It does not use a database, an account, course
uploads, or generated tutor answers. Dot products of the normalized embeddings
approximate the pgvector cosine ordering, with stable ties in this runner.

## Run it

From the repository's `backend` directory, with its development dependencies installed:

    python -m unittest discover -s evals
    python -m evals.run --out evals/results.local.json

The first run may download the public MiniLM model. For a lightweight benchmark-only
environment on Linux, install `fastembed`, `numpy`, and `pypdf`; the separate
HTTP-route test needs the full backend dependencies (and a compatible HTTP test
client). HTTP smoke tests mock DB/auth dependencies and the answer function;
they never call a paid API or a deployed service.

## Method

- Twenty short, original study passages on graphs, algorithms and databases;
  no textbooks or private uploads. Twenty-five answerable questions and seven
  negatives include topical distractors, such as asking for PostgreSQL-specific
  isolation behavior when only general isolation is in the corpus.
- Rank up to eight candidates by cosine similarity, apply the existing 0.35
  tutor cutoff, compare top one, three and five results by source page.
- Recall@k is the fraction of labeled pages retrieved within k, averaged across
  answerable queries. MRR@k averages the reciprocal rank of the first relevant
  page, counting a miss as zero. A negative false accept means some passage
  reached the context; it does not mean the tutor generated a wrong answer.
- The experimental reranker fuses vector order with IDF-weighted token
  overlap from the retrieved shortlist. It is off unless `TUTOR_RERANK=true`
  is set on the backend. It cannot add context excluded by the tutor cutoff.
  Reported source similarities remain cosine scores, not fusion scores.

## Recorded run

| Ranking | Recall@1 | Recall@3 | Recall@5 | MRR@5 | False accepts |
|---|---:|---:|---:|---:|---:|
| MiniLM cosine | .74 | .80 | .80 | .80 | 2/7 |
| MiniLM cosine + lexical rerank | .70 | .80 | .80 | .78 | 2/7 |

The reranker moved the 3NF passage ahead of BCNF on a comparison query, but
it moved the generic transaction passage ahead of the direct dirty-read
answer. **Keep cosine retrieval as the default.** The current gate also
rejected the “fewest hops” paraphrase and accepted the topical distractors
about PostgreSQL Repeatable Read and matrix-chain multiplication. This
suggests a scalar similarity cutoff is not enough to tell whether a question
can be answered from the source.

This is a small diagnostic fixture, not a held-out benchmark or an end-to-end
tutor accuracy estimate. The next evaluation should use longer public PDFs,
multiple chunks per page, independent reviewers, and held-out questions. Test
changes against the baseline without tuning on the final test set.

## Public-PDF check: 112 pages, 367 chunks

The second fixture uses NIST's [AI RMF 1.0](https://nvlpubs.nist.gov/nistpubs/ai/nist.ai.100-1.pdf)
and [Generative AI Profile](https://nvlpubs.nist.gov/nistpubs/ai/NIST.AI.600-1.pdf).
Install the backend dependencies, download these public files, then run from
`backend/`:

    python -m evals.nist --rmf /path/to/rmf.pdf --profile /path/to/profile.pdf --out /tmp/nist-results.json

The frozen run is in [nist_results.json](nist_results.json), with PDF hashes,
one-based physical page labels, ranked page IDs, and a breakdown per query.
Unlike the small synthetic run, the top-five budget counts **chunks**, as the
tutor does; repeated page IDs don't earn extra credit. Page-level matches
alone don't prove every retrieved chunk supports the answer.

| Ranking | Hit@1 | Hit@5 | All required evidence @5 | MRR@5 | False accepts |
|---|---:|---:|---:|---:|---:|
| MiniLM cosine | 4/7 | 5/7 | 5/7 | .619 | 1/5 |
| Cosine + lexical rerank | 4/7 | 5/7 | 5/7 | .643 | 1/5 |

Both variants missed the exact MAP 1.1 reference and the question requiring
evidence from both documents. The cutoff also admitted an on-topic question
that assumed a universal numerical threshold. Use this as a small retrieval
diagnostic, not an estimate of generated-answer accuracy. Results still don't
justify making the reranker the default. Next, evaluate section-identifier
search and separate retrieval for multi-part questions on new PDFs before
changing ranking.
