"use client";

import { useState } from "react";

const examples = [
  {
    label: "Understand an idea",
    question: "Can changing the order I visit neighbors change the shortest distance?",
    answer: "No. In an unweighted graph, changing the visit order can change which shortest path you find, but not its length. The two routes in the example both take two steps.",
    page: 2,
    excerpt: "Changing the neighbor order in breadth-first search can change which shortest path you find, but it cannot change the shortest-path distance.",
  },
  {
    label: "Check a detail",
    question: "How do I store an undirected edge in an adjacency list?",
    answer: "Put each vertex in the other vertex’s neighbor list. For an edge between A and B, put B in A’s list and A in B’s list.",
    page: 1,
    excerpt: "For an undirected graph, store an edge in both adjacency lists.",
  },
  {
    label: "Try a question the notes don’t cover",
    question: "How does Dijkstra’s algorithm deal with negative edge weights?",
    answer: "These notes cover adjacency lists and breadth-first search in unweighted graphs. They don’t explain Dijkstra’s algorithm or negative weights. Add a page on weighted shortest paths to get an answer from your material.",
    page: null,
    excerpt: null,
  },
] as const;

export default function StudyDemo() {
  const [active, setActive] = useState(0);
  const example = examples[active];

  return (
    <section id="sample" aria-labelledby="sample-heading" className="paper-grid scroll-mt-8 rounded-[28px] border border-[#d9d4c8] bg-[#fbfaf6] p-5 subtle-shadow sm:p-7">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="sample-heading" className="display-type text-2xl font-semibold tracking-tight sm:text-[1.65rem]">Try it with sample notes</h2>
        <a href="/samples/graph-search-notes.pdf" className="focus-ring rounded-sm text-sm font-bold text-[#264a38] underline underline-offset-4" target="_blank" rel="noreferrer">Open sample PDF</a>
      </div>
      <div aria-label="Sample questions" role="group" className="mt-4 flex flex-wrap gap-2">
        {examples.map(({ label }, index) => (
          <button key={label} type="button" aria-pressed={index === active} onClick={() => setActive(index)}
            className={`focus-ring rounded-full border px-3 py-2 text-left text-xs font-extrabold ${index === active ? "border-[#264a38] bg-[#264a38] text-white" : "border-[#d9d4c8] bg-white text-[#344239] hover:border-[#264a38]"}`}>
            {label}
          </button>
        ))}
      </div>
      <div aria-live="polite" className="mt-5 rounded-[20px] border border-[#e1dbcf] bg-white p-4 sm:p-5">
        <p className="text-xs font-extrabold uppercase tracking-[0.13em] text-[#687169]">Question</p>
        <p className="mt-1 text-base font-extrabold leading-6">{example.question}</p>
        <p className="mt-4 text-sm leading-7 text-[#344239]">{example.answer}</p>
        {example.page && (
          <details key={active} className="mt-4 rounded-xl border border-[#dce4d7] bg-[#f1f5ed] p-3">
            <summary className="focus-ring rounded text-sm font-extrabold text-[#264a38]">Check the source · Page {example.page}</summary>
            <blockquote className="mt-3 border-l-2 border-[#a9bca2] pl-3 text-sm leading-6 text-[#344239]">{example.excerpt}</blockquote>
            <a href={`/samples/graph-search-notes.pdf#page=${example.page}`} target="_blank" rel="noreferrer" className="focus-ring mt-3 inline-block rounded-sm text-sm font-bold text-[#264a38] underline underline-offset-4">Open page {example.page}</a>
          </details>
        )}
      </div>
      <p className="mt-3 text-xs leading-5 text-[#687169]">These are fixed examples so you can try the workflow without an account or upload.</p>
    </section>
  );
}
