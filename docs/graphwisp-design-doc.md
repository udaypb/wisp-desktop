# GraphWisp — Product & Engineering Design Document

> **Status:** Ideation / RFC  
> **Suite:** Wisp Desktop · InSync Docs · PDF Wisp · **GraphWisp**  
> **Platform:** macOS (Electron + TypeScript + React + Local Graph Engine)  
> **Core Principle:** 100% local-first, citation-backed, schema-compatible with InSync Docs, and AI-queryable via Wisp Mesh MCP.

---

## 1. Executive Summary & Vision

**GraphWisp** (`graph-wisp`) is a local-first, citation-backed knowledge graph studio and live context memory layer inside the Wisp Suite. It transforms local folders, Markdown vaults, code repositories, PDFs, InSync Docs workspaces, and Wisp Desktop captures (voice transcripts and screen analyses) into an interactive, inspectable entity-and-concept graph stored privately on disk.

Unlike black-box vector stores or "hairball" note graphs:
1. **Every node and edge carries verbatim provenance** — exact file paths, line numbers, section headings, PDF page numbers, or transcript timestamps.
2. **Two-tier extraction (fast deterministic + verifiable semantic)** — works instantaneously and offline with zero API keys via deterministic structural + TF-IDF extraction, with optional local LLM (Ollama) or BYO API enrichment gated by strict quote verification.
3. **Human + Agent dual surface** — humans explore an interactive 60fps WebGL graph canvas; AI tools (ChatGPT, Claude, Gemini, Codex CLI, and external MCP clients) query the exact same graph through the **Wisp Local MCP Hub** (`electron/wispMesh.ts`).

### 1.1 Fit Within the Existing Wisp Ecosystem

GraphWisp is designed to compose directly with existing components in this repository rather than duplicating them:

| Existing Component | Current Capability | How GraphWisp Integrates |
|---|---|---|
| **Wisp Launcher** (`renderer/components/Launcher.tsx`) | Displays `Wisp Desktop`, `InSync Docs`, `PDF Wisp`, and `Graph Wisp` ("Coming Soon"). | Upgrades `graph-wisp` to an installable/launchable suite app with folder picker, mesh status, and storage stats. |
| **InSync Knowledge Graph Engine** (`insync-runtime/api/knowledge_graph.py`) | Deterministic `v1.0` graph builder (`nodes`, `edges`, `clusters`, `summary`, `evidence`), query engine (`search`, `neighbors`, `path`, `summary`), disk persistence (`knowledge-graphs/*.json`), and secret redaction. | GraphWisp adopts `v1.0` as its baseline interchange format and introduces backward-compatible `v1.1` extensions (incremental indexing, PDF/code/transcript anchors, curation overlays, and semantic edges). |
| **Wisp Local MCP Hub** (`electron/wispMesh.ts`) | Aggregates local hosted apps on `http://127.0.0.1:4100/mcp` and exposes `wisp.mesh.*` tools. | GraphWisp registers as `appId: "graph-wisp"`, exposing `graphwisp.*` MCP tools and direct HTTP APIs to Codex, Claude, Cursor, and `thinOrchestrator.ts`. |
| **Wisp Desktop** (`electron/main.ts`, `renderer/App.tsx`) | Floating always-on-top overlay with AI browser tabs, Codex CLI pane, ScreenCaptureKit + `whisper.cpp` transcripts, and screenshot injection. | Adds a **"Send Subgraph to AI"** bridge and an optional **Context Radar** drawer that surfaces relevant graph nodes while speaking or coding. |
| **PDF Wisp** *(planned sibling)* | Offline PDF ↔ Markdown/OCR conversion. | Clean handoff: GraphWisp reads page-anchored Markdown/JSON from PDF Wisp when present, and includes a lightweight local PDF text fallback for standalone use. |

---

## 2. Design Principles & Non-Goals

### Principles
- **Citation or it didn't happen:** Every extracted node, edge, and LLM-inferred relation must link back to concrete source evidence (`documentPath`, `lineStart`, `excerpt`, optional `pageNumber` / `timestampMs`).
- **Instant offline baseline:** A user with no API key and no local LLM must get a rich, useful graph in under 2 seconds for a typical 100–500 file folder.
- **Non-destructive user curation:** Manual edits (merging duplicate entities, pinning nodes, hiding stopwords, adding custom links) live in a separate curation overlay so re-indexing never destroys user work.
- **Privacy by default:** Zero telemetry, zero background cloud calls, automatic exclusion of `.env`, keys, secrets, and sensitive tokens (extending `_SECRET_FILENAME_TOKENS` and `_SENSITIVE_FIELD_KEYS` from `knowledge_graph.py`).
- **Progressive disclosure on canvas:** Large graphs start clustered or ego-focused rather than dumping 3,000 overlapping labels on screen.

### Non-Goals (v1)
- Cloud hosting, multi-user real-time graph sync across machines, or user accounts (collaborative editing belongs to InSync Docs).
- Full-featured Markdown/document editor inside GraphWisp (GraphWisp previews evidence and deep-links to VS Code, Obsidian, Finder, or InSync Docs).
- Unbounded autonomous web crawling.

---

## 3. User Personas & User Stories

### Persona A — The Researcher / Builder ("Connecting Scattered Notes & Docs")
*Has hundreds of Markdown notes, architecture specs, and PDFs across project folders and InSync Docs.*

### Persona B — The AI Power User ("Grounding LLMs in Local Knowledge")
*Uses Wisp Desktop with ChatGPT, Claude, Gemini, and Codex CLI daily and wants instant, citation-backed context without manually copy-pasting five files.*

### Persona C — The Meeting / Live-Session Participant ("Episodic Memory")
*Runs Wisp's local `whisper.cpp` transcription and screen capture during technical calls and wants past discussions linked automatically to project concepts.*

---

### Epic 1: Ingestion & Local Corpus Management

- **US-1.1 — Index a Local Folder**
  - **As a** user, **I want to** pick any local folder (Markdown notes, docs, or code repo) and build a knowledge graph in seconds, **so that** I can visually explore how files and concepts relate.
  - **Acceptance Criteria:**
    - Native macOS folder picker creates a named GraphWisp source.
    - Respects `.gitignore` and `.graphwispignore`, and skips binary blobs, `node_modules`, `.git`, and secret files (`.env`, `*.pem`, `*.key`, `local-secrets.json`).
    - Shows live progress (`files scanned`, `nodes`, `edges`, `elapsed ms`).
    - Completes deterministic indexing of 500 Markdown files in < 1.5s.

- **US-1.2 — Incremental File Watching**
  - **As a** user, **I want** my graph to update automatically when I edit or add a file in the indexed folder, **so that** the graph never goes stale.
  - **Acceptance Criteria:**
    - File watcher detects create/modify/delete events with debouncing (e.g., 500ms).
    - Only changed files are re-parsed; unchanged file hashes are skipped.
    - Recomputing corpus TF-IDF/edges preserves manual user curations and camera position on the canvas.

- **US-1.3 — Ingest InSync Docs Workspaces**
  - **As an** InSync Docs user, **I want to** import or live-link an InSync workspace/folder into GraphWisp, **so that** my collaborative documents and local files live in one unified graph.
  - **Acceptance Criteria:**
    - Can read graphs directly from `INSYNC_KNOWLEDGE_GRAPH_DIR` or pull documents via InSync's local API (`127.0.0.1:4000`).
    - Clicking a document evidence card offers "Open in InSync Docs" alongside "Reveal in Finder".

- **US-1.4 — Ingest PDFs & Mixed Documents**
  - **As a** researcher, **I want to** include PDFs (and plain text / JSON / code files) in my graph, **so that** papers, specs, and notes share concept nodes.
  - **Acceptance Criteria:**
    - Extracts text per PDF page; attaches `pageNumber` to evidence anchors.
    - Supports Markdown, `.txt`, `.pdf`, and common source code extensions (`.ts`, `.tsx`, `.py`, `.rs`, `.swift`, `.go`) via lightweight symbol/import extraction.
    - Integrates with PDF Wisp output format when available.

- **US-1.5 — Capture Wisp Desktop Sessions into Memory**
  - **As a** Wisp Desktop user, **I want** an option to index my `whisper.cpp` session transcripts and screenshot analysis results into a "Session Memory" graph, **so that** I can recall when a concept or bug was discussed.
  - **Acceptance Criteria:**
    - Opt-in toggle in Wisp Settings (`Index transcripts into GraphWisp`).
    - Creates `transcript_segment` nodes with `timestampMs` and links them via `MENTIONS` to matching project concepts/entities.

---

### Epic 2: Multi-Tier Extraction & Search

- **US-2.1 — Instant Offline Deterministic Graph**
  - **As a** privacy-conscious user, **I want** full graph extraction without configuring any API key or downloading large models, **so that** GraphWisp works out of the box offline.
  - **Acceptance Criteria:**
    - Extracts `folder`, `document`, `section` (H1/H2), `tag` (`#tag` + YAML frontmatter), `entity` (CamelCase/snake_case symbols, acronyms, authors, capitalized phrases), `concept` (TF-IDF scored terms & bigrams), and `external_ref` (URLs / unresolved wikilinks).
    - Builds `CONTAINS`, `MENTIONS`, `LINKS_TO` (Markdown + `[[wikilinks]]` + frontmatter `related`), `CO_OCCURS_WITH`, and `SHARES_CONCEPT` edges.

- **US-2.2 — Optional Semantic Enrichment (Ollama / BYO API)**
  - **As a** user who wants deeper semantic relationships, **I want to** optionally enable LLM-assisted relation extraction using a local model (Ollama) or my OpenAI/Anthropic key, **so that** the graph captures typed relationships like `DEPENDS_ON`, `IMPLEMENTS`, or `CONTRADICTS`.
  - **Acceptance Criteria:**
    - Disabled by default; clearly labeled `Local LLM` vs `Cloud API` in Settings.
    - Runs asynchronously as an enrichment layer on top of the instant Tier-1 graph.
    - **Quote-Verification Gate:** Every LLM-generated edge must include a verbatim excerpt from the source chunk; the engine verifies the excerpt exists in the document before persisting the edge.
    - UI visually distinguishes `deterministic` vs `llm` edges (e.g., solid vs dashed stroke + confidence badge).

- **US-2.3 — Hybrid Search & Path Finding**
  - **As a** user, **I want to** search by keyword, concept, or natural-language question, and also ask "how are A and B connected?", **so that** I can uncover non-obvious links across documents.
  - **Acceptance Criteria:**
    - Instant `< 30ms` ranked search across labels, canonical keys, paths, tags, and evidence excerpts (with optional local embedding similarity in Phase 3).
    - Path Finder accepts any two nodes (`source`, `target`), runs weighted shortest-path BFS/Dijkstra, highlights the route on the canvas, and renders a readable step-by-step chain with evidence for each hop.

---

### Epic 3: Interactive Visual Canvas & Evidence Inspection

- **US-3.1 — Smooth Interactive Graph Canvas**
  - **As a** user, **I want to** pan, zoom, drag nodes, switch layouts, and inspect clusters smoothly even with thousands of nodes, **so that** exploration feels fluid.
  - **Acceptance Criteria:**
    - WebGL-accelerated rendering (Sigma.js / Graphology or ForceGraph WebGL) maintains 60fps for 5,000+ nodes / 15,000+ edges.
    - Supports Force-Directed (ForceAtlas2), Hierarchical (Folder/Section tree), and Ego-Radial (centered on selected node) layouts.
    - Node sizes reflect weight/centrality; colors reflect node type or cluster community.

- **US-3.2 — Progressive Focus & Filtering**
  - **As a** user, **I want to** filter by node type, edge type, folder, cluster, or hop depth, **so that** I can cut through visual clutter.
  - **Acceptance Criteria:**
    - Left-rail toggles for each `NodeType` and `EdgeType`, plus a minimum-weight slider.
    - Double-clicking a node enters **Ego Focus Mode** (1-hop or 2-hop neighborhood), with `+ Expand` and `Reset View` controls.
    - Large graphs (> 300 nodes) default to Cluster Overview or Top-N Hub view with one click to expand any cluster.

- **US-3.3 — Verbatim Evidence & Deep-Link Inspector**
  - **As a** user, **I want to** click any node or edge and immediately read the exact paragraphs/lines where it appears, **so that** I can verify claims and jump straight to the source.
  - **Acceptance Criteria:**
    - Clicking a node opens the Right Inspector showing: summary metadata, cluster membership, top neighbors, and scrollable **Evidence Cards** (`documentTitle`, `documentPath`, `sectionHeading`, `lineStart` / `pageNumber`, highlighted `excerpt`).
    - Clicking an edge shows *why* the two nodes are connected (shared concepts, co-occurrence snippets, or explicit link line).
    - Action buttons on each evidence card: `Open in Default Editor`, `Reveal in Finder`, `Copy Citation`.

- **US-3.4 — Manual Graph Curation**
  - **As a** user, **I want to** merge duplicate entities (e.g., `K8s` and `Kubernetes`), hide noisy terms, pin key nodes, and add my own notes or manual edges, **so that** the graph reflects my mental model.
  - **Acceptance Criteria:**
    - Merge action creates an alias mapping (`k8s -> kubernetes`) stored in the curation layer and updates edges cleanly.
    - Hide/Stopword action removes a noisy concept from view and prevents it from returning on re-index.
    - User can create custom `annotation` nodes or manual `RELATES_TO` edges (`provenance: 'user'`).

---

### Epic 4: Wisp Suite & AI Agent Integration

- **US-4.1 — Send Grounded Context Pack to Wisp AI Tabs or Codex**
  - **As a** Wisp Desktop user, **I want to** select a node, cluster, or path in GraphWisp and click **"Send to Wisp AI"**, **so that** ChatGPT, Claude, Gemini, or Codex receives a compact, citation-backed brief instead of me uploading raw files.
  - **Acceptance Criteria:**
    - Generates a structured Markdown context pack (selected entities, connecting edges, top verbatim excerpts with `[path:line]` citations) constrained to a configurable token budget (e.g., 1,500 / 4,000 / 8,000 tokens).
    - Delivers directly into Wisp Desktop's active browser tab (`injectToBrowser`) or Codex terminal (`sendPromptToCodexTerminal`), or copies to clipboard.

- **US-4.2 — Wisp Mesh MCP Server (`graph-wisp`)**
  - **As a** developer using Claude Code, Codex, Cursor, or Wisp's Thin Orchestrator, **I want** GraphWisp registered on the Wisp Local MCP Hub (`127.0.0.1:4100/mcp`), **so that** AI agents can query my local knowledge graphs autonomously.
  - **Acceptance Criteria:**
    - Registers automatically in `wispMesh.ts` when GraphWisp's local service starts.
    - Exposes MCP tools: `graphwisp.graphs.list`, `graphwisp.graphs.build`, `graphwisp.query`, `graphwisp.path`, `graphwisp.context_pack`, `graphwisp.curate`.
    - Works seamlessly with `thinOrchestrator.ts` (e.g., *"Find how auth tokens work in my notes and draft a summary doc in InSync"*).

- **US-4.3 — Live "Context Radar" in Wisp Desktop HUD**
  - **As a** user in a meeting or coding session with Wisp Desktop open, **I want** Wisp to quietly show matching GraphWisp nodes/snippets triggered by live transcript keywords or screen captures, **so that** relevant prior notes surface automatically.
  - **Acceptance Criteria:**
    - Opt-in HUD pill/drawer in Wisp Desktop (`Context Radar: ON/OFF`).
    - Debounced queries against active GraphWisp graph(s) every few transcript updates; displays top 3 matching nodes + one-click preview without stealing focus or breaking click-through mode.

---

### Epic 5: Versioning, Diffs & Portability

- **US-5.1 — Graph Snapshots & Temporal Diff**
  - **As a** user, **I want to** see how my project graph changed between two points in time, **so that** I can spot emerging themes, new bridge concepts, or broken document links.
  - **Acceptance Criteria:**
    - Can save named snapshots or compare current graph against previous build.
    - Highlights added/removed nodes, new bridge concepts, and unresolved links (`external_ref` pointing to missing local paths).

- **US-5.2 — Portable Export**
  - **As a** user, **I want to** export graphs or subgraphs to open formats, **so that** my knowledge is never locked in.
  - **Acceptance Criteria:**
    - Export full graph as InSync-compatible JSON (`v1.0`/`v1.1`).
    - Export subgraph/neighborhood as Markdown Map of Content (with `[[wikilinks]]` and citations), Mermaid flowchart, GraphML, or high-res PNG/SVG canvas snapshot.

---

## 4. System Architecture

### 4.1 High-Level Component Diagram

```mermaid
flowchart TB
  subgraph Launcher["Wisp Suite Launcher (Electron Main + React)"]
    WLM["windowManager.ts"]
    MESH["Wisp Local MCP Hub (wispMesh.ts :4100)"]
    ORCH["thinOrchestrator.ts"]
  end

  subgraph GraphWispApp["GraphWisp Studio Window (Electron BrowserWindow)"]
    UI["React 18 + Tailwind UI"]
    CANVAS["WebGL Graph Canvas (Sigma.js + Graphology)"]
    INSP["Evidence & Path Inspector"]
  end

  subgraph GraphEngine["GraphWisp Local Service (Sidecar :4010)"]
    API["Local HTTP + WebSocket API (:4010)"]
    WATCH["Incremental File Watcher (chokidar)"]
    EXT1["Tier-1 Deterministic Extractor (Markdown / Code / PDF / Transcripts)"]
    EXT2["Tier-2 Optional Semantic Enricher (Ollama / OpenAI + Quote Gate)"]
    QUERY["Query, Path & Context-Pack Engine"]
    CURATE["Curation Overlay Engine"]
    DB[("SQLite FTS5 + Embeddings + Graph JSON Store")]
  end

  subgraph SuitePeers["Wisp Suite Peers"]
    WISP["Wisp Desktop HUD (Browser Tabs, Codex, Whisper)"]
    INSYNC["InSync Docs (:4000 / knowledge-graphs/)"]
    PDFW["PDF Wisp (Future OCR/MD Bridge)"]
    AGENTS["External Agents (Claude Code / Codex / Cursor)"]
  end

  UI <-->|HTTP + WS| API
  CANVAS --- UI
  INSP --- UI
  API --> WATCH
  WATCH --> EXT1
  EXT1 --> EXT2
  EXT1 --> DB
  EXT2 --> DB
  CURATE <--> DB
  QUERY <--> DB

  API <-->|Direct API + MCP| MESH
  MESH <--> ORCH
  MESH <--> AGENTS
  WISP <-->|IPC + Context Pack| API
  INSYNC <-->|Shared KG JSON + API| API
  PDFW -.->|Page-indexed MD| EXT1
```

### 4.2 Sidecar Runtime Choice (Architectural Decision)

There are two clean ways to implement the GraphWisp local engine (`:4010`):

1. **Option A — Node/TypeScript Sidecar (Recommended for GraphWisp Engine)**
   - Runs via Electron's embedded Node runtime (`ELECTRON_RUN_AS_NODE=1`, matching how `insync-mcp.cjs` already runs in `electron/insyncBackend.ts` with zero external Python dependency issues).
   - Uses `better-sqlite3` (or `sql.js` / Node built-in `node:sqlite` on Node 22+) for FTS5 + metadata cache, `chokidar` for native macOS FSEvents watching, and a TypeScript port/mirror of `insync-runtime/api/knowledge_graph.py` (note: `knowledge_graph.py` itself states *"mirrors `@insync/shared/knowledge-graph`"* and uses UTF-16 `stable_hash` specifically to match JS!).
   - Shares the exact `v1.0` JSON graph files on disk so Python `insync-runtime` can read/write the same `knowledge-graphs/` directory seamlessly.

2. **Option B — Python Sidecar extending `insync-runtime/api`**
   - Reuses `knowledge_graph.py` directly without porting.
   - **Tradeoff:** Requires a working Python 3 + pip environment (notice `insyncBackend.ts` has to probe 6 Python paths for `import jwt`), whereas a Node sidecar using `ELECTRON_RUN_AS_NODE=1` is 100% self-contained in the packaged macOS DMG and gives native `chokidar` + fast SQLite + WebSocket streaming.

**Recommendation:** **Option A (Embedded Node/TS Sidecar)** running under `ELECTRON_RUN_AS_NODE=1` on `127.0.0.1:4010`, reading/writing the exact `v1.0`/`v1.1` JSON format shared with `insync-runtime/api/knowledge_graph.py`.

---

## 5. Data Model & Schema (`v1.0` → `v1.1`)

GraphWisp guarantees **100% backward compatibility** with `insync-runtime/api/knowledge_graph.py` (`version: "1.0"`). Existing InSync knowledge graphs open in GraphWisp with zero migration, and GraphWisp writes valid core fields (`graphId`, `nodes`, `edges`, `clusters`, `summary`) plus additive `v1.1` metadata.

### 5.1 Node & Edge Types

```typescript
export type GraphNodeType =
  // v1.0 core (InSync compatible)
  | 'folder'
  | 'document'
  | 'section'
  | 'concept'
  | 'entity'
  | 'tag'
  | 'external_ref'
  // v1.1 GraphWisp extensions
  | 'symbol'             // Code function/class/interface from TS/Py/Swift/Rust
  | 'pdf_page'           // Page anchor inside a PDF document
  | 'transcript_segment' // Timestamped Wisp Whisper/SCK segment
  | 'annotation'         // User-authored sticky note / insight node

export type GraphEdgeType =
  // v1.0 core (InSync compatible)
  | 'CONTAINS'
  | 'MENTIONS'
  | 'LINKS_TO'
  | 'CO_OCCURS_WITH'
  | 'SHARES_CONCEPT'
  // v1.1 GraphWisp extensions
  | 'IMPORTS'            // Code/module dependency
  | 'DEFINES'            // File/section defines symbol
  | 'DEPENDS_ON'         // Semantic dependency (Tier-2 LLM or manifest)
  | 'CONTRADICTS'        // Semantic tension flagged by Tier-2 LLM
  | 'RELATES_TO'         // User-curated or general semantic link
```

### 5.2 Provenance & Evidence Anchor Schema

```typescript
export type ProvenanceSource = 'deterministic' | 'llm' | 'user'

export interface EvidenceAnchor {
  documentId: string
  documentPath: string
  documentTitle: string
  excerpt: string            // max 200-300 chars verbatim snippet
  lineStart: number
  lineEnd?: number
  sectionHeading?: string
  // v1.1 extensions
  pageNumber?: number        // for PDFs
  timestampMs?: number       // for Whisper/SCK audio transcripts
  speaker?: 'mic' | 'system' // dual-stream audio attribution
  provenance?: ProvenanceSource
  confidence?: number        // 0.0 - 1.0 (1.0 for deterministic/user)
}
```

### 5.3 Non-Destructive User Curation Overlay

Stored separately at `<graphWispDataDir>/curations/<graphId>.curation.json` and applied as a deterministic post-processing transform before serving to UI or MCP:

```typescript
export interface GraphCurationOverlay {
  graphId: string
  updatedAt: string
  mergedAliases: Array<{
    fromKey: string          // e.g. "k8s"
    toNodeId: string         // e.g. "entity:kubernetes"
    createdAt: string
  }>
  hiddenNodeIds: string[]    // noisy terms suppressed by user
  pinnedNodeIds: string[]    // anchored coordinates or priority hubs
  nodePositions: Record<string, { x: number; y: number }>
  clusterRenames: Record<string, { label: string; color?: string }>
  customNodes: GraphNode[]   // user annotations (provenance: 'user')
  customEdges: GraphEdge[]   // manual links (provenance: 'user')
}
```

### 5.4 Local Storage Layout

```text
~/Library/Application Support/<AppName>/graph-wisp/   (or user-chosen folder)
├── graphwisp.db              # SQLite: file hashes/mtimes, FTS5 index, chunk store, vectors
├── secrets.json              # Local bearer token (0600) for sidecar auth
├── sources.json              # Configured watched folders, InSync links, ignore globs
├── graphs/                   # Portable v1.0 / v1.1 JSON files (symlink/sync-friendly with InSync)
│   ├── index.json
│   └── kg_<hash>.json
├── curations/
│   └── kg_<hash>.curation.json
└── snapshots/
    └── kg_<hash>_<timestamp>.json
```

---

## 6. Extraction, Enrichment & Query Pipeline

```mermaid
flowchart LR
  FILES["Local Files / InSync Docs / PDFs / Transcripts"] --> HASH["Hash & Mtime Check"]
  HASH -->|Unchanged| CACHE["Reuse Parsed Chunks"]
  HASH -->|New / Modified| PARSE["Format Parsers (MD, Code, PDF, Transcript)"]
  PARSE --> REDACT["Secret & PII Filter"]
  REDACT --> T1["Tier-1 Deterministic Extractor (TF-IDF, Links, Entities, Co-occurrence)"]
  T1 --> MERGE["Apply Curation Overlay"]
  MERGE --> GRAPH["Interactive Graph v1.1 + FTS5"]
  PARSE -.->|Opt-in Async| T2["Tier-2 LLM Enricher (Ollama / BYO Key)"]
  T2 --> GATE{"Verbatim Quote Gate"}
  GATE -->|Verified| MERGE
  GATE -->|Unverified| DROP["Discard Unbacked Edge"]
```

### 6.1 Tier-1 Deterministic Pipeline (Default, Offline, <1.5s)
1. **File Discovery & Secret Filtering:** Walks configured roots honoring `.gitignore` / `.graphwispignore`; rejects files matching `_SECRET_FILENAME_TOKENS` (`secret`, `private`, `.key`, `.pem`, `.env`, `local-secrets.json`) and files > 5MB (configurable).
2. **Format-Specific Parsers:**
   - **Markdown / MDX:** YAML frontmatter (`title`, `author`, `tags`, `related`), H1–H6 sections, fenced code symbol scan, `[links]()`, `[[wikilinks]]`, `#tags`.
   - **Source Code (`.ts`, `.tsx`, `.py`, `.swift`, `.rs`, `.go`):** Regex/tree-sitter-lite extraction of top-level `class`, `function`, `interface`, `type`, `struct`, `def` definitions (`DEFINES`) and `import`/`from` edges (`IMPORTS`).
   - **PDFs:** Page-by-page text extraction emitting `pdf_page` anchors (`pageNumber`), or ingesting PDF Wisp Markdown bundles when present.
   - **Wisp Transcripts:** Parses timestamped lines from `transcripts/` into `transcript_segment` chunks (`mic` vs `system` attribution).
3. **Corpus Scoring & Edge Construction:** Exact parity with `knowledge_graph.py` — TF-IDF weighted by structural signal (`title/heading=3.0`, `backtick/identifier=2.2`, `acronym/cap-phrase=1.8`, `body=1.0`), bridge concept boost (`df >= 2`), paragraph co-occurrence (`CO_OCCURS_WITH`), document cosine/Jaccard similarity (`SHARES_CONCEPT`), and connected-component / Louvain community clustering.

### 6.2 Tier-2 Semantic Enrichment (Opt-In, Verifiable)
- **Providers:** Local Ollama (`http://127.0.0.1:11434`, e.g., `qwen2.5:7b` or `llama3.2`) or user's configured OpenAI/Anthropic key.
- **Tasks:**
  1. Extract typed semantic edges (`DEPENDS_ON`, `IMPLEMENTS`, `CONTRADICTS`) between entities already identified in a chunk.
  2. Propose entity alias merges (e.g., `"Wisp Mesh"` ↔ `"wispMesh.ts"`), queued as suggestions for user approval rather than auto-mutating silently.
  3. Generate 1-sentence human-readable summaries for each cluster.
- **Quote-Verification Gate (Anti-Hallucination):** Every LLM-proposed edge must include `{ sourceLabel, targetLabel, edgeType, verbatimQuote }`. The engine normalizes whitespace and checks that `verbatimQuote` is an actual substring of the input chunk; if not, the edge is rejected and logged.

### 6.3 Query & Context-Pack Engine
Extends the 4 existing query modes (`summary`, `search`, `neighbors`, `path`) with a 5th mode built specifically for LLMs:
- `mode: "context_pack"` — Given a query or `nodeIds[]` + `tokenBudget` (default `2500`):
  1. Finds seed nodes via FTS5 + graph score (and cosine vector similarity in Phase 3).
  2. Expands 1–2 hops prioritizing high-weight edges and bridge concepts.
  3. Deduplicates overlapping evidence excerpts and serializes a clean Markdown context block with `[documentPath:lineStart]` citations, stopping cleanly at `tokenBudget`.

---

## 7. UI / UX Design

### 7.1 GraphWisp Studio Window Layout

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ [◉ GraphWisp]  Graph: [Project Architecture ▾]  [+ Index Folder]  [⌘K Search]│
│                 Layout: [Force ▾]  [Path Finder]  [⚡ Send to Wisp AI]  [⚙]  │
├────────────────┬───────────────────────────────────────────┬─────────────────┤
│ SOURCES        │                                           │ INSPECTOR       │
│ ▾ ~/docs       │             ● (Auth Flow)                 │ Node: wispMesh  │
│   ▸ design.md  │            ╱ \                            │ Type: entity    │
│   ▸ api.md     │           ╱   \  MENTIONS                 │ Weight: 0.92    │
│ ▾ InSync Docs  │          ●─────● (wispMesh.ts)            │ Cluster: Hub    │
│                │         ╱       ╲                         │                 │
│ LENSES         │   ●────●         ●───●                    │ CITATIONS (4)   │
│ ☑ Document     │  (PDF)          (MCP)                     │ ┌─────────────┐ │
│ ☑ Concept/Ent  │                                           │ │ wispMesh.ts │ │
│ ☑ Code Symbol  │                                           │ │ L140 · ...  │ │
│ ☐ Folder       │                                           │ │ [Open] [📋] │ │
│ ☐ External Ref │                                           │ └─────────────┘ │
│                │                                           │                 │
│ CLUSTERS (6)   │  [+][-][Fit] [Focus 1-hop] [Mini-map]    │ ACTIONS         │
│ ● MCP Hub (18) │  Status: 412 nodes · 1,190 edges · 0.4s   │ [Merge] [Hide]  │
│ ● Audio (12)   │                                           │ [+ Note] [Pin]  │
└────────────────┴───────────────────────────────────────────┴─────────────────┘
```

### 7.2 Visual Encodings & Interactions
- **Theme:** Matches Wisp's translucent dark/light glass palette (`wisp-glass-card`, `wisp-border`, warm orange/rose GraphWisp accent from `Launcher.tsx`).
- **Node Encoding:**
  - `document` = rounded square / large circle (blue/teal)
  - `concept` / `entity` = circle scaled by corpus weight (orange/amber)
  - `symbol` = diamond/hexagon (violet)
  - `tag` = pill/small dot (emerald)
  - `external_ref` = hollow dashed ring (muted slate; red tint if broken local link!)
- **Edge Encoding:**
  - `LINKS_TO` / `IMPORTS` = solid directed arrow
  - `MENTIONS` / `CONTAINS` = subtle thin line (hidden at macro zoom until hovered/focused)
  - `CO_OCCURS_WITH` / `SHARES_CONCEPT` = soft curved arc
  - `llm`-enriched semantic edges = dashed colored edge with relation label on hover
- **Keyboard Shortcuts (Window-scoped):**
  - `Cmd+K` — Quick jump to any node, document, or cluster
  - `Cmd+P` — Open Path Finder (`From Node` → `To Node`)
  - `Cmd+Shift+E` — Send current selection / ego subgraph to Wisp Desktop active AI tab
  - `F` — Focus 1-hop ego graph on selected node (`Esc` exits focus)
  - `R` — Re-run incremental re-index

---

## 8. Wisp Mesh, MCP & Suite Integration Contracts

### 8.1 Registration in `electron/wispMesh.ts`

GraphWisp registers via `registerHostedApp(...)` alongside `insync-docs`:

```typescript
registerHostedApp({
  id: 'graph-wisp',
  name: 'GraphWisp',
  version: '0.1.0',
  description: 'Local-first, citation-backed knowledge graph over folders, codebases, PDFs, InSync Docs, and transcripts.',
  status: 'running',
  capabilities: ['knowledge-graph', 'semantic-search', 'context-pack', 'path-finding', 'curation'],
  directApi: {
    baseUrl: 'http://127.0.0.1:4010',
    healthPath: '/health',
    headers: { Authorization: `Bearer ${graphWispToken}` },
  },
  mcp: {
    url: 'http://127.0.0.1:4010/mcp',
    headers: { Authorization: `Bearer ${graphWispToken}` },
    transport: 'streamable-http',
  },
})
```

### 8.2 Exposed MCP Tools (`graphwisp.*`)

| Tool Name | Purpose | Key Parameters |
|---|---|---|
| `graphwisp.graphs.list` | List available local knowledge graphs and summaries. | `sourceType?` |
| `graphwisp.graphs.build` | Trigger build/refresh from a local folder path or InSync workspace. | `path`, `name?`, `enrichLlm?` |
| `graphwisp.query` | Search nodes, inspect 1–3 hop neighbors, or get summary hubs. | `graphId`, `mode`, `query?`, `nodeId?`, `depth?`, `nodeTypes?`, `limit?` |
| `graphwisp.path` | Find shortest citation-backed path between two concepts or documents. | `graphId`, `nodeId`, `targetNodeId`, `edgeTypes?` |
| `graphwisp.context_pack` | Return a token-budgeted, `[file:line]`-cited Markdown brief for an LLM. | `graphId`, `query` or `nodeIds`, `tokenBudget?`, `depth?` |
| `graphwisp.curate` | Add an annotation, merge alias, or link two nodes (`provenance: 'user'`). | `graphId`, `action`, `payload` |

### 8.3 Electron IPC & Launcher Additions

- `electron/store.ts`:
  - Expand `installedApps` to include `'graph-wisp': boolean` (and `'pdf-wisp'` when ready).
  - Add `graphWispDataDir: string`, `graphWispEnrichmentProvider: 'none' | 'ollama' | 'openai'`, `graphWispContextRadar: boolean`.
- `electron/main.ts` / `electron/preload.ts`:
  - `launcher:launch-graphwisp`, `launcher:close-graphwisp`, `launcher:graphwisp-status`
  - `graphwisp:send-to-ai` — receives a `context_pack` Markdown payload and forwards via `injectToBrowser(mainWindow, text)` or `sendPromptToCodexTerminal(text)`.
- `renderer/components/Launcher.tsx`:
  - Promote `graph-wisp` card from `Coming Soon` to `Installed` / `Running` with Launch, Open Folder, and Mesh MCP status badges.

---

## 9. Security, Privacy & Performance Targets

### Security & Privacy
- **Loopback-only binding:** Sidecar HTTP/MCP binds strictly to `127.0.0.1:4010` with a per-install random bearer token (`0600` file permissions, matching `wispMesh.ts` and `insyncBackend.ts`).
- **Path traversal & symlink containment:** Canonicalize all source paths (`fs.realpathSync`) and verify every read stays within user-authorized source roots.
- **Secret exclusion:** Automatically skip `.env*`, `*.pem`, `*.key`, `id_rsa*`, `local-secrets.json`, `wisp-mesh-secrets.json`, and redact token-like fields before storing excerpts.
- **Explicit cloud opt-in:** Tier-2 cloud API calls are off by default; when enabled, show a persistent indicator in the GraphWisp header (`Cloud Enrichment: Active`).

### Performance Budgets (Target on Apple Silicon Mac)
| Metric | Target |
|---|---|
| Cold launch to interactive canvas | < 800 ms |
| Deterministic index of 500 Markdown files (~2 MB text) | < 1.5 s |
| Incremental single-file update | < 120 ms |
| Query (`search` / `neighbors` / `path`) latency | < 30 ms |
| Canvas render framerate (2,000 nodes / 6,000 edges) | 60 fps (WebGL) |
| Idle sidecar RAM footprint | < 150 MB |

---

## 10. Phased Delivery Roadmap

### Phase 1 — MVP: Local Corpus to Interactive Canvas
- Scaffold `electron/graphWispApp.ts` + `electron/graphWispBackend.ts` (Node sidecar on `:4010`).
- Implement TypeScript Tier-1 deterministic indexer + SQLite cache matching `knowledge_graph.py` `v1.0` schema.
- Build GraphWisp React window: Source picker, Sigma.js/WebGL canvas, Cluster/Type lenses, Evidence Inspector with `Reveal in Finder` / `Open File`, and Path Finder.
- Register `graph-wisp` in `wispMesh.ts` (`graphwisp.graphs.list`, `graphwisp.query`, `graphwisp.path`, `graphwisp.context_pack`) and update `Launcher.tsx`.

### Phase 2 — Live Watch, Curation & Wisp Desktop Bridge
- Add `chokidar` incremental file watcher + `.graphwispignore` support.
- Add non-destructive `GraphCurationOverlay` (merge aliases, hide noisy concepts, pin positions, custom notes/edges).
- Add code symbol parser (`.ts`, `.py`, `.swift`, `.rs`) and local PDF page-anchor extractor.
- Wire **"Send Subgraph to Wisp AI / Codex"** (`graphwisp:send-to-ai`) + broken-link detector + InSync Docs live workspace sync.

### Phase 3 — Semantic Enrichment, Embeddings & Context Radar
- Add opt-in Tier-2 LLM enrichment (Ollama local + BYO OpenAI/Anthropic) with strict **Verbatim Quote Gate**.
- Add local vector embeddings (`all-MiniLM` / Ollama embed) for hybrid semantic + graph retrieval.
- Add **Context Radar** drawer in Wisp Desktop HUD synced with live `whisper.cpp` transcripts and screenshot analyses.
- Add Graph Snapshots, Temporal Diff view, and Markdown MOC / Mermaid / GraphML export.

---

## 11. Open Design Decisions for Ideation

1. **Primary Index Target for MVP:** Should Phase 1 optimize first for **Markdown/Notes + InSync Docs**, **Codebases (repo architecture graphs)**, or **Mixed Project Folders** (docs + code + PDFs together)?
2. **Graph Rendering Library:** **Sigma.js + Graphology** (crisp, fast 2D WebGL, great for large label-heavy graphs and ForceAtlas2) vs **react-force-graph-2d / 3d** vs **React Flow** (best for small <150-node structured diagrams, struggles at >500 nodes)?
3. **Sidecar Runtime:** Self-contained **Node/TS sidecar** (`ELECTRON_RUN_AS_NODE=1`) sharing JSON files with `insync-runtime`, or extending the existing **Python `insync-runtime/api`** server?
4. **Windowing Model:** Dedicated standalone window from Launcher (like InSync Docs) vs also embedding a compact **Graph tab** directly inside Wisp Desktop's floating overlay (next to ChatGPT / Claude / Codex)?
5. **Default Tier-2 Enricher:** Prioritize **Ollama local models** first or **Wisp's existing OpenAI API key** (`store.get('apiKey')`) first?
