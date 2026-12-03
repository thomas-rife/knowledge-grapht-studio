# Lecturn: basic course flow

One user initially, with each account owning its own terms, courses, lectures, and materials. Next.js runs on the MacBook. Auth, application records, and uploaded files are hosted in Supabase; Qwen3.8-27B MLX inference stays on local Ollama.

```mermaid
flowchart LR
    Browser[Next.js UI] --> Auth[Supabase Auth]
    Browser -->|Owner-scoped records| DB[Supabase Postgres]
    Browser -->|Authenticated uploads| Storage[Private Supabase Storage]
    Storage -->|Signed file URLs| Browser
    Browser -->|Thread, message, source IDs| API[Local Next.js chat API]
    API -->|Owned history and metadata| DB
    API -->|Selected source files| Storage
    API --> Ollama[Local Ollama / qwen3.8:27b-mlx]
```

## Data model

- `terms`: owner, name, quarter/semester enum, optional start/end dates, optional archive date.
- `courses`: owner, term, code, title, icon, color.
- `lectures`: owner, course, title, lecture date. Sorted by date and creation time.
- `materials`: owner, course, optional lecture, title, material-kind enum, original filename, Storage key, byte size, SHA-256, optional text/segments and AI provenance.
- `note_generation_jobs`: owned lecture, selected inputs, progress, model, output material, failure state.
- `chat_threads`: owned course, optional lecture, title, selected source IDs.
- `chat_messages`: owned thread, ordered user/assistant turns, reply status, model, source provenance, partial text.

All tables use UUIDs and creation/update timestamps. Owner defaults come from `auth.uid()`. RLS covers every application table. Composite foreign keys keep parent/child ownership and course associations consistent. One file belongs to at most one lecture; a null lecture means course-wide material. There is no lecture-material join table and no lecture-number field.

Binary files use Supabase's private `course-materials` bucket. There is no MIME-type application column and no storage-provider switch: this implementation commits to Supabase Storage. Duplicate files within a course are identified by SHA-256 before upload and enforced with a unique owner/course/hash constraint.

## Implementation map

| Module | Responsibility |
| --- | --- |
| `src/components/app/lecturn-app.tsx` | Auth gate, library state, record/upload forms, search, and feature composition |
| `src/components/courses/course-study-view.tsx` | Course-scoped lesson/material data and composition of sidebar plus graph |
| `src/components/courses/course-sidebar.tsx` | Lesson stacks, course materials, and responsive sidebar/sheet |
| `src/components/courses/lesson-stack.tsx` | One lesson's tags, material list, expansion, and hover events |
| `src/components/courses/graph/use-course-map.ts` | Topic highlight/focus state and full-map reset |
| `src/components/materials/material-list.tsx` | Shared rows and personal-material removal eligibility |
| `src/lib/library.ts` | Supabase record operations, incremental file hashing, duplicate checks, upload and cleanup, signed URLs |
| `src/lib/types.ts` | Types corresponding to application tables |
| `src/lib/supabase.ts` | Public-key Supabase client; session managed by Supabase Auth |
| `src/components/materials/material-panel.tsx` | Private PDF/media/text viewers and editable text notes |
| `src/components/chat/chat-sidebar.tsx` | Shared lecture/course pop-out, history selection, source controls, streaming |
| `src/lib/ollama.ts` | Server-only model and endpoint configuration |
| `src/app/api/chat/route.ts` | Authenticated thread/message API, scoped source validation, stop and streaming |
| `src/lib/chat/context.ts` | Explicit source loading, transcript references, native PDF text |
| `src/lib/chat/tokens.ts` | Local installed-model tokenizer, chat template, context usage and history selection |
| `src/lib/chat/server.ts` | Ollama streaming, reply checkpoints, stop/restart recovery |
| `supabase/migrations/202610280003_chat_history.sql` | Private threads/messages, atomic turn RPC, active reply constraints |
| `supabase/migrations/202610280001_library.sql` | Tables, enums, ownership constraints, indexes, timestamp triggers, private bucket policies |

Course content and files no longer use localStorage or IndexedDB. Chat history lives in Supabase; workspace layout, window position, and unsent drafts remain temporary UI state. Existing prototype browser data is preserved but unused.

## Current boundaries

Timed and untimed transcript import and explicitly requested lecture-note generation are implemented. The notes pipeline extracts PDF text and uses local vision for annotated/scanned pages. Enrolled courses display the instructor's graph, with lesson tags resolved through stable node IDs; student mastery data is not connected. Audio transcription, annotation comparison, and RAG remain unimplemented. Chat receives only explicitly selected source text within its lecture or current-course scope; native PDF text is supported, while handwriting and diagrams reach chat through generated notes. No semantic retrieval is used.

Standard file uploads are implemented; large recordings remain subject to the Supabase project's upload limits and quota. Resumable uploads should precede routine long-video ingestion. Signed URLs are time limited and obtained when opening a viewer. Future delete flows must clean up files as well as relational metadata.

The hosted schema and private bucket are applied. Database checks verified owner visibility, cross-user isolation, parent ownership constraints, and duplicate protection inside a transaction that was rolled back. Browser sign-in, term creation, course creation, and dated lecture creation have been verified with a disposable account. File upload/download verification was skipped at the user's request; the disposable test account was removed.

## Next steps

1. Exercise lecture chat and course-wide chat with real course material and saved histories.
2. Add resumable large-file uploads and metadata/file deletion handling.
3. Add conversation management (rename/delete) and optional workspace persistence.
4. Expand the note-generation background task into a dedicated worker and add audio transcription when needed.
5. Design retrieval independently; no RAG assumptions are encoded here.

## Generated notes

`POST /api/notes` validates the authenticated user against Supabase, resolves owned lecture sources, creates a generation job, and runs it with Next.js `after()`. `GET /api/notes` returns owner-scoped job status and completed materials. Source IDs submitted by the browser are checked against lecture and course ownership. The app polls while a generation is active.

`src/lib/notes/transcript.ts` parses actual timestamps; `schema.ts` validates model-returned citation IDs and renders Markdown; `generate.ts` reads sources, calls local Qwen vision/structured generation, writes a new Markdown object, then creates a notes material. `scripts/extract-pdf.mjs` isolates PDF parsing/rendering in a child process.

The additive second migration adds AI provenance to materials and an owner-scoped note-generation jobs table with one active job per lecture. Multiple notes per stack are supported, including repeated generated versions. Existing files are never overwritten. Generated notes carry an explicit badge in stacks, search, recent materials, the viewer, and within the Markdown file itself.

Status survives navigation. Execution requires the local server process to remain alive; stale jobs are marked interrupted after a restart. This is intentionally scoped to a single local server and one generation at a time. The user reported successful generation from their uploaded transcript. No new test account or upload was created for this change.

Untimed transcripts use deterministic numbered text lines (160-character word wrapping, with blank lines counted). They never receive fabricated timestamps. Generated-note metadata stores the numbered source snapshot and normalization version, and line links open that snapshot in the transcript viewer. Timed transcripts retain their real recording references.

## Scoped chat

The same floating component opens in two contexts: a lecture stack uses a lecture-scoped thread; the top-right button uses a course-scoped thread for the selected course. Switching contexts remounts the view and loads that scope's saved history. Conversations can be continued or started independently. The server resolves thread ownership and validates every source against its course and, when present, lecture.

`start_chat_turn` locks the thread, creates ordered user/assistant rows together, and reuses an existing request ID on retry. Source content is loaded directly, bounded, and labeled; there is no retrieval step. Replies stream as NDJSON and save partial text, status, model, and source hashes. Closing the window only disconnects the UI; explicit Stop aborts inference. Reopening polls an active turn, and stale turns after a local-server restart retain partial text with an interruption marker.

## Chat context usage

The app reads the installed model tokenizer from local Ollama files and counts the rendered chat prompt. A preview endpoint recomputes context when the selected sources, conversation or draft changes; the same preparation runs before the send is saved. The meter includes sources, retained history, draft, instructions and reply space. The chat request uses a 32,768-token context window with 4,096 tokens reserved for the response. Older turns are dropped from the prompt when needed, while all messages stay in Supabase. Source text is never shortened to fit.
