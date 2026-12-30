# GradeWisp — Product & Engineering Design Document

> **Status:** Ideation / RFC  
> **Suite:** Wisp Desktop · InSync Docs · WispCheck · GraphWisp · **GradeWisp**  
> **Platform:** macOS (Electron + TypeScript + React + Local Processing)  
> **Core Principle:** Local-first (FERPA-safe by default), rubric-grounded with verbatim page/paragraph citations, human-in-the-loop scoring, and composable across the Wisp Suite via Wisp Mesh MCP.

---

## 1. Executive Summary & Vision

**GradeWisp** (`grade-wisp`) is a local-first batch paper review, rubric-assisted grading, and cohort diagnostics workstation built into the Wisp Suite for college professors, lecturers, and teaching assistants.

University instructors routinely face stacks of 50–250+ student essays, lab reports, literature reviews, or problem-set PDFs downloaded from Canvas, Blackboard, Moodle, or Gradescope. Existing cloud "AI graders" create three major problems:
1. **FERPA & IP risk:** Uploading identifiable student submissions to third-party SaaS graders violates institutional policy or student trust.
2. **Opaque, uncalibrated scores:** Black-box scoring without pinned citations forces professors to re-read the entire paper anyway—saving zero time.
3. **Zero cohort memory:** Grading papers one-by-one makes it hard to spot class-wide misconceptions, cross-paper copying, or broken/hallucinated references until grades are already posted.

GradeWisp solves this inside Wisp's local Electron architecture:
1. **100% offline baseline triage:** Instantly ingests a folder of student PDFs/DOCXs/RTFs/TXT/Markdown files, runs structural checks, writing diagnostics, reference parsing, and local cross-submission similarity with **zero network calls**.
2. **Rubric-grounded evidence cards (human decides the grade):** Maps each rubric criterion to verbatim quoted spans + page/paragraph anchors inside the student's paper, calibrated against professor-chosen anchor papers ("A example", "C example").
3. **Voice-to-feedback & reusable comment bank:** Uses Wisp's local `whisper.cpp` stream so professors can speak quick grading shorthand while reading and turn it into polished, rubric-aligned margin comments.
4. **Cohort diagnostics via GraphWisp + TA calibration via InSync:** Compiles a class-wide misconception/concept map in GraphWisp and exports LMS-ready gradebook CSVs and per-student feedback packets.

### 1.1 Fit Within the Existing Wisp Ecosystem

GradeWisp composes directly with existing modules in this repository rather than rebuilding infrastructure from scratch:

| Existing Component | Current Capability | How GradeWisp Integrates |
|---|---|---|
| **Wisp Launcher** (`renderer/components/Launcher.tsx`) | Lists `wisp-desktop`, `insync-docs`, `pdf-wisp`, `graph-wisp`, `wisp-check`. | Either launches GradeWisp as a dedicated suite card (`grade-wisp`) or anchors the planned `pdf-wisp` slot as an academic PDF & paper-review workspace. |
| **WispCheck Engine** (`electron/wispCheckEngine.ts`) | `extractDocumentText()` (`.pdf`, `.docx`, `.rtf`, text), `extractDocxText()`, `analyzeDocument()` / `analyzeDocumentAsync()`. | Reused as the baseline document parser and writing/grammar/style analyzer; extended with academic citation checks and readability-shift metrics. |
| **GraphWisp** (`electron/graphWispApp.ts`, `electron/graphWispWiki.ts`) | `indexPathsIntoGraph()`, `queryGraphById()`, `compileKarpathyWiki()`. | Indexes an entire assignment cohort into a temporary/per-course Knowledge Graph + compiled wiki to surface common misconceptions and generate a "Next Lecture Recap" brief. |
| **Local Transcription** (`electron/localTranscription.ts`) | Local `whisper.cpp` session transcription (`initLocalTranscription`, `setTranscriptUpdateCallback`). | Powers push-to-talk **Voice Grading Dictation**, converting spoken shorthand into structured rubric notes and student feedback without cloud audio uploads. |
| **InSync Docs** (`electron/insyncApp.ts`, `electron/wispCheckApp.ts`) | Local collaborative document workspace (`:4000`) + comment posting (`postInsyncProofreadComment`). | Exports calibration anchor packets (rubric + anonymized sample papers) so a professor and TAs can align grading standards with threaded comments. |
| **Wisp Desktop Overlay** (`electron/windowManager.ts`, `electron/browserView.ts`) | Always-on-top transparent overlay over external apps + `inject-to-browser` / clipboard workflows. | Adds a compact **"Grading Sidecar"** mode that floats over Canvas SpeedGrader / Preview / Overleaf to paste formatted rubric feedback straight into an LMS comment box. |
| **Wisp Mesh** (`electron/wispMesh.ts`) | `registerHostedApp()` local MCP/HTTP tool bus. | Registers `appId: "grade-wisp"` exposing `gradewisp.*` tools for Codex, Claude, GraphWisp, and orchestrator workflows. |

---

## 2. Design Principles & Non-Goals

### Principles
- **FERPA-safe by default:** Student papers never leave the Mac unless the professor explicitly enables an optional cloud/BYO-API or institution-approved endpoint for semantic rubric checks—and even then, **PII redaction** strips student names, IDs, and emails parsed from Canvas filenames or headers before any prompt leaves the machine.
- **Evidence before scores:** GradeWisp never silently assigns final grades. Every suggested rubric band must display the exact verbatim quote(s) and page/paragraph number from the paper that justify it.
- **Works offline on a plane:** Structural triage, page/word-count checks, citation consistency, cross-submission n-gram similarity, comment-bank stamping, voice dictation (`whisper.cpp`), and CSV export require **no API key**.
- **Calibration over ad-hoc prompting:** Professors grade consistently using anchor exemplars and fixed rubric weights—not one-off chat prompts that drift between paper #1 and paper #100.
- **Fast keyboard-driven triage:** Reviewing 120 papers is a throughput problem. Every action—next paper, jump to rubric item, stamp comment, play/pause voice note, approve score—must be reachable via keyboard shortcuts.

### Non-Goals (v1)
- Automated grade submission directly into Canvas/Blackboard REST APIs via institutional OAuth (v1 uses **LMS-compatible CSV + feedback zip export** and Wisp Desktop overlay paste, avoiding campus IT approval bottlenecks).
- Probabilistic "AI-detector" percentages as disciplinary proof (notoriously high false-positive rates; instead, GradeWisp surfaces **objective, inspectable signals** such as intra-document style shifts, broken/fabricated citations, and cross-cohort overlap).
- Handwritten exam OCR / bubble-sheet scanning (v1 targets typed PDF, DOCX, RTF, Markdown, and TXT submissions).

---

## 3. User Personas & User Stories

### Persona A — The Large-Lecture Professor ("140 Term Papers, 1 Weekend")
*Teaches an undergraduate seminar or upper-division course with 80–150 essays/reports and wants fast triage, consistent rubric application, and a summary of what the whole class misunderstood.*

### Persona B — The Lab / Technical Course Instructor ("Methods, Figures & Citations")
*Grades lab reports or research proposals where verifying section completeness, citation accuracy, and quantitative claims matters more than prose polish.*

### Persona C — The Lead Instructor Managing Multiple TAs ("Calibration & Fairness")
*Needs 3 TAs to apply the same rubric uniformly across sections and spot inter-grader drift early.*

---

### Epic 1: Assignment Setup & Batch Ingestion

- **US-1.1 — Create Assignment Workspace & Import Rubric**
  - **As a** professor, **I want to** create an assignment workspace with a structured rubric (criteria, point weights, level descriptors, min/max word or page rules), **so that** every submission is evaluated against the same standard.
  - **Acceptance Criteria:**
    - Supports importing a rubric from Markdown, CSV, JSON, or pasting from a syllabus (parsed into structured criteria + weights).
    - Allows setting hard constraints: expected page/word range, required sections (e.g., `Abstract`, `Methods`, `References`), and required citation style (`APA`, `MLA`, `IEEE`, `Chicago`, `None`).

- **US-1.2 — Batch Ingest a Submission Folder (Canvas / Blackboard / Generic)**
  - **As a** professor, **I want to** drop an entire downloaded assignment folder into GradeWisp, **so that** all student papers are queued and parsed automatically.
  - **Acceptance Criteria:**
    - Parses standard LMS filename formats (e.g., Canvas `smithjohn_104892_9921041_FinalPaper.pdf`, late flags `*_LATE_*`) into `studentKey`, `lmsStudentId`, `lmsSubmissionId`, and `late` metadata.
    - Extracts text with page boundaries (`pages: { pageNumber, text, charStart, charEnd }[]`) for `.pdf`, `.docx`, `.rtf`, `.md`, and `.txt`.
    - Flags unreadable/scanned-image PDFs (`lowTextDensity: true`) immediately in the queue so the professor isn't surprised mid-session.
    - Processes 100 standard 8-page PDFs/DOCXs into the local index in `< 8s`.

- **US-1.3 — Blind-Grading Mode**
  - **As a** professor, **I want to** toggle **Blind Grading** on/off, **so that** student names are masked as `Submission #014` in the UI and redacted before any optional LLM pass.
  - **Acceptance Criteria:**
    - Masks filename/student identity in the paper header and queue list while preserving the mapping internally for final CSV export.
    - Strips detected header lines matching the student's name/email before optional local/cloud LLM evaluation.

---

### Epic 2: Fast Triage, Evidence & Rubric Grading

- **US-2.1 — Split-Pane Paper + Rubric Workspace**
  - **As a** professor, **I want** the student's paper on the left and the interactive rubric, evidence quotes, and feedback composer on the right, **so that** I never lose place while scoring.
  - **Acceptance Criteria:**
    - Clicking any extracted evidence snippet or WispCheck diagnostic scrolls the paper pane directly to that page/paragraph and highlights the span.
    - Keyboard navigation (`J`/`K` next/prev paper, `1–9` select rubric criterion, `Cmd+Enter` approve & advance).

- **US-2.2 — Automated Pre-Flight Triage Badges (Offline)**
  - **As a** professor, **I want** instant pre-flight badges on every paper before I even start reading, **so that** I can spot missing requirements or anomalies in seconds.
  - **Acceptance Criteria:**
    - Displays: `Word/Page Count` (in/out of bounds), `Missing Sections`, `WispCheck Writing Score`, `Citation Health` (e.g., `2 unverified DOIs`, `3 uncited bibliography entries`), and `Cohort Overlap %`.

- **US-2.3 — Anchor-Calibrated Rubric Evaluation (Optional Local Ollama / BYO API)**
  - **As a** professor, **I want** GradeWisp to propose criterion-level observations and provisional score bands calibrated to my 2–3 anchor papers, **so that** grading paper #95 feels as consistent as paper #5.
  - **Acceptance Criteria:**
    - Disabled by default (`Offline Mode`); user explicitly selects `Ollama (Local)` or `Cloud API (PII-Redacted)`.
    - Every criterion assessment must include **1–3 verbatim quotes** verified against the submission text (`Quote Verification Gate`); unverified quotes are discarded and flagged.
    - Professor can accept, adjust slider/score, or override with one click; final grade is always `approvedByHuman: true` before export.

- **US-2.4 — Voice-to-Feedback Dictation & Comment Bank**
  - **As a** professor, **I want to** hold a hotkey to dictate raw thoughts while skimming a paper and reuse frequent margin comments, **so that** students still receive rich, specific feedback without me typing the same paragraph 60 times.
  - **Acceptance Criteria:**
    - Push-to-talk captures mic speech via `localTranscription.ts` (`whisper.cpp`).
    - Optionally structures raw dictation into polite, criterion-tagged bullet points (locally via Ollama or templated formatter).
    - Tracks comment-bank snippets per rubric criterion with usage counts and shortcut keys (`Cmd+1..9`).

---

### Epic 3: Integrity, Citation & Cohort Intelligence

- **US-3.1 — Local Cross-Submission Overlap Scanner**
  - **As a** professor, **I want to** check for verbatim or near-verbatim paragraph overlap across all submissions in the folder (and optionally against last semester's local archive), **so that** I catch shared work without uploading student papers to external servers.
  - **Acceptance Criteria:**
    - Runs locally using normalized k-shingle Jaccard + MinHash / TF-IDF cosine similarity across paragraphs (excluding quoted blockquotes and bibliography sections).
    - Renders a side-by-side diff highlighting matching passages between Paper A and Paper B with similarity percentage.

- **US-3.2 — Citation & Reference Sanity Checker**
  - **As a** professor, **I want** GradeWisp to cross-check in-text citations against the bibliography and validate DOIs/arXiv IDs/URLs when online checks are allowed, **so that** fabricated or sloppy references stand out immediately.
  - **Acceptance Criteria:**
    - Offline pass checks: in-text citations missing from bibliography, uncited bibliography entries, and style mismatches (APA vs IEEE vs MLA heuristics).
    - Optional online metadata pass (CrossRef / arXiv / OpenAlex lookup—sending **only** the DOI/title string, never student text) verifies whether cited papers actually exist and match the listed authors/year.

- **US-3.3 — Cohort Misconception Map & Lecture Recap (GraphWisp Integration)**
  - **As a** professor, **I want** a post-grading summary of which concepts the class mastered, which misconceptions recurred, and representative anonymized excerpts, **so that** I can address gaps in the very next lecture.
  - **Acceptance Criteria:**
    - One click sends anonymized submission summaries + rubric tags to `GraphWisp` (`indexPathsIntoGraph` / `compileKarpathyWiki`).
    - Produces a **Cohort Brief**: score distribution histogram, per-criterion class average, top 5 recurring errors, and a ready-to-export Markdown lecture recap slide/outline.

---

### Epic 4: Export & Suite Bridges

- **US-4.1 — LMS Gradebook CSV & Feedback Packet Export**
  - **As a** professor, **I want to** export grades and comments back into Canvas/Blackboard format with one click, **so that** uploading 140 grades takes 30 seconds instead of an hour.
  - **Acceptance Criteria:**
    - Generates Canvas-compatible CSV (`Student`, `ID`, `SIS User ID`, `Section`, `<Assignment Name>`) plus combined feedback string per row.
    - Optionally exports a zip/folder of individual feedback sheets (`.md` or `.pdf`) named to match LMS bulk-feedback upload rules.

- **US-4.2 — TA Calibration in InSync Docs**
  - **As a** lead instructor, **I want to** push 5 anonymized sample papers + the rubric into InSync Docs, **so that** my TAs and I can calibrate scores together before splitting the grading pile.
  - **Acceptance Criteria:**
    - Exports an InSync workspace bundle with anonymized papers and rubric table; posts GradeWisp's baseline annotations as InSync comments via the existing InSync API bridge (`127.0.0.1:4000`).

---

## 4. Architecture & Data Flow

```mermaid
flowchart LR
  FOLDER["Submission Folder (PDF / DOCX / MD)"] --> INGEST["Batch Ingestor + Canvas Filename Parser"]
  INGEST --> TEXT["Page-Anchored Text Extractor (wispCheckEngine + pdf.js/poppler)"]
  TEXT --> OFFLINE["Offline Analyzers: Rubric Pre-Flight · WispCheck · Citation Parser · Overlap MinHash"]
  TEXT --> REDACT["PII Redactor (Blind Mode / Safe Prompting)"]
  REDACT --> AI["Optional Rubric Evidence Engine (Ollama Local / BYO API + Quote Gate)"]
  MIC["Mic Hold-to-Talk (localTranscription.ts)"] --> VOICE["Voice Feedback Formatter"]
  OFFLINE --> UI["GradeWisp React Workspace"]
  AI --> UI
  VOICE --> UI
  UI --> EXPORT["LMS CSV + Per-Student Feedback Packets"]
  UI --> GW["GraphWisp Cohort Misconception Wiki"]
  UI --> INSYNC["InSync TA Calibration Packet"]
  UI <--> MESH["Wisp Mesh MCP (electron/wispMesh.ts)"]
```

### 4.1 Module Layout in Repository

| Path | Responsibility |
|---|---|
| `electron/gradeWispApp.ts` | Electron window lifecycle, assignment workspace persistence, status emitters, and `registerHostedApp()` setup for Wisp Mesh. |
| `electron/gradeWispIngest.ts` | Folder scanner, LMS filename parser (Canvas/Blackboard/Gradescope), page-anchored PDF/DOCX extraction, and PII redactor. |
| `electron/gradeWispAnalyzers.ts` | Deterministic pre-flight checks, citation/bibliography parser, optional CrossRef DOI check, and local paragraph MinHash/TF-IDF overlap scanner. |
| `electron/gradeWispRubric.ts` | Rubric parser, anchor exemplar calibration store, optional Ollama/BYO-API rubric evidence evaluator with **Verbatim Quote Verification Gate**, and LMS CSV/Markdown exporter. |
| `renderer/components/GradeWisp.tsx` | 3-pane grading studio (Submission Queue + Pre-Flight Filters | Paper Reader + Highlights | Rubric + Evidence + Comment Bank + Voice Dictation). |
| `renderer/components/CohortDashboard.tsx` | Score distributions, criterion averages, cross-submission similarity inspector, and GraphWisp "Next Lecture Recap" generator. |

### 4.2 PDF Page-Anchored Extraction Upgrade

Currently, `extractDocumentText()` in `electron/wispCheckEngine.ts` extracts flat text for proofreading. For academic grading, professors need **exact page numbers** and clean layout reading:
- Extend extraction in `gradeWispIngest.ts` to preserve per-page spans (`pageNumber`, `charStart`, `charEnd`) using `pdfjs-dist` (runs purely in Node/Electron, zero native binary dependency) with fallback to `extractDocumentText()`.
- Render the original PDF visually in the center pane (via `pdfjs-dist` canvas/text layer) so equations, figures, tables, and charts are viewed natively—while still supporting click-to-jump from any extracted text quote or citation warning.

---

## 5. Core Data Schemas (Local JSON Storage)

Stored under `path.join(app.getPath('userData'), 'grade-wisp', 'assignments', '<assignmentId>')` (configurable via `store.get('gradeWispDataDir')`):

```typescript
export interface RubricCriterion {
  id: string
  title: string
  description: string
  maxPoints: number
  levels: Array<{
    label: string           // e.g. "Exemplary", "Proficient", "Developing", "Missing"
    minPoints: number
    maxPoints: number
    descriptor: string
  }>
}

export interface AssignmentConfig {
  id: string
  courseCode: string          // e.g. "CS-301"
  title: string               // e.g. "Midterm Literature Review"
  sourceDir: string
  blindMode: boolean
  aiProvider: 'none' | 'ollama' | 'openai'
  ollamaModel?: string
  allowCitationLookup: boolean // sends ONLY DOI/title strings to CrossRef/arXiv
  constraints: {
    minWords?: number
    maxWords?: number
    minPages?: number
    maxPages?: number
    requiredSections: string[]
    citationStyle: 'apa' | 'mla' | 'ieee' | 'chicago' | 'none'
  }
  rubric: RubricCriterion[]
  anchorSubmissionIds: string[]
  createdAt: string
  updatedAt: string
}

export interface EvidenceQuote {
  criterionId: string
  pageNumber: number
  charStart: number
  charEnd: number
  quote: string               // verified substring of extracted page text
  polarity: 'strength' | 'gap'
  source: 'deterministic' | 'llm' | 'human'
  verifiedInSource: boolean
}

export interface SubmissionRecord {
  id: string
  filePath: string
  fileName: string
  fileHashSha256: string
  studentDisplay: string      // masked as "Submission #014" when blindMode=true
  lmsMeta?: {
    platform: 'canvas' | 'blackboard' | 'generic'
    studentKey?: string
    lmsUserId?: string
    submissionId?: string
    isLate?: boolean
  }
  stats: {
    pageCount: number
    wordCount: number
    lowTextDensity: boolean   // flags scanned image-only PDFs
    wispCheckScore: number
    wispCheckIssues: number
    missingSections: string[]
    citationWarnings: number
    maxCohortOverlapPct: number
  }
  evidence: EvidenceQuote[]
  criterionScores: Record<string, {
    suggestedPoints?: number
    finalPoints?: number
    note: string
    bankCommentIds: string[]
  }>
  overallComment: string
  status: 'unreviewed' | 'in_progress' | 'flagged' | 'approved'
  approvedAt?: string
}
```

### 5.1 Verbatim Quote Verification Gate

When optional LLM rubric analysis is enabled (`ollama` or `openai`), the model returns structured JSON containing `criterionId`, `suggestedPoints`, `polarity`, and `quote`. Before any quote is saved or shown:
1. Normalize whitespace and Unicode punctuation in both the returned `quote` and the submission's `pages[]`.
2. Require an exact or near-exact (`>= 92%` token-contiguous) match inside a specific `pageNumber`, resolving `charStart`/`charEnd`.
3. If the quote cannot be anchored in the student's actual text, **reject the citation** (`verifiedInSource: false`) so hallucinated evidence is never shown to a professor.

---

## 6. UI / UX Layout

```
┌─────────────────────────┬───────────────────────────────────────────┬──────────────────────────┐
│ ASSIGNMENT: CS-301      │  Paper: Submission #014 (Blind ON)        │ RUBRIC (68 / 80 pts)     │
│ [Import Folder] [Blind] │  8 pages · 2,410 words · WispCheck: 91    │                          │
├─────────────────────────┼───────────────────────────────────────────┤ ▸ 1. Thesis (18/20)      │
│ FILTER: All | Flagged   │                                           │   "This paper argues..." │
│         Unreviewed (42) │   ┌───────────────────────────────────┐   │   [p.1 ¶2] ✓ Verified    │
│                         │   │                                   │   │                          │
│ ● #001  92/100  ✓       │   │   Rendered PDF / DOCX Page View   │   │ ▸ 2. Methodology (16/25) │
│ ● #002  74/100  ✓       │   │   with highlighted evidence spans │   │   ⚠ Missing control grp  │
│ ▶ #014  --/100  [2⚠]    │   │   and WispCheck / citation pins   │   │   [p.4 ¶1] · [Edit Note] │
│ ○ #015  --/100  [Overlap│   │                                   │   │                          │
│ ○ #016  --/100  [Scan!] │   └───────────────────────────────────┘   │ ──────────────────────── │
│                         │                                           │ COMMENT BANK (Cmd+1..9)  │
│                         │                                           │ [+ Needs citation p.#]   │
│ ─────────────────────── │                                           │ [+ Define baseline]      │
│ COHORT TOOLS            │                                           │                          │
│ [Overlap Matrix (3)]    │                                           │ VOICE DICTATION          │
│ [Citation Audit]        │  [< Prev (J)]   [Page 4/8]   [Next (K) >] │ [🎙 Hold Space to Note]  │
│ [GraphWisp Recap]       │                                           │ [Approve & Next Cmd+↵]   │
└─────────────────────────┴───────────────────────────────────────────┴──────────────────────────┘
```

### Key Keyboard Shortcuts (Window-Scoped)
- `J` / `K` — Previous / Next submission in queue
- `1`–`9` — Jump to rubric criterion 1–9
- `Cmd+1`–`Cmd+9` — Stamp top comment-bank snippet into active criterion
- `Hold Space` (when not in text input) — Push-to-talk local `whisper.cpp` voice note
- `Cmd+Enter` — Mark submission `approved` and advance to next unreviewed paper
- `Cmd+Shift+B` — Toggle Blind Grading mode

---

## 7. Wisp Mesh, MCP & Suite Integration Contracts

### 7.1 Registration in `electron/wispMesh.ts`

```typescript
registerHostedApp({
  id: 'grade-wisp',
  name: 'GradeWisp',
  version: '0.1.0',
  description: 'Local-first batch student paper triage, rubric evidence extraction, citation audit, and cohort diagnostics.',
  status: 'running',
  capabilities: ['batch-ingest', 'rubric-eval', 'citation-audit', 'overlap-scan', 'cohort-summary', 'lms-export'],
  localTools: [
    // gradewisp.assignments.list, gradewisp.ingest, gradewisp.submission.inspect,
    // gradewisp.overlap.scan, gradewisp.cohort.brief, gradewisp.export.csv
  ],
})
```

*(Following the `localTools` pattern used by `registerWispCheckInMesh()` in `electron/wispCheckApp.ts` and `registerGraphWispInMesh()` in `electron/graphWispApp.ts`.)*

### 7.2 Exposed MCP Tools (`gradewisp.*`)

| Tool Name | Purpose | Key Parameters |
|---|---|---|
| `gradewisp.assignments.list` | List local assignment workspaces and review progress counts. | — |
| `gradewisp.ingest` | Scan a folder of student papers against an assignment rubric. | `assignmentId`, `folderPath`, `blindMode?` |
| `gradewisp.submission.inspect` | Return stats, pre-flight warnings, and verified evidence quotes for one submission. | `assignmentId`, `submissionId` |
| `gradewisp.overlap.scan` | Run local cross-submission paragraph similarity check and return top pairs. | `assignmentId`, `minSimilarity?` |
| `gradewisp.cohort.brief` | Aggregate rubric gaps, citation failures, and push anonymized summary into GraphWisp. | `assignmentId`, `syncToGraphWisp?` |
| `gradewisp.export.csv` | Generate LMS-ready gradebook CSV and per-student feedback files. | `assignmentId`, `format` (`canvas` \| `generic`), `outputDir` |

### 7.3 Electron `store.ts` & IPC Additions

- `electron/store.ts`:
  - Add `'grade-wisp': boolean` to `installedApps` (or activate the `pdf-wisp` card if unified under Academic PDF / Paper Review).
  - Add `gradeWispDataDir: string` and `gradeWispDefaultBlindMode: boolean`.
- `electron/main.ts` / `electron/preload.ts`:
  - `gradewisp:launch`, `gradewisp:close`, `gradewisp:status`
  - `gradewisp:create-assignment`, `gradewisp:ingest-folder`, `gradewisp:analyze-submission`, `gradewisp:scan-overlap`, `gradewisp:export-lms`, `gradewisp:sync-cohort-graphwisp`

---

## 8. Security, FERPA Privacy & Performance Targets

### Security & Privacy Guardrails
- **Local-only default:** All file parsing, WispCheck diagnostics, citation parsing, MinHash overlap scanning, `whisper.cpp` voice transcription, and CSV generation run 100% locally on disk.
- **PII Redaction Gate:** Before any text is sent to an external API (only if the professor explicitly switches `aiProvider` from `'none'` / `'ollama'` to `'openai'`), GradeWisp strips matched student names (from LMS metadata), email addresses, and 7–10 digit student ID patterns, and displays a clear warning banner (`Cloud Rubric Assist Active — PII Redacted`).
- **Path Containment:** Canonicalize (`fs.realpathSync`) the selected assignment folder and reject symlink escapes outside the workspace root.
- **Safe Citation Verification:** Optional DOI/title lookup queries CrossRef/arXiv metadata APIs using **only** extracted bibliographic identifiers—never paper body text.

### Performance Budgets (Apple Silicon Mac)
| Metric | Target |
|---|---|
| Batch ingest + offline pre-flight for 100 papers (8 pages each) | `< 8 s` |
| Cross-submission paragraph overlap scan (100 papers, ~4,000 paragraphs) | `< 2 s` |
| Switching between papers in split-pane reader | `< 100 ms` |
| Voice dictation transcription latency (`whisper.cpp` stream) | `< 600 ms` after key release |
| LMS CSV + 100 markdown feedback file export | `< 1 s` |

---

## 9. Phased Delivery Roadmap

### Phase 1 — Offline Triage, Rubric Workspace & LMS Export (MVP)
- Scaffold `electron/gradeWispApp.ts`, `electron/gradeWispIngest.ts`, `electron/gradeWispAnalyzers.ts`, and `electron/gradeWispRubric.ts`.
- Canvas/Blackboard filename parser + page-anchored PDF/DOCX extraction (upgrading `extractDocumentText` with per-page offsets).
- Pre-flight badges (page/word limits, missing sections, scanned-PDF warning, WispCheck writing score).
- 3-pane React UI (`GradeWisp.tsx`): Submission queue, PDF/text reader, interactive rubric, reusable Comment Bank, Blind Mode toggle, and Canvas CSV export.
- Register `grade-wisp` in `electron/wispMesh.ts` and wire launch card in `renderer/components/Launcher.tsx`.

### Phase 2 — Integrity, Citations & Voice Grading
- Local cross-submission paragraph overlap scanner + side-by-side diff viewer.
- Offline in-text vs. bibliography citation checker + opt-in CrossRef/arXiv DOI existence check.
- Push-to-talk `whisper.cpp` voice dictation (`localTranscription.ts`) + structured note formatting.
- Anchor-paper calibration + optional Ollama/BYO-API criterion evidence extraction gated by the **Verbatim Quote Verification Gate**.

### Phase 3 — Cohort Intelligence & Suite Collaboration
- One-click **GraphWisp Cohort Brief** (`indexPathsIntoGraph` + `compileKarpathyWiki`) producing a class misconception map and "Next Lecture Recap" Markdown export.
- **InSync TA Calibration Pack** exporter (pushing anonymized sample papers + rubric notes into InSync Docs for multi-TA alignment).
- **Wisp Desktop Grading Sidecar** hotkey to inject approved feedback directly into Canvas SpeedGrader / web LMS forms.

---

## 10. Open Design Decisions

1. **Suite Identity:** Should this ship as its own card **`GradeWisp`** alongside `WispCheck` and `GraphWisp`, or evolve the existing planned **`PDF Wisp`** slot in `Launcher.tsx` into an Academic PDF & Grading workspace?
2. **PDF Renderer Choice:** Bundle **`pdfjs-dist`** for pure-JS page-anchored text extraction + visual canvas rendering inside `GradeWisp.tsx`, or rely on macOS `PDFKit` via a small Swift helper (like `Helpers/SCKCapture.swift`) for faster rendering on 200+ page theses?
3. **Default AI Assist:** Should Phase 2 prioritize **Ollama local models** (zero FERPA friction out of the box) ahead of Wisp's existing OpenAI `apiKey` setting?
4. **LMS Formats:** Target **Canvas SpeedGrader CSV + filename convention** first, or build a configurable column mapper for Blackboard / Moodle / Gradescope in Phase 1?
