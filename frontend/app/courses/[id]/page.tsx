"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Brand from "../../components/brand";
import SavedPassages from "../../components/saved-passages";
import { API_URL } from "../../lib/api";

type Course = {
  id: number;
  name: string;
  description: string | null;
  user_id: number;
  created_at: string;
};

type Document = {
  id: number;
  filename: string;
  course_id: number;
  created_at: string;
};

type ScanReview = { pages: number[]; message: string; can_paste: boolean };

type SearchResult = {
  chunk_id: number;
  document_id: number;
  filename: string;
  page_number: number | null;
  content: string;
  similarity: number;
};

type PendingUpload = {
  filename: string;
  previousIds: number[];
  checked: boolean;
  matchingCopy: boolean;
};

export default function CoursePage() {
  const { id } = useParams<{id: string}>();
  return <CourseWorkspace key={id} courseId={id} />;
}

function CourseWorkspace({ courseId }: { courseId: string }) {
  const router = useRouter();

  const [course, setCourse] = useState<Course | null>(null);
  const [documents, setDocuments] = useState<Document[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);
  const [scanReview, setScanReview] = useState<ScanReview | null>(null);
  const [transcripts, setTranscripts] = useState<Record<number, string>>({});
  const [pendingUpload, setPendingUpload] = useState<PendingUpload | null>(null);
  const [uploadNotice, setUploadNotice] = useState("");
  const [libraryError, setLibraryError] = useState("");
  const [removeCandidate, setRemoveCandidate] = useState<number | null>(null);
  const [deleteError, setDeleteError] = useState("");
  const [deletionNotice, setDeletionNotice] = useState("");
  const [removing, setRemoving] = useState(false);
  const [libraryRevision, setLibraryRevision] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SearchResult[]>([]);
  const [resultQuery, setResultQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [sessionEnded, setSessionEnded] = useState(false);
  const sessionInvalid = useRef(false);
  const sessionToken = useRef<string | null>(null);
  const posting = useRef(false);
  const deleting = useRef(false);
  const materialVersion = useRef(0);
  const canResubmit = scanReview?.can_paste &&
    scanReview.pages.every((page) => (transcripts[page]?.trim().length ?? 0) >= 15);

  function chooseFile(file: File | null) {
    setSelectedFile(file);
    setScanReview(null);
    setTranscripts({});
    setPendingUpload(null);
    setUploadNotice("");
    setError("");
  }

  const endSession = useCallback((expiredToken?: string) => {
    if (sessionInvalid.current) return;
    sessionInvalid.current = true;
    if (expiredToken && localStorage.getItem("access_token") === expiredToken) {
      localStorage.removeItem("access_token");
    }
    setSessionEnded(true);
    setCourse(null);
    setDocuments([]);
    setSelectedFile(null);
    setScanReview(null);
    setTranscripts({});
    setPendingUpload(null);
    setUploadNotice("");
    setError("");
    setLibraryError("");
    setRemoveCandidate(null);
    setDeleteError("");
    setDeletionNotice("");
    setRemoving(false);
    setSearchQuery("");
    setSearchResults([]);
    setResultQuery("");
    setSearchError("");
    router.replace("/login");
  }, [router]);

  const stillCurrent = useCallback((token: string) => {
    if (sessionInvalid.current) return false;
    if (sessionToken.current !== token || localStorage.getItem("access_token") !== token) {
      endSession();
      return false;
    }
    return true;
  }, [endSession]);

  const loadDocuments = useCallback(async (token: string, signal?: AbortSignal) => {
    const response = await fetch(`${API_URL}/courses/${courseId}/documents`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal,
    });
    if (signal?.aborted || !stillCurrent(token)) return;
    if (response.status === 401) return endSession(token);
    if (!response.ok) throw new Error("Could not refresh course materials.");
    const data: unknown = await response.json();
    if (!Array.isArray(data)) throw new Error("Could not refresh course materials.");
    if (signal?.aborted || !stillCurrent(token)) return;
    const loaded = data as Document[];
    setDocuments(loaded);
    return loaded;
  }, [courseId, endSession, stillCurrent]);

  useEffect(() => {
    const token = localStorage.getItem("access_token");
    sessionToken.current = token;
    const controller = new AbortController();
    function onStorage(event: StorageEvent) {
      if ((event.key === "access_token" || event.key === null) && localStorage.getItem("access_token") !== token) {
        endSession();
      }
    }
    window.addEventListener("storage", onStorage);
    async function loadCourse() {
      if (!token) return endSession();
      try {
        const response = await fetch(`${API_URL}/courses/${courseId}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: controller.signal,
        });
        if (controller.signal.aborted || !stillCurrent(token)) return;
        if (response.status === 401) return endSession(token);
        if (!response.ok) throw new Error(response.status === 404 ? "Course not found." : "Could not load course. Reload to try again.");
        const data: Course = await response.json();
        if (controller.signal.aborted || !stillCurrent(token)) return;
        setCourse(data);
        try {
          await loadDocuments(token, controller.signal);
        } catch {
          if (!controller.signal.aborted && stillCurrent(token)) {
            setLibraryError("Could not load course materials. Refresh materials to try again.");
          }
        }
      } catch (err) {
        if (!controller.signal.aborted && stillCurrent(token)) {
          setError(err instanceof Error ? err.message : "Could not load course.");
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void loadCourse();
    return () => {
      controller.abort();
      window.removeEventListener("storage", onStorage);
    };
  }, [courseId, endSession, loadDocuments, stillCurrent]);

  async function refreshMaterials() {
    if (refreshing || uploading || removing) return;
    const token = localStorage.getItem("access_token");
    if (!token) return endSession();
    if (!stillCurrent(token)) return;
    if (pendingUpload) setPendingUpload({ ...pendingUpload, checked: false });
    setRefreshing(true);
    setLibraryError("");
    try {
      const loaded = await loadDocuments(token);
      if (!loaded) return;
      if (removeCandidate !== null && !loaded.some(({id}) => id === removeCandidate)) {
        setRemoveCandidate(null);
        setDeleteError("");
        setSearchResults([]);
        setResultQuery("");
        materialVersion.current++;
        setLibraryRevision((current) => current + 1);
        setDeletionNotice("The PDF is no longer listed in this course.");
      }
      if (!pendingUpload) return;
      setPendingUpload({ ...pendingUpload, checked: true, matchingCopy: loaded.some(
        (doc) => doc.filename === pendingUpload.filename && !pendingUpload.previousIds.includes(doc.id)
      ) });
    } catch {
      if (stillCurrent(token)) setLibraryError("Could not check the course materials. Reconnect and refresh before uploading again.");
    } finally {
      setRefreshing(false);
    }
  }

  async function handleUpload() {
    if (!selectedFile || posting.current || refreshing || removing ||
        (pendingUpload && (!pendingUpload.checked || pendingUpload.matchingCopy)) ||
        (scanReview && !canResubmit)) return;
    if (selectedFile.size > 20 * 1024 * 1024) {
      setError("PDFs must be 20 MB or smaller.");
      return;
    }

    const token = localStorage.getItem("access_token");
    if (!token) return endSession();
    if (!stillCurrent(token)) return;

    const uncertain = {
      filename: selectedFile.name,
      previousIds: documents.map(({id}) => id),
      checked: false,
      matchingCopy: false,
    };
    posting.current = true;
    setUploading(true);
    setError("");
    setUploadNotice("");
    setLibraryError("");
    setPendingUpload(null);

    try {
      const formData = new FormData();
      formData.append("file", selectedFile);
      if (scanReview && canResubmit) formData.append("reviewed_transcripts", JSON.stringify(transcripts));
      const response = await fetch(`${API_URL}/courses/${courseId}/documents`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      });
      if (!stillCurrent(token)) return;
      if (response.status === 401) return endSession(token);
      if (response.status === 408 || response.status >= 500) {
        setPendingUpload(uncertain);
        return;
      }

      const data = await response.json().catch(() => null);
      if (!stillCurrent(token)) return;
      if (!response.ok) {
        const detail = data?.detail;
        if (detail?.code === "scan_pages_need_text" && Array.isArray(detail.pages)) {
          setScanReview(detail);
          return;
        }
        setError(typeof detail === "string" ? detail : "The upload was rejected. Check the file and try again.");
        return;
      }

      // A successful POST is definitive; failure to refresh does not undo it.
      chooseFile(null);
      setUploadNotice(`Uploaded ${selectedFile.name}.`);
      if (data && typeof data.id === "number" && typeof data.filename === "string") {
        const saved = data as Document;
        setDocuments((current) => [saved, ...current.filter((doc) => doc.id !== saved.id)]);
      }
      try {
        await loadDocuments(token);
      } catch {
        if (stillCurrent(token)) setLibraryError("Upload succeeded, but the materials list did not refresh. Refresh the list; do not upload the file again.");
      }
    } catch {
      if (stillCurrent(token)) setPendingUpload(uncertain);
    } finally {
      posting.current = false;
      setUploading(false);
    }
  }

  async function deletePDF(document: Document) {
    if (removeCandidate !== document.id || deleting.current || uploading || refreshing || pendingUpload) return;
    const token = localStorage.getItem("access_token");
    if (!token) return endSession();
    if (!stillCurrent(token)) return;
    deleting.current = true;
    setRemoving(true);
    setDeleteError("");
    setDeletionNotice("");
    try {
      const response = await fetch(`${API_URL}/courses/${courseId}/documents/${document.id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(15_000),
      });
      if (!stillCurrent(token)) return;
      if (response.status === 401) return endSession(token);
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        if (stillCurrent(token)) setDeleteError(typeof data?.detail === "string"
          ? data.detail : "Couldn’t confirm removal. Refresh Materials before retrying.");
        return;
      }
      setDocuments((current) => current.filter((item) => item.id !== document.id));
      setSearchResults([]);
      setResultQuery("");
      setRemoveCandidate(null);
      materialVersion.current++;
      setLibraryRevision((current) => current + 1);
      setDeletionNotice(`Removed ${document.filename} from this course.`);
    } catch {
      if (stillCurrent(token)) setDeleteError("Couldn’t confirm removal. Refresh Materials before retrying.");
    } finally {
      deleting.current = false;
      setRemoving(false);
    }
  }

  async function handleSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = searchQuery.trim();
    if (!query || searching) return;
    const token = localStorage.getItem("access_token");
    if (!token) return endSession();
    if (!stillCurrent(token)) return;
    setSearching(true);
    setSearchError("");
    const version = materialVersion.current;

    try {
      const response = await fetch(`${API_URL}/courses/${courseId}/search`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ query, limit: 5 }),
      });
      if (!stillCurrent(token) || materialVersion.current !== version) return;
      if (response.status === 401) return endSession(token);
      const data = await response.json().catch(() => null);
      if (!stillCurrent(token) || materialVersion.current !== version) return;
      if (!response.ok || !Array.isArray(data)) {
        throw new Error(typeof data?.detail === "string" ? data.detail : "Search is unavailable. Try again.");
      }
      setSearchResults(data);
      setResultQuery(query);
    } catch (err) {
      if (stillCurrent(token) && materialVersion.current === version) setSearchError(err instanceof Error && err.message !== "Failed to fetch" ? err.message : "Could not connect to search. Your query is still here; try again.");
    } finally {
      setSearching(false);
    }
  }

  if (sessionEnded) {
    return <main className="grid min-h-screen place-items-center bg-[#f3f0e8]">
      <p role="status" className="px-6 text-sm font-bold text-[#515c53]">Session ended. Redirecting to sign in.</p>
    </main>;
  }

  if (loading) {
    return (
      <main className="grid min-h-screen place-items-center bg-[#f3f0e8]">
        <p className="text-xs font-extrabold uppercase tracking-[0.2em] text-[#515c53]">Opening course</p>
      </main>
    );
  }

  if (!course) {
    return (
      <main className="flex min-h-screen flex-col items-center justify-center bg-[#f3f0e8] px-6">
        <p className="rounded-xl border border-[#b65f42]/20 bg-[#f0ded4] px-5 py-4 text-[#8f3f2b]">
          {error || "Course not found"}
        </p>

        <button
          onClick={() => router.push("/dashboard")}
          className="mt-5 font-bold text-[#264a38] underline underline-offset-4"
        >
          Back to dashboard
        </button>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#f3f0e8] text-[#1d251f]">
      <header className="border-b border-[#d9d4c8] bg-[#f8f6f0]/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-5 py-4 sm:px-8">
          <button onClick={() => router.push("/dashboard")} className="focus-ring flex items-center gap-2 rounded-full px-2 py-2 text-sm font-bold text-[#455148]">
            <span aria-hidden>←</span> Dashboard
          </button>
          <Brand />
          <div className="hidden w-24 sm:block" />
        </div>
      </header>

      <div className="mx-auto max-w-7xl px-5 py-10 sm:px-8 sm:py-14">
        <section className="grid gap-8 border-b border-[#d9d4c8] pb-12 lg:grid-cols-[1fr_auto] lg:items-end">
          <div>
            <p className="mb-4 text-xs font-extrabold uppercase tracking-[0.22em] text-[#8b472f]">Course workspace</p>
            <h1 className="display-type max-w-4xl text-5xl font-semibold leading-[0.98] tracking-[-0.045em] sm:text-7xl">{course.name}</h1>
            <p className="mt-5 max-w-2xl text-lg leading-8 text-[#515c53]">{course.description || "A focused home for your readings, notes, and questions."}</p>
          </div>
          {documents.length || libraryError ? (
            <div className="flex flex-wrap items-center gap-3">
              <button onClick={() => router.push(`/courses/${course.id}/tutor`)} className="focus-ring group flex items-center justify-between gap-8 rounded-full bg-[#264a38] px-6 py-4 text-sm font-extrabold text-white transition hover:bg-[#173326]">
                Open AI tutor <span aria-hidden="true" className="transition group-hover:translate-x-1">→</span>
              </button>
              {documents.length > 0 && <a href="#saved-passages" className="focus-ring rounded-full border border-[#cfc9bc] px-4 py-3 text-sm font-extrabold text-[#264a38] hover:bg-white">Saved passages</a>}
            </div>
          ) : (
            <a href="#course-materials" className="focus-ring flex items-center justify-between gap-8 rounded-full bg-[#264a38] px-6 py-4 text-sm font-extrabold text-white hover:bg-[#173326]">
              Add your first PDF <span aria-hidden="true">↓</span>
            </a>
          )}
        </section>

        <div className="mt-10 grid gap-7 lg:grid-cols-[minmax(0,1.35fr)_minmax(320px,0.65fr)]">
          <section className="rounded-[26px] border border-[#d9d4c8] bg-[#fbfaf6] p-6 sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-[#8b472f]">Knowledge search</p><h2 className="display-type mt-2 text-3xl font-semibold">Find an idea, not just a word.</h2></div>
              <span className="hidden rounded-full bg-[#e7dfd0] px-3 py-1 text-xs font-bold text-[#264a38] sm:block">Semantic</span>
            </div>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-[#515c53]">Search across your uploaded material by meaning. Try a concept, process, or question.</p>
            <form onSubmit={handleSearch} className="mt-6 flex flex-col gap-3 sm:flex-row">
              <input aria-label="Search course notes" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="e.g. How does light become stored energy?" className="focus-ring min-w-0 flex-1 rounded-xl border border-[#cfc9bc] bg-white px-4 py-3.5 text-sm outline-none focus:border-[#264a38]" />
              <button type="submit" disabled={searching || !searchQuery.trim() || documents.length === 0} className="rounded-xl bg-[#1d251f] px-6 py-3.5 text-sm font-bold text-white disabled:opacity-40">{searching ? "Searching…" : "Search notes"}</button>
            </form>

            {searchError && <p role="alert" className="mt-4 text-sm text-[#8f3f2b]">{searchError}</p>}
            {resultQuery && (
              <div className="mt-7 space-y-3 border-t border-[#e3ded3] pt-6">
                <p className="break-words text-xs font-bold text-[#515c53]">Results for: {resultQuery}</p>
                {searchResults.length === 0 ? <p className="text-sm text-[#515c53]">No close matches found. Try a broader question.</p> : searchResults.map((result) => (
                  <article key={result.chunk_id} className="rounded-2xl border border-[#e0dbcf] bg-white p-5">
                    <div className="flex flex-wrap items-center justify-between gap-3 text-xs font-bold text-[#515c53]"><span>{result.filename}{result.page_number !== null && ` · Page ${result.page_number}`}</span><span className="rounded-full bg-[#edf0e9] px-2.5 py-1 text-[#264a38]">{Math.round(result.similarity * 100)}% match</span></div>
                    <p className="mt-3 line-clamp-4 text-sm leading-6 text-[#455148]">{result.content}</p>
                  </article>
                ))}
              </div>
            )}
          </section>

          <section id="course-materials" className={`scroll-mt-6 rounded-[26px] border border-[#d9d4c8] bg-[#fbfaf6] p-6 sm:p-8 ${documents.length === 0 && !libraryError ? "order-first lg:order-last" : ""}`}>
            <div className="flex items-end justify-between"><div><p className="text-xs font-bold uppercase tracking-[0.18em] text-[#515c53]">Course library</p><h2 className="display-type mt-2 text-3xl font-semibold">Materials</h2></div><span className="display-type text-4xl text-[#8b472f]">{documents.length}</span></div>

            <label className="paper-grid focus-ring mt-6 flex cursor-pointer flex-col items-center rounded-2xl border border-dashed border-[#aaa394] bg-[#f6f3eb] px-5 py-7 text-center">
              <span className="grid h-10 w-10 place-items-center rounded-full bg-[#264a38] text-xl text-white">↑</span>
              <span className="mt-3 text-sm font-extrabold">Choose a PDF</span>
              <span className="mt-1 text-xs text-[#515c53]">Notes, readings, or slides</span>
              <input type="file" accept="application/pdf" disabled={uploading || refreshing || removing || !!pendingUpload} onChange={(event) => {
                chooseFile(event.target.files?.[0] || null);
                event.currentTarget.value = "";
              }} className="sr-only" />
            </label>
            {selectedFile && <div className="mt-3 flex items-center justify-between rounded-xl bg-[#e7dfd0] px-4 py-3 text-xs"><span className="max-w-48 truncate font-bold">{selectedFile.name}</span><button onClick={() => chooseFile(null)} disabled={uploading || refreshing || (!!pendingUpload && !pendingUpload.checked)} className="text-[#515c53]">Remove</button></div>}
            {scanReview && (
              <section aria-label="Scanned page review" className="mt-4 space-y-3 rounded-xl border border-[#d9c4b7] bg-[#fff8ed] p-4">
                <p role="status" className="text-sm font-bold text-[#633d2d]">{scanReview.message}</p>
                <p className="text-xs leading-5 text-[#633d2d]">PDF {scanReview.pages.length === 1 ? "page" : "pages"} {scanReview.pages.join(", ")}. {scanReview.can_paste ? "Paste text you’ve checked against each page, or choose a searchable PDF. If you can’t read a page, rescan it rather than guessing." : "Use a searchable PDF or split the document into smaller PDFs before trying again."}</p>
                {scanReview.can_paste && scanReview.pages.map((page) => (
                  <label key={page} className="block text-xs font-bold text-[#455148]">
                    Reviewed text for page {page}
                    <textarea value={transcripts[page] ?? ""} onChange={(event) => setTranscripts((saved) => ({ ...saved, [page]: event.target.value }))}
                      maxLength={5000} rows={3} disabled={uploading} className="focus-ring mt-2 block w-full rounded-lg border border-[#d9d4c8] bg-white p-3 text-sm font-normal text-[#1d251f]"
                      placeholder="Paste the text from this page. Double-check numbers and symbols." />
                  </label>
                ))}
              </section>
            )}
            {pendingUpload && (
              <div role="status" className="mt-4 rounded-xl border border-[#d9c4b7] bg-[#fff8ed] p-4 text-sm text-[#633d2d]">
                {!pendingUpload.checked
                  ? "The upload connection ended before we could confirm whether this file was saved. Refresh materials before trying again."
                  : pendingUpload.matchingCopy
                    ? "A new file with that name is listed below. Check that copy rather than uploading a duplicate."
                    : "No new file with that name is listed yet. If the upload may still be processing, refresh again before retrying."}
              </div>
            )}
            <button onClick={handleUpload} disabled={!selectedFile || uploading || refreshing || removing || (!!scanReview && !canResubmit) || (!!pendingUpload && (!pendingUpload.checked || pendingUpload.matchingCopy))} className="mt-3 w-full rounded-xl bg-[#b65f42] px-4 py-3 text-sm font-extrabold text-white transition hover:bg-[#994a32] disabled:opacity-40">{uploading ? "Extracting & indexing…" : pendingUpload ? "Upload again" : scanReview ? "Upload with reviewed text" : "Upload and index"}</button>
            {error && <p role="alert" className="mt-3 rounded-xl border border-[#b65f42]/20 bg-[#f0ded4] px-4 py-3 text-sm text-[#8f3f2b]">{error}</p>}
            {uploadNotice && <p role="status" className="mt-3 break-words text-sm font-bold text-[#264a38]">{uploadNotice}</p>}
            {deletionNotice && <p role="status" className="mt-4 break-words text-sm font-bold text-[#264a38]">{deletionNotice}</p>}
            {(libraryError || pendingUpload) && (
              <div className="mt-4 space-y-2">
                {libraryError && <p role="alert" className="text-sm text-[#8f3f2b]">{libraryError}</p>}
                <button onClick={refreshMaterials} disabled={refreshing || uploading} className="focus-ring rounded-lg border border-[#cfc9bc] px-3 py-2 text-sm font-bold text-[#264a38] disabled:opacity-40">{refreshing ? "Checking…" : "Refresh materials"}</button>
              </div>
            )}

            <div className="mt-7 space-y-3 border-t border-[#e3ded3] pt-6">
              {documents.length === 0 && libraryError ? null : documents.length === 0 ? <p className="text-sm leading-6 text-[#515c53]">No material yet. Upload your first PDF to unlock search and tutoring.</p> : documents.map((document) => (
                <article key={document.id} className="rounded-xl border border-[#e0dbcf] bg-white p-3.5">
                  <div className="flex items-center gap-3">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#f0ded4] text-[10px] font-extrabold text-[#8f3f2b]">PDF</span>
                    <div className="min-w-0 flex-1"><p className="break-words text-sm font-bold">{document.filename}</p><p className="mt-0.5 text-xs text-[#515c53]">Indexed {new Date(document.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric" })}</p></div>
                    <a href={`/courses/${courseId}/documents/${document.id}/tutor`} aria-label={`Ask about ${document.filename}`}
                      className="focus-ring shrink-0 rounded bg-[#eef4ea] px-2 py-2 text-xs font-extrabold text-[#264a38] hover:bg-[#e2eade]">Ask</a>
                    <button type="button" aria-label={`Remove PDF ${document.filename}`} aria-expanded={removeCandidate === document.id}
                      disabled={uploading || refreshing || removing || !!pendingUpload}
                      onClick={() => {setRemoveCandidate(removeCandidate === document.id ? null : document.id); setDeleteError("");}}
                      className="focus-ring shrink-0 rounded px-1 py-2 text-xs font-extrabold text-[#783c29] underline disabled:opacity-40">Remove</button>
                  </div>
                  {removeCandidate === document.id && (
                    <div className="mt-3 rounded-lg border border-[#e8d4c9] bg-[#fff8ed] p-3">
                      <p className="text-sm leading-6 text-[#633d2d]">Remove this PDF, its searchable text, and its saved passages from this course? Answers already open may still show excerpts.</p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button type="button" onClick={() => void deletePDF(document)} disabled={removing || uploading || refreshing || !!pendingUpload}
                          className="focus-ring rounded-lg bg-[#783c29] px-3 py-2 text-xs font-extrabold text-white disabled:opacity-50">{removing ? "Removing…" : "Remove from course"}</button>
                        <button type="button" onClick={() => {setRemoveCandidate(null); setDeleteError("");}} disabled={removing}
                          className="focus-ring rounded-lg border border-[#cfc9bc] px-3 py-2 text-xs font-extrabold text-[#455148] disabled:opacity-50">Cancel removal</button>
                        {deleteError && <button type="button" onClick={refreshMaterials} disabled={refreshing || removing} className="focus-ring text-xs font-extrabold text-[#264a38] underline disabled:opacity-50">Refresh Materials</button>}
                      </div>
                      {deleteError && <p role="alert" className="mt-2 text-xs leading-5 text-[#783c29]">{deleteError}</p>}
                    </div>
                  )}
                </article>
              ))}
            </div>
          </section>
        </div>

        <SavedPassages key={libraryRevision} courseId={courseId} hasNotes={documents.length > 0} />

        <section className="mt-7 grid gap-5 md:grid-cols-3">
          <button onClick={() => router.push(`/courses/${course.id}/tutor`)} className="lift group rounded-[22px] border border-[#264a38]/20 bg-[#264a38] p-6 text-left text-white"><span className="text-xs font-bold uppercase tracking-[0.16em] text-white/80">Ready now</span><h3 className="display-type mt-8 text-3xl font-semibold">AI Tutor</h3><p className="mt-2 text-sm leading-6 text-white/85">Ask follow-up questions with context and cited pages.</p><span className="mt-7 inline-block text-sm font-bold">Start a conversation <span className="transition group-hover:ml-1">→</span></span></button>
          <div className="rounded-[22px] border border-[#d9d4c8] bg-[#fbfaf6] p-6"><span className="rounded-full bg-[#e7dfd0] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#515c53]">Coming soon</span><h3 className="display-type mt-8 text-3xl font-semibold">Practice sets</h3><p className="mt-2 text-sm leading-6 text-[#515c53]">Turn your readings into focused recall questions and quizzes.</p></div>
          <div className="rounded-[22px] border border-[#d9d4c8] bg-[#fbfaf6] p-6"><span className="rounded-full bg-[#e7dfd0] px-3 py-1 text-[10px] font-bold uppercase tracking-[0.14em] text-[#515c53]">Coming soon</span><h3 className="display-type mt-8 text-3xl font-semibold">Study progress</h3><p className="mt-2 text-sm leading-6 text-[#515c53]">See which concepts are solid and which need another pass.</p></div>
        </section>
      </div>
    </main>
  );
}
