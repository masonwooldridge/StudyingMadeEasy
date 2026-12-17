# StudyingMadeEasy: first student pilot

## Start with one use case

A student is stuck on a concept from a lecture, review sheet, or textbook excerpt
they are allowed to use. They want an explanation that matches **their class**,
and they want to find the exact place to check it. Start with students who already
study from searchable PDFs. Do not promise that photo-only notebooks work without
review, or that citations prove the model interpreted a page correctly.

## Test the first session with five volunteers

Invite students only with permission. Use a short sample PDF or notes they are
allowed to share. Do not ask for grades, private course materials, or student
identifiers in a feedback sheet. Consent before observing their screen or recording
anything. Don't install tracking just for a five-person pilot.

1. Give them the homepage URL. Ask them to decide on their own what the app does.
2. Ask them to try a sample question and show where they'd verify the answer.
3. Ask them to bring one legitimate study question and a suitable PDF. Watch for
   friction getting from account creation to course to PDF to a cited answer.
4. Ask what felt better or worse than their usual method. Note workflow blockers,
   not the private note contents.
5. If they want to revisit an excerpt, let them try saving the passage in the tutor
   and finding it again under Saved passages. This keeps references to excerpts,
   not the chat. After seven days, ask whether they used it again for a real study session.
   Track voluntary use separately from completing a prompted follow-up task.

| Measure | Initial decision rule, not an industry benchmark |
|---|---|
| First-value success | Aim for 4 of 5 to find and verify the source without instructions. |
| Own-note activation | Aim for 4 of 5 to finish a real question within five minutes of starting, and record any repeated blocker. |
| Return use | Aim for 3 of 5 to come back voluntarily within a week. Ask what caused the return or why they stopped. |

If nobody gets to the first cited answer, repair onboarding before building retention
features. If students verify once and do not return, ask what recurring study job is
still missing. If they return but don't trust the excerpts, prioritize evidence
quality over more tools. A five-person pilot can reveal friction, not estimate
market demand.

**Not part of this release:** mass outreach, payment, new tracking, or turning the
fixed sample into a public unmetered AI endpoint. Before a bigger release, verify
capacity, cost controls, data handling, and recovery using the [reliability guide](reliability.md).


### First/return rehearsal

A synthetic student completed the local phone-size path from homepage to registration,
one PDF upload, a retrieved citation, and an intentionally saved passage. Signing out,
signing in again, and reopening the course restored that same source page. Other
accounts and other courses could not use the bookmark. Generation was simulated;
PDF parsing, vector search, account/session endpoints and persistence were real.

On one 18-page held-out lecture fixture, splitting explicit compound questions
retrieved all exact answer-bearing passages for 13/16 questions, up from 11/16. It still found related but inadequate context for all six
unsupported prompts. Treat this as retrieval evidence only; do not switch the
default based on those results.
