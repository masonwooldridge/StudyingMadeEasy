"use client";

import { FormEvent, useRef, useState } from "react";
import OpenBookDiagram from "./open-book-diagram";

const examples = [
  {
    label: "Visit order",
    question: "Can visit order change the shortest distance?",
    answer: "No. It can change which shortest path you find, but not its length.",
    page: 2,
    excerpt: "Changing the neighbor order in breadth-first search can change which shortest path you find, but it cannot change the shortest-path distance.",
  },
  {
    label: "Undirected edges",
    question: "How do I store an undirected edge?",
    answer: "Put each vertex in the other vertex’s adjacency list. For an edge between A and B, put B in A’s list and A in B’s list.",
    page: 1,
    excerpt: "For an undirected graph, store an edge in both adjacency lists.",
  },
  {
    label: "Not in the notes",
    question: "How does Dijkstra’s algorithm deal with negative edge weights?",
    answer: "These notes cover adjacency lists and breadth-first search, not Dijkstra’s algorithm or negative edge weights.",
    page: null,
    excerpt: null,
  },
] as const;
const sampleStorageKey = "sme-open-book-sample-v1";
const normalize = (text: string) => text.toLowerCase().replace(/[?’']/g, "").replace(/\s+/g, " ").trim();

export default function StudyDemo() {
  const [active, setActive] = useState(0);
  const [input, setInput] = useState("");
  const [unmatched, setUnmatched] = useState("");
  const [feedback, setFeedback] = useState("");
  const [saved, setSaved] = useState<number[]>([]);
  const [canRestore, setCanRestore] = useState(true);
  const heading = useRef<HTMLHeadingElement>(null);
  const example = active >= 0 ? examples[active] : null;

  function restoreSampleSaves(element: HTMLButtonElement | null) {
    // Ref callback runs after hydration, keeping the public sample server-rendered.
    if (!element || !canRestore) return;
    setCanRestore(false);
    try {
      const stored: unknown = JSON.parse(window.localStorage.getItem(sampleStorageKey) ?? "[]");
      if (Array.isArray(stored)) setSaved(stored.filter((entry): entry is number => entry === 0 || entry === 1));
    } catch { /* The sample still works with in-memory saves. */ }
  }

  function show(index: number, unmatchedText = "") {
    setActive(index);
    setUnmatched(unmatchedText);
    setFeedback("");
    requestAnimationFrame(() => heading.current?.focus());
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = input.trim();
    if (!question) return;
    show(examples.findIndex((item) => normalize(item.question) === normalize(question)), question);
    setInput("");
  }

  function toggleSave() {
    if (!example?.page) return;
    const isSaved = saved.includes(active);
    const next = isSaved ? saved.filter((item) => item !== active) : [...saved, active];
    setSaved(next);
    let persistent = true;
    try { window.localStorage.setItem(sampleStorageKey, JSON.stringify(next)); } catch { persistent = false; }
    setFeedback(isSaved ? "Removed from saved passages." : persistent ? "Saved in this browser." : "Saved for this session only.");
  }

  return (
    <main className="sheet" id="sample" aria-label="Sample study session">
      <section className="page left" aria-labelledby="question">
        <p className="page-label">Sample study session</p>
        <div aria-live="polite">
          <h1 id="question" tabIndex={-1} ref={heading}>{example?.question ?? unmatched}</h1>
          <hr className="rule" />
          <p className="answer">{example?.answer ?? "This sample has fixed answers. Pick one of the examples below to see how the source check works."}</p>
        </div>
        <button ref={restoreSampleSaves} hidden={!example?.page} className="save text-action" type="button" aria-pressed={saved.includes(active)} onClick={toggleSave}>{saved.includes(active) ? "Remove saved passage" : "Save passage"}</button>
        <p className="save-note" role="status">{feedback}</p>
      </section>
      <section className="page right" aria-labelledby="sample-file">
        <span className="tab">{example?.page ? `Page ${example.page}` : "No citation"}</span>
        <h2 id="sample-file">Graph Search Notes.pdf</h2>
        <hr className="rule" />
        {active === 0 && <OpenBookDiagram />}
        {example?.page ? <>
          <blockquote className="excerpt"><mark>{example.excerpt}</mark></blockquote>
          <a className="evidence-link" target="_blank" rel="noreferrer" href={`/samples/graph-search-notes.pdf#page=${example.page}`}>Open page {example.page}</a>
          <span className="folio" aria-hidden="true">p. {example.page}</span>
        </> : <p className="no-source">The sample doesn’t have a matching passage to cite.</p>}
      </section>
      <section className="page compose-area" aria-label="Ask a sample question">
        <form className="composer" onSubmit={submit}>
          <label htmlFor="sample-input">Ask about these notes</label>
          <input id="sample-input" name="question" placeholder="Ask about these notes" value={input} onChange={(event) => setInput(event.target.value)} required maxLength={180} autoComplete="off" />
          <button type="submit">Ask</button>
        </form>
        <details className="prompt-tray">
          <summary>Try another sample question</summary>
          <div className="examples">{examples.map(({ label }, index) => <button key={label} type="button" aria-pressed={active === index} onClick={() => show(index)}>{label}</button>)}</div>
        </details>
      </section>
    </main>
  );
}
