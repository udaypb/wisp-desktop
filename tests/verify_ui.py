#!/usr/bin/env python3
"""
Black-box Playwright UI, layout, contrast, responsiveness, and interaction
verification suite for Wisp Suite (?view=launcher and ?view=wisp).

Runs against the built `dist/` bundle served over a local HTTP server with a
faithful `window.wisp` preload shim. Collects all check results without
fail-fast so Gate 1 / Gate 2 always receive full coverage, latency metrics,
contrast measurements, and screenshots across every view, modal, popover,
and color scheme.

Usage:
  /Users/udaypb/anaconda3/bin/python tests/verify_ui.py
  SCREENSHOT_DIR=/tmp/wisp-shots /Users/udaypb/anaconda3/bin/python tests/verify_ui.py
"""

from __future__ import annotations

import functools
import http.server
import json
import os
import re
import socketserver
import sys
import tempfile
import threading
import time
from pathlib import Path
from typing import Any

from playwright.sync_api import Page, sync_playwright

ROOT_DIR = Path(__file__).resolve().parent.parent
DIST_DIR = ROOT_DIR / "dist"
SCREENSHOT_DIR = Path(
    os.environ.get("SCREENSHOT_DIR") or os.path.join(tempfile.gettempdir(), "wisp-ui-screenshots")
)

LAUNCHER_VIEWPORTS = [
    ("min", 900, 580),
    ("default", 1080, 680),
    ("resized", 1440, 900),
]

WISP_VIEWPORTS = [
    ("min", 420, 560),
    ("default", 440, 680),
    ("resized", 760, 820),
]


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        pass


def start_dist_server() -> tuple[socketserver.TCPServer, int]:
    if not (DIST_DIR / "index.html").exists():
        raise RuntimeError(f"Built dist/index.html not found at {DIST_DIR}. Run `npm run build` first.")
    handler = functools.partial(QuietHandler, directory=str(DIST_DIR))
    socketserver.TCPServer.allow_reuse_address = True
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, port


def build_wisp_shim_script(initial_needs_profile: bool = False) -> str:
    return f"""
(() => {{
  const calls = [];
  const listeners = new Map();
  let settings = {{
    apiKey: 'sk-test-1234567890abcdef',
    opacity: 1,
    defaultService: 'chatgpt',
    audioMethod: 'native',
    visionModel: 'gpt-4o',
    customVisionPrompt: 'Analyze screen concisely.',
    autoSendToBrowser: true,
    customProviders: [],
    splitProviders: ['chatgpt', 'gemini'],
    userName: {json.dumps('' if initial_needs_profile else 'Uday')},
  }};
  let wispRunning = false;
  let insyncRunning = false;
  let insyncMode = 'bundled';
  let backendStatus = {{
    running: true,
    dataDir: '/Users/udaypb/Documents/InSyncWorkspace',
    mcpUrl: 'http://127.0.0.1:4002/mcp',
    token: 'wisp-local-token-abc123',
    needsProfileSetup: {json.dumps(initial_needs_profile)},
    api: {{ running: true, port: 4000, error: null }},
    sync: {{ running: true, port: 4001, error: null }},
    mcp: {{ running: true, port: 4002, error: null }},
  }};
  let graphWispRunning = false;
  const mockGraph = {{
    version: '1.0',
    graphId: 'kg_demo1234',
    workspaceId: 'local-graphwisp',
    name: 'Wisp Notes',
    rootPathLabel: '/Users/udaypb/Documents/Notes',
    sourceType: 'local_folder',
    sourcePaths: ['/Users/udaypb/Documents/Notes'],
    sourceDocumentIds: ['file:1', 'file:2'],
    createdAt: '2026-12-28T00:00:00.000Z',
    updatedAt: '2026-12-28T00:00:00.000Z',
    buildDurationMs: 42,
    summary: {{
      documentCount: 2,
      folderCount: 1,
      nodeCount: 4,
      edgeCount: 3,
      topConcepts: [{{ id: 'concept:wisp mesh', label: 'Wisp Mesh', score: 3.2, documentCount: 2 }}],
      bridgeConcepts: [{{ id: 'concept:wisp mesh', label: 'Wisp Mesh', documentCount: 2 }}],
    }},
    nodes: [
      {{
        id: 'doc:file:1',
        label: 'Architecture Overview',
        canonicalKey: 'architecture.md',
        type: 'document',
        weight: 0.85,
        degree: 2,
        clusterId: 'cluster_1',
        metadata: {{ path: 'architecture.md', absolutePath: '/Users/udaypb/Documents/Notes/architecture.md' }},
        evidence: [{{ documentId: 'file:1', documentPath: 'architecture.md', documentTitle: 'Architecture Overview', excerpt: 'Wisp Mesh routes tools across local apps.', lineStart: 4 }}],
      }},
      {{
        id: 'doc:file:2',
        label: 'Auth Spec',
        canonicalKey: 'auth.md',
        type: 'document',
        weight: 0.85,
        degree: 2,
        clusterId: 'cluster_1',
        metadata: {{ path: 'auth.md', absolutePath: '/Users/udaypb/Documents/Notes/auth.md' }},
        evidence: [{{ documentId: 'file:2', documentPath: 'auth.md', documentTitle: 'Auth Spec', excerpt: 'Bearer token protects Wisp Mesh endpoints.', lineStart: 2 }}],
      }},
      {{
        id: 'concept:wisp mesh',
        label: 'Wisp Mesh',
        canonicalKey: 'wisp mesh',
        type: 'concept',
        weight: 0.92,
        degree: 2,
        clusterId: 'cluster_1',
        metadata: {{ documentCount: 2 }},
        evidence: [{{ documentId: 'file:1', documentPath: 'architecture.md', documentTitle: 'Architecture Overview', excerpt: 'Wisp Mesh routes tools across local apps.', lineStart: 4 }}],
      }},
      {{
        id: 'tag:local',
        label: '#local',
        canonicalKey: 'local',
        type: 'tag',
        weight: 0.65,
        degree: 1,
        clusterId: 'cluster_1',
        evidence: [{{ documentId: 'file:2', documentPath: 'auth.md', documentTitle: 'Auth Spec', excerpt: '#local security', lineStart: 3 }}],
      }},
    ],
    edges: [
      {{ id: 'edge:MENTIONS:doc:file:1->concept:wisp mesh', source: 'doc:file:1', target: 'concept:wisp mesh', type: 'MENTIONS', weight: 0.9, evidence: [] }},
      {{ id: 'edge:MENTIONS:doc:file:2->concept:wisp mesh', source: 'doc:file:2', target: 'concept:wisp mesh', type: 'MENTIONS', weight: 0.85, evidence: [] }},
      {{ id: 'edge:MENTIONS:doc:file:2->tag:local', source: 'doc:file:2', target: 'tag:local', type: 'MENTIONS', weight: 0.75, evidence: [] }},
    ],
    clusters: [{{ id: 'cluster_1', label: 'Wisp Mesh', nodeIds: ['doc:file:1', 'doc:file:2', 'concept:wisp mesh', 'tag:local'], topConcepts: ['Wisp Mesh'] }}],
  }};

  const record = (method, args) => {{
    calls.push({{ method, args, at: performance.now() }});
  }};

  const emit = (event, ...args) => {{
    const set = listeners.get(event);
    if (!set) return;
    for (const cb of [...set]) cb(...args);
  }};

  const EVENT_ALIASES = {{
    'whisper-transcript': 'transcript-update',
    'codex-output': 'codex:chunk',
    'codex-status': 'codex:exit',
  }};

  window.__wispCalls = calls;
  window.__resetWispCalls = () => {{ calls.length = 0; }};
  window.__emitWispEvent = (event, ...args) => {{
    emit(event, ...args);
    if (EVENT_ALIASES[event]) emit(EVENT_ALIASES[event], ...args);
  }};

  try {{
    Object.defineProperty(navigator, 'clipboard', {{
      value: {{
        writeText: (text) => {{
          record('clipboard.writeText', [text]);
          return Promise.resolve();
        }},
      }},
      configurable: true,
    }});
  }} catch {{}}

  window.wisp = {{
    getSettings: async () => {{
      record('getSettings', []);
      return {{ ...settings }};
    }},
    updateSettings: async (patch) => {{
      record('updateSettings', [patch]);
      settings = {{ ...settings, ...patch }};
      if (patch && typeof patch.userName === 'string' && patch.userName.trim()) {{
        backendStatus = {{ ...backendStatus, needsProfileSetup: false }};
      }}
      return {{ ...settings }};
    }},
    openService: async (service) => {{
      record('openService', [service]);
      settings = {{ ...settings, defaultService: service }};
    }},
    openLocalhost: async (url) => {{
      record('openLocalhost', [url]);
    }},
    setBrowserVisible: async (visible) => {{
      record('setBrowserVisible', [visible]);
    }},
    syncBrowserBounds: async (bounds) => {{
      record('syncBrowserBounds', [bounds]);
    }},
    setSplitMode: async (enabled, providers) => {{
      record('setSplitMode', [enabled, providers]);
    }},
    addCustomProvider: async (label, url) => {{
      record('addCustomProvider', [label, url]);
      const id = 'custom-' + ((settings.customProviders?.length ?? 0) + 1);
      const customProviders = [...(settings.customProviders ?? []), {{ id, label, url }}];
      settings = {{ ...settings, customProviders, defaultService: id }};
      return {{ ...settings }};
    }},
    removeCustomProvider: async (id) => {{
      record('removeCustomProvider', [id]);
      const customProviders = (settings.customProviders ?? []).filter((p) => p.id !== id);
      const defaultService = settings.defaultService === id ? 'chatgpt' : settings.defaultService;
      settings = {{ ...settings, customProviders, defaultService }};
      return {{ ...settings }};
    }},
    injectToBrowser: async (text) => {{
      record('injectToBrowser', [text]);
      return true;
    }},
    injectToAiServices: async (text) => {{
      record('injectToAiServices', [text]);
      return {{ chatgpt: true, claude: true, gemini: true, perplexity: true }};
    }},
    clickMicInBrowsers: async (services, starting) => {{
      record('clickMicInBrowsers', [services, starting]);
      return {{ chatgpt: true, claude: true, gemini: true, perplexity: true }};
    }},
    takeScreenshot: async () => {{
      record('takeScreenshot', []);
      emit('screenshot-taken', {{ mode: 'all' }});
      return {{ ok: true }};
    }},
    takeScreenshotCurrent: async () => {{
      record('takeScreenshotCurrent', []);
      emit('screenshot-taken', {{ mode: 'current' }});
      return {{ ok: true }};
    }},
    deleteScreenshot: async (id) => {{ record('deleteScreenshot', [id]); }},
    deleteLastScreenshot: async () => {{ record('deleteLastScreenshot', []); }},
    processScreenshots: async () => {{
      record('processScreenshots', []);
      return {{ analysis: 'Mock vision analysis' }};
    }},
    sendAudioChunk: async (source, chunk) => {{ record('sendAudioChunk', [source, chunk?.byteLength ?? 0]); }},
    getSystemAudioStatus: async () => {{
      record('getSystemAudioStatus', []);
      return {{ running: false, available: true, method: 'sck', message: 'Ready' }};
    }},
    startSystemAudio: async () => {{
      record('startSystemAudio', []);
      return {{ ok: true, message: 'Started' }};
    }},
    stopSystemAudio: async () => {{
      record('stopSystemAudio', []);
      return {{ ok: true, message: 'Stopped' }};
    }},
    startCodex: async (opts) => {{
      record('startCodex', [opts]);
      return {{ ok: true, cwd: opts?.cwd, codexPath: '/usr/local/bin/codex' }};
    }},
    writeCodex: async (data) => {{
      record('writeCodex', [data]);
      return {{ ok: true }};
    }},
    resizeCodex: async (cols, rows) => {{
      record('resizeCodex', [cols, rows]);
      return {{ ok: true }};
    }},
    stopCodex: async () => {{
      record('stopCodex', []);
      return {{ ok: true }};
    }},
    setCodexActive: async (active) => {{
      record('setCodexActive', [active]);
    }},
    transcribeCodex: async (starting) => {{
      record('transcribeCodex', [starting]);
      return {{ ok: true, text: starting ? '' : 'hello codex' }};
    }},
    screenshotCodex: async () => {{
      record('screenshotCodex', []);
      return {{ ok: true, filePath: '/tmp/codex-shot.png' }};
    }},
    getRemoteInfo: async () => {{
      record('getRemoteInfo', []);
      return {{
        enabled: true,
        port: 8787,
        urls: ['http://macbook.local:8787', 'http://192.168.1.42:8787'],
      }};
    }},
    setClickThrough: async (enabled) => {{
      record('setClickThrough', [enabled]);
      emit('click-through-changed', enabled);
    }},
    setOpacity: async (value) => {{
      record('setOpacity', [value]);
      settings = {{ ...settings, opacity: value }};
      emit('opacity-changed', value);
    }},
    launchWisp: async () => {{
      record('launchWisp', []);
      wispRunning = true;
      return {{ running: true }};
    }},
    closeWisp: async () => {{
      record('closeWisp', []);
      wispRunning = false;
      return {{ running: false }};
    }},
    getWispStatus: async () => {{
      record('getWispStatus', []);
      return {{ running: wispRunning }};
    }},
    launchInsync: async (mode) => {{
      record('launchInsync', [mode]);
      insyncRunning = true;
      if (mode) insyncMode = mode;
      return {{ running: true, mode: insyncMode }};
    }},
    closeInsync: async () => {{
      record('closeInsync', []);
      insyncRunning = false;
      return {{ running: false, mode: insyncMode }};
    }},
    getInsyncStatus: async () => {{
      record('getInsyncStatus', []);
      return {{ running: insyncRunning, mode: insyncMode }};
    }},
    launchGraphWisp: async () => {{
      record('launchGraphWisp', []);
      graphWispRunning = true;
      return {{ running: true, dataDir: '/Users/udaypb/Library/Application Support/wisp-desktop/graph-wisp', graphCount: 1, watchedGraphIds: [] }};
    }},
    closeGraphWisp: async () => {{
      record('closeGraphWisp', []);
      graphWispRunning = false;
      return {{ running: false, dataDir: '/Users/udaypb/Library/Application Support/wisp-desktop/graph-wisp', graphCount: 1, watchedGraphIds: [] }};
    }},
    getGraphWispStatus: async () => {{
      record('getGraphWispStatus', []);
      return {{ running: graphWispRunning, dataDir: '/Users/udaypb/Library/Application Support/wisp-desktop/graph-wisp', graphCount: 1, watchedGraphIds: [] }};
    }},
    pickGraphWispTargets: async (mode) => {{
      record('pickGraphWispTargets', [mode]);
      return [];
    }},
    pickGraphWispDataDir: async () => {{
      record('pickGraphWispDataDir', []);
      return {{ running: graphWispRunning, dataDir: '/Users/udaypb/Documents/GraphWispStore', graphCount: 1, watchedGraphIds: [] }};
    }},
    listGraphWispGraphs: async () => {{
      record('listGraphWispGraphs', []);
      return [{{ ...mockGraph, storageKey: 'kg_demo1234.json', origin: 'graph-wisp' }}];
    }},
    loadGraphWispGraph: async (graphId) => {{
      record('loadGraphWispGraph', [graphId]);
      return {{
        graph: mockGraph,
        curation: null,
        wikiDir: '/Users/udaypb/Library/Application Support/wisp-desktop/graph-wisp/wikis/kg_demo1234',
        wikiPages: [
          {{ relPath: 'index.md', title: 'Wisp Notes — Index', kind: 'index', summary: 'Master index', byteSize: 420 }},
          {{ relPath: 'log.md', title: 'Wiki Log', kind: 'log', summary: 'Chronological log', byteSize: 180 }},
          {{ relPath: 'sources/architecture-overview-111111.md', title: 'Architecture Overview', kind: 'source', nodeId: 'doc:file:1', summary: 'Wisp Mesh routes tools', byteSize: 310 }},
          {{ relPath: 'concepts/wisp-mesh-222222.md', title: 'Wisp Mesh', kind: 'concept', nodeId: 'concept:wisp mesh', summary: 'Cross-doc bridge concept', byteSize: 280 }},
        ],
      }};
    }},
    indexGraphWispTargets: async (params) => {{
      record('indexGraphWispTargets', [params]);
      return {{ graph: mockGraph, skippedCount: 0 }};
    }},
    rebuildGraphWispGraph: async (graphId) => {{
      record('rebuildGraphWispGraph', [graphId]);
      return {{ graph: mockGraph, skippedCount: 0 }};
    }},
    queryGraphWisp: async (graphId, req) => {{
      record('queryGraphWisp', [graphId, req]);
      return {{
        graphId,
        mode: req?.mode || 'summary',
        matchedNodes: [mockGraph.nodes[0]],
        edges: [mockGraph.edges[0]],
        neighborNodes: [mockGraph.nodes[2]],
        pathNodeIds: req?.mode === 'path' ? ['doc:file:1', 'concept:wisp mesh', 'doc:file:2'] : undefined,
        contextPack: '# GraphWisp Context Pack: Wisp Notes\\n- **Wisp Mesh** [concept]',
        summary: mockGraph.summary,
      }};
    }},
    enrichGraphWisp: async (graphId) => {{
      record('enrichGraphWisp', [graphId]);
      return {{ graph: mockGraph, addedEdges: 1, rejectedEdges: 0 }};
    }},
    curateGraphWisp: async (graphId, action) => {{
      record('curateGraphWisp', [graphId, action]);
      return {{ graph: mockGraph, curation: null }};
    }},
    deleteGraphWisp: async (graphId) => {{
      record('deleteGraphWisp', [graphId]);
      return true;
    }},
    exportGraphWisp: async (graphId, format, focusNodeId) => {{
      record('exportGraphWisp', [graphId, format, focusNodeId]);
      return {{ saved: true, filePath: '/tmp/graph.md', content: '# Map', filename: 'graph.md' }};
    }},
    toggleGraphWispWatch: async (graphId, enabled) => {{
      record('toggleGraphWispWatch', [graphId, enabled]);
      return {{ running: graphWispRunning, dataDir: '/Users/udaypb/Library/Application Support/wisp-desktop/graph-wisp', graphCount: 1, watchedGraphIds: enabled ? [graphId] : [] }};
    }},
    listGraphWispWiki: async (graphId) => {{
      record('listGraphWispWiki', [graphId]);
      return {{
        wikiDir: '/Users/udaypb/Library/Application Support/wisp-desktop/graph-wisp/wikis/kg_demo1234',
        pages: [
          {{ relPath: 'index.md', title: 'Wisp Notes — Index', kind: 'index', summary: 'Master index', byteSize: 420 }},
          {{ relPath: 'log.md', title: 'Wiki Log', kind: 'log', summary: 'Chronological log', byteSize: 180 }},
          {{ relPath: 'sources/architecture-overview-111111.md', title: 'Architecture Overview', kind: 'source', nodeId: 'doc:file:1', summary: 'Wisp Mesh routes tools', byteSize: 310 }},
          {{ relPath: 'concepts/wisp-mesh-222222.md', title: 'Wisp Mesh', kind: 'concept', nodeId: 'concept:wisp mesh', summary: 'Cross-doc bridge concept', byteSize: 280 }},
        ],
      }};
    }},
    readGraphWispWikiPage: async (graphId, relPath) => {{
      record('readGraphWispWikiPage', [graphId, relPath]);
      if (relPath === 'concepts/wisp-mesh-222222.md') {{
        return {{
          relPath: 'concepts/wisp-mesh-222222.md',
          nodeId: 'concept:wisp mesh',
          content: '# Wisp Mesh\\n\\n> **CONCEPT** across 2 sources.\\n\\n## Evidence\\n- `architecture.md:4`\\n> Wisp Mesh routes tools across local apps.',
        }};
      }}
      return {{
        relPath: 'index.md',
        content: '# Wisp Notes — Knowledge Wiki Index\\n\\n## Bridge Concepts\\n- [[concepts/wisp-mesh-222222|Wisp Mesh]] (2 docs)',
      }};
    }},
    grepGraphWispWiki: async (graphId, query) => {{
      record('grepGraphWispWiki', [graphId, query]);
      return [{{ relPath: 'concepts/wisp-mesh-222222.md', title: 'Wisp Mesh', kind: 'concept', nodeId: 'concept:wisp mesh', score: 80, lineStart: 1, excerpt: 'Wisp Mesh routes tools across local apps.' }}];
    }},
    openGraphWispWikiDir: async (graphId) => {{
      record('openGraphWispWikiDir', [graphId]);
      return '';
    }},
    syncGraphWispToInsync: async (graphId, includeWikiDocs) => {{
      record('syncGraphWispToInsync', [graphId, includeWikiDocs]);
      return {{ ok: true, workspaceId: 'local-workspace', graphId, importedDocs: 4 }};
    }},
    sendGraphWispToAi: async (text, target) => {{
      record('sendGraphWispToAi', [text, target]);
      return {{ ok: true }};
    }},
    launchWispCheck: async () => {{
      record('launchWispCheck', []);
      return {{ running: true, installed: true, addonEnabledInInsync: true, dataDir: '/Users/udaypb/Library/Application Support/wisp-desktop/wisp-check', dictionarySize: 235929, customWords: [], ignoredRuleIds: [], historyCount: 0, systemReport: {{ ready: true, platform: 'darwin', arch: 'arm64', nodeVersion: 'v20.19.5', cpuCores: 8, cpuModel: 'Apple M3', totalMemoryGb: 16, freeMemoryGb: 8, processHeapMb: 42, processRssMb: 90, dictionarySize: 235929, dictionarySource: 'wispcheck-dict.txt.gz', checks: [{{ name: 'CPU Architecture & Cores', requirement: '1+ core', actual: '8 cores (arm64)', passed: true }}, {{ name: 'Offline English Lexicon', requirement: '10,000+ words', actual: '235,929 words', passed: true }}] }} }};
    }},
    closeWispCheck: async () => {{
      record('closeWispCheck', []);
      return {{ running: false, installed: true, addonEnabledInInsync: true, dataDir: '/Users/udaypb/Library/Application Support/wisp-desktop/wisp-check', dictionarySize: 235929, customWords: [], ignoredRuleIds: [], historyCount: 0, systemReport: {{ ready: true, checks: [] }} }};
    }},
    getWispCheckStatus: async () => {{
      record('getWispCheckStatus', []);
      return {{ running: false, installed: true, addonEnabledInInsync: true, dataDir: '/Users/udaypb/Library/Application Support/wisp-desktop/wisp-check', dictionarySize: 235929, customWords: [], ignoredRuleIds: [], historyCount: 0, systemReport: {{ ready: true, platform: 'darwin', arch: 'arm64', nodeVersion: 'v20.19.5', cpuCores: 8, cpuModel: 'Apple M3', totalMemoryGb: 16, freeMemoryGb: 8, processHeapMb: 42, processRssMb: 90, dictionarySize: 235929, dictionarySource: 'wispcheck-dict.txt.gz', checks: [{{ name: 'CPU Architecture & Cores', requirement: '1+ core', actual: '8 cores (arm64)', passed: true }}, {{ name: 'Offline English Lexicon', requirement: '10,000+ words', actual: '235,929 words', passed: true }}] }} }};
    }},
    pickWispCheckFile: async () => null,
    pickWispCheckDataDir: async () => ({{ running: false, installed: true, addonEnabledInInsync: true, dataDir: '/Users/udaypb/Documents/WispCheckStore', dictionarySize: 235929, customWords: [], ignoredRuleIds: [], historyCount: 0, systemReport: {{ ready: true, checks: [] }} }}),
    proofreadText: async (text) => ({{
      documentHash: 'abc123',
      elapsedMs: 3,
      truncated: false,
      totalIssuesDetected: 1,
      issues: [{{
        id: 'iss_1',
        ruleId: 'grammar-modal-of',
        category: 'grammar',
        severity: 'error',
        title: 'Use "have" instead of "of"',
        message: 'Use "have" after modal verbs.',
        explanation: 'After modal verbs like "should", use "have", not "of".',
        offsetStart: 0,
        offsetEnd: Math.min(9, text.length),
        line: 1,
        column: 1,
        matchedText: text.slice(0, Math.min(9, text.length)),
        contextSnippet: text.slice(0, 40),
        replacements: ['should have'],
        safeAutoFix: true,
      }}],
      counts: {{ spelling: 0, grammar: 1, sentence: 0, punctuation: 0, clarity: 0 }},
      scores: {{ overall: 89, correctness: 86, clarity: 92, engagement: 90, delivery: 91 }},
      metrics: {{ wordCount: 95, charCount: text.length, sentenceCount: 6, paragraphCount: 3, avgSentenceLength: 15.8, readingTimeMinutes: 1, fleschReadingEase: 68.2, fleschKincaidGrade: 7.4, passiveVoiceCount: 1, passiveVoicePercent: 17, vocabularyRichness: 74, detectedTone: 'Analytical & Structured' }},
      dictionaryStats: {{ dictionarySize: 235929, customWordsCount: 0, source: 'wispcheck-dict.txt.gz' }},
    }}),
    proofreadFile: async () => ({{ filePath: '', fileName: '', byteSize: 0, text: '', result: null }}),
    applyWispCheckFixes: async (text) => ({{ text, appliedCount: 0 }}),
    askWispCheck: async () => ({{ reply: 'WispCheck runs 100% locally inside Wisp Desktop and as an InSync Docs add-on.' }}),
    addWispCheckWord: async () => ({{ running: false, installed: true, addonEnabledInInsync: true, dataDir: '/Users/udaypb/Library/Application Support/wisp-desktop/wisp-check', dictionarySize: 235929, customWords: ['WispCheck'], ignoredRuleIds: [], historyCount: 0, systemReport: {{ ready: true, checks: [] }} }}),
    removeWispCheckWord: async () => ({{ running: false, installed: true, addonEnabledInInsync: true, dataDir: '/Users/udaypb/Library/Application Support/wisp-desktop/wisp-check', dictionarySize: 235929, customWords: [], ignoredRuleIds: [], historyCount: 0, systemReport: {{ ready: true, checks: [] }} }}),
    toggleWispCheckIgnoredRule: async () => ({{ running: false, installed: true, addonEnabledInInsync: true, dataDir: '/Users/udaypb/Library/Application Support/wisp-desktop/wisp-check', dictionarySize: 235929, customWords: [], ignoredRuleIds: [], historyCount: 0, systemReport: {{ ready: true, checks: [] }} }}),
    listWispCheckHistory: async () => [],
    clearWispCheckHistory: async () => [],
    listInsyncDocsForWispCheck: async () => ({{ ok: true, documents: [{{ documentId: 'doc_1', title: 'Architecture Spec' }}] }}),
    loadInsyncDocForWispCheck: async () => ({{ ok: true, documentId: 'doc_1', title: 'Architecture Spec', markdown: '# Architecture Spec\\n\\nSample content.' }}),
    saveInsyncDocFromWispCheck: async () => ({{ ok: true }}),
    commentInsyncDocFromWispCheck: async () => ({{ ok: true }}),
    setWispCheckInsyncAddon: async () => ({{ running: false, installed: true, addonEnabledInInsync: true, dataDir: '/Users/udaypb/Library/Application Support/wisp-desktop/wisp-check', dictionarySize: 235929, customWords: [], ignoredRuleIds: [], historyCount: 0, systemReport: {{ ready: true, checks: [] }} }}),
    installApp: async (appId) => {{
      record('installApp', [appId]);
      return settings;
    }},
    uninstallApp: async (appId) => {{
      record('uninstallApp', [appId]);
      return settings;
    }},
    startInsyncBackend: async () => {{
      record('startInsyncBackend', []);
      backendStatus = {{
        ...backendStatus,
        running: true,
        api: {{ running: true, port: 4000, error: null }},
        sync: {{ running: true, port: 4001, error: null }},
        mcp: {{ running: true, port: 4002, error: null }},
      }};
      return backendStatus;
    }},
    stopInsyncBackend: async () => {{
      record('stopInsyncBackend', []);
      backendStatus = {{
        ...backendStatus,
        running: false,
        api: {{ running: false, port: 4000, error: null }},
        sync: {{ running: false, port: 4001, error: null }},
        mcp: {{ running: false, port: 4002, error: null }},
      }};
      return backendStatus;
    }},
    getInsyncBackendStatus: async () => {{
      record('getInsyncBackendStatus', []);
      return backendStatus;
    }},
    pickInsyncFolder: async () => {{
      record('pickInsyncFolder', []);
      backendStatus = {{ ...backendStatus, dataDir: '/Users/udaypb/Documents/PickedInSync' }};
      return backendStatus;
    }},
    openPath: async (p) => {{
      record('openPath', [p]);
      return '';
    }},
    focusLauncher: async () => {{
      record('focusLauncher', []);
    }},
    openExternal: async (url) => {{
      record('openExternal', [url]);
    }},
    onScreenshotTaken: (cb) => {{
      if (!listeners.has('screenshot-taken')) listeners.set('screenshot-taken', new Set());
      listeners.get('screenshot-taken').add(cb);
      return () => {{
        listeners.get('screenshot-taken')?.delete(cb);
      }};
    }},
    onClickThroughChanged: (cb) => {{
      if (!listeners.has('click-through-changed')) listeners.set('click-through-changed', new Set());
      listeners.get('click-through-changed').add(cb);
      return () => {{
        listeners.get('click-through-changed')?.delete(cb);
      }};
    }},
    on: (event, cb) => {{
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(cb);
      return () => {{
        listeners.get(event)?.delete(cb);
      }};
    }},
  }};
}})();
"""


def apply_backdrop(page: Page, backdrop_hex: str, root_opacity: float = 1.0) -> None:
    page.evaluate(
        """({ backdrop, opacity }) => {
          document.documentElement.style.backgroundColor = backdrop;
          document.body.style.backgroundColor = backdrop;
          const root = document.getElementById('root');
          if (root) root.style.opacity = String(opacity);
        }""",
        {"backdrop": backdrop_hex, "opacity": root_opacity},
    )


def audit_contrast_and_blur(page: Page, backdrop_hex: str, min_ratio: float = 4.5) -> dict[str, Any]:
    """
    Accurate CSS stacking-context / group-opacity compositing over the simulated
    desktop backdrop: `#root` (or any opacity < 1 group) composites its subtree
    internally first and blends ONCE onto its parent backdrop rather than
    multiplying group opacity onto every intermediate layer.
    """
    return page.evaluate(
        """({ backdropHex, minRatio }) => {
          const parseColor = (str) => {
            if (!str || str === 'transparent') return [0, 0, 0, 0];
            if (str.startsWith('#')) {
              const hex = str.slice(1);
              const n = parseInt(hex.length === 3 ? hex.split('').map(c => c + c).join('') : hex, 16);
              return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
            }
            const m = str.match(/rgba?\\(([^)]+)\\)/);
            if (!m) return [0, 0, 0, 0];
            const parts = m[1].split(/[\\s,/]+/).filter(Boolean).map(Number);
            return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
          };

          const sourceOver = (src, dst) => {
            const sa = src[3], da = dst[3];
            const outA = sa + da * (1 - sa);
            if (outA <= 0) return [0, 0, 0, 0];
            return [
              (src[0] * sa + dst[0] * da * (1 - sa)) / outA,
              (src[1] * sa + dst[1] * da * (1 - sa)) / outA,
              (src[2] * sa + dst[2] * da * (1 - sa)) / outA,
              outA,
            ];
          };

          const evalChain = (nodes, idx, curBg, fgColor) => {
            if (idx >= nodes.length) {
              return fgColor ? sourceOver(fgColor, curBg) : curBg;
            }
            const ncs = getComputedStyle(nodes[idx]);
            const nbg = parseColor(ncs.backgroundColor);
            const nop = parseFloat(ncs.opacity);
            const op = Number.isFinite(nop) ? nop : 1;
            if (op < 0.999) {
              const groupInit = nbg[3] > 0 ? nbg : [0, 0, 0, 0];
              const groupOut = evalChain(nodes, idx + 1, groupInit, fgColor);
              return sourceOver([groupOut[0], groupOut[1], groupOut[2], groupOut[3] * op], curBg);
            }
            const nextBg = nbg[3] > 0 ? sourceOver(nbg, curBg) : curBg;
            return evalChain(nodes, idx + 1, nextBg, fgColor);
          };

          const luminance = ([r, g, b]) => {
            const toLin = (c) => {
              const s = c / 255;
              return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
            };
            return 0.2126 * toLin(r) + 0.7152 * toLin(g) + 0.0722 * toLin(b);
          };

          const contrast = (c1, c2) => {
            const l1 = luminance(c1);
            const l2 = luminance(c2);
            const hi = Math.max(l1, l2);
            const lo = Math.min(l1, l2);
            return (hi + 0.05) / (lo + 0.05);
          };

          const baseBg = parseColor(backdropHex);
          const failures = [];
          const largeSurfaceBlurs = [];
          const vw = window.innerWidth;
          const vh = window.innerHeight;
          let minObservedRatio = 21;

          const all = [...document.querySelectorAll('*')];
          for (const el of all) {
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
            const rect = el.getBoundingClientRect();
            if (rect.width <= 0 || rect.height <= 0) continue;

            const bf = cs.backdropFilter || cs.webkitBackdropFilter || 'none';
            if (bf && bf !== 'none') {
              const areaRatio = (rect.width * rect.height) / Math.max(1, vw * vh);
              if (areaRatio >= 0.45) {
                largeSurfaceBlurs.push({
                  tag: el.tagName,
                  cls: String(el.className || '').slice(0, 80),
                  backdropFilter: bf,
                  areaRatio: Number(areaRatio.toFixed(2)),
                });
              }
            }

            if (el.closest('.xterm')) continue;

            const directText = [...el.childNodes]
              .filter((n) => n.nodeType === Node.TEXT_NODE && n.textContent && n.textContent.trim().length > 0)
              .map((n) => n.textContent.trim())
              .join(' ');
            if (!directText) continue;
            if (el.closest(':disabled')) continue;

            const chain = [];
            let cur = el;
            while (cur) {
              chain.unshift(cur);
              cur = cur.parentElement;
            }

            const bg = evalChain(chain, 0, baseBg, null);
            const fgRaw = parseColor(cs.color);
            const fgComposite = evalChain(chain, 0, baseBg, fgRaw);
            const ratio = contrast(fgComposite, bg);
            if (ratio < minObservedRatio) minObservedRatio = ratio;

            const fontSize = parseFloat(cs.fontSize);
            const fontWeight = parseInt(cs.fontWeight, 10) || 400;
            const isLarge = fontSize >= 18 || (fontSize >= 14 && fontWeight >= 700);
            const threshold = isLarge ? 3.0 : minRatio;

            if (ratio < threshold) {
              failures.push({
                text: directText.slice(0, 50),
                tag: el.tagName,
                ratio: Number(ratio.toFixed(2)),
                threshold,
                fg: cs.color,
                effectiveBg: `rgb(${bg.slice(0, 3).map(Math.round).join(',')})`,
              });
            }
          }

          return {
            failures,
            largeSurfaceBlurs,
            minObservedRatio: Number(minObservedRatio.toFixed(2)),
            checkedViewport: { vw, vh },
          };
        }""",
        {"backdropHex": backdrop_hex, "minRatio": min_ratio},
    )


def audit_layout(page: Page) -> dict[str, Any]:
    return page.evaluate(
        """() => {
          const vw = window.innerWidth;
          const vh = window.innerHeight;
          const docOverflowX = document.documentElement.scrollWidth - document.documentElement.clientWidth;

          const clippedControls = [];
          for (const el of document.querySelectorAll('button, input, select, textarea, h1, h2, h3')) {
            const cs = getComputedStyle(el);
            if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) continue;
            if (el.closest('.hidden')) continue;
            const r = el.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            const inHScroll = Boolean(el.closest('.overflow-x-auto'));
            if (!inHScroll && (r.right > vw + 2 || r.left < -2)) {
              clippedControls.push({
                tag: el.tagName,
                text: (el.innerText || el.getAttribute('title') || el.getAttribute('placeholder') || '').trim().slice(0, 40),
                left: Math.round(r.left),
                right: Math.round(r.right),
                vw,
              });
            }
          }

          // Also check visible dialogs/popovers remain within viewport bounds
          const clippedDialogs = [];
          for (const dlg of document.querySelectorAll('[role="dialog"], [role="menu"]')) {
            const cs = getComputedStyle(dlg);
            if (cs.display === 'none' || cs.visibility === 'hidden') continue;
            const r = dlg.getBoundingClientRect();
            if (r.width === 0 || r.height === 0) continue;
            if (r.top < -2 || r.left < -2 || r.right > vw + 2 || r.bottom > vh + 2) {
              clippedDialogs.push({
                role: dlg.getAttribute('role'),
                label: dlg.getAttribute('aria-label') || '',
                top: Math.round(r.top),
                bottom: Math.round(r.bottom),
                left: Math.round(r.left),
                right: Math.round(r.right),
                vw,
                vh,
              });
            }
          }

          return { vw, vh, docOverflowX, clippedControls, clippedDialogs };
        }"""
    )


def audit_surface_state(
    page: Page,
    label: str,
    scheme: str,
    backdrop: str,
    opacity: float,
    failures: list[str],
    records: list[dict[str, Any]],
) -> None:
    layout = audit_layout(page)
    apply_backdrop(page, backdrop, opacity)
    audit = audit_contrast_and_blur(page, backdrop, min_ratio=4.5)
    records.append({
        "label": label,
        "scheme": scheme,
        "backdrop": backdrop,
        "docOverflowX": layout["docOverflowX"],
        "clippedControls": layout["clippedControls"],
        "clippedDialogs": layout["clippedDialogs"],
        "minObservedRatio": audit["minObservedRatio"],
        "failureCount": len(audit["failures"]),
        "largeSurfaceBlurs": audit["largeSurfaceBlurs"],
        "failures": audit["failures"][:10],
    })
    if layout["docOverflowX"] > 1:
        failures.append(f"{label} ({scheme}) horizontal overflow: {layout}")
    if layout["clippedControls"]:
        failures.append(f"{label} ({scheme}) clipped controls: {layout['clippedControls']}")
    if layout["clippedDialogs"]:
        failures.append(f"{label} ({scheme}) clipped dialogs: {layout['clippedDialogs']}")
    if audit["largeSurfaceBlurs"]:
        failures.append(f"{label} ({scheme}) large-surface backdrop-filter: {audit['largeSurfaceBlurs']}")
    if audit["failures"]:
        failures.append(f"{label} ({scheme}) on {backdrop} contrast failures ({len(audit['failures'])}): {audit['failures'][:6]}")


def save_shot(page: Page, name: str, shots: list[str]) -> str:
    SCREENSHOT_DIR.mkdir(parents=True, exist_ok=True)
    out = SCREENSHOT_DIR / f"{name}.png"
    page.screenshot(path=str(out))
    shots.append(str(out))
    return str(out)


def launch_chromium(playwright_inst: Any) -> Any:
    env_exec = os.environ.get("PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH")
    if env_exec and Path(env_exec).exists():
        return playwright_inst.chromium.launch(executable_path=env_exec)
    default_exec = Path(playwright_inst.chromium.executable_path)
    if default_exec.exists():
        return playwright_inst.chromium.launch()
    cache_dir = Path.home() / "Library" / "Caches" / "ms-playwright"
    patterns = [
        "chromium_headless_shell-*/chrome-headless-shell-*/chrome-headless-shell",
        "chromium-*/chrome-*/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
        "chromium-*/chrome-*/Chromium.app/Contents/MacOS/Chromium",
    ]
    for pattern in patterns:
        matches = sorted(cache_dir.glob(pattern), reverse=True)
        if matches:
            return playwright_inst.chromium.launch(executable_path=str(matches[0]))
    return playwright_inst.chromium.launch()


def verify_launcher(
    playwright_inst: Any,
    base_url: str,
    report: dict[str, Any],
    failures: list[str],
    shots: list[str],
) -> None:
    def check(cond: bool, msg: str) -> None:
        if not cond:
            failures.append(msg)

    launcher_metrics: dict[str, Any] = {"viewports": [], "contrast": [], "surfaces": []}
    browser = launch_chromium(playwright_inst)
    try:
        # 1. Cross-scheme & cross-backdrop contrast + viewport layout checks
        for scheme in ("dark", "light"):
            for vp_name, w, h in LAUNCHER_VIEWPORTS:
                context = browser.new_context(viewport={"width": w, "height": h}, color_scheme=scheme)
                page = context.new_page()
                page.add_init_script(build_wisp_shim_script(initial_needs_profile=False))
                page_errors: list[str] = []
                page.on("pageerror", lambda err: page_errors.append(str(err)))

                page.goto(f"{base_url}/?view=launcher", wait_until="networkidle")
                page.get_by_text("Wisp").first.wait_for(state="visible", timeout=5000)

                layout = audit_layout(page)
                launcher_metrics["viewports"].append({"scheme": scheme, "vp": vp_name, **layout})
                check(layout["docOverflowX"] <= 1, f"Launcher {scheme} {vp_name} horizontal overflow: {layout}")
                check(not layout["clippedControls"], f"Launcher {scheme} {vp_name} clipped controls: {layout['clippedControls']}")

                backdrops = ["#09090b", "#ffffff"] if vp_name == "default" else ["#09090b" if scheme == "dark" else "#ffffff"]
                for bg in backdrops:
                    apply_backdrop(page, bg, 1.0)
                    audit = audit_contrast_and_blur(page, bg, min_ratio=4.5)
                    launcher_metrics["contrast"].append({
                        "scheme": scheme,
                        "vp": vp_name,
                        "backdrop": bg,
                        "minObservedRatio": audit["minObservedRatio"],
                        "failureCount": len(audit["failures"]),
                        "largeSurfaceBlurs": audit["largeSurfaceBlurs"],
                        "failures": audit["failures"][:10],
                    })
                    check(
                        not audit["largeSurfaceBlurs"],
                        f"Launcher {scheme} {vp_name} large-surface backdrop-filter: {audit['largeSurfaceBlurs']}",
                    )
                    check(
                        not audit["failures"],
                        f"Launcher {scheme} {vp_name} on {bg} contrast failures ({len(audit['failures'])}): {audit['failures'][:6]}",
                    )

                if vp_name in ("min", "default"):
                    save_shot(page, f"launcher-{scheme}-{vp_name}", shots)

                check(not page_errors, f"Launcher {scheme} {vp_name} page errors: {page_errors}")
                context.close()

        # 2. Interactive workflow, List view, search, empty state, sort, dropdown & modals (dark + light)
        for scheme in ("dark", "light"):
            bg = "#09090b" if scheme == "dark" else "#ffffff"
            context = browser.new_context(viewport={"width": 900, "height": 580}, color_scheme=scheme)
            page = context.new_page()
            page.add_init_script(build_wisp_shim_script(initial_needs_profile=False))
            page.goto(f"{base_url}/?view=launcher", wait_until="networkidle")
            try:
                if scheme == "dark":
                    dom_type_ms = page.evaluate(
                        """() => {
                          const input = document.querySelector('input[placeholder="Search apps"]');
                          const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
                          const t0 = performance.now();
                          setter.call(input, 'wisp');
                          input.dispatchEvent(new Event('input', { bubbles: true }));
                          return performance.now() - t0;
                        }"""
                    )
                    launcher_metrics["domTypeMs"] = round(dom_type_ms, 2)
                    check(dom_type_ms < 50, f"Launcher search input dispatch exceeded 50ms: {dom_type_ms:.2f}ms")

                    search_box = page.get_by_placeholder("Search apps")
                    search_box.fill("zzzz-no-match")
                    clear_btn = page.locator('button[title="Reset search filter"], button:text-is("Clear search")').first
                    clear_btn.wait_for(state="visible", timeout=2000)
                    clear_btn.click()
                    page.get_by_text("InSync").first.wait_for(state="visible")

                    sort_select = page.locator("select").first
                    sort_select.select_option("name")
                    sort_select.select_option("featured")

                # List view audit
                page.locator('button[title*="List view" i], button[aria-label*="List view" i]').first.click()
                audit_surface_state(page, "Launcher List View", scheme, bg, 1.0, failures, launcher_metrics["surfaces"])
                if scheme == "dark":
                    page.locator('button[title*="Grid view" i], button[aria-label*="Grid view" i]').first.click()

                    more_btn = page.locator('button[title*="More actions" i], button[aria-label*="More actions" i]').first
                    more_btn.click()
                    page.get_by_text(re.compile(r"Open GitHub", re.I)).wait_for(state="visible")
                    menu_box = page.get_by_text(re.compile(r"Open GitHub", re.I)).bounding_box()
                    check(
                        bool(menu_box and menu_box["y"] >= 0 and menu_box["y"] + menu_box["height"] <= 580),
                        f"More actions menu clipped at 900x580: {menu_box}",
                    )
                    page.keyboard.press("Escape")
                    page.get_by_text(re.compile(r"Open GitHub", re.I)).wait_for(state="hidden")

                    more_btn.click()
                    page.get_by_text(re.compile(r"Open GitHub", re.I)).wait_for(state="visible")
                    page.locator("header").click(position={"x": 120, "y": 20})
                    page.get_by_text(re.compile(r"Open GitHub", re.I)).wait_for(state="hidden")

                # Coming Soon modal audit
                page.get_by_role("button", name=re.compile(r"coming soon|view details", re.I)).first.click()
                page.get_by_text(re.compile(r"planned capabilities", re.I)).wait_for(state="visible")
                audit_surface_state(page, "Launcher Coming Soon Modal", scheme, bg, 1.0, failures, launcher_metrics["surfaces"])
                if scheme == "dark":
                    save_shot(page, "launcher-coming-soon-modal", shots)
                page.get_by_role("button", name=re.compile(r"^close$", re.I)).click()
                page.get_by_text(re.compile(r"planned capabilities", re.I)).wait_for(state="hidden")

                # MCP Server modal audit
                page.locator("button", has_text=re.compile(r"MCP", re.I)).first.click()
                page.get_by_text(re.compile(r"insync local backend", re.I)).wait_for(state="visible")
                audit_surface_state(page, "Launcher MCP Modal", scheme, bg, 1.0, failures, launcher_metrics["surfaces"])
                if scheme == "dark":
                    save_shot(page, "launcher-mcp-modal", shots)
                page.get_by_role("button", name=re.compile(r"^done$", re.I)).click()
                page.get_by_text(re.compile(r"insync local backend", re.I)).wait_for(state="hidden")
            except Exception as exc:
                failures.append(f"Launcher {scheme} interactive/modal check exception: {exc}")
            finally:
                context.close()

        # 3. First-Run Name modal (light + dark)
        for scheme in ("light", "dark"):
            bg = "#ffffff" if scheme == "light" else "#09090b"
            ctx_first = browser.new_context(viewport={"width": 1080, "height": 680}, color_scheme=scheme)
            p_first = ctx_first.new_page()
            p_first.add_init_script(build_wisp_shim_script(initial_needs_profile=True))
            try:
                p_first.goto(f"{base_url}/?view=launcher", wait_until="networkidle")
                p_first.get_by_text(re.compile(r"welcome to wisp suite", re.I)).wait_for(state="visible")
                audit_surface_state(p_first, "Launcher First-Run Name Modal", scheme, bg, 1.0, failures, launcher_metrics["surfaces"])
                p_first.get_by_placeholder("e.g. Uday").fill("Alex")
                if scheme == "light":
                    save_shot(p_first, "launcher-first-run-light", shots)
                p_first.get_by_role("button", name=re.compile(r"^continue$", re.I)).click()
                p_first.get_by_text(re.compile(r"welcome to wisp suite", re.I)).wait_for(state="hidden")
            except Exception as exc:
                failures.append(f"Launcher {scheme} first-run modal exception: {exc}")
            finally:
                ctx_first.close()
    finally:
        browser.close()
    report["launcher"] = launcher_metrics


def verify_wisp(
    playwright_inst: Any,
    base_url: str,
    report: dict[str, Any],
    failures: list[str],
    shots: list[str],
) -> None:
    def check(cond: bool, msg: str) -> None:
        if not cond:
            failures.append(msg)

    wisp_metrics: dict[str, Any] = {
        "viewports": [],
        "contrast": [],
        "surfaces": [],
        "tabLatenciesMs": {},
        "regressions": {},
    }
    browser = launch_chromium(playwright_inst)
    try:
        # 1. Cross-scheme & cross-backdrop contrast + geometry + BrowserPane/CodexPanel 0ms checks
        for scheme in ("dark", "light"):
            for vp_name, w, h in WISP_VIEWPORTS:
                context = browser.new_context(viewport={"width": w, "height": h}, color_scheme=scheme)
                page = context.new_page()
                page.add_init_script(build_wisp_shim_script())
                page_errors: list[str] = []
                page.on("pageerror", lambda err: page_errors.append(str(err)))

                page.goto(f"{base_url}/?view=wisp", wait_until="networkidle")
                page.get_by_text("WISP OMNIGLASS").first.wait_for(state="visible", timeout=5000)
                page.get_by_text("Surface Intensity").first.wait_for(state="visible", timeout=5000)

                geom = page.evaluate(
                    """() => {
                      const header = document.querySelector('.drag-region');
                      const headerRect = header?.getBoundingClientRect();
                      const strip = header?.nextElementSibling;
                      const stripRect = strip?.getBoundingClientRect();
                      const mainWrap = strip?.nextElementSibling;
                      const mainRect = mainWrap?.getBoundingClientRect();
                      const dock = mainWrap?.nextElementSibling;
                      const dockRect = dock?.getBoundingClientRect();
                      const visiblePane = mainWrap ? [...mainWrap.children].find((c) => !c.classList.contains('hidden')) : null;
                      const browserHost = visiblePane?.firstElementChild;
                      const hostStyle = browserHost ? getComputedStyle(browserHost) : null;
                      return {
                        vh: window.innerHeight,
                        vw: window.innerWidth,
                        headerH: headerRect?.height,
                        stripH: stripRect?.height,
                        mainTop: mainRect?.top,
                        mainBottom: mainRect?.bottom,
                        dockTop: dockRect?.top,
                        dockH: dockRect?.height,
                        hostBorderTop: hostStyle?.borderTopWidth,
                        hostBorderBottom: hostStyle?.borderBottomWidth,
                      };
                    }"""
                )
                layout = audit_layout(page)
                wisp_metrics["viewports"].append({"scheme": scheme, "vp": vp_name, "geom": geom, **layout})

                check(abs((geom["headerH"] or 0) - 38) <= 1, f"Wisp {scheme} {vp_name} header height != 38px: {geom}")
                check(abs((geom["stripH"] or 0) - 38) <= 1, f"Wisp {scheme} {vp_name} strip height != 38px: {geom}")
                check(abs((geom["dockH"] or 0) - 44) <= 1, f"Wisp {scheme} {vp_name} dock height != 44px: {geom}")
                check(abs((geom["mainTop"] or 0) - 76) <= 1, f"Wisp {scheme} {vp_name} BrowserHost top != 76px: {geom}")
                check(abs((geom["mainBottom"] or 0) - (h - 44)) <= 1, f"Wisp {scheme} {vp_name} BrowserHost bottom != vh-44: {geom}")
                check(
                    geom["hostBorderTop"] == "0px" and geom["hostBorderBottom"] == "0px",
                    f"Wisp {scheme} {vp_name} BrowserHost must not add border-y: {geom}",
                )

                # Verify Web AI aggregator tabs fit and no explicit Codex tab is surfaced
                if vp_name == "min" and scheme == "dark":
                    strip_check = page.evaluate(
                        """() => {
                          const strip = document.querySelector('nav[aria-label="AI providers"]') || document.querySelector('.drag-region')?.nextElementSibling;
                          const btns = [...(strip?.querySelectorAll('button') || [])];
                          const hasCodex = btns.some((b) => /codex/i.test(b.textContent || '') || /codex/i.test(b.getAttribute('aria-label') || ''));
                          const perpBtn = btns.find((b) => /perp/i.test(b.textContent || ''));
                          const sr = (strip?.querySelector('.overflow-x-auto') || strip)?.getBoundingClientRect();
                          const pr = perpBtn?.getBoundingClientRect();
                          return {
                            ok: Boolean(strip && sr && pr && !hasCodex && pr.left >= sr.left - 1 && pr.right <= sr.right + 1),
                            hasCodex,
                          };
                        }"""
                    )
                    wisp_metrics["regressions"]["browserPaneNoCodex420"] = strip_check
                    check(strip_check.get("ok", False), f"BrowserPane check failed at 420x560: {strip_check}")

                sync_calls = page.evaluate(
                    "() => window.__wispCalls.filter(c => c.method === 'syncBrowserBounds')"
                )
                check(len(sync_calls) > 0, f"Wisp {scheme} {vp_name} ResizeObserver did not emit syncBrowserBounds")
                if sync_calls:
                    last_sync = sync_calls[-1]["args"][0]
                    check(
                        last_sync["height"] > 0 and abs(last_sync["height"] - (h - 120)) <= 2,
                        f"Wisp {scheme} {vp_name} unexpected syncBrowserBounds: {last_sync} at vh={h}",
                    )

                check(layout["docOverflowX"] <= 1, f"Wisp {scheme} {vp_name} horizontal overflow: {layout}")
                check(not layout["clippedControls"], f"Wisp {scheme} {vp_name} clipped controls: {layout['clippedControls']}")

                backdrops = ["#09090b", "#ffffff"] if vp_name == "default" else ["#09090b" if scheme == "dark" else "#ffffff"]
                for bg in backdrops:
                    apply_backdrop(page, bg, 0.88)
                    audit = audit_contrast_and_blur(page, bg, min_ratio=4.5)
                    wisp_metrics["contrast"].append({
                        "scheme": scheme,
                        "vp": vp_name,
                        "backdrop": bg,
                        "minObservedRatio": audit["minObservedRatio"],
                        "failureCount": len(audit["failures"]),
                        "largeSurfaceBlurs": audit["largeSurfaceBlurs"],
                        "failures": audit["failures"][:10],
                    })
                    check(
                        not audit["largeSurfaceBlurs"],
                        f"Wisp {scheme} {vp_name} large-surface backdrop-filter: {audit['largeSurfaceBlurs']}",
                    )
                    check(
                        not audit["failures"],
                        f"Wisp {scheme} {vp_name} on {bg} contrast failures ({len(audit['failures'])}): {audit['failures'][:6]}",
                    )

                if vp_name in ("min", "default"):
                    save_shot(page, f"wisp-{scheme}-{vp_name}", shots)

                check(not page_errors, f"Wisp {scheme} {vp_name} page errors: {page_errors}")
                context.close()

        # 2. Interactive & overlay visibility synchronization suite + regressions at min 420x560 (dark)
        #    Plus Settings/Intensity/Popovers layout & contrast audit in BOTH dark and light
        for scheme in ("dark", "light"):
            bg = "#09090b" if scheme == "dark" else "#ffffff"
            context = browser.new_context(viewport={"width": 420, "height": 560}, color_scheme=scheme)
            page = context.new_page()
            page.add_init_script(build_wisp_shim_script())
            try:
                page.goto(f"{base_url}/?view=wisp", wait_until="networkidle")
                page.get_by_text("WISP OMNIGLASS").first.wait_for(state="visible")
                page.get_by_text("Surface Intensity").first.wait_for(state="visible")
                audit_surface_state(page, "Wisp OmniGlass Center Intensity Overlay", scheme, bg, 1.0, failures, wisp_metrics["surfaces"])

                if scheme == "dark":
                    # Test intensity slider presets & dismissal
                    page.get_by_role("button", name="Translucent").click()
                    page.get_by_text("45% · Translucent").wait_for(state="visible")
                    page.get_by_role("button", name="Opaque").click()
                    page.get_by_text("100% · Opaque").wait_for(state="visible")
                page.get_by_role("button", name=re.compile(r"continue to ai browser", re.I)).click()
                page.get_by_text("Surface Intensity").wait_for(state="hidden")
                if scheme == "dark":
                    vis_calls = page.evaluate(
                        "() => window.__wispCalls.filter(c => c.method === 'setBrowserVisible').map(c => c.args[0])"
                    )
                    check(bool(vis_calls and vis_calls[-1] is True), f"Dismissing intensity overlay did not restore setBrowserVisible(true): {vis_calls}")

                if scheme == "dark":
                    for label in ("Claude", "Gemini", "Perp", "ChatGPT"):
                        btn = page.get_by_role("button", name=re.compile(rf"^(?:Switch to )?{re.escape(label)}$", re.I))
                        t0 = time.perf_counter()
                        btn.click()
                        elapsed = (time.perf_counter() - t0) * 1000
                        wisp_metrics["tabLatenciesMs"][label] = round(elapsed, 2)
                        check(elapsed < 100, f"Tab click latency high for {label}: {elapsed:.1f}ms")

                    # Add & remove custom provider WITHOUT force=True (hover first, assert visible opacity > 0)
                    page.locator('button[title*="Add custom" i], button[aria-label*="Add custom" i]').first.click()
                    vis_calls = page.evaluate(
                        "() => window.__wispCalls.filter(c => c.method === 'setBrowserVisible').map(c => c.args[0])"
                    )
                    check(bool(vis_calls and vis_calls[-1] is False), f"Add Provider modal did not call setBrowserVisible(false): {vis_calls}")
                    save_shot(page, "wisp-add-provider-modal", shots)
                    page.get_by_placeholder("e.g. Grok, DeepSeek, Ollama").fill("Grok")
                    page.get_by_placeholder("https://grok.com").fill("https://grok.com")
                    page.get_by_role("button", name=re.compile(r"^add provider$", re.I)).click()
                    grok_tab = page.get_by_role("button", name=re.compile(r"^(?:Switch to )?Grok$", re.I))
                    grok_tab.wait_for(state="visible")
                    vis_calls = page.evaluate(
                        "() => window.__wispCalls.filter(c => c.method === 'setBrowserVisible').map(c => c.args[0])"
                    )
                    check(bool(vis_calls and vis_calls[-1] is True), f"Closing Add Provider modal did not restore setBrowserVisible(true): {vis_calls}")

                    grok_tab.hover()
                    remove_grok = page.locator('button[title="Remove Grok"], button[aria-label="Remove Grok"]').first
                    page.wait_for_function(
                        "el => parseFloat(getComputedStyle(el).opacity) > 0.5",
                        arg=remove_grok.element_handle(),
                        timeout=1000,
                    )
                    remove_opacity = remove_grok.evaluate("el => parseFloat(getComputedStyle(el).opacity)")
                    check(remove_opacity > 0.5, f"Custom provider remove button opacity did not become visible on hover: {remove_opacity}")
                    remove_grok.click()  # No force=True!
                    grok_tab.wait_for(state="hidden")

                # Split Panes popover audit
                page.locator('button[title*="Configure split" i], button[aria-label*="Configure split" i]').first.click()
                page.get_by_text(re.compile(r"split panes", re.I)).wait_for(state="visible")
                audit_surface_state(page, "Wisp Split Panes Popover", scheme, bg, 0.88, failures, wisp_metrics["surfaces"])
                if scheme == "dark":
                    vis_calls = page.evaluate(
                        "() => window.__wispCalls.filter(c => c.method === 'setBrowserVisible').map(c => c.args[0])"
                    )
                    check(bool(vis_calls and vis_calls[-1] is False), "Split Panes popover must call setBrowserVisible(false)")
                    save_shot(page, "wisp-split-popover", shots)
                page.keyboard.press("Escape")
                page.get_by_text(re.compile(r"split panes", re.I)).wait_for(state="hidden")
                if scheme == "dark":
                    vis_calls = page.evaluate(
                        "() => window.__wispCalls.filter(c => c.method === 'setBrowserVisible').map(c => c.args[0])"
                    )
                    check(bool(vis_calls and vis_calls[-1] is True), "Closing Split Panes popover must restore setBrowserVisible(true)")

                # Mobile Remote popover audit
                page.locator('button[title*="Mobile remote" i], button[aria-label*="Mobile remote" i]').first.click()
                page.get_by_text(re.compile(r"mobile remote", re.I)).wait_for(state="visible")
                audit_surface_state(page, "Wisp Mobile Remote Popover", scheme, bg, 0.88, failures, wisp_metrics["surfaces"])
                if scheme == "dark":
                    vis_calls = page.evaluate(
                        "() => window.__wispCalls.filter(c => c.method === 'setBrowserVisible').map(c => c.args[0])"
                    )
                    check(bool(vis_calls and vis_calls[-1] is False), "Mobile Remote popover must call setBrowserVisible(false)")
                    save_shot(page, "wisp-remote-popover", shots)
                page.keyboard.press("Escape")
                page.get_by_text(re.compile(r"mobile remote", re.I)).wait_for(state="hidden")

                # Settings overlay audit + Default Service sync check
                page.locator('button[title*="Settings" i], button[aria-label*="Settings" i]').first.click()
                page.get_by_text(re.compile(r"wisp omniglass settings", re.I)).wait_for(state="visible")
                audit_surface_state(page, "Wisp Settings Overlay", scheme, bg, 0.88, failures, wisp_metrics["surfaces"])
                if scheme == "dark":
                    settings_audit = page.evaluate(
                        """() => {
                          const title = [...document.querySelectorAll('h1, h2, h3')].find(el => /wisp omniglass settings/i.test(el.textContent?.trim() || ''));
                          const header = title?.closest('.drag-region');
                          const closeBtn = document.querySelector('button[title*="Close settings" i], button[aria-label*="Close settings" i]');
                          const closeStyle = closeBtn ? getComputedStyle(closeBtn) : null;
                          return {
                            hasDragRegionHeader: Boolean(header),
                            closeHasNoDrag: Boolean(closeBtn?.closest('.no-drag')) || closeStyle?.webkitAppRegion === 'no-drag',
                          };
                        }"""
                    )
                    check(settings_audit["hasDragRegionHeader"], "Settings header must keep .drag-region so window stays draggable")
                    check(settings_audit["closeHasNoDrag"], "Settings close button must have no-drag")

                    api_input = page.locator('label', has_text=re.compile(r"openai api key", re.I)).locator('input').first
                    api_input.wait_for(state="visible")
                    check(api_input.get_attribute("type") == "password", "API key input must default to type=password")
                    eye_btn = page.locator('button[title*="API key" i], button[aria-label*="API key" i]').first
                    eye_btn.click()
                    check(api_input.get_attribute("type") == "text", "Settings API key eye toggle must reveal input as type=text")
                    eye_btn.click()
                    check(api_input.get_attribute("type") == "password", "Settings API key eye toggle must re-hide input as type=password")

                    vis_calls = page.evaluate(
                        "() => window.__wispCalls.filter(c => c.method === 'setBrowserVisible').map(c => c.args[0])"
                    )
                    check(bool(vis_calls and vis_calls[-1] is False), "Settings overlay must call setBrowserVisible(false)")
                    save_shot(page, "wisp-settings-dark", shots)

                    # Regression: Changing Default Service in Settings must update active tab highlight in BrowserPane
                    default_service_select = page.get_by_label("Default Service")
                    default_service_select.select_option("claude")
                else:
                    save_shot(page, "wisp-settings-light", shots)

                page.keyboard.press("Escape")
                page.get_by_text(re.compile(r"wisp omniglass settings", re.I)).wait_for(state="hidden")

                if scheme == "dark":
                    claude_pressed = page.get_by_role("button", name=re.compile(r"^(?:Switch to )?Claude$", re.I)).get_attribute("aria-pressed")
                    wisp_metrics["regressions"]["settingsDefaultServiceSync"] = claude_pressed
                    check(
                        claude_pressed == "true",
                        f"Changing Default Service to 'claude' in Settings did not update BrowserPane active tab (aria-pressed={claude_pressed})",
                    )

                    esc_default_prevented = page.evaluate(
                        """() => {
                          let prevented = false;
                          const check = (e) => { prevented = e.defaultPrevented; };
                          window.addEventListener('keydown', check, { once: false });
                          const ev = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
                          document.body.dispatchEvent(ev);
                          window.removeEventListener('keydown', check);
                          return prevented;
                        }"""
                    )
                    check(esc_default_prevented is False, "App.tsx must NOT call preventDefault() on Escape when no overlay is open")

                    # Header button re-opens centered intensity animation
                    page.locator('button[aria-label="Surface intensity"]').click()
                    page.get_by_text("Surface Intensity").wait_for(state="visible")
                    page.keyboard.press("Escape")
                    page.get_by_text("Surface Intensity").wait_for(state="hidden")

                    # Regression: Header with splitActive + Click-Through + Captured simultaneously at 420x560
                    page.get_by_role("button", name=re.compile(r"^(?:Switch to )?ChatGPT$", re.I)).click()
                    page.locator('button[title*="split panes" i], button[aria-label*="split panes" i]').first.click()
                    page.evaluate("window.__emitWispEvent('click-through-changed', true)")
                    page.get_by_text(re.compile(r"Click-Thru|Click-Through", re.I)).wait_for(state="visible", timeout=2000)
                    page.evaluate("window.__emitWispEvent('screenshot-taken', { mode: 'all' })")
                    page.get_by_text("Captured", exact=False).wait_for(state="visible", timeout=2000)
                    page.evaluate("window.__emitWispEvent('transcript-update', 'Explain dynamic programming')")
                    page.get_by_text("Explain dynamic programming").wait_for(state="visible", timeout=2000)

                    header_collision = page.evaluate(
                        """() => {
                          const header = document.querySelector('.drag-region');
                          if (!header) return { ok: false, reason: 'missing header' };
                          const vw = window.innerWidth;
                          const leftGroup = header.firstElementChild;
                          const rightGroup = header.querySelector('.no-drag');
                          const lr = leftGroup.getBoundingClientRect();
                          const rr = rightGroup.getBoundingClientRect();
                          const btns = [...rightGroup.querySelectorAll('button')];
                          const btnBoxes = btns.map(b => {
                            const r = b.getBoundingClientRect();
                            return { title: b.getAttribute('title') || '', left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width) };
                          });
                          const badges = [...leftGroup.children].filter(el => getComputedStyle(el).display !== 'none' && el.textContent?.trim());
                          const badgeBoxes = badges.map(b => {
                            const r = b.getBoundingClientRect();
                            return { text: b.textContent?.trim(), left: Math.round(r.left), right: Math.round(r.right), width: Math.round(r.width), clipped: b.scrollWidth > b.clientWidth + 1 };
                          });
                          const allBtnsOk = btnBoxes.every(b => b.width >= (/configure split/i.test(b.title) ? 16 : 20) && b.right <= vw + 1);
                          const allBadgesOk = badgeBoxes.every(b => b.width >= 16 && !b.clipped && b.right <= lr.right + 1 && b.right <= rr.left + 1);
                          const noOverlap = lr.right <= rr.left + 1;
                          return {
                            ok: allBtnsOk && allBadgesOk && noOverlap && rr.right <= vw + 1,
                            vw,
                            leftRight: Math.round(lr.right),
                            rightLeft: Math.round(rr.left),
                            rightRight: Math.round(rr.right),
                            btnCount: btns.length,
                            minBtnWidth: Math.min(...btnBoxes.map(b => b.width)),
                            badgeBoxes,
                            btnBoxes,
                          };
                        }"""
                    )
                    wisp_metrics["regressions"]["headerAllBadges420"] = header_collision
                    check(
                        header_collision.get("ok", False),
                        f"Wisp header badges/buttons clipped or collided at 420x560: {header_collision}",
                    )
                    save_shot(page, "wisp-badges-transcript", shots)
                    page.evaluate("window.__emitWispEvent('click-through-changed', false)")

                    page.locator("button", has_text="Tab").first.click()
                    page.locator("button", has_text="All").first.click()
            except Exception as exc:
                failures.append(f"Wisp {scheme} interactive check exception: {exc}")
            finally:
                context.close()
    finally:
        browser.close()
    report["wisp"] = wisp_metrics


def verify_graphwisp(
    playwright_inst: Any,
    base_url: str,
    report: dict[str, Any],
    failures: list[str],
    shots: list[str],
) -> None:
    gw_metrics: dict[str, Any] = {"viewports": [], "contrast": [], "surfaces": []}
    browser = launch_chromium(playwright_inst)
    try:
        for scheme in ("dark", "light"):
            bg = "#09090b" if scheme == "dark" else "#ffffff"
            context = browser.new_context(viewport={"width": 1240, "height": 800}, color_scheme=scheme)
            page = context.new_page()
            page.add_init_script(build_wisp_shim_script(initial_needs_profile=False))
            page_errors: list[str] = []
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            page.goto(f"{base_url}/?view=graphwisp", wait_until="networkidle")
            page.get_by_role("heading", name="Wisp Notes").wait_for(state="visible", timeout=5000)

            audit_surface_state(page, "GraphWisp Studio", scheme, bg, 1.0, failures, gw_metrics["surfaces"])
            if scheme == "dark":
                page.get_by_placeholder("Search nodes… (⌘K)").fill("Architecture")
                page.locator("button", has_text="Architecture Overview").first.click()
                page.get_by_text("CITATIONS (1)").wait_for(state="visible", timeout=2000)
                page.get_by_role("button", name="Path", exact=True).click()
                page.get_by_text("PATH FINDER").wait_for(state="visible", timeout=2000)
                save_shot(page, "graphwisp-studio-dark", shots)
                page.get_by_role("button", name="Wiki", exact=True).click()
                page.get_by_text("Wisp Notes — Knowledge Wiki Index").wait_for(state="visible", timeout=2000)
                page.get_by_role("button", name="Wisp Mesh").first.click()
                page.get_by_text("Wisp Mesh routes tools across local apps.").first.wait_for(state="visible", timeout=2000)
                audit_surface_state(page, "GraphWisp Wiki Mode", scheme, bg, 1.0, failures, gw_metrics["surfaces"])
                save_shot(page, "graphwisp-wiki-dark", shots)
            else:
                save_shot(page, "graphwisp-studio-light", shots)

            if page_errors:
                failures.append(f"GraphWisp {scheme} page errors: {page_errors}")
            context.close()
    finally:
        browser.close()
    report["graphwisp"] = gw_metrics


def verify_wispcheck(
    playwright_inst: Any,
    base_url: str,
    report: dict[str, Any],
    failures: list[str],
    shots: list[str],
) -> None:
    wc_metrics: dict[str, Any] = {"surfaces": []}
    browser = launch_chromium(playwright_inst)
    try:
        for scheme in ("dark", "light"):
            bg = "#09090b" if scheme == "dark" else "#ffffff"
            context = browser.new_context(viewport={"width": 1240, "height": 800}, color_scheme=scheme)
            page = context.new_page()
            page.add_init_script(build_wisp_shim_script(initial_needs_profile=False))
            page_errors: list[str] = []
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            page.goto(f"{base_url}/?view=wispcheck", wait_until="networkidle")
            page.get_by_text("WispCheck", exact=True).wait_for(state="visible", timeout=5000)
            page.get_by_text('Use "have" instead of "of"').wait_for(state="visible", timeout=5000)

            audit_surface_state(page, "WispCheck Studio", scheme, bg, 1.0, failures, wc_metrics["surfaces"])
            if scheme == "dark":
                save_shot(page, "wispcheck-studio-dark", shots)
                page.get_by_role("button", name="Ask WispCheck", exact=True).click()
                page.get_by_role("button", name="How is WispCheck managed?").click()
                page.get_by_text("100% locally inside Wisp Desktop", exact=False).wait_for(state="visible", timeout=2000)
                page.get_by_role("button", name="Manage", exact=True).click()
                page.get_by_text("System Requirements", exact=True).wait_for(state="visible", timeout=2000)
            else:
                save_shot(page, "wispcheck-studio-light", shots)

            if page_errors:
                failures.append(f"WispCheck {scheme} page errors: {page_errors}")
            context.close()
    finally:
        browser.close()
    report["wispcheck"] = wc_metrics


def main() -> int:
    httpd, port = start_dist_server()
    base_url = f"http://127.0.0.1:{port}"
    failures: list[str] = []
    shots: list[str] = []
    report: dict[str, Any] = {"baseUrl": base_url, "screenshots": shots}
    try:
        with sync_playwright() as p:
            verify_launcher(p, base_url, report, failures, shots)
            verify_wisp(p, base_url, report, failures, shots)
            verify_graphwisp(p, base_url, report, failures, shots)
            verify_wispcheck(p, base_url, report, failures, shots)
        ok = len(failures) == 0
        payload = {"ok": ok, "failureCount": len(failures), "failures": failures, "report": report}
        print(json.dumps(payload, indent=2))
        return 0 if ok else 1
    except Exception as exc:
        print(json.dumps({"ok": False, "error": str(exc), "failures": failures, "report": report}, indent=2), file=sys.stderr)
        return 1
    finally:
        httpd.shutdown()
        httpd.server_close()


if __name__ == "__main__":
    raise SystemExit(main())
