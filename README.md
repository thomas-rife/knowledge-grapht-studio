# Knowledge Grapht Studio

Your courses, materials, and study workspace.

A Next.js app for private courses, terms, lecture stacks, and materials. Course data lives in Supabase Postgres; uploaded files live in private Supabase Storage. AI is optional: use local Ollama or your own Gemini, OpenAI, xAI, or Anthropic API key. No RAG is implemented. Lecture note generation reads explicitly selected transcript and PDF sources.

## Run

```sh
npm install
npm run dev
```

Open **http://127.0.0.1:3001**. Node 22+ is recommended. Configure Supabase and the local Ollama address in `.env`. Never use a service-role key in a `NEXT_PUBLIC_` variable.

Exam review practice needs `SUPABASE_SERVICE_ROLE_KEY` in the server environment (or `.env.local` for development). It is used to load the answer key or template after checking the student's enrollment and the question's membership in the review. Generated questions also use `GENERATORS_API_URL` and `GENERATORS_API_KEY`.

Sign in or create an account. If Supabase requires email confirmation, confirm the account and then sign in. A new account starts empty. New course opens a course form where you choose an existing term or create one inline, then add dated lectures. There is no sample library or local fallback.

## Instructor enrollment

Students can **Join course** with an instructor’s six-character alphanumeric code or keep using **New course** for a personal course. Joining creates a private Studio course linked to the existing admin class and enrollment. Published lessons appear as lesson stacks, and **Refresh lessons** picks up new publications and title changes. Instructor resources remain read-only in the `lesson-materials` bucket; student notes, uploads, and generated notes stay in their private course. External resource links open only when clicked and are never fetched as AI inputs. Instructor-uploaded files can be selected for chat or note generation through server-verified enrollment and publication checks.

The server routes are `POST /api/courses/join` and `GET/POST /api/courses/library`. The join function validates code expiration and term ownership, limits account attempts, and handles repeat joins without duplicating courses. Course/lesson link tables cannot be written directly by clients; the existing direct enrollment INSERT permission is removed so a client cannot bypass the code check. The library keeps personal course loading available before the enrollment migration is installed.

Apply the enrollment migration using the existing Supabase CLI login from this project directory:

```sh
node scripts/apply-studio-enrollment.cjs --validate
```

This targeted installer checks that the linked project matches Studio, installs only the enrollment migration through Supabase’s management API, verifies grants, and runs database fixtures in a rollback transaction. It preserves the admin migration history and never prints access tokens. Validation needs two existing Auth accounts. `--check` only checks the installed functions and permissions. If this process cannot see the saved CLI login, run it in the terminal where `supabase projects list` succeeds; do not put a management token in a `NEXT_PUBLIC_` variable.

`node scripts/check-enrollment.cjs` runs isolated API/source-resolution fixtures without database access. `supabase/validation/studio_enrollment.sql` checks live SQL behavior and row-level access after installation.

## Instructor concept map

Joined courses show the instructor’s saved React Flow graph directly above lesson stacks in Study. `GET /api/courses/[courseId]/graph` authenticates the request, resolves the student’s private course link, verifies current enrollment, and reads `class_knowledge_graph.react_flow_data` under the student’s database permissions. Stable node IDs, saved positions/origins, connections, and arrow markers are preserved; editor callbacks and arbitrary styling are excluded. Students can pan, zoom, fit, and refresh. Graph editing, deletion, connections, and reconnections are disabled. Personal courses and the separate Workspace tab are unchanged.

For enrolled-student read access to all class graphs, including non-catalog classes, apply the SELECT-only policy once:

```sh
node scripts/apply-studio-enrollment.cjs --graph --validate
```

The graph validation creates a non-catalog class in a rollback transaction, checks enrolled reading and student edit denial, and checks an unenrolled account when a third Auth account exists. It never changes the saved instructor graph. React Flow is loaded only when its section is displayed. Its older Zustand dependency uses the project’s `use-sync-external-store` 1.5.0 override for React 19 compatibility.

The liquid-node preview renders a decorative WebGL background beneath React Flow. Students can drag topics temporarily; they spring back to the instructor's saved layout, with edges attached to the drops. Nodes use a light-to-dark blue mastery scale, defaulting to light blue until student progress is connected. Large/distant views and unsupported WebGL use flat nodes. Rendering limits and the user-requested integration guidance are recorded in [Liquid graph rendering](docs/liquid-graph.md).

## AI setup

After the first sign-in, **Add AI to Studio** runs a device check, then offers two independent checkboxes: **On this computer** and **Use an AI service**. Students can select either, both, or neither. The local card shows a friendly verdict; hardware specs stay behind **Details**. **Continue** advances setup (or saves AI off when neither is selected), and **Skip for now** works even during the check. The task summary appears only at the final step. Courses, materials, Markdown notes, and the workspace remain available without any model or key. **AI settings** reopens this flow later.

The check suggests local for a suitable GPU with 32 GB or more RAM, both for a suitable GPU with less memory, or API otherwise. Local requires a supported loopback installation with at least 8 GB RAM and 4 CPU cores. Missing GPU information alone does not disable CPU-only local use. Failed checks offer API or no AI and can be retried. These thresholds guide setup; they do not benchmark model quality or guarantee performance.

After the check, a plain-language preview shows where chat and note generation will run. Both defaults to local chat and API note generation; local alone routes both tasks locally. Setup connects the chosen models, then reviews each task’s connection with editable Local/API/Off choices. Settings can change these later, including using a strong local model for everything. The app and server enforce the saved task routes; a missing key or unavailable model never causes silent fallback. Only non-secret connections and routes are saved as version 2 under Supabase Auth metadata `desk_ai`; existing local/API preferences migrate on read without a database migration. Keys remain in tab memory.
- **Local:** requires Studio running on the student’s computer, with Ollama reachable on a loopback address. Setup checks the local server’s RAM/CPU and queries OS tools for GPU information. macOS uses system_profiler for the GPU model and unified-memory distinction. NVIDIA uses nvidia-smi for total/free VRAM and utilization; Windows CIM and Linux DRM sysfs provide additional available GPU information. Missing metrics remain unknown, not zero or “no GPU.” These read-only checks run only for a loopback Studio installation, do not return hardware serial numbers, and do not save metrics to Supabase. Dedicated GPU recommendations use at least 4 GB total VRAM and, when reported, 2 GB free. Those snapshots are estimates; setup still runs a synthetic model test. Studio does not reject all CPU-only Windows devices. Memory guidance is an estimate. Downloading/installing stays user-controlled. Remote/cloud Ollama models are excluded. An image-capable model is needed to read handwritten or illustrated PDF pages.
- **API key:** Gemini, OpenAI, xAI, and Anthropic adapters serve chat and note generation. An explicit key check lists models without sending course content or running inference. The key lives only in the current tab’s module memory and is forwarded through Studio’s server for requests. It is never put in Auth metadata, localStorage, sessionStorage, or persisted chat/job records. Reloading the tab or signing out clears it. Provider and model assertions stop an old tab from sending its key to a newly selected provider. No provider fallback occurs automatically.
- **Study in your own chatbot:** a separate optional entry in the account menu. This MCP onboarding scaffold explains future material permissions and lets students save their preferred assistant for later under `studio_study_assistant`. It does not connect a chatbot, share materials, or change Studio’s task routing. No MCP server or connector is implemented, and it never appears as a Studio AI provider. Lecture cards and open note windows also have a **Study with Claude/ChatGPT/Grok** preview button, using the saved assistant preference (Claude by default). The preview names the selected material and explains future connection, access approval, and tutoring steps. Its external launch action is disabled; it does not navigate to a chatbot or share any content.

Local inference is not the same as offline storage: accounts, uploaded files, notes, and saved chat history still sync to Supabase. API chat sends selected source text, course context and history; note generation may send selected PDF page images and transcripts. The review screen, chat, and generation dialog show this. Gemini’s unpaid-service data use, possible human review, and age/region eligibility are disclosed with links to current provider terms; free quota is not guaranteed. API billing is separate from chat subscriptions.

The existing Qwen 3.8 tokenizer remains in use when available. Other model context previews use a clearly labeled conservative byte estimate, without sending material to a cloud provider just to count tokens. Cloud keys and live paid-provider behavior require a user-owned account to verify.

## Basic course flow

- Create quarters or semesters inside the New course form. The dashboard term filter appears once a term exists; there is no separate Term button.
- Create private courses with a code, title, icon, and color.
- Create lectures with a title and date. Lectures sort by date, then creation time; there are no lecture numbers.
- Upload a material into a lecture or leave it course-wide.
- Choose its kind: video, audio, slides, annotated slides, document, notes, or transcript.
- Click a material title to open it in the Workspace tab. Use the eye button for a read-only quick preview without leaving Study. Personal uploads also have a remove button with a confirmation step; instructor resources cannot be removed.
- Search titles and stored text with course and material filters. PDF contents are not searchable until extraction is added.

## Workspace prototype

Open a course and switch from **Study** to **Workspace**. The desk starts empty. Use **Materials** to open course files, or **New note** to create a course-wide Markdown note. Study keeps the course graph, lesson cards, and material lists. The embedded workspace below lessons has been removed; Study and Workspace tabs sit beside the course title.

Drag a window by its compact title bar, resize from any edge or corner, or drag to an edge to snap. Red, yellow, and green controls on the left close, minimize, and maximize or restore the window. The layout button offers half-screen, quadrant, and maximized positions. Double-click the title bar to maximize or restore. Minimize keeps a window in the dock; closing a window keeps its material in the library. Focus a title bar and use arrow keys to move it, or Alt + arrow keys to resize. Windows can sit partly beyond the desk edges while keeping some title bar reachable. Snapped windows leave a 4 px gap; hold Shift while dragging to skip snapping. The separate Workspace tab uses its own full-width layout and compact outer padding. The Study page stays focused on lessons and quick previews. Drag the bottom workspace handle down to add vertical space, then use normal page scrolling. The default desk leaves room to drag, and extra page padding below the handle lets you scroll it up before extending it further. PDFs in the floating workspace use a dedicated PDF.js reader with lazy page rendering, selectable text, page navigation, citation jumps, and an original-file link. It redraws when windows resize or return from minimization. PDF.js code, worker, fonts, and rendering assets are served by Studio itself; install/dev/build hooks prepare the installed package version under ignored `public/pdfjs/`. Quick previews reuse this PDF.js reader and keep personal notes read-only. The focused handle also accepts Up/Down arrows; double-click it or press Home to restore the default height. Workspace height is saved in this browser per account and course.

Personal notes have Write and Preview modes, a formatting toolbar, editable titles, and Markdown download. On a new note’s first **Save** (or Cmd/Ctrl + S), choose a lecture or **Course materials**. Later saves keep that location. Text and titles are saved to Supabase. Unsaved edits are retained as browser recovery drafts; reopening a note restores them. Window positions and open/minimized state are saved in this browser per account and course. They do not sync across devices. PDFs uploaded as Notes remain PDF viewers; generated notes keep their read-only citations.

New notes start as course-wide draft materials using the existing private upload and metadata schema. The first save clears the draft marker and assigns the chosen location. Edits use the existing stored-text field; Markdown download exports the current editor contents. The initial uploaded file remains the original artifact.

## Schema and privacy

`supabase/migrations/202610280001_library.sql` creates four tables: `terms`, `courses`, `lectures`, and `materials`, plus the private `course-materials` bucket. Each table has an authenticated owner and owner-scoped row-level security. Composite foreign keys prevent a course, lecture, or material from attaching to a different user's parent record or a mismatched course.

The migration was applied to the configured hosted project through its authenticated dashboard. The CLI is installed and the local project is initialized, but the execution shell did not have a CLI access token. Before using future CLI pushes against this project, log in, link the project, and mark the three already-applied migrations as applied:

```sh
supabase login
supabase link --project-ref <project-ref>
supabase migration repair --status applied 202610280001 202610280002 202610280003
```

For a fresh project, apply the migrations normally rather than marking them as already applied. Do not rerun this initial migration on an existing schema.

## File storage

Files upload directly to the private bucket under `<owner-id>/<course-id>/<material-id>/<sanitized-filename>`. Metadata records the original filename, byte size, storage key, and SHA-256 fingerprint. The fingerprint is calculated incrementally in 4 MB blocks. Duplicate content within the same user's course is rejected before upload; a database unique constraint also handles simultaneous duplicates.

`DELETE /api/materials/[materialId]` uses the signed-in user's database and storage permissions. It resolves an owned personal record (never an instructor overlay), blocks materials used by active note generation, clears completed-job output references, deletes metadata, then removes the canonical storage object. A metadata failure leaves the file intact; a storage cleanup failure returns an explicit warning. `node scripts/check-material-removal.cjs` checks ownership, authorization, source protection and failure behavior with isolated fixtures, without touching live data.

There is no `mime_type` column. The upload passes the file content type to Storage, which keeps the metadata needed to serve the original file. Viewers request private signed URLs valid for six hours; reopening a viewer obtains a fresh URL. Files are not stored in browser IndexedDB or in a local `data/` directory.

Uploads currently use Supabase's standard upload method. The project's global file-size and storage quotas apply; configure them for real lecture recordings. Large-file resumable uploads are a separate improvement before routinely uploading long videos. See [Supabase upload guidance](https://supabase.com/docs/guides/storage/uploads/resumable-uploads).

If the metadata save fails after an upload, the app attempts to remove the uploaded object and reports cleanup failures. File deletion and course deletion UI are not implemented yet; future deletion flows must also clean up Storage objects.

## Generate lecture notes

1. Upload a text file as **Transcript**, attached to a lecture. Supported inputs: WebVTT (`.vtt`), SubRip (`.srt`), Whisper JSON with `segments`, and TXT/Markdown with or without timestamps. Untimed text uses fixed numbered lines in Studio; timed sources keep their timestamps.
2. Add at least one PDF to the same lecture as Slides, Annotated slides, or PDF Notes.
3. Click **Generate notes** on that stack. Choose the transcript and up to five PDF sources.
4. Watch the generation status under the stack. A separate **AI generated** notes item appears on completion.

The server reads native PDF text. Annotated pages, scanned pages, and pages containing diagrams/images are rendered to temporary images and read by the selected image-capable model. Handwriting is treated as personal annotation, not automatically attributed to the lecturer. Temporary working files are removed afterwards.

Notes are generated in source passages and returned as structured claims with source IDs. The application checks that citation IDs exist in the supplied passage and resolves them to actual timestamps or transcript line ranges, plus page references. These are structural checks, not proof that every interpretation is correct. Review the AI-generated result against its sources.

Every run writes a new UTF-8 Markdown file to private Storage, plus a `materials` row with `kind = notes`, `is_ai_generated = true`, model name, source IDs/checksums, and generation metadata. There is no one-note-per-lecture constraint; uploaded notes and multiple generated versions coexist. Generation never replaces existing notes. AI notes are read-only in the viewer to preserve their generated provenance; the original Markdown can be opened from the viewer header. Timestamp buttons seek an attached video/audio recording. Slide-page buttons open the cited PDF at its physical page number in the workspace; existing plain page references also become clickable when their saved source metadata identifies a single deck. Line citations open and highlight the numbered transcript. Line numbers belong to the fixed text view in Studio, independent of browser wrapping; the exact numbered text is snapshotted in each generated note so references remain stable.

`202610280002_generated_notes.sql` adds provenance fields and owner-scoped `note_generation_jobs`. The first two migrations are applied to the current hosted project. Status is persisted, while the local Next.js server performs the job after the start request returns. You can navigate or close the sidebar; the server must stay running. If it restarts, interrupted jobs are detected on the next status check and can be retried. This is a local-server background task, not a standalone durable worker yet.

Only one local note-generation job runs at a time. Each PDF is limited to 120 pages/64 MB, selected slide text to 60,000 characters, and a transcript to 20 processing passages. Oversized input produces an explicit error. Annotated decks can take longer because each page is read by the vision model. Chat source selection is independent of generation. No retrieval/indexing is used.

## Chat

Every lecture stack has a **Chat** button. The top-right **Chat** button opens a separate course-wide context for the current course; it is disabled on the dashboard. Both use the same movable, resizable pop-out, with a saved-conversation picker and **New chat**.

`202610280003_chat_history.sql` is applied to the hosted project. `chat_threads` stores the authenticated owner, course, optional lecture, title, and selected source IDs. `chat_messages` stores ordered turns, model, source provenance, reply status, and partial text. RLS and composite foreign keys keep histories private and attached to the correct course/lecture. A transactional RPC creates each user/assistant pair atomically, rejects overlapping replies in the same thread, and makes duplicate request IDs idempotent.

Open **Sources** to choose up to 20 materials in the current scope. Notes are selected by default when present, then transcripts, then other readable files (up to eight defaults). Chat reads stored text, transcript timestamps or fixed line numbers, and native printed PDF text. It does not reread handwriting or diagrams; use generated notes for those. Selected source text is passed directly to the configured model, without embeddings or retrieval. Source references like `[S1]` open their material. AI-generated notes are identified as secondary sources.

Chat loads the installed Qwen tokenizer from local Ollama model files and measures the complete prompt before sending. The live meter shows prompt tokens plus 4,096 tokens reserved for the reply against the configured 32,768-token window. Select as many sources as fit; an oversized selection disables Send and can be reduced explicitly. Older conversation turns are removed from the prompt as needed to fit and their count is shown; the latest 100 saved messages are considered. All chat history remains saved. PDF limits are 120 pages/64 MB.

Responses stream through `/api/chat` and checkpoint to Supabase about once per second. Closing the window detaches the view and generation continues while the local Next.js server runs. **Stop** aborts inference and preserves partial text. Reopening restores the saved thread and polls active replies; after a server restart, stale replies are marked interrupted. A broken model stream is saved as failed with its partial text. This is a single-server implementation, not a durable worker.

Quick previews, chat window position, and unsent chat drafts remain temporary UI state. Desktop window layouts and personal-note recovery drafts are kept in browser storage, scoped to the account and course or material. Supabase Auth may retain the login session there. Uploaded course files and saved chat history stay in Supabase. Legacy prototype browser data is preserved but unused.

## Verify

```sh
npm run typecheck
npm run build
```

Development and production use separate `.next-dev/` and `.next/` directories. See [ARCHITECTURE.md](ARCHITECTURE.md) and [VALIDATION.md](VALIDATION.md).
