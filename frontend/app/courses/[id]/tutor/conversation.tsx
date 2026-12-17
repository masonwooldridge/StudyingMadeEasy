"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Brand from "../../../components/brand";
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
      className="focus-ring mx-0.5 inline-flex min-w-6 items-center justify-center rounded-md bg-[#e7eee6] px-1.5 py-0.5 align-baseline text-xs font-bold leading-5 text-[#264a38] hover:bg-[#d4e2d5]"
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
      className="focus-ring rounded-full border border-[#dce4d7] bg-[#f1f5ed] px-3 py-1.5 text-xs font-extrabold text-[#264a38] disabled:opacity-65">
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
    <main className="min-h-screen bg-[#f3f0e8] text-[#1d251f]">
      <header className="sticky top-0 z-20 border-b border-[#d9d4c8] bg-[#f8f6f0]/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-5 py-4 sm:px-8">
          <button aria-label="Back to course" onClick={() => router.push(`/courses/${courseId}`)} className="focus-ring flex items-center gap-2 rounded-full py-2 text-sm font-bold text-[#455148]"><span>←</span><span className="hidden sm:inline">Back to course</span></button>
          <Brand compact />
          <button onClick={clearConversation} disabled={loading || messages.length === 0} className="focus-ring rounded-full border border-[#cbc5b8] px-4 py-2 text-xs font-bold text-[#515c53] disabled:opacity-35">Clear chat</button>
        </div>
      </header>

      <div className="mx-auto flex min-h-[calc(100vh-74px)] max-w-6xl flex-col px-5 pb-7 pt-9 sm:px-8">
        <section className="mb-8 flex flex-col justify-between gap-5 border-b border-[#d9d4c8] pb-8 sm:flex-row sm:items-end">
          <div><p className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#8b472f]">Source-grounded tutor</p><h1 className="display-type mt-3 text-5xl font-semibold leading-none tracking-[-0.04em]">Work through the hard parts.</h1><p className="mt-4 max-w-2xl text-sm leading-6 text-[#515c53]">Ask a question about your uploaded notes. Open a numbered reference to check the supporting passage.</p></div>
          {scopeUrl ? (
            <div className="max-w-sm space-y-2 text-sm text-[#45614f]">
              <p className="break-words font-extrabold">{scopeError || (filename ? `Only using: ${filename}` : "Checking this PDF…")}</p>
              <a href={`/courses/${courseId}/tutor`} className="focus-ring rounded text-xs font-extrabold underline underline-offset-4">Switch to all course notes</a>
            </div>
          ) : <div className="flex items-center gap-2 text-xs font-bold text-[#45614f]"><span className="h-2 w-2 rounded-full bg-[#4f805e]" />PDF-based answers</div>}
        </section>

        <div className="flex-1 space-y-5">
          {messages.length === 0 && (
            <section className="paper-grid rounded-[26px] border border-[#d9d4c8] bg-[#fbfaf6] p-6 sm:p-9">
              <p className="display-type text-2xl font-semibold">A few good ways to begin</p>
              <div className="mt-6 grid gap-3 sm:grid-cols-3">
                {["Explain the main idea in simple terms.", "What should I remember for an exam?", "Connect two important concepts."].map((prompt, index) => (
                  <button key={prompt} onClick={() => setQuestion(prompt)} className="lift focus-ring rounded-2xl border border-[#ded8cc] bg-white p-4 text-left">
                    <span className="text-[10px] font-extrabold uppercase tracking-[0.15em] text-[#8b472f]">Prompt {index + 1}</span><span className="mt-5 block text-sm font-bold leading-6 text-[#344239]">{prompt}</span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {messages.map((message, index) => (
            <article key={index} className={message.role === "user" ? "ml-auto max-w-2xl" : "mr-auto max-w-4xl"}>
              <p className={`mb-2 text-[10px] font-extrabold uppercase tracking-[0.17em] ${message.role === "user" ? "text-right text-[#8b7365]" : "text-[#54705e]"}`}>{message.role === "user" ? "You" : "Study tutor"}</p>
              <div className={message.role === "user" ? "rounded-[22px] rounded-tr-md bg-[#1d251f] p-5 text-[15px] leading-7 text-white" : "rounded-[24px] rounded-tl-md border border-[#d9d4c8] bg-[#fbfaf6] p-6 text-[15px] leading-7 subtle-shadow sm:p-7"}>
                {message.role === "assistant"
                  ? <CitedAnswer content={message.content} sources={message.sources ?? []} messageIndex={index} />
                  : <p className="whitespace-pre-wrap break-words">{message.content}</p>}
                {message.role === "assistant" && message.sources && message.sources.length > 0 && (
                  <div className="mt-7 border-t border-[#e0dbcf] pt-5">
                    <div className="mb-4 flex items-center justify-between"><p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#515c53]">Retrieved passages</p><span className="text-xs text-[#515c53]">{message.sources.length} {message.sources.length === 1 ? "passage" : "passages"}</span></div>
                    <div className="space-y-2">
                      {message.sources.map((source, sourceIndex) => (
                        <details id={source.citation ? `evidence-${index}-${source.citation}` : undefined} key={`${source.document_id}-${sourceIndex}`} className="group rounded-xl border border-[#e0dbcf] bg-white p-4">
                          <summary className="focus-ring flex cursor-pointer list-none items-center justify-between gap-3 rounded text-sm font-bold">
                            <span className="min-w-0 break-words">{source.citation ? `[${source.citation}] ` : ""}{source.filename}{source.page_number !== null && ` · Page ${source.page_number}`}</span>
                            <span aria-hidden="true" className="shrink-0 text-[#52685a] group-open:rotate-180">⌄</span>
                          </summary>
                          <p className="mt-4 whitespace-pre-wrap border-t border-[#ece8df] pt-4 text-xs leading-6 text-[#515c53]">{source.content}</p>
                          {typeof source.chunk_id === "number" &&
                            <PassageBookmark chunkId={source.chunk_id} state={bookmarkState[source.chunk_id]} onSave={savePassage} />}
                        </details>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </article>
          ))}

          {loading && (
            <div className="mr-auto max-w-md rounded-[22px] rounded-tl-md border border-[#d9d4c8] bg-[#fbfaf6] p-5">
              <div className="flex items-center gap-2 text-sm font-bold text-[#515c53]"><span>Reading your material</span><span className="thinking-dot h-1.5 w-1.5 rounded-full bg-[#b65f42]" /><span className="thinking-dot h-1.5 w-1.5 rounded-full bg-[#b65f42]" /><span className="thinking-dot h-1.5 w-1.5 rounded-full bg-[#b65f42]" /></div>
            </div>
          )}
        </div>

        {error && <p role="alert" className="mt-5 rounded-xl border border-[#b65f42]/20 bg-[#f0ded4] px-4 py-3 text-sm text-[#8f3f2b]">{error}</p>}

        <form onSubmit={handleSubmit} className="sticky bottom-4 z-10 mt-8 rounded-[22px] border border-[#cfc9bc] bg-[#fbfaf6]/95 p-3 shadow-[0_18px_60px_rgba(31,42,34,0.16)] backdrop-blur sm:p-4">
          <div className="flex items-end gap-3">
            <textarea aria-label="Question for the tutor" maxLength={2000} value={question} onChange={(event) => setQuestion(event.target.value)} onKeyDown={(event) => { if ((event.metaKey || event.ctrlKey) && event.key === "Enter") event.currentTarget.form?.requestSubmit(); }} placeholder="Ask a question about your course…" rows={2} className="focus-ring min-h-14 flex-1 resize-none rounded-xl border-0 bg-transparent px-3 py-2.5 text-[15px] leading-6 outline-none placeholder:text-[#9a9e98]" />
            <button type="submit" disabled={loading || !question.trim() || (!!scopeUrl && !filename)} className="focus-ring grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[#b65f42] text-xl font-bold text-white transition hover:bg-[#994a32] disabled:opacity-35" aria-label="Send question">↑</button>
          </div>
          <p className="hidden px-3 pt-2 text-[10px] font-semibold text-[#515c53] sm:block">Press ⌘ + Enter to send · Verify important details against the cited page</p>
        </form>
      </div>
    </main>
  );
}
