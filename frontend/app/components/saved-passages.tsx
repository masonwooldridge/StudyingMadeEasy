"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { API_URL } from "../lib/api";

type SavedPassage = {
  chunk_id: number;
  filename: string;
  page_number: number | null;
  content: string;
  saved_at: string;
};

export default function SavedPassages({ courseId, hasNotes }: { courseId: string; hasNotes: boolean }) {
  const [items, setItems] = useState<SavedPassage[]>([]);
  const [pending, setPending] = useState<number | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const active = useRef<AbortController | null>(null);
  const removal = useRef<AbortController | null>(null);
  const target = `${API_URL}/courses/${courseId}/saved-passages`;

  const refresh = useCallback(async () => {
    const token = localStorage.getItem("access_token");
    if (!token) return;
    active.current?.abort();
    const request = new AbortController();
    active.current = request;
    try {
      const response = await fetch(target, { headers: { Authorization: `Bearer ${token}` }, signal: request.signal, cache: "no-store" });
      if (response.status === 404) return;
      if (!response.ok) throw new Error("Saved passages couldn’t load.");
      const rows = await response.json();
      if (!request.signal.aborted && localStorage.getItem("access_token") === token) {
        setItems(rows);
        setLoaded(true);
        setError("");
      }
    } catch {
      if (!request.signal.aborted && localStorage.getItem("access_token") === token) {
        setError("Saved passages couldn’t load. Try again.");
      }
    }
  }, [target]);

  useEffect(() => {
    if (!hasNotes) return;
    const loadOnEntry = window.setTimeout(() => void refresh(), 0);
    function clear(event: StorageEvent) {
      if (event.key !== "access_token") return;
      active.current?.abort();
      removal.current?.abort();
      setItems([]);
      setLoaded(false);
      setError("");
      setPending(null);
    }
    window.addEventListener("storage", clear);
    return () => {
      window.clearTimeout(loadOnEntry);
      window.removeEventListener("storage", clear);
      active.current?.abort();
      removal.current?.abort();
    };
  }, [hasNotes, refresh]);

  async function remove(chunkId: number) {
    if (removal.current) return;
    const token = localStorage.getItem("access_token");
    if (!token) return;
    const request = new AbortController();
    removal.current = request;
    setPending(chunkId);
    setError("");
    const isCurrent = () => !request.signal.aborted && localStorage.getItem("access_token") === token;
    try {
      const response = await fetch(`${target}/${chunkId}`, {
        method: "DELETE", signal: request.signal, headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) throw new Error("Remove failed");
      if (isCurrent()) setItems((previous) => previous.filter((item) => item.chunk_id !== chunkId));
    } catch {
      if (isCurrent()) setError("I couldn’t confirm that removal. Refresh to check.");
    } finally {
      if (removal.current === request) {
        removal.current = null;
        if (isCurrent()) setPending(null);
      }
    }
  }

  if (!hasNotes) return null;

  return (
    <section id="saved-passages" aria-labelledby="saved-passages-title" className="mt-7 scroll-mt-6 rounded-[26px] border border-[#d9d4c8] bg-[#fbfaf6] p-6 sm:p-8">
      <h2 id="saved-passages-title" className="display-type text-3xl font-semibold">Saved passages</h2>
      <p className="mt-2 text-sm leading-6 text-[#525f54]">Keep the parts you want to check again. Only the source passages you save show up here, not your chat.</p>
      {error && <div className="mt-4 flex flex-wrap items-center gap-3"><p role="alert" className="text-sm text-[#783c29]">{error}</p><button type="button" onClick={() => void refresh()} className="focus-ring text-sm font-bold text-[#264a38] underline">Refresh saved passages</button></div>}
      {!loaded && !error && <p className="mt-4 text-sm text-[#525f54]">Open a citation in the tutor to save a passage here.</p>}
      {loaded && !items.length && <p className="mt-4 text-sm text-[#525f54]">Open a citation in the tutor and choose Save passage.</p>}
      {items.length > 0 && <div className="mt-5 space-y-3">
        {items.map((item) => <details key={item.chunk_id} className="rounded-xl border border-[#e0dbcf] bg-white p-4">
          <summary className="focus-ring break-words rounded text-sm font-bold">{item.filename}{item.page_number !== null ? ` · Page ${item.page_number}` : ""}</summary>
          <p className="mt-3 whitespace-pre-wrap break-words text-sm leading-6 text-[#455148]">{item.content}</p>
          <button onClick={() => void remove(item.chunk_id)} type="button" disabled={pending !== null} className="focus-ring mt-3 rounded text-xs font-extrabold text-[#783c29] underline disabled:opacity-50">{pending === item.chunk_id ? "Removing…" : "Remove bookmark"}</button>
        </details>)}
      </div>}
    </section>
  );
}
