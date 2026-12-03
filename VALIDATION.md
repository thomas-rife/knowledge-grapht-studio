# Chat token budget — October 29, 2026

- Removed the fixed 50,000-character source guard. Selected source text is tokenized with the tokenizer bundled in the installed Qwen model before any turn is saved.
- The pop-out now previews context usage and shows prompt/reply space against the 32,768-token window. Send is disabled when the selected sources and message exceed it.
- Direct Ollama comparisons matched the local tokenizer and chat template on three fixture conversations: 21, 46, and 40 prompt tokens.
- Direct token-budget checks passed: a 93,536-character source fit at 15,127 total tokens, a larger prompt was blocked at 44,127 tokens, and old history was removed from the prompt while the latest question remained.
- TypeScript and production build passed. Signed-in source selection and PDF-heavy preview remain for the user's trial.

---

# Workspace footer and slide references — October 28, 2026

- Added a document-flow footer and space below the workspace for expanded stacks and resized tiles.
- Generated notes now render slide references as buttons targeting the source material UUID and PDF page. The workspace opens the owned PDF with its page fragment, refreshing an already-open viewer on repeated clicks.
- Existing notes resolve plain slide labels using their saved page metadata. Ambiguous labels shared by different decks remain plain text rather than selecting the wrong file. Saved note files are unchanged.
- Direct checks passed for new and legacy slide references, titles containing brackets, distinct deck targets with the same title, preserved line/time actions, and rejection of unsupplied slide page IDs.
- Browser check on the shared app shell confirmed the footer is in document flow with a 144px gap after the main content and 140px of footer space at an 800px viewport. Back to top returned the page to scroll position zero.
- TypeScript and production build passed. Full PDF page navigation in the signed-in workspace remains for the user trial. No model generation, user uploads, or database changes were needed.

---

# Scoped chat verification — October 28, 2026

- Production build and TypeScript passed with the shared floating lecture/course chat.
- Migration `202610280003` was applied to the hosted project. Both chat tables have RLS enabled.
- Live transactional checks passed for atomic turn creation, request-ID idempotency, one active reply per thread, chronological positions, separate course/lecture threads, and foreign-owner read/RPC denial. Every fixture row was rolled back; no account was created.
- Direct context checks passed for source selection, transcript line labels, source hashes, lecture source isolation, course-wide sources, conversation-window limits, and explicit oversized-input rejection.
- Direct streaming checks using a controlled model stream passed for split Unicode chunks, final saves, completion with no attached UI, Stop status, active-run cleanup, and early stream termination preserving partial text as failed.
- A local PDF fixture passed text-only extraction without rendering page images.
- Live unauthenticated `/api/chat` returned HTTP 401. The dashboard Chat button is disabled with no selected course.
- The full signed-in pop-out → real Ollama → restored chat-history flow remains for the user's trial. No messages were sent through the user's account and no files were uploaded for this change.
- The user reported successful generated notes from their uploaded transcript before this change.
- No RAG or semantic retrieval was added.

---

# Untimed transcript verification — October 28, 2026

- Plain TXT/Markdown now falls back to fixed numbered text lines rather than rejecting missing timestamps.
- Direct checks passed for stable line numbering, blank lines, CRLF normalization, long single-line exports, and transcripts beginning with bracketed speaker markers.
- Line-citation output validates source IDs and contains no recording links; timed VTT still renders actual timestamp links.
- Numbered transcript snapshots are stored with generated notes and opened/highlighted by line citations.
- Malformed subtitle cues, empty sources, and out-of-order timestamps remain errors.
- No user files were uploaded or processed for this check.

---

# Generated notes verification — October 28, 2026

- TypeScript and production build passed with the new notes endpoint and UI.
- Parser checks passed for VTT, SRT, timestamped text, and Whisper JSON; out-of-order timestamps are rejected; untimed input is supported by the later line-number fallback.
- Citation validation rejects unknown transcript/page IDs and renders actual timestamp ranges with an AI-generated Markdown header.
- A local PDF fixture passed native text extraction and annotated-page image rendering.
- The installed `qwen3.8:27b-mlx` read the rendered fixture page correctly and returned structured note claims referencing supplied source IDs.
- Migration 202610280002 was applied to the configured hosted Supabase project; live inspection confirmed RLS is enabled for generation jobs.
- Unauthenticated access to the notes endpoint returned HTTP 401.
- Additional transcript checks preserve numeric-only speech, mathematical angle comparisons, and standalone timestamp lines.
- No user uploads or test accounts were created. The user subsequently reported successful note generation from their uploaded transcript.
- No RAG, audio transcription, or automatic lecture ingestion was added.

---

# Supabase course-flow verification — October 28, 2026

- `npm run typecheck`: passed after replacing local persistence and removing lecture numbers.
- `npm run build`: passed with the configured `.env`.
- Live project: verified the public schema was empty before applying the four-table migration.
- Live schema: confirmed `terms`, `courses`, `lectures`, and `materials` exist, each with RLS enabled.
- Storage: confirmed the `course-materials` bucket exists with `public = false`.
- Transactional database checks: an authenticated owner could create/read their term, course, lecture, and material; another owner could not see those rows or attach a course to the first owner's term. A duplicate course file hash was rejected. All temporary users and rows were rolled back.
- Browser: the configured app now opens to sign-in, with no seeded sample library.
- Browser: signed into a disposable test account, created a term and course, then created a dated lecture without a lecture number. All operations succeeded against Supabase.
- Upload verification was explicitly skipped at the user's request. The disposable QA account was removed; live queries confirmed zero remaining QA users, terms, courses, and lectures.
- CLI: installed (2.58.5), initialized, and linked to the configured project. The agent shell still reports no access token when listing migrations, so CLI migration-history repair remains pending. Schema was applied through the authenticated Supabase dashboard.
- New course now always opens the course form; terms can be selected or created inline. The separate Term button is removed, and the term filter is hidden when no terms exist. Production build passed after the change.
- No extraction or RAG implementation. No automated test suite added.

---

## Historical prototype verification

# Preliminary verification — October 28, 2026

- `npm run typecheck`: passed.
- `npm run build`: passed; dashboard, course route, chat API, and health API compiled.
- Development server: served the dashboard and course pages at `http://127.0.0.1:3000`.
- Browser: reviewed dashboard and course workspace visually.
- Browser: expanded lecture stacks and opened slides and notes side by side.
- Browser: searched for `linkage`, then filtered to notes; results narrowed from three to one.
- Browser: edited and saved a sample note, refreshed, and checked that the note and open tiles persisted; restored the original sample text afterwards.
- Browser: created a temporary lecture stack using the new-lecture form.
- `/api/health`: initially identified Ollama as offline. Follow-up verification detected the installed `qwen3.8:27b-mlx` model and returned `online: true, installed: true`.
- Browser chat: opened the top-right Chat button, submitted a prompt, and received the real model response `Local chat is connected.`. This caught and corrected a local-origin comparison bug caused by Next.js normalizing the request URL to localhost.
- Follow-up UI check: confirmed the requested tagline and a single New course button on the dashboard.
- PDF upload check: pending Yab's native upload confirmation. The generated test PDF was not attached. A temporary `Temporary workspace check` lecture remains in this browser's local sample library from the form check; it is not part of the source demo data.
- Supabase: schema and adapter prepared. Live auth, SQL execution, and RLS behavior have not been verified without project credentials.

No automated test suite was added. Transcription, PDF extraction, and RAG are outside this implementation.
