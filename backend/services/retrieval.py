"""Optional lexical reranking of an already course-scoped vector shortlist."""
import math
import re
from collections import Counter
from collections.abc import Callable, Sequence
from typing import TypeVar

T = TypeVar("T")
_STOP = frozenset("a an and are as at be by can do does for from how i in is it of on or that the their then this to was what when where which why will with you your".split())


def tokens(text: str) -> set[str]:
    return {word for word in re.findall(r"[a-z0-9]+", text.lower()) if word not in _STOP}


def rerank(query: str, candidates: Sequence[T], content: Callable[[T], str]) -> list[T]:
    """Fuse dense order with IDF-weighted lexical match. Never add candidates."""
    query_terms = tokens(query)
    if not query_terms or len(candidates) < 2:
        return list(candidates)
    terms = [tokens(content(item)) for item in candidates]
    df = Counter(word for ts in terms for word in query_terms & ts)
    lexical = [
        sum(math.log1p((len(candidates) - df[word] + 0.5) / (df[word] + 0.5))
            for word in sorted(query_terms & ts))
        for ts in terms
    ]
    order = sorted((i for i, score in enumerate(lexical) if score > 0),
                   key=lambda i: (-lexical[i], i))
    lexical_rank = {i: rank for rank, i in enumerate(order, 1)}

    def score(i: int) -> float:
        return 1 / (4 + i + 1) + (0.6 / (4 + lexical_rank[i]) if i in lexical_rank else 0)

    return [candidates[i] for i in sorted(range(len(candidates)), key=lambda i: (-score(i), i))]

MIN_SIMILARITY = 0.35


def passes_tutor_gate(similarity: float) -> bool:
    return similarity >= MIN_SIMILARITY


_FOLLOW_UP = re.compile(
    r"^(?:why\??$|how so\??$|(?:can|could) you (?:explain|elaborate|show) "
    r"(?:that|it|those|an example)(?:\b|$)|what (?:about (?:that|it|those|an example)|"
    r"(?:does|do) (?:that|it|those) mean)\b|(?:why|how) "
    r"(?:does|do|is|are|would|did) (?:that|it|they|those)\b)",
    re.IGNORECASE,
)


def resolve_search_query(question: str, history: Sequence[tuple[str, str]]) -> str:
    """Carry the topic into referential questions without indexing assistant guesses."""
    if not _FOLLOW_UP.search(question):
        return question
    previous = next((content for role, content in reversed(history)
                     if role == "user" and not _FOLLOW_UP.search(content)), None)
    if not previous:
        return question
    # Put the topic first so it survives the embedder's token truncation.
    return f"{previous[:500]}\nFollow-up: {question}"
