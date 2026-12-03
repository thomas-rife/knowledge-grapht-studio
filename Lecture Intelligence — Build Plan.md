# Lecture Intelligence — Build Plan

Oct 28, 2026 · @Thomas Rife

## Overview

Build a self-hosted course knowledge base that turns lecture recordings into cited notes, links each lecture to earlier ones, and points you to exactly what to review. It supplements lectures and your own notes; it does not try to tutor.

Guiding principles:

- **Everything is traceable.** Every claim in generated notes cites a transcript timestamp, a slide, or a prior lecture, or is explicitly marked as general knowledge.
- **Point, don't teach.** A local model without the full course in context is a weak tutor but a strong index. Answers end with where to go: lecture, timestamp, slide.
- **Correct by construction.** Numeric practice answers come from code, never from model arithmetic.
- **You stay in the loop.** You approve backlinks and question generators, and your edits are never overwritten by regeneration.
- **Pilot on CSE 251U.** Its computation-heavy, no-partial-credit quizzes are the hardest test for notes and practice generation.

## Decisions and constraints

All models run locally on a 24 GB M4 Mac mini, which is the binding constraint: one mid-size model at a time, jobs run sequentially.

| Decision | Choice | What it means for the build |
| --- | --- | --- |
| Models | Local only, via Ollama | Whisper, vision model, embeddings and LLM all self-hosted; nothing leaves your network |
| Server | M4 Mac mini, 24 GB | Roughly a 14B model at 4-bit fits comfortably with Whisper and macOS; 30B-class is too tight. Heavier jobs can route to the MacBook Pro when it's awake |
| Users | You plus a few classmates | Accounts, a shared course layer and a private personal layer from day one |
| Your notes | iPad handwritten, PDF export | Vision-model transcription per page, page images kept |
| Lecture sources | UCSD podcasts (video), Zoom, professor sites | Manual download and upload in v1; podcast login makes automation a later step |

Memory figures are approximate; confirm by running the chosen models together before committing. Use the same model for notes and chat so Ollama never swaps models mid-session.

## Architecture

Three processes run on the Mac mini, reachable only over Tailscale: a Next.js web app, a Python worker, and Ollama.

- **Web app:** Next.js + Tailwind, Drizzle over SQLite. Handles the UI, uploads, auth and chat streaming. It never does heavy processing itself.
- **Worker:** a Python process that polls a jobs table in SQLite. Runs ffmpeg, mlx-whisper, slide detection, OCR, note writing, backlinks and generators. One heavy job at a time, retries with backoff, errors logged on the job row.
- **Ollama:** serves the LLM, vision model and embedding model. The worker and web app call it through a small provider interface that lists endpoints (Mac mini by default, MacBook Pro optional), so models are swappable per task.
- **Storage:** one SQLite file plus a data directory for video, audio, frames and PDFs. Search uses SQLite FTS5 for keywords and sqlite-vec for embeddings.
- **Priority:** interactive chat jumps ahead of queued background jobs. Bulk processing is best scheduled overnight.

&#91;embedded content: system architecture · 4 parts on the Mac mini, 1 optional\]

Uploads queue jobs in SQLite; the worker picks them up, calls Ollama, and writes results back for the web app to show.

## Data model and file layout

SQLite is the source of truth; markdown files are exported views, so notes stay portable and readable in any editor. Every content row carries an owner and a visibility from day one, even before classmates join.

| Entity | Key fields | Purpose |
| --- | --- | --- |
| Course | code, term, members | Top-level card |
| Lecture | course, number, date, title, status | One stack; date anchors relative deadlines |
| Asset | kind, path, owner, visibility | Video, audio, slides, homework, practice, personal notes, figures |
| AssetLecture | asset, lecture | Many-to-many: a homework can belong to two lectures |
| TranscriptSegment | lecture, start, end, text, word timings | Timestamped transcript and citation target |
| SlideFrame | lecture, timestamp, image, text, description | Keyframes and slide content |
| NoteSection | lecture, order, heading, summary, markdown, edited flag | Generated notes, one row per section |
| Citation | section, kind, target, span | Transcript, slide, prior lecture or general |
| Reminder | lecture, kind, due date, text, citation | Deadlines and exam notes |
| Concept | course, name, summary | Graph nodes |
| Backlink | from section, to section, caption, evidence, status | Proposed or approved links; approved depends-on links are graph edges |
| Problem | source asset, text, concepts | Extracted homework and practice problems |
| Generator | concept, seed problem, code path, status | Verified practice templates |
| Chunk | source, text, vector | Retrieval index |
| Job | kind, payload, status, attempts, error | Worker queue |

```
data/
  courses/cse251u/
    lectures/07/
      video.mp4  audio.wav
      transcript.json  transcript.md
      frames/0012_00-14-02.jpg
      notes.md
    materials/hw3.pdf  practice-quiz2.pdf
  users/<user-id>/notes/lecture-07.pdf
```

## Stage 1: ingest, transcription and slides

One uploaded lecture video becomes a timestamped transcript plus an ordered list of slides, aligned to each other.

1. **Upload.** Video, audio, or a Zoom transcript file, attached to a course. Lecture number and date are pre-filled from the filename and upload date, and you confirm them.
2. **Extract audio.** ffmpeg to 16 kHz mono.
3. **Transcribe.** mlx-whisper with word-level timestamps. Pass an initial prompt of course vocabulary, built from slide text and earlier transcripts, so technical terms come out right. Write `transcript.json` (words and timings) and `transcript.md` (paragraphs, each starting with a timestamp like `[00:14:02]`).
4. **Detect slides.** Sample one frame every 2 seconds, compute a perceptual hash, and start a new slide when the hash distance stays above a threshold for several frames. Returns to an earlier slide are deduplicated. For whiteboard or document-camera lectures, raise the threshold or fall back to a frame every 30 seconds.
5. **Read slides.** Send only keyframes to a local vision model: slide text, equations as LaTeX, a short description of diagrams. If the slide PDF is uploaded, match keyframes to PDF pages by text similarity and prefer the PDF's text.
6. **Align.** Each transcript segment records which slide was on screen, so notes can cite both.

Zoom or professor-provided transcripts are accepted as a fallback, but Whisper is the default because it is usually more accurate on technical vocabulary.

## Stage 2: lecture notes, reminders and citations

Each lecture gets a `notes.md` with reminders at the top, then concise sections in which every claim is cited, and a code validator rejects anything it can't verify.

```markdown
# Lecture 7: Hierarchical clustering
> Summary: one-paragraph headline, used for backlink matching

## Reminders
- HW3 due Fri Nov 6 [T 00:01:12]
- Linkage criteria will be on Quiz 3 [T 00:52:40]

## 1. Single vs. complete linkage  [T 00:04:10 to 00:18:30 · S 3 to 7]
- Single linkage merges on the closest pair of points [T 00:05:02, S 4]
- Tends to chain on elongated clusters; see [[L05#density]] [T 00:11:45]
> "Complete linkage is what you want if you care about diameter" [T 00:15:20]
```

**Process:**

1. **Segment** the transcript into topic sections, using slide changes and spoken transitions as boundary cues. Target roughly 3 to 6k tokens per section.
2. **Extract reminders:** due dates, exams, schedule changes, and anything flagged as exam material. Resolve relative dates ("next Friday") against the lecture date, cite each one, and roll them up into a course-wide Upcoming view.
3. **Write each section** from its transcript, its slides, a running summary of earlier sections, and the course glossary. Prompt rules: concise, keep the professor's framing and examples, capture what is said but not on slides, no outside facts except those marked general.
4. **Summarize** the lecture into a headline and a concept list for the graph.

**Citation markers:**

| Marker | Meaning |
| --- | --- |
| `[T 00:12:34]` or a range | Transcript timestamp |
| `[S 14]` | Slide number |
| `[[L03#section]]` | Section of a prior lecture (backlink) |
| `[general]` | Common knowledge, no source needed |

**Validator (code, not the model):**

- Every bullet carries at least one marker; uncited claims fail.
- Timestamps exist and fall inside the section's range.
- Direct quotes must match the transcript within a short window around the cited time; failing quotes are dropped or rewritten as paraphrase.
- Each claim's embedding is compared with its cited span; low similarity flags the claim for regeneration.
- After a few failed retries, the section is marked for your review instead of shipped.

In the UI every marker is a chip: click it to jump the video and transcript to that moment or open that slide.

## Course materials and your notes

Materials are uploaded separately from lectures, auto-filed into lecture stacks, and confirmed by you with a drag.

- **Course materials:** slide PDFs, homework, practice quizzes, past exams, solutions. The worker classifies the kind and proposes lecture links by date and content similarity; misfiled items are fixed by dragging into the right stack.
- **Problems:** each homework or practice problem is extracted as its own record, with its text, source and linked concepts. These seed practice generation.
- **iPad notes:** each PDF page is rendered to an image and transcribed by the vision model into markdown, with math as LaTeX. The page image is kept beside the text, since handwriting transcription will make mistakes. Notes are matched to a lecture by date and content, and are private by default.
- **What did I miss:** compare the concepts in your notes with the generated notes and list what the lecture covered that yours didn't, each with a timestamp to jump to.

## Chat and retrieval

The sidebar answers briefly from course material and always ends by pointing you to the one to three places in the course worth reviewing.

- **Index:** transcript windows of about a minute, note sections, slides, materials and your notes. Hybrid search: FTS5 keyword ranking plus vector similarity, merged with reciprocal rank fusion.
- **Context-aware:** each request carries what you're viewing (lecture, timestamp, highlighted passage). Highlighted text is passed in verbatim.
- **Time-aware:** retrieval defaults to lectures up to the one you're on; later lectures are labeled as coming up.
- **Answer shape:** a short grounded answer with citation chips, then a Review block listing places to go, each with a timestamp range, slide, and one line on why.
- **Honest misses:** when retrieval finds nothing relevant, say it isn't in the course material. A general answer is offered only when clearly labeled as such.
- **Modes:** Ask; Prepare ("what do I need for Quiz 3", using reminders, practice materials and concepts); Find (search only, no generation, fastest).
- **Budget:** keep retrieved context around 8 to 12k tokens so a 14B-class model stays fast and focused. Chat history is stored per user.

## Backlinks and the knowledge graph

The graph grows bottom-up: each new lecture proposes links to earlier ones, and only the links you approve become edges.

1. **Find candidates.** Compare the new lecture's concepts and section summaries against earlier lectures' summaries, by embedding similarity plus a scan of headlines. Only new-versus-earlier pairs are checked, so cost stays flat as the quarter goes on.
2. **Inspect.** The model reads each candidate pair of sections in full and labels it none, related, or depends-on, with a one-line caption and citations on both sides as evidence.
3. **Review.** Proposals show inline in the notes and in a review queue: approve, reject, or edit the caption.
4. **Build.** Concepts become nodes; approved depends-on links become prerequisite edges.

**Graph view:** React Flow with elk layout, at two zoom levels: lectures as nodes for the overview, concepts for detail. Proposals are shared across users, approvals are personal, so each person's graph is their own. Export nodes and edges as JSON in a shape Knowledge Grapht can import later.

## Practice questions

Computational practice comes from verified code generators seeded by real homework problems; conceptual practice comes from cited notes.

**Computational (generator) track:**

1. Pick a seed problem from homework or a practice quiz.
2. The model writes a Python module with three functions: `sample(rng)` for parameters, `render(params)` for the problem text, and `solve(params)` returning the answer plus a trace of intermediate values. It builds on shared solver primitives (numpy, scipy, sympy, scikit-learn, pgmpy) so each generator stays thin.
3. Run it in a sandboxed subprocess: no network, temporary directory, timeout. This is model-written code.
4. Verify: many samples run without errors, answers are finite and vary, parameters are valid; an independent solve (a second method, or a separately written solver) agrees on a handful of instances.
5. You approve a few rendered instances before it goes into rotation, and it's stored on its concept node.

**Explanations:** the model narrates the solver's trace using placeholders filled from the trace, so every number is correct by construction. Each explanation links to the lecture moment where the method was taught.

**Conceptual track:** questions such as compare, explain why, or when would you use, written from the notes with an answer key that cites them. A flag button removes bad questions.

**Scheduling:** v1 builds a practice set per lecture or per upcoming quiz. Leitner boxes and mastery decay from Knowledge Grapht come later.

## Classmates: shared and personal layers

Classmates share one course layer and each keep a private layer on top; nothing personal is shared unless its owner opts in.

| Layer | Contains | Who sees it |
| --- | --- | --- |
| Course (shared) | Recordings, transcripts, generated notes, materials, proposed backlinks, approved generators | Members of that course |
| Personal (private) | Your notes, chat history, backlink approvals, your edits to notes | Only you, unless shared per item |

- **Access:** share the Mac mini over Tailscale with each classmate; nothing is exposed to the public internet. In-app accounts via Auth.js.
- **Edits:** editing a shared note creates your personal override. A propose-to-course action sends it to the course admin (you) for approval.
- **Capacity:** one Mac mini serving a few people with local models means chat waits during heavy processing. Process lectures overnight and keep chat on the same loaded model.
- **Scope:** UCSD podcasts are for enrolled students, so keep each course limited to classmates actually in it.

## Build phases

Build in nine phases, each usable on its own; you can start studying with it after phase 3.

0. **Foundation.** Repo, Next.js + Tailwind + Drizzle + SQLite, schema with owner and visibility columns, Python worker and jobs table, Ollama endpoint config, Tailscale. *Done when* an upload creates a job the worker completes.
1. **Transcripts.** Audio extraction, Whisper, transcript viewer synced to a video player, timestamp click-to-seek. *Done when* one 251U lecture is transcribed and searchable.
2. **Slides.** Frame sampling, slide detection, vision-model reading, slide PDF matching, alignment. *Done when* each transcript segment shows the slide on screen.
3. **Notes.** Segmentation, reminders, section notes, citation markers, validator, clickable chips. *Done when* a lecture's notes pass validation and you'd study from them.
4. **Stacks and materials.** Course cards, lecture stacks, materials upload and filing, iPad note transcription, what-did-I-miss. *Done when* a full week of a course is filed correctly.
5. **Chat.** Hybrid index, context-aware sidebar, Review block, modes. *Done when* it answers questions about two lectures with correct pointers.
6. **Backlinks and graph.** Candidates, inspection, review queue, React Flow view. *Done when* five lectures form a graph you've approved.
7. **Practice generators.** Sandbox, generator writing, verification, trace narration, conceptual questions. *Done when* three 251U quiz problem types have verified generators.
8. **Classmates.** Accounts, sharing, overrides, propose-to-course. *Done when* one classmate uses it for a week.

## Evaluation

Fix three 251U lectures as a test set and re-run them after every pipeline change.

| What | How | Target |
| --- | --- | --- |
| Transcript accuracy | Hand-check technical terms in a few 5-minute samples | Terms you'd search for come out right |
| Note coverage | List a lecture's key points yourself, count how many the notes capture | Nothing you'd consider important is missing |
| Citation validity | Validator pass rate plus your spot-check of cited spans | Cited spans actually support their claims |
| Quote accuracy | Exact match against the transcript | Every quote matches |
| Backlink precision | Share of proposals you approve | Proposals are mostly worth approving |
| Generators | Verification pass rate and your approval | No wrong answer key reaches practice |
| Model choice | Same lecture through two or three local models, including a larger one on the MacBook Pro | Pick the smallest model whose notes you'd trust |

The real test: before your next 251U quiz, track whether the Review pointers sent you to the right material.

## Open questions

- [ ] Who can upload to and approve for a shared course: only you, or any member?
- [ ] Do your professors post slide PDFs for every course, or only video?
- [ ] How much RAM does the MacBook Pro have, and is it fine to route heavy jobs to it when it's awake?
- [ ] Will you mostly use this on iPhone and iPad? That decides how much effort goes into the mobile layout.
- [ ] Is CSE 251U the right pilot, or is another course a better first test?
