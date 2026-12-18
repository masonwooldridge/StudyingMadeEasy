"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import OpenBookBrand from "../../../components/open-book-brand";
import "../../../open-book.css";
import { API_URL } from "../../../lib/api";

type Source = {
  document_id: number;
  chunk_id?: number | null;
  filename: string;
  page_number: number | null;
  content: string;
  similarity: number;
  citation?: number | null;
};

type Message = {
  role: "user" | "assistant";
  content: string;
  sources?: Source[];
  outcome?: "answer" | "no_evidence" | "excerpts_only";
};

function CitedAnswer({ content, sources, messageIndex }: { content: string; sources: Source[]; messageIndex: number }) {
  const byCitation = new Map(sources.flatMap((source) =>
    source.citation ? [[source.citation, source] as const] : []
  ));
  return <p className="whitespace-pre-wrap break-words">{content.split(/(\[\d+\])/).map((part, index) => {
    const id = Number(/^\[(\d+)\]$/.exec(part)?.[1]);
    const source = byCitation.get(id);
    if (!source) return part;
    const target = `evidence-${messageIndex}-${id}`;
    return <button
      key={index}
      type="button"
      className="citation-chip"
      aria-label={`Open source ${id}: ${source.filename}${source.page_number === null ? "" : `, page ${source.page_number}`}`}
      onClick={() => {
        const details = document.getElementById(target) as HTMLDetailsElement | null;
        if (!details) return;
        details.open = true;
        details.querySelector("summary")?.focus({ preventScroll: true });
        details.scrollIntoView({ block: "nearest" });
      }}
    >{part}</button>;
  })}</p>;
}

function PassageBookmark({ chunkId, state, onSave }: {
  chunkId: number;
  state?: string;
  onSave: (chunkId: number) => Promise<void>;
}) {
  return <div className="mt-3 flex flex-wrap items-center gap-2">
    <button type="button" onClick={() => void onSave(chunkId)} disabled={state === "saving" || state === "saved"}
      className="text-action">
      {state === "saving" ? "Saving…" : state === "saved" ? "Saved to course" : "Save passage"}
    </button>
    {state && state !== "saving" && state !== "saved" && <p role="status" className="text-xs text-[#783c29]">{state}</p>}
  </div>;
}

export default function TutorPage() {
  const params = useParams<{ id: string; documentId?: string }>();
  return <TutorConversation key={`${params.id}:${params.documentId ?? "course"}`}
    courseId={params.id} documentId={params.documentId} />;
}

function TutorConversation({ courseId, documentId }: { courseId: string; documentId?: string }) {
  const router = useRouter();

  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  const [filename, setFilename] = useState("");
  const [scopeError, setScopeError] = useState("");
  const scopeUrl = documentId ? `${API_URL}/courses/${courseId}/documents/${encodeURIComponent(documentId)}` : null;

  useEffect(() => {
    if (!scopeUrl) return;
    const token = localStorage.getItem("access_token");
    if (!token) {
      router.replace("/login");
      return;
    }
    const request = new AbortController();
    async function load() {
      try {
        const response = await fetch(scopeUrl!, {headers: {Authorization: `Bearer ${token}`}, signal:request.signal, cache:"no-store"});
        if (request.signal.aborted || localStorage.getItem("access_token") !== token) return;
        if (response.status === 401) {
          localStorage.removeItem("access_token");
          router.replace("/login");
          return;
        }
        if (response.status === 404) throw new Error("That PDF isn’t available in this course.");
        if (!response.ok) throw new Error("Couldn’t load that PDF. Reload to try again.");
        const data = await response.json();
        if (!request.signal.aborted && localStorage.getItem("access_token") === token && typeof data?.filename === "string") {
          setFilename(data.filename);
        }
      } catch (err) {
        if (!request.signal.aborted && localStorage.getItem("access_token") === token) {
          setScopeError(err instanceof Error ? err.message : "Couldn’t load that PDF. Reload to try again.");
        }
      }
    }
    void load();
    return () => request.abort();
  }, [router, scopeUrl]);

  const bookmarkRequests = useRef(new Map<number, AbortController>());
  const [bookmarkState, setBookmarkState] = useState<Record<number, string>>({});

  useEffect(() => {
    function handleSessionChange(event: StorageEvent) {
      if (event.key !== "access_token" || event.oldValue === event.newValue) return;
      active.current?.abort();
      setMessages([]);
      setBookmarkState({});
      setFilename("");
      bookmarkRequests.current.forEach((request) => request.abort());
      setQuestion("");
      setLoading(false);
      setError("");
      if (!event.newValue) router.replace("/login");
      else router.replace("/dashboard");
    }
    window.addEventListener("storage", handleSessionChange);
    const activeBookmarks = bookmarkRequests.current;
    return () => {
      activeBookmarks.forEach((request) => request.abort());
      window.removeEventListener("storage", handleSessionChange);
      active.current?.abort();
    };
  }, [router]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedQuestion = question.trim();

    if (!trimmedQuestion || loading || active.current || (scopeUrl && !filename)) {
      return;
    }

    const token = localStorage.getItem("access_token");

    if (!token) {
      router.push("/login");
      return;
    }

    const previousMessages = messages;
    const request = new AbortController();
    active.current = request;
    const timeout = window.setTimeout(() => request.abort("timeout"), 55_000);
    const isCurrent = () =>
      active.current === request && localStorage.getItem("access_token") === token;

    const userMessage: Message = {
      role: "user",
      content: trimmedQuestion,
    };

    setMessages([...previousMessages, userMessage]);
    setQuestion("");
    setLoading(true);
    setError("");

    try {
      const history = previousMessages.filter(
        (message) => message.outcome !== "excerpts_only" && message.outcome !== "no_evidence"
      ).slice(-10).map((message) => ({
        role: message.role,
        content: message.content.slice(0, 6000),
      }));

      const response = await fetch(
        scopeUrl ? `${scopeUrl}/tutor` : `${API_URL}/courses/${courseId}/tutor`,
        {
          method: "POST",
          signal: request.signal,
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            question: trimmedQuestion,
            history,
            limit: 8,
          }),
        }
      );

      if (!isCurrent()) return;
      if (request.signal.aborted) request.signal.throwIfAborted();
      if (response.status === 401) {
        localStorage.removeItem("access_token");
        setMessages([]);
        setQuestion("");
        router.replace("/login");
        return;
      }

      const data = await response.json().catch(() => null);
      if (!isCurrent()) return;
      if (request.signal.aborted) request.signal.throwIfAborted();

      if (!response.ok) {
        throw new Error(
          typeof data?.detail === "string" ? data.detail : "The tutor couldn’t answer right now. Your question is still below. Try again."
        );
      }

      if (typeof data?.answer !== "string" || !data.answer.trim() || !Array.isArray(data.sources)) {
        throw new Error("The tutor returned an incomplete reply. Please try again.");
      }
      const assistantMessage: Message = {
        role: "assistant",
        content: data.answer,
        sources: data.sources,
        outcome: data.outcome,
      };

      setMessages((previous) => [
        ...previous,
        assistantMessage,
      ]);
    } catch (err) {
      if (!isCurrent() || (request.signal.aborted && request.signal.reason !== "timeout")) return;
      setMessages(previousMessages);
      setQuestion((current) => current || trimmedQuestion);
      if (request.signal.reason === "timeout") {
        setError("The tutor took too long to respond. Try again in a moment.");
      } else if (err instanceof TypeError) {
        setError("Couldn’t connect to the tutor. Check your connection and retry.");
      } else {
        setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
      }
    } finally {
      window.clearTimeout(timeout);
      if (active.current === request) {
        active.current = null;
        setLoading(false);
      }
    }
  }

  async function savePassage(chunkId: number) {
    if (bookmarkRequests.current.has(chunkId)) return;
    const token = localStorage.getItem("access_token");
    if (!token) return router.replace("/login");
    const request = new AbortController();
    const timeout = window.setTimeout(() => request.abort("timeout"), 12_000);
    bookmarkRequests.current.set(chunkId, request);
    const update = (value: string) => setBookmarkState((prev) => ({ ...prev, [chunkId]: value }));
    const isCurrent = () => localStorage.getItem("access_token") === token &&
      (!request.signal.aborted || request.signal.reason === "timeout");
    update("saving");
    try {
      const result = await fetch(`${API_URL}/courses/${courseId}/saved-passages/${chunkId}`, {
        method: "PUT", headers: { Authorization: `Bearer ${token}` }, signal: request.signal,
      });
      if (!isCurrent()) return;
      if (result.status === 401) {
        localStorage.removeItem("access_token");
        setMessages([]);
        setQuestion("");
        setBookmarkState({});
        router.replace("/login");
      } else if (result.status === 409) {
        update("Your saved list is full. Remove an older passage in the course and try again.");
      } else if (!result.ok) {
        update("Couldn’t save this passage. Try again.");
      } else {
        update("saved");
      }
    } catch {
      if (isCurrent()) update("Couldn’t confirm the save. You can safely try again.");
    } finally {
      window.clearTimeout(timeout);
      bookmarkRequests.current.delete(chunkId);
    }
  }

  function clearConversation() {
    setMessages([]);
    setError("");
  }

  return (
    <div className="open-book tutor-book">
      <a className="skip" href="#tutor-heading">Skip to the tutor</a>
      <div className="wrap">
        <header className="mast">
          <button type="button" className="tutor-nav" onClick={() => router.push(`/courses/${courseId}`)}>← Back to course</button>
          <OpenBookBrand />
          <button type="button" className="tutor-nav" onClick={clearConversation} disabled={loading || messages.length === 0}>Clear chat</button>
        </header>

        <main className="tutor-main">
          <section className="tutor-spread" aria-labelledby="tutor-heading">
            <div className="tutor-page tutor-left">
              <p className="page-label">Study session</p>
              <h1 id="tutor-heading" tabIndex={-1}>Work through the hard parts.</h1>
              <hr className="rule" />
              <p>Ask about your uploaded notes. Open a numbered reference to check the supporting passage.</p>
            </div>
            <div className="tutor-page tutor-right">
              <p className="page-label">Your source material</p>
              {scopeUrl ? (
                <>
                  <h2>{scopeError || (filename ? `Only using: ${filename}` : "Checking this PDF…")}</h2>
                  <a className="evidence-link" href={`/courses/${courseId}/tutor`}>Switch to all course notes</a>
                </>
              ) : <h2>All course notes</h2>}
              {!messages.length && (
                <div className="examples tutor-prompts" aria-label="Suggested prompts">
                  {["Explain the main idea in simple terms.", "What should I remember for an exam?", "Connect two important concepts."].map((prompt) => (
                    <button key={prompt} type="button" onClick={() => setQuestion(prompt)}>{prompt}</button>
                  ))}
                </div>
              )}
            </div>
          </section>

          <div className="tutor-transcript" aria-live="polite">
            {messages.map((message, index) => {
              if (message.role === "user") return (
                <article key={index} className="tutor-question">
                  <p className="page-label">You asked</p>
                  <p className="whitespace-pre-wrap break-words">{message.content}</p>
                </article>
              );
              const sources = message.sources ?? [];
              return (
                <article key={index} className="tutor-spread">
                  <div className="tutor-page tutor-left">
                    <p className="page-label">Study tutor</p>
                    <hr className="rule" />
                    <CitedAnswer content={message.content} sources={sources} messageIndex={index} />
                  </div>
                  <div className="tutor-page tutor-right">
                    <p className="page-label">Retrieved passages {sources.length > 0 && `/ ${sources.length}`}</p>
                    {sources.length ? sources.map((source, sourceIndex) => (
                      <details id={source.citation ? `evidence-${index}-${source.citation}` : undefined} key={`${source.document_id}-${sourceIndex}`} className="tutor-source">
                        <summary>
                          <span>{source.citation ? `[${source.citation}] ` : ""}{source.filename}{source.page_number !== null && ` · Page ${source.page_number}`}</span>
                          <span aria-hidden="true">⌄</span>
                        </summary>
                        <blockquote className="whitespace-pre-wrap break-words"><mark>{source.content}</mark></blockquote>
                        {typeof source.chunk_id === "number" &&
                          <PassageBookmark chunkId={source.chunk_id} state={bookmarkState[source.chunk_id]} onSave={savePassage} />}
                      </details>
                    )) : <p className="no-source">No passages were retrieved for this reply.</p>}
                  </div>
                </article>
              );
            })}
            {loading && <p role="status" className="tutor-notice">Reading your material…</p>}
          </div>

          {error && <p role="alert" className="tutor-notice tutor-error">{error}</p>}
          <form onSubmit={handleSubmit} className="tutor-composer">
            <div className="composer">
              <textarea aria-label="Question for the tutor" maxLength={2000} value={question} onChange={(event) => setQuestion(event.target.value)} onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === "Enter") event.currentTarget.form?.requestSubmit(); }} placeholder={filename ? "Ask about this PDF…" : "Ask about your notes…"} rows={2} />
              <button type="submit" disabled={loading || !question.trim() || (!!scopeUrl && !filename)} aria-label="Send question">Ask</button>
            </div>
            <p>Verify important details against the cited page.</p>
          </form>
        </main>
      </div>
    </div>
  );
}
