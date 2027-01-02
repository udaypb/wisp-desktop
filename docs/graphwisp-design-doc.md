# GraphWisp — Product & Engineering Design Document

> **Status:** Implemented (`main`)  
> **Suite:** Wisp Desktop · InSync Docs · WispCheck · Office Export · **GraphWisp**  
> **Platform:** macOS (Electron + TypeScript + React + InSync Python API)  
> **Core Principle:** 100% local-first, citation-backed, zero vector stores, domain-agnostic dynamic categories, and 4K-context-window LLM traversable via Karpathy-style Markdown Wikis + Sharded Bloom Filters.

---

## 1. Executive Summary & Vision

**GraphWisp** (`graph-wisp`) is the local knowledge graph engine, **Karpathy-style compiled Markdown Wiki**, and **4K-safe LLM traversal harness** inside the Wisp Suite. It converts any local folder, Markdown vault, codebase, PDF, or **InSync Docs workspace** into a citation-backed, dynamically categorized, chunked, and Bloom-indexed knowledge graph on disk.

Instead of relying on clunky vector stores or laggy DOM-SVG graph viewers:
1. **Zero Vector Store — Markdown + Sharded Bloom Directory:** Every indexed workspace compiles into linked Markdown (`index.md`, append-only `log.md`, `categories/*.md`, `clusters/*.md`, `sources/*.md`, `concepts/*.md`) paired with a multi-tier **Bloom Filter directory** (`bloom-index.json` + `chunks/shard_NNNN.json`).
2. **Dynamic On-the-Fly Categories (Domain-Agnostic):** Categories are never assumed from a static taxonomy. GraphWisp induces emergent domain categories directly from each collection—across biotech/CRISPR, product management/OKRs, legal compliance, distributed systems, or engineering notes.
3. **Chunked & 4K-Context Safe (`100k–200k+` Doc Design):** Documents are split into semantic chunks with compressed summaries and 256-bit Bloom signatures. A small `4096`-token local LLM traverses arbitrarily large corpora via `bloom_probe`, `graph_traverse`, `chunk_read` (with deterministic token compression), and paginated `wiki_browse`, without ever ingesting raw full files.
4. **Fluid HTML5 `<canvas>` Studio Everywhere:** Runs both standalone (`Launcher -> GraphWisp Studio`) and injected directly into InSync's `/dashboard/knowledge-graph` (`electron/graphWispInsyncAddon.ts`), hiding InSync's laggy `<svg>` DOM view (`html.gw-active`) while preserving InSync's navigation shell, themes, and MCP agent access controls.
5. **Every Line Cited (`[path:lineStart]`):** Deterministic and optional AI-enriched edges (`CONTRADICTS`, `DEPENDS_ON`, `RELATES_TO`) carry verbatim excerpts gated by substring verification.

### 1.1 Integration Across the Wisp Ecosystem

| Component | File(s) | Role in GraphWisp |
|---|---|---|
| **Bloom, Chunker & Dynamic Category Engine** | [electron/graphWispBloom.ts](file:///Users/udaypb/Documents/ghost%20assist/electron/graphWispBloom.ts), [insync-runtime/api/knowledge_graph_bloom.py](file:///Users/udaypb/Documents/ghost%20assist/insync-runtime/api/knowledge_graph_bloom.py) | Double-hashed FNV-1a/mix Bloom filters, heading/paragraph chunker, domain-agnostic TF-IDF centroid category induction, and deterministic token compressor. |
| **Core Graph Engine & Storage** | [electron/graphWispEngine.ts](file:///Users/udaypb/Documents/ghost%20assist/electron/graphWispEngine.ts), [insync-runtime/api/knowledge_graph.py](file:///Users/udaypb/Documents/ghost%20assist/insync-runtime/api/knowledge_graph.py) | Tier-1 deterministic extraction (`v1.0` + `chunk` / `category` extensions), curation overlays, BFS shortest-path, `context_pack`, Mermaid/MOC export, and secret exclusion. |
| **Karpathy Markdown Wiki Compiler** | [electron/graphWispWiki.ts](file:///Users/udaypb/Documents/ghost%20assist/electron/graphWispWiki.ts) | Compiles `index.md`, `log.md`, `categories/*.md`, `clusters/*.md`, `sources/*.md`, `concepts/*.md`, plus `bloom-index.json`, `chunks/*.json`, Bloom probing, compressed chunk reads, and paginated browsing. |
| **4K Local LLM Traversal Harness** | [electron/graphWispHarness.ts](file:///Users/udaypb/Documents/ghost%20assist/electron/graphWispHarness.ts) | Tool loop (`bloom_probe`, `graph_traverse`, `chunk_read`, `wiki_browse`) enforcing `contextWindowTokens - responseReserveTokens` via rolling Evidence Scratchpad compaction + offline fallback. |
| **WispMesh & Electron App Service** | [electron/graphWispApp.ts](file:///Users/udaypb/Documents/ghost%20assist/electron/graphWispApp.ts), [electron/main.ts](file:///Users/udaypb/Documents/ghost%20assist/electron/main.ts), [electron/preload.ts](file:///Users/udaypb/Documents/ghost%20assist/electron/preload.ts), [electron/preload.cts](file:///Users/udaypb/Documents/ghost%20assist/electron/preload.cts) | Registers `graph-wisp` tools in `wispMesh.ts` (`:4100/mcp`), watches local folders, compiles wikis, and bridges two-way `syncGraphToInsync`. |
| **Standalone Canvas Studio UI** | [renderer/components/GraphWisp.tsx](file:///Users/udaypb/Documents/ghost%20assist/renderer/components/GraphWisp.tsx), [renderer/components/GraphCanvas.tsx](file:///Users/udaypb/Documents/ghost%20assist/renderer/components/GraphCanvas.tsx) | 60fps Retina HTML5 `<canvas>` Studio with Force/Hierarchy/Radial layouts, Dynamic Categories, Wiki mode, Path Finder, Curation, Bloom Probe, and Ask 4K controls. |
| **InSync Knowledge Graph Replacement** | [electron/graphWispInsyncAddon.ts](file:///Users/udaypb/Documents/ghost%20assist/electron/graphWispInsyncAddon.ts), [electron/insyncApp.ts](file:///Users/udaypb/Documents/ghost%20assist/electron/insyncApp.ts) | Injects `/_graphwisp/addon.js` into InSync, replacing `.kgStudioMain` on `/dashboard/knowledge-graph` with the fluid Canvas + Wiki + Bloom 4K + MCP Inspector UI. |
| **InSync Backend Auto-Graphing** | [insync-runtime/api/main.py](file:///Users/udaypb/Documents/ghost%20assist/insync-runtime/api/main.py) | Automatically builds/refreshes `kg_ws_<hash>` on doc create, markdown commit, agent writes, proposal accepts, moves, patches, and deletes + serves `/bloom-probe`, `/chunks/read`, `/categories`, and `/wiki`. |

---

## 2. Design Principles & Scope

### Principles
- **Citation or it didn't happen:** Every node, edge, chunk, and wiki entry maps back to concrete source evidence (`documentPath`, `lineStart`, `lineEnd`, `excerpt`, optional `pageNumber`).
- **Zero vector stores, pure Markdown + Bloom:** Vector DBs lag on incremental document edits and blow memory/ops complexity. Compiled Markdown + bitwise Bloom filters stay human-readable, diffable, fast to prune (`O(categories + matched shards)`), and trivially inspectable.
- **No hardcoded domain taxonomies:** Dynamic category induction adapts to science, biotech, product management, finance, legal, or mixed codebases on the fly.
- **4K-model first:** Small local models (e.g., 3B–7B models in Ollama / llama.cpp with a 4096-token context) must never receive raw full files or unbounded document lists. Every harness tool caps and compresses its payload.
- **Non-destructive user curation:** Aliases, hidden terms, pinned coordinates, custom notes, and custom edges live in separate curation overlays (`curations/<graphId>.curation.json`).
- **Privacy & secret exclusion:** Automatically excludes `.env`, `*.pem`, `*.key`, `id_rsa*`, `local-secrets.json`, and redacts sensitive tokens.

### Non-Goals
- Multi-tenant cloud vector hosting or background external telemetry.
- Unverified LLM edge hallucination (LLM-proposed edges must pass a verbatim quote gate).

---

## 3. Core Capabilities & User Flows

### 3.1 Semantic Chunking & Graph Modeling
- Each ingested document is split by [chunkDocumentContent](file:///Users/udaypb/Documents/ghost%20assist/electron/graphWispBloom.ts) / [chunk_document_content](file:///Users/udaypb/Documents/ghost%20assist/insync-runtime/api/knowledge_graph_bloom.py) along Markdown headings (`#`–`####`) and blank-line paragraph breaks into bounded chunks (`target ~220 tokens`, `max ~380 tokens`).
- Chunks carry: `id` (`chunk:<docId>:<idx>`), `lineStart..lineEnd`, `sectionHeading`, `tokenCount`, compressed 1–2 line `summary`, top `keyTerms`, `categoryIds`, sequential pointers (`prevChunkId`, `nextChunkId`), and a **256-bit Bloom signature**.
- Bounded graphs (`<= 320` total chunks) materialize `chunk` nodes (`CONTAINS`, `NEXT_CHUNK`) directly in `graph.nodes`; larger corpora (`100k–200k` docs) keep the visual canvas fast by persisting all chunks in sharded `chunks/shard_NNNN.json` files addressable via `bloom-index.json`.

### 3.2 Domain-Agnostic Dynamic Category Induction
- Built in [induceDynamicCategories](file:///Users/udaypb/Documents/ghost%20assist/electron/graphWispBloom.ts) and [induce_dynamic_categories](file:///Users/udaypb/Documents/ghost%20assist/insync-runtime/api/knowledge_graph_bloom.py):
  1. Reads explicit YAML frontmatter (`category`, `categories`, `domain`, `topic`, `area`) when authors declare it.
  2. Builds L2-normalized TF-IDF document vectors and runs sparse single-pass cosine leader clustering (threshold `0.22`, capped `48`-term centroids for `O(N)` scaling) boosted by non-generic directory names (skipping `docs`, `notes`, `src`, etc.).
  3. Synthesizes readable category labels from top discriminative terms (`DynamicCategorySummary`), computes category-level **2048-bit Bloom filters**, links docs via `CATEGORIZED_AS` (`weight: 0.55`, keeping shorter `LINKS_TO`/`IMPORTS` paths intact), and links cross-category concept hubs via `RELATED_CATEGORY`.
  4. Compiles dedicated Markdown hub pages under `categories/<slug>.md` with links to all member sources, concepts, and peer categories.

### 3.3 Sharded Bloom Filter Index & Pruning
- [buildBloomDirectoryIndex](file:///Users/udaypb/Documents/ghost%20assist/electron/graphWispBloom.ts) groups chunks by primary category into bounded shard blocks (`default 64 chunks/shard`):
  - **Tier 1 (Category Filter — 2048 bits, `k = 4`):** Prunes entire topic realms in microseconds.
  - **Tier 2 (Shard Block Filter — 2048 bits, `k = 4`):** Skips non-matching chunk shard files without touching disk (`shards/shard_NNNN.json`).
  - **Tier 3 (Chunk Signature — 256 bits, `k = 4`):** Filters candidate chunks using stemmed unigrams, split camelCase/snake_case/hyphenated terms (so `CRISPR-Cas9` matches `crispr`, `cas9`, and `crispr-cas9`), bigrams, and path tokens, suppressing false positives via key-term/summary scoring.
- Query predicate matching evaluates each user query term as `any(bloomHas(surface), bloomHas(stem))` so `matchMode: 'all'` handles singular/plural and inflectional variation cleanly.

### 3.4 4K-Context Local LLM Traversal Harness & Token Compression
- Implemented in [runLocalGraphRagLoop](file:///Users/udaypb/Documents/ghost%20assist/electron/graphWispHarness.ts):
  - **Hard 4K Envelope:** Configurable `contextWindowTokens` (default `4096`) minus `responseReserveTokens` (`768`) enforces `promptBudgetTokens = 3328` before every `/chat/completions` request (`compactMessagesToBudget`).
  - **Rolling Evidence Scratchpad:** Older `assistant(tool_call)` + `tool(result)` turns are folded into a dense, citation-anchored **Evidence Scratchpad** appended to the system prompt (`[path:Lstart-Lend] compressed fact`), allowing multi-hop traversal across arbitrarily large graphs without overflowing 4K tokens.
  - **Tool Suite Exposed to the 4K Model:**
    - `bloom_probe` — O(1) per-shard Bloom pruning returning matched categories, top chunk IDs, compressed 1-line teasers, and `pruneRatio`.
    - `graph_traverse` — 1–2 hop neighbor expansion over `category`, `document`, `concept`, and `chunk` nodes within a `~360`-token budget.
    - `chunk_read` — Streams one sharded chunk through `compressMarkdownChunk` (keeping headings, numbers, citations, and query-matching lines while shedding filler words) within `~240` tokens.
    - `wiki_browse` — Paginated reader (`offset`, `limit`, `tokenBudget ~360`) over `index.md` and `categories/*.md`.

### 3.5 InSync Backend Automatic Graph Conversion
- In [insync-runtime/api/main.py](file:///Users/udaypb/Documents/ghost%20assist/insync-runtime/api/main.py), `_auto_sync_workspace_graph(workspace_id, reason)` automatically converts and refreshes workspace documents into `kg_ws_<hash>` (complete with dynamic categories, chunks, Bloom directory, and Markdown wiki) across:
  - `POST /api/documents`
  - `POST /api/documents/{id}/markdown` & `/markdown/commit`
  - `POST /api/documents/{id}/agent-rewrite`, `/agent-blocks/by-id/{blockId}/edit`, `/agent-blocks`
  - `POST /api/documents/{id}/proposals/{proposalId}/accept`
  - `PATCH /api/documents/{id}`, `PATCH /api/documents/{id}/move`
  - `_delete_workspace_resources` (`DELETE /api/documents/{id}`, folder deletes, bulk deletes) & bulk import (`bulk_import.py`).

### 3.6 Fluid InSync UI Studio (`/dashboard/knowledge-graph`)
- Replaces the legacy SVG view (which hung React via per-node SVG DOM nodes and pointer-move re-diffs) via [electron/graphWispInsyncAddon.ts](file:///Users/udaypb/Documents/ghost%20assist/electron/graphWispInsyncAddon.ts):
  - **Retina HTML5 `<canvas>` Renderer:** Force / Hierarchy / Radial layouts, pan & zoom-to-cursor, node drag pinning, 1-hop Ego Focus, Shortest Path Finder, and light/dark theme syncing.
  - **Dynamic Categories Rail & Node Lenses:** Filter canvas/probes by emergent categories or toggle `'category'`, `'document'`, `'concept'`, `'entity'`, `'symbol'`, `'section'`, `'chunk'`, `'tag'`, `'annotation'`.
  - **Karpathy Wiki Mode:** Formatted Markdown reader with frontmatter badge cards, inline code/bold styling, clickable `[[wikilinks]]`, and lexical grep.
  - **Inspector Tabs:** `Citations` · `Bloom · 4K LLM` (interactive Bloom probe + compressed chunk viewer + 4K harness runner) · `MCP` (grant/revoke AI agent permissions via `/api/connector/v1/grants`).

---

## 4. System Architecture

```mermaid
flowchart TB
  subgraph ClientUI["UI Surfaces"]
    IN_UI["InSync /dashboard/knowledge-graph\n(/_graphwisp/addon.js HTML5 Canvas + Wiki)"]
    GW_UI["Standalone GraphWisp Studio\n(GraphWisp.tsx + GraphCanvas.tsx)"]
  end

  subgraph TSRuntime["Electron Main Process (TypeScript)"]
    ENG["graphWispEngine.ts\nDeterministic Extractor + Curations"]
    BLM["graphWispBloom.ts\nDynamic Categories + Chunker + Bloom"]
    WIK["graphWispWiki.ts\nKarpathy Wiki + Sharded Chunks"]
    HRN["graphWispHarness.ts\n4K-Context Local LLM Traversal"]
    MESH["WispMesh (:4100/mcp) + IPC"]
  end

  subgraph PyBackend["InSync Runtime API (:4000)"]
    MAIN["main.py\n_auto_sync_workspace_graph + HTTP/MCP Routes"]
    PY_KG["knowledge_graph.py + knowledge_graph_bloom.py"]
    DB[("Local JSON / Dynamo + knowledge-graphs/<graphId>/")]
  end

  subgraph LocalLLM["Local / External Models"]
    OLLAMA["Ollama / llama.cpp (:11434/v1)\n4K Context Budget <= 3328 prompt tok"]
  end

  IN_UI <-->|"/_graphwisp/api/*"| MESH
  GW_UI <-->|"IPC graphwisp:*"| MESH
  MESH --- ENG
  ENG --- BLM
  ENG --- WIK
  HRN --- BLM
  HRN --- WIK
  HRN <-->|"bloom_probe / chunk_read"| OLLAMA
  MAIN --- PY_KG
  PY_KG --- DB
  MESH <-->|"sync_insync / /api/connector/v1/*"| MAIN
```

---

## 5. Data Model & On-Disk Layout

### 5.1 Extended Schema (`v1.0` Compatible)

```typescript
export type GraphNodeType =
  | 'folder' | 'document' | 'section' | 'chunk' | 'category'
  | 'concept' | 'entity' | 'tag' | 'external_ref' | 'symbol' | 'annotation'

export type GraphEdgeType =
  | 'CONTAINS' | 'NEXT_CHUNK' | 'CATEGORIZED_AS' | 'RELATED_CATEGORY'
  | 'MENTIONS' | 'LINKS_TO' | 'CO_OCCURS_WITH' | 'SHARES_CONCEPT'
  | 'IMPORTS' | 'DEFINES' | 'DEPENDS_ON' | 'CONTRADICTS' | 'RELATES_TO'
```

### 5.2 Storage Layout (GraphWisp & InSync Backend Parity)

```text
<graphWispDataDir>/                (or <insyncDataDir>/knowledge-graphs/<graphId>/)
├── graphs/
│   ├── index.json
│   └── <graphId>.json             # Graph metadata, nodes, edges, clusters, categories[]
├── curations/
│   └── <graphId>.curation.json    # Non-destructive aliases, hidden/pinned nodes, custom notes
└── wikis/<graphId>/               # Compiled Karpathy Wiki + Bloom directory
    ├── index.md                   # Bounded master hub (categories, bridges, top sources)
    ├── log.md                     # Append-only ingestion/curation changelog
    ├── bloom-index.json           # Category filters + shard filters + compact chunkMeta
    ├── categories/<slug>.md       # Dynamically induced domain hubs
    ├── clusters/<slug>.md
    ├── sources/<slug>.md
    ├── concepts/<slug>.md
    └── chunks/shard_0000.json ... # Sharded chunk payloads (streamed individually on read)
```

---

## 6. WispMesh, InSync Connector & HTTP APIs

### 6.1 WispMesh MCP Tools (`graph-wisp`)
- `graphwisp.graphs.list` / `graphwisp.graphs.build`
- `graphwisp.query` (`summary`, `search`, `neighbors`, `path`, `context_pack`)
- `graphwisp.context_pack` / `graphwisp.curate`
- `graphwisp.categories.list` — list dynamically induced categories
- `graphwisp.bloom_probe` — multi-tier Bloom shard probe
- `graphwisp.chunk_read` — single sharded chunk read + deterministic token compression
- `graphwisp.wiki.list` / `graphwisp.wiki.read` / `graphwisp.wiki.browse` / `graphwisp.wiki.grep`
- `graphwisp.local_llm_ask` — run the 4K-context traversal loop with rolling Evidence Scratchpad
- `graphwisp.sync_insync` — publish graph + Karpathy Markdown wiki into InSync Docs

### 6.2 InSync Backend Endpoints (`insync-runtime/api/main.py`)
- Human/Workspace endpoints:
  - `GET /api/knowledge-graphs/{graphId}/categories`
  - `POST /api/knowledge-graphs/{graphId}/bloom-probe`
  - `POST /api/knowledge-graphs/{graphId}/chunks/read`
  - `POST /api/knowledge-graphs/{graphId}/wiki`
- Authorized AI Agent Connector endpoints (`/api/connector/v1/knowledge-graphs/{graphId}/...`):
  - `GET .../categories`, `POST .../query`, `POST .../bloom-probe`, `POST .../chunks/read`

---

## 7. Verification Status & Known Follow-Ups

### Verified Behavior
- **TypeScript + Vite Build & Node Contract Suite** (`npm run build && node --test tests/*.test.mjs`): `28/28` tests passing, covering preload parity, WispMesh/ThinOrchestrator, GraphWisp extraction/curations, Karpathy Wiki compilation/grep, multi-domain dynamic categories (`CRISPR`, `OKRs`, `Raft`), 5,000-chunk sharded Bloom pruning (`>= 90%` prune ratio), 4K prompt ceiling enforcement (`maxPromptTokensObserved <= 3328`), and `/_graphwisp/*` add-on serving + valid IIFE JS syntax.
- **Python Backend (`insync-runtime/api`):** `py_compile` clean + integration run with `JsonDatabaseAdapter` and `_auto_sync_workspace_graph` verifying multi-domain categories, live document-edit graph synchronization, Bloom probing, compressed chunk reads, and paginated wiki reads.
- **Playwright Live UI Verification:** Verified `/dashboard/knowledge-graph/` renders `#gw-insync-studio` on canvas with `.kgStudioMain` hidden, Force/Hierarchy/Radial layouts, Path Finder, formatted Wiki mode (`index.md`, `[[wikilinks]]`), Dynamic Categories filtering, Bloom Probe, compressed chunk viewing, and Ask 4K traversal.

### Planned Hardening Follow-Ups
1. **True Incremental Per-Doc Shard Mutation in Python `_auto_sync_workspace_graph`:** Currently `_auto_sync_workspace_graph` re-collects active workspace documents from `db.get_documents(workspace_id)` on mutation; upgrading this path to patch only the modified document's chunks/category shards on disk keeps single-document save latency constant (`O(doc)`) as workspaces scale toward 100k–200k docs.
2. **100k–200k Physical Corpus Benchmark & Live Ollama E2E:** Run end-to-end latency/memory benchmarks on 100k+ on-disk Markdown files and against a live local Ollama 4K-context model (`qwen2.5:3b` / `llama3.2:3b`).
3. **Wisp Desktop HUD Context Radar:** Surface live transcript/screen-triggered GraphWisp hints inside the floating HUD overlay.
