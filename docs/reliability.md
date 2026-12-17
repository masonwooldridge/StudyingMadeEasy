# StudyingMadeEasy: failure and recovery guide

This covers the known failures below. It is not a guarantee that every PDF is read correctly or that an answer is true.

| If this happens | What the app does | What to do next |
|---|---|---|
| Wrong file type, damaged or encrypted PDF, or upload over the size/page limit | Rejects it before creating a searchable document. | Export a clean, unlocked PDF. Split long files. |
| A PDF has flagged scanned pages | Shows physical page numbers and refuses to silently index only the other pages. | Paste checked text for each flagged page, or upload a searchable copy. Re-scan anything unreadable. |
| A PDF has an OCR layer, a dense diagram, or handwriting beside typed text | May not detect what the selectable text missed. | Compare the excerpt with the original. For important numbers, formulas, or captions, upload a checked typed copy. |
| A blank divider or a one-line title over a full-page scan appears | Blank dividers are skipped. Near-full-page raster images with sparse selectable text are flagged for review; a small diagram with a typed caption is not flagged just for being an image. | Check the original PDF for notes embedded in diagrams or longer OCR layers. |
| The worker is already hashing a password or indexing another PDF | The pilot worker allows one active password hash and one indexing job per process. A busy signup/login waits briefly, then asks for a retry; a second PDF is rejected before being added. | Keep your file or login details, then retry. This is a queue limit, not a statement about maximum traffic. |
| Indexing fails halfway through | Rolls back instead of keeping an empty or half-indexed document. | Keep the original and retry once the error clears. |
| The upload response is lost, or the upload saved but Materials won’t refresh | Lets you check Materials before retrying an uncertain upload; a confirmed save is labeled separately. | Refresh Materials first. If the connection dropped during a slow upload, wait another moment and check again before retrying. This isn't a server-side guarantee against duplicates. |
| The connection drops during a question | Keeps the successful chat and restores the unsent prompt when safe. | Check the connection and send it again. There is no automatic resend. |
| Session expires or a different account signs in | Clears old private chat state; does not apply delayed results from the old session. | Sign in again and reopen the course. The app does not store private drafts across accounts. |
| The course has no searchable notes | Explains that there is nothing to answer from. | Add a PDF in Materials. |
| Retrieval finds no relevant excerpts, or the tutor says the excerpts don't answer | Returns no answer rather than filling in from the model's memory. | Narrow the question or upload the missing page. |
| The model times out, returns a partial reply, or uses an unknown citation | Shows the retrieved passages as excerpts only, without presenting a generated answer. | Open the passage or try again later. |
| Two PDFs cover similar terms but use different conventions | **Ask** next to one PDF restricts evidence to that file and opens a fresh chat. If that PDF is unavailable, the app refuses rather than silently using other notes. | Use the course-wide tutor only when you want to compare documents. |
| A citation points to a real excerpt that does not support the claim | The citation number may still be valid. The app has not verified the claim. | Check the excerpt against the PDF. Ask one narrower question if several sources are needed. |
| A question depends on multiple sections or PDFs | Dense search can find only part of the evidence. | Ask each part separately and compare the cited pages. Do not assume an answer covers all parts. |
| You want to remove an uploaded PDF | The course’s **Remove** action asks for confirmation, then removes the PDF from searchable material and drops its saved passages. | Keep the original if you may want it back. This does not erase excerpts already displayed, exported copies, service records, or backups. Refresh Materials first if a removal response is interrupted. |
| The database or hosting service is down | Neither search nor upload can be trusted until the service is healthy. | Keep source files. Check API health and the database health endpoint before retrying. Contact the owner if persistent. |

## Owner checks

- **Before deploying:** Run backend tests, frontend lint and a clean production build. Try a typed upload, scanned recovery, a failed request, a question with a page citation, and an unrelated question that should abstain.
- **After deploying:** Check that the new frontend is serving; verify the API schema and database health. Test a dedicated QA course with synthetic notes before inviting more users. A healthy status page alone does not test the model or retrieval quality.
- **If a deploy breaks core flows:** Revert the verified bad commit and watch both deployments finish. Verify the frontend/API pair and database health before retrying writes. Leave a data restore to a separate, approved incident plan.
- **Before promising backup or retention:** Confirm actual database backups, document-storage persistence, and restore an isolated copy. Keep users' original PDFs; a working extract/search index is not a durable PDF backup.
- **Before enabling handwriting OCR:** Measure exact fact, unit, and sign accuracy on real consented samples. Disclose any new processor and require users to review its transcription. Never report an unreadable page as verified.
- **Still to test:** Real provider answers in QA, actual host outages and restore, loads from many concurrent users, and independently labeled long documents with ambiguous or conflicting evidence. Do not interpret passing simulated failures as coverage of these cases.

## Independent retrieval check

On three new synthetic PDFs (algorithms, SQL, and systems; 12 total pages), the current search returned all required pages for 10 of 12 answerable questions. A prototype that searched compound questions in separate parts raised that to 11 of 12. Both approaches still surfaced related excerpts for 3 of 5 unsupported questions, and both missed one required page. The prototype stays off in production: this small test measures pages retrieved, not whether generated claims are correct.


### Pilot capacity spot-check

With the embedding model warm, three synthetic password hashes in one process
peaked at approximately 416 MiB without the password queue and 296 MiB with
the proposed serialized queue. In a separate bounded local run, the warm API plus
a 12-page synthetic index and one auth operation peaked at 346 MiB. These are
local high-water marks, not Render latency or a load-capacity claim. Password
hash parameters are unchanged. Keep the pilot small and verify actual hosting
limits, wake times, and provider load before making sign-up broadly public.
