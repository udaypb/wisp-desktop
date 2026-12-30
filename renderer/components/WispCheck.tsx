import { useEffect, useMemo, useRef, useState } from 'react'
import {
  BookOpenCheck,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  FolderOpen,
  MessageSquarePlus,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react'
import type {
  EnglishDialect,
  IssueCategory,
  ProofreadIssue,
  ProofreadProgress,
  ProofreadResult,
  WritingGoal,
} from '../../electron/wispCheckEngine'
import type { InsyncDocSummary, WispCheckHistoryItem, WispCheckStatus } from '../../electron/wispCheckApp'

const SAMPLE_DRAFT = `# Q4 Product Architecture Update

This document describe the new local grammar engine we built for Wisp Desktop and InSync Docs. In order to ensure complete privacy, the entire engine runs offline on you're computer with zero cloud uploads.

However the initial prototype had a few rough edges. It was wrote in a hurry, and we didn't knew if large documents would render smoothly. their are many information in this report, and we should of tested the punctuation , spacing , and sentence formation earlier.

because the local dictionary is compressed. It loads in milliseconds. The user clicks proofread, it checks every paragraph instantly without freezing the UI. Overall, this is a very unique and basic fundamentals improvement that will make an user happier.`

const PAGE_CHAR_LIMIT = 14000

const CATEGORY_META: Record<
  IssueCategory,
  { label: string; badgeClass: string; underlineClass: string }
> = {
  spelling: {
    label: 'Spelling',
    badgeClass: 'border-rose-500/35 bg-rose-500/15 text-rose-800 dark:text-rose-300',
    underlineClass: 'decoration-rose-500 bg-rose-500/12',
  },
  grammar: {
    label: 'Grammar',
    badgeClass: 'border-amber-500/35 bg-amber-500/15 text-amber-900 dark:text-amber-300',
    underlineClass: 'decoration-amber-500 bg-amber-500/12',
  },
  sentence: {
    label: 'Sentence',
    badgeClass: 'border-violet-500/35 bg-violet-500/15 text-violet-800 dark:text-violet-300',
    underlineClass: 'decoration-violet-500 bg-violet-500/12',
  },
  punctuation: {
    label: 'Punctuation',
    badgeClass: 'border-pink-500/35 bg-pink-500/15 text-pink-800 dark:text-pink-300',
    underlineClass: 'decoration-pink-500 bg-pink-500/12',
  },
  clarity: {
    label: 'Clarity',
    badgeClass: 'border-sky-500/35 bg-sky-500/15 text-sky-800 dark:text-sky-300',
    underlineClass: 'decoration-sky-500 bg-sky-500/12',
  },
}

export function WispCheck() {
  const [status, setStatus] = useState<WispCheckStatus | null>(null)
  const [history, setHistory] = useState<WispCheckHistoryItem[]>([])
  const [insyncDocs, setInsyncDocs] = useState<InsyncDocSummary[]>([])
  const [activeInsyncDoc, setActiveInsyncDoc] = useState<{
    documentId: string
    title: string
    markdownHash?: string
  } | null>(null)

  const [docTitle, setDocTitle] = useState('Untitled Draft')
  const [text, setText] = useState(SAMPLE_DRAFT)
  const [goal, setGoal] = useState<WritingGoal>('general')
  const [dialect, setDialect] = useState<EnglishDialect>('us')
  const [markdownAware, setMarkdownAware] = useState(true)
  const [checkPassiveVoice, setCheckPassiveVoice] = useState(true)

  const [viewTab, setViewTab] = useState<'annotated' | 'edit'>('annotated')
  const [sideTab, setSideTab] = useState<'issues' | 'ask' | 'manage'>('issues')
  const [categoryFilter, setCategoryFilter] = useState<IssueCategory | 'all'>('all')
  const [selectedIssueId, setSelectedIssueId] = useState<string | null>(null)
  const [pageIdx, setPageIdx] = useState(0)
  const [issueLimit, setIssueLimit] = useState(120)

  const [result, setResult] = useState<ProofreadResult | null>(null)
  const [checking, setChecking] = useState(false)
  const [progress, setProgress] = useState<ProofreadProgress | null>(null)
  const [banner, setBanner] = useState<{ tone: 'info' | 'error'; text: string } | null>(null)
  const [copied, setCopied] = useState(false)

  const [askInput, setAskInput] = useState('')
  const [askLog, setAskLog] = useState<
    Array<{ role: 'user' | 'assistant'; text: string; suggestedFixedText?: string }>
  >([])
  const [newWordInput, setNewWordInput] = useState('')

  const checkTimerRef = useRef<number | null>(null)

  useEffect(() => {
    document.title = 'WispCheck — Local Grammar & Proofread Studio'
    void refreshMeta()
    const offStatus = window.wisp.on('wispcheck-status-changed', (payload) => {
      setStatus(payload as WispCheckStatus)
    })
    const offProgress = window.wisp.on('wispcheck:progress', (payload) => {
      setProgress(payload as ProofreadProgress)
    })
    return () => {
      offStatus()
      offProgress()
    }
  }, [])

  async function refreshMeta() {
    const [st, hist, docs] = await Promise.all([
      window.wisp.getWispCheckStatus(),
      window.wisp.listWispCheckHistory(),
      window.wisp.listInsyncDocsForWispCheck().catch(() => ({ ok: false, documents: [] as InsyncDocSummary[] })),
    ])
    setStatus(st)
    setHistory(hist)
    if (docs.ok) setInsyncDocs(docs.documents)
  }

  async function runCheckNow(targetText: string, recordHistory = false) {
    setChecking(true)
    setProgress(null)
    try {
      const res = await window.wisp.proofreadText(
        targetText,
        { goal, dialect, markdownAware, checkPassiveVoice, checkClarity: true },
        {
          title: docTitle,
          source: activeInsyncDoc ? 'insync' : 'editor',
          recordHistory,
        },
      )
      setResult(res)
      if (recordHistory) {
        void window.wisp.listWispCheckHistory().then(setHistory)
      }
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Proofread failed' })
    } finally {
      setChecking(false)
      setProgress(null)
    }
  }

  // Debounced live proofreading on text/options change
  useEffect(() => {
    if (checkTimerRef.current !== null) window.clearTimeout(checkTimerRef.current)
    const delay = text.length > 25000 ? 450 : 180
    checkTimerRef.current = window.setTimeout(() => {
      void runCheckNow(text, false)
    }, delay)
    return () => {
      if (checkTimerRef.current !== null) window.clearTimeout(checkTimerRef.current)
    }
  }, [text, goal, dialect, markdownAware, checkPassiveVoice])

  const filteredIssues = useMemo(() => {
    const all = result?.issues ?? []
    return categoryFilter === 'all' ? all : all.filter((i) => i.category === categoryFilter)
  }, [result, categoryFilter])

  const totalPages = Math.max(1, Math.ceil(Math.max(1, text.length) / PAGE_CHAR_LIMIT))
  const safePageIdx = Math.min(pageIdx, totalPages - 1)
  const sliceStart = safePageIdx * PAGE_CHAR_LIMIT
  const sliceEnd = Math.min(text.length, sliceStart + PAGE_CHAR_LIMIT)

  const annotatedSegments = useMemo(() => {
    const slice = text.slice(sliceStart, sliceEnd)
    const issuesInSlice = (result?.issues ?? [])
      .filter((iss) => iss.offsetEnd > sliceStart && iss.offsetStart < sliceEnd)
      .sort((a, b) => a.offsetStart - b.offsetStart)

    const nodes: Array<{ text: string; issue?: ProofreadIssue }> = []
    let cursor = sliceStart
    for (const iss of issuesInSlice) {
      const start = Math.max(sliceStart, iss.offsetStart)
      const end = Math.min(sliceEnd, iss.offsetEnd)
      if (start < cursor) continue // skip overlapping highlight for clean rendering
      if (start > cursor) {
        nodes.push({ text: text.slice(cursor, start) })
      }
      nodes.push({ text: text.slice(start, end), issue: iss })
      cursor = end
    }
    if (cursor < sliceEnd) {
      nodes.push({ text: text.slice(cursor, sliceEnd) })
    }
    if (nodes.length === 0) nodes.push({ text: slice })
    return nodes
  }, [text, sliceStart, sliceEnd, result])

  async function handleOpenFile() {
    const filePath = await window.wisp.pickWispCheckFile()
    if (!filePath) return
    setChecking(true)
    setBanner(null)
    try {
      const loaded = await window.wisp.proofreadFile(filePath, {
        goal,
        dialect,
        markdownAware,
        checkPassiveVoice,
      })
      setActiveInsyncDoc(null)
      setDocTitle(loaded.fileName)
      setText(loaded.text)
      setResult(loaded.result)
      setPageIdx(0)
      setBanner({
        tone: 'info',
        text: `Loaded ${loaded.fileName} (${loaded.result.metrics.wordCount.toLocaleString()} words) and checked in ${loaded.result.elapsedMs}ms.`,
      })
      void refreshMeta()
    } catch (err) {
      setBanner({ tone: 'error', text: err instanceof Error ? err.message : 'Failed to load file' })
    } finally {
      setChecking(false)
    }
  }

  async function handleLoadInsyncDoc(docId: string) {
    if (!docId) return
    setBanner(null)
    const loaded = await window.wisp.loadInsyncDocForWispCheck(docId)
    if (!loaded.ok) {
      setBanner({ tone: 'error', text: loaded.error || 'Could not load InSync document' })
      return
    }
    setActiveInsyncDoc({
      documentId: loaded.documentId,
      title: loaded.title || docId,
      markdownHash: loaded.markdownHash,
    })
    setDocTitle(loaded.title || docId)
    setText(loaded.markdown)
    setPageIdx(0)
    await runCheckNow(loaded.markdown, true)
  }

  async function handleSaveToInsync() {
    if (!activeInsyncDoc) return
    const saved = await window.wisp.saveInsyncDocFromWispCheck(
      activeInsyncDoc.documentId,
      text,
      activeInsyncDoc.markdownHash,
    )
    if (!saved.ok) {
      setBanner({ tone: 'error', text: saved.error || 'Failed to save back to InSync' })
      return
    }
    setActiveInsyncDoc({ ...activeInsyncDoc, markdownHash: saved.markdownHash })
    setBanner({ tone: 'info', text: `Saved updated Markdown to InSync ("${activeInsyncDoc.title}").` })
  }

  async function handleApplyIssue(issue: ProofreadIssue, replacement: string) {
    const modified: ProofreadIssue = { ...issue, replacements: [replacement] }
    const res = await window.wisp.applyWispCheckFixes(text, [modified], {
      safeOnly: false,
      issueIds: [issue.id],
    })
    if (res.appliedCount > 0) {
      setText(res.text)
      setSelectedIssueId(null)
      setBanner({ tone: 'info', text: `Applied "${replacement}".` })
    }
  }

  async function handleFixAllSafe() {
    if (!result) return
    const res = await window.wisp.applyWispCheckFixes(text, result.issues, { safeOnly: true })
    if (res.appliedCount === 0) {
      setBanner({ tone: 'info', text: 'No safe auto-fixes remaining.' })
      return
    }
    setText(res.text)
    setBanner({ tone: 'info', text: `Applied ${res.appliedCount} safe fix(es).` })
  }

  async function handleAddWord(word: string) {
    const clean = word.trim()
    if (!clean) return
    const nextStatus = await window.wisp.addWispCheckWord(clean)
    setStatus(nextStatus)
    setNewWordInput('')
    await runCheckNow(text, false)
  }

  async function handleRemoveWord(word: string) {
    const nextStatus = await window.wisp.removeWispCheckWord(word)
    setStatus(nextStatus)
    await runCheckNow(text, false)
  }

  async function handleIgnoreRule(ruleId: string, ignored: boolean) {
    const nextStatus = await window.wisp.toggleWispCheckIgnoredRule(ruleId, ignored)
    setStatus(nextStatus)
    await runCheckNow(text, false)
  }

  async function handleCommentInsync(issue: ProofreadIssue) {
    if (!activeInsyncDoc) return
    const res = await window.wisp.commentInsyncDocFromWispCheck(
      activeInsyncDoc.documentId,
      `[WispCheck · ${issue.category}] ${issue.title}: ${issue.explanation}`,
      issue.matchedText,
    )
    if (res.ok) {
      setBanner({ tone: 'info', text: 'Posted review comment to InSync document sidebar.' })
    } else {
      setBanner({ tone: 'error', text: res.error || 'Failed to post InSync comment' })
    }
  }

  async function handleAskSubmit(promptText?: string) {
    const q = (promptText ?? askInput).trim()
    if (!q) return
    if (!promptText) setAskInput('')
    setAskLog((prev) => [...prev, { role: 'user', text: q }])
    const res = await window.wisp.askWispCheck(q, {
      documentText: text,
      documentTitle: docTitle,
    })
    setAskLog((prev) => [
      ...prev,
      { role: 'assistant', text: res.reply, suggestedFixedText: res.suggestedFixedText },
    ])
    if (res.proofread) setResult(res.proofread)
  }

  function handleCopyClean() {
    void navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 1600)
  }

  return (
    <div className="wisp-window flex h-full w-full flex-col select-none">
      {/* Top macOS Titlebar */}
      <header className="drag-region wisp-glass-chrome flex h-12 shrink-0 items-center gap-3 border-b pl-20 pr-4">
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="grid h-7 w-7 shrink-0 place-items-center rounded-md border border-emerald-400/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
            <BookOpenCheck size={15} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="truncate text-sm font-semibold text-wisp-text">WispCheck</span>
              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-800 dark:text-emerald-300">
                100% Local
              </span>
            </div>
          </div>
        </div>

        <div className="no-drag ml-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void handleOpenFile()}
            className="wisp-btn-subtle wisp-pressable inline-flex h-7 items-center gap-1.5 rounded-md border border-wisp-border bg-wisp-surface px-2.5 text-[11px] font-medium text-wisp-text"
          >
            <FileText size={12} />
            Open File
          </button>

          {insyncDocs.length > 0 ? (
            <select
              value={activeInsyncDoc?.documentId ?? ''}
              onChange={(e) => void handleLoadInsyncDoc(e.target.value)}
              aria-label="Load InSync Document"
              className="wisp-input h-7 max-w-[180px] rounded-md px-2 text-[11px]"
            >
              <option value="">Import InSync Doc…</option>
              {insyncDocs.map((d) => (
                <option key={d.documentId} value={d.documentId}>
                  {d.title}
                </option>
              ))}
            </select>
          ) : null}

          {activeInsyncDoc ? (
            <button
              type="button"
              onClick={() => void handleSaveToInsync()}
              className="wisp-btn-primary wisp-pressable inline-flex h-7 items-center gap-1 rounded-md px-2.5 text-[11px]"
            >
              <Save size={12} />
              Save to InSync
            </button>
          ) : null}

          <button
            type="button"
            onClick={() => {
              setActiveInsyncDoc(null)
              setDocTitle('Sample Architecture Draft')
              setText(SAMPLE_DRAFT)
              setPageIdx(0)
            }}
            className="wisp-btn-subtle wisp-pressable h-7 rounded-md border border-wisp-border bg-wisp-surface px-2.5 text-[11px] font-medium text-wisp-text-secondary"
          >
            Sample
          </button>

          <button
            type="button"
            onClick={() => void runCheckNow(text, true)}
            disabled={checking}
            className="wisp-btn-primary wisp-pressable inline-flex h-7 items-center gap-1 rounded-md px-3 text-[11px]"
          >
            <RefreshCw size={12} className={checking ? 'animate-spin' : ''} />
            {checking ? 'Checking…' : 'Check Now'}
          </button>
        </div>
      </header>

      {/* Secondary Controls Strip */}
      <div className="wisp-glass-chrome flex flex-wrap items-center gap-2.5 border-b px-4 py-2 text-[11px]">
        <label className="flex items-center gap-1.5 text-wisp-text-secondary">
          <span>Goal</span>
          <select
            value={goal}
            onChange={(e) => setGoal(e.target.value as WritingGoal)}
            className="wisp-input h-7 rounded-md px-2 text-[11px]"
          >
            <option value="general">General</option>
            <option value="academic">Academic</option>
            <option value="business">Business</option>
            <option value="technical">Technical</option>
            <option value="casual">Casual</option>
          </select>
        </label>

        <label className="flex items-center gap-1.5 text-wisp-text-secondary">
          <span>English</span>
          <select
            value={dialect}
            onChange={(e) => setDialect(e.target.value as EnglishDialect)}
            className="wisp-input h-7 rounded-md px-2 text-[11px]"
          >
            <option value="us">US English</option>
            <option value="uk">UK English</option>
          </select>
        </label>

        <label className="flex items-center gap-1.5 text-wisp-text-secondary cursor-pointer">
          <input
            type="checkbox"
            checked={markdownAware}
            onChange={(e) => setMarkdownAware(e.target.checked)}
          />
          <span>Markdown/Code-aware</span>
        </label>

        <label className="flex items-center gap-1.5 text-wisp-text-secondary cursor-pointer">
          <input
            type="checkbox"
            checked={checkPassiveVoice}
            onChange={(e) => setCheckPassiveVoice(e.target.checked)}
          />
          <span>Passive voice</span>
        </label>

        <div className="ml-auto flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleFixAllSafe()}
            disabled={!result || result.issues.filter((i) => i.safeAutoFix).length === 0}
            className="wisp-btn-subtle wisp-pressable inline-flex h-7 items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/15 px-2.5 text-[11px] font-semibold text-emerald-800 disabled:opacity-40 dark:text-emerald-300"
          >
            <Wand2 size={12} />
            Fix All Safe
          </button>
          <button
            type="button"
            onClick={handleCopyClean}
            className="wisp-btn-subtle wisp-pressable inline-flex h-7 items-center gap-1 rounded-md border border-wisp-border bg-wisp-surface px-2.5 text-[11px] font-medium text-wisp-text-secondary"
          >
            {copied ? <Check size={12} className="text-emerald-500" /> : <Copy size={12} />}
            {copied ? 'Copied' : 'Copy Text'}
          </button>
        </div>
      </div>

      {banner ? (
        <div
          className={`mx-4 mt-3 flex items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-xs ${
            banner.tone === 'error'
              ? 'border-rose-500/40 bg-rose-500/15 text-rose-800 dark:text-rose-200'
              : 'border-emerald-500/35 bg-emerald-500/12 text-emerald-900 dark:text-emerald-200'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="text-xs opacity-70 hover:opacity-100">
            ✕
          </button>
        </div>
      ) : null}

      {progress && checking ? (
        <div className="mx-4 mt-2 rounded-lg border border-wisp-border bg-wisp-surface px-3 py-1.5 text-[11px] text-wisp-text-secondary">
          Processing large document: {progress.processedParagraphs}/{progress.totalParagraphs} paragraphs ({progress.percent}%)
        </div>
      ) : null}

      {/* Main Split Workspace */}
      <div className="flex min-h-0 flex-1 gap-3 p-4">
        {/* Left/Center Document Area */}
        <section className="wisp-glass-card flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl">
          <div className="flex items-center justify-between border-b border-wisp-border px-4 py-2">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-xs font-semibold text-wisp-text">{docTitle}</span>
              {activeInsyncDoc ? (
                <span className="rounded-full border border-teal-500/35 bg-teal-500/15 px-2 py-0.5 text-[10px] font-medium text-teal-800 dark:text-teal-300">
                  InSync Live
                </span>
              ) : null}
            </div>
            <div className="flex items-center gap-1 rounded-lg border border-wisp-border bg-wisp-input p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setViewTab('annotated')}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  viewTab === 'annotated' ? 'bg-wisp-accent-solid text-white' : 'text-wisp-text-secondary'
                }`}
              >
                Proofread View
              </button>
              <button
                type="button"
                onClick={() => setViewTab('edit')}
                className={`rounded-md px-2.5 py-1 font-medium ${
                  viewTab === 'edit' ? 'bg-wisp-accent-solid text-white' : 'text-wisp-text-secondary'
                }`}
              >
                Raw Editor
              </button>
            </div>
          </div>

          {viewTab === 'annotated' ? (
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="min-h-0 flex-1 overflow-y-auto p-5 text-[14px] leading-relaxed text-wisp-text select-text whitespace-pre-wrap">
                {annotatedSegments.map((seg, idx) =>
                  seg.issue ? (
                    <button
                      key={`${seg.issue.id}-${idx}`}
                      type="button"
                      onClick={() => {
                        setSelectedIssueId(seg.issue!.id)
                        setSideTab('issues')
                      }}
                      title={`${seg.issue.title} — Click to inspect`}
                      className={`inline rounded-sm underline decoration-wavy decoration-2 underline-offset-4 transition-colors ${
                        CATEGORY_META[seg.issue.category].underlineClass
                      } ${selectedIssueId === seg.issue.id ? 'ring-2 ring-emerald-400' : ''}`}
                    >
                      {seg.text}
                    </button>
                  ) : (
                    <span key={idx}>{seg.text}</span>
                  ),
                )}
              </div>
              {totalPages > 1 ? (
                <div className="flex items-center justify-between border-t border-wisp-border px-4 py-2 text-[11px] text-wisp-text-secondary">
                  <span>
                    Large Document View: Page {safePageIdx + 1} of {totalPages} ({sliceStart.toLocaleString()}–{sliceEnd.toLocaleString()} chars)
                  </span>
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      disabled={safePageIdx === 0}
                      onClick={() => setPageIdx((p) => Math.max(0, p - 1))}
                      className="wisp-btn-subtle rounded border border-wisp-border px-2 py-0.5 disabled:opacity-40"
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      disabled={safePageIdx >= totalPages - 1}
                      onClick={() => setPageIdx((p) => Math.min(totalPages - 1, p + 1))}
                      className="wisp-btn-subtle rounded border border-wisp-border px-2 py-0.5 disabled:opacity-40"
                    >
                      Next
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Paste or type a document of any size to proofread locally..."
              className="min-h-0 flex-1 resize-none bg-transparent p-5 font-sans text-[14px] leading-relaxed text-wisp-text outline-none select-text"
            />
          )}
        </section>

        {/* Right Sidebar: Issues / Ask WispCheck / Management */}
        <aside className="wisp-glass-card flex w-[380px] shrink-0 flex-col overflow-hidden rounded-xl">
          <div className="grid grid-cols-3 gap-1 border-b border-wisp-border bg-wisp-input p-1.5 text-[11px] font-semibold">
            <button
              type="button"
              onClick={() => setSideTab('issues')}
              className={`rounded-md py-1.5 ${
                sideTab === 'issues' ? 'bg-wisp-accent-solid text-white' : 'text-wisp-text-secondary hover:text-wisp-text'
              }`}
            >
              Issues ({result?.totalIssuesDetected ?? 0})
            </button>
            <button
              type="button"
              onClick={() => setSideTab('ask')}
              className={`rounded-md py-1.5 ${
                sideTab === 'ask' ? 'bg-wisp-accent-solid text-white' : 'text-wisp-text-secondary hover:text-wisp-text'
              }`}
            >
              Ask WispCheck
            </button>
            <button
              type="button"
              onClick={() => setSideTab('manage')}
              className={`rounded-md py-1.5 ${
                sideTab === 'manage' ? 'bg-wisp-accent-solid text-white' : 'text-wisp-text-secondary hover:text-wisp-text'
              }`}
            >
              Manage
            </button>
          </div>

          {sideTab === 'issues' ? (
            <div className="flex min-h-0 flex-1 flex-col">
              {/* Score & Readability Card */}
              {result ? (
                <div className="border-b border-wisp-border p-3.5">
                  <div className="mb-2.5 flex items-center justify-between">
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-2xl font-bold text-emerald-700 dark:text-emerald-300">
                        {result.scores.overall}
                      </span>
                      <span className="text-xs text-wisp-text-muted">/ 100</span>
                    </div>
                    <div className="text-right font-mono text-[10px] text-wisp-text-muted">
                      <div>
                        {result.metrics.wordCount.toLocaleString()} words · {result.elapsedMs}ms
                      </div>
                      <div>
                        {result.metrics.detectedTone} · Grade {result.metrics.fleschKincaidGrade}
                      </div>
                    </div>
                  </div>
                  <div className="mb-2.5 grid grid-cols-4 gap-1.5 text-center font-mono text-[10px]">
                    <div className="rounded-md bg-wisp-input px-1.5 py-1">
                      <div className="text-wisp-text-muted">Correct</div>
                      <div className="font-semibold text-wisp-text">{result.scores.correctness}</div>
                    </div>
                    <div className="rounded-md bg-wisp-input px-1.5 py-1">
                      <div className="text-wisp-text-muted">Clarity</div>
                      <div className="font-semibold text-wisp-text">{result.scores.clarity}</div>
                    </div>
                    <div className="rounded-md bg-wisp-input px-1.5 py-1">
                      <div className="text-wisp-text-muted">Engage</div>
                      <div className="font-semibold text-wisp-text">{result.scores.engagement}</div>
                    </div>
                    <div className="rounded-md bg-wisp-input px-1.5 py-1">
                      <div className="text-wisp-text-muted">Delivery</div>
                      <div className="font-semibold text-wisp-text">{result.scores.delivery}</div>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => setCategoryFilter('all')}
                      className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                        categoryFilter === 'all'
                          ? 'border-wisp-accent-solid bg-wisp-accent-solid text-white'
                          : 'border-wisp-border text-wisp-text-secondary'
                      }`}
                    >
                      All ({result.totalIssuesDetected})
                    </button>
                    {(Object.keys(CATEGORY_META) as IssueCategory[]).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategoryFilter(cat)}
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium ${
                          categoryFilter === cat
                            ? 'border-wisp-accent-solid bg-wisp-accent-solid text-white'
                            : 'border-wisp-border text-wisp-text-secondary'
                        }`}
                      >
                        {CATEGORY_META[cat].label} ({result.counts[cat]})
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Issue Cards */}
              <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto p-3.5">
                {filteredIssues.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-xl border border-wisp-border bg-wisp-input p-6 text-center">
                    <CheckCircle2 size={22} className="mb-2 text-emerald-500" />
                    <div className="text-xs font-semibold text-wisp-text">Clean writing!</div>
                    <div className="mt-1 text-[11px] text-wisp-text-secondary">
                      No issues found in this filter.
                    </div>
                  </div>
                ) : (
                  <>
                    {filteredIssues.slice(0, issueLimit).map((iss) => {
                      const meta = CATEGORY_META[iss.category]
                      const selected = selectedIssueId === iss.id
                      return (
                        <div
                          key={iss.id}
                          onClick={() => setSelectedIssueId(iss.id)}
                          className={`rounded-xl border p-3 transition-colors ${
                            selected
                              ? 'border-emerald-500/60 bg-emerald-500/8'
                              : 'border-wisp-border bg-wisp-input hover:border-wisp-border-strong'
                          }`}
                        >
                          <div className="mb-1.5 flex items-center justify-between gap-2">
                            <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${meta.badgeClass}`}>
                              {meta.label} · L{iss.line}:{iss.column}
                            </span>
                            <div className="flex items-center gap-1">
                              {iss.category === 'spelling' ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    void handleAddWord(iss.matchedText)
                                  }}
                                  title="Add to custom local dictionary"
                                  className="rounded border border-wisp-border px-1.5 py-0.5 text-[10px] text-wisp-text-secondary hover:text-wisp-text"
                                >
                                  + Dict
                                </button>
                              ) : null}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  void handleIgnoreRule(iss.ruleId, true)
                                }}
                                title="Ignore this rule"
                                className="rounded border border-wisp-border px-1.5 py-0.5 text-[10px] text-wisp-text-muted hover:text-wisp-text"
                              >
                                Ignore
                              </button>
                              {activeInsyncDoc ? (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    void handleCommentInsync(iss)
                                  }}
                                  title="Post review comment to InSync"
                                  className="rounded border border-wisp-border p-1 text-wisp-text-secondary hover:text-wisp-text"
                                >
                                  <MessageSquarePlus size={11} />
                                </button>
                              ) : null}
                            </div>
                          </div>

                          <div className="text-xs font-semibold text-wisp-text">{iss.title}</div>
                          <p className="mt-0.5 text-[11px] leading-relaxed text-wisp-text-secondary">
                            {iss.explanation}
                          </p>
                          <div className="mt-1.5 truncate rounded bg-wisp-surface px-2 py-1 font-mono text-[10px] text-wisp-text-muted">
                            {iss.contextSnippet}
                          </div>

                          {iss.replacements.length > 0 ? (
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              {iss.replacements.slice(0, 4).map((rep) => (
                                <button
                                  key={rep}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation()
                                    void handleApplyIssue(iss, rep)
                                  }}
                                  className="rounded-md bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                                >
                                  {rep}
                                </button>
                              ))}
                            </div>
                          ) : null}
                        </div>
                      )
                    })}
                    {filteredIssues.length > issueLimit ? (
                      <button
                        type="button"
                        onClick={() => setIssueLimit((n) => n + 120)}
                        className="wisp-btn-subtle w-full rounded-lg border border-wisp-border py-2 text-xs font-medium"
                      >
                        Show more ({filteredIssues.length - issueLimit} remaining)
                      </button>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          ) : sideTab === 'ask' ? (
            <div className="flex min-h-0 flex-1 flex-col p-3.5">
              <div className="mb-2.5 flex flex-wrap gap-1.5">
                {[
                  'Proofread this document',
                  'How is WispCheck managed?',
                  'Check system requirements',
                ].map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => void handleAskSubmit(q)}
                    className="rounded-full border border-wisp-border bg-wisp-input px-2.5 py-1 text-[10px] font-medium text-wisp-text-secondary hover:text-wisp-text"
                  >
                    {q}
                  </button>
                ))}
              </div>
              <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto pr-1">
                {askLog.length === 0 ? (
                  <div className="rounded-xl border border-wisp-border bg-wisp-input p-3.5 text-xs leading-relaxed text-wisp-text-secondary">
                    <div className="mb-1 flex items-center gap-1.5 font-semibold text-wisp-text">
                      <Sparkles size={13} className="text-emerald-500" />
                      Ask WispCheck Locally
                    </div>
                    Ask me to proofread your document, analyze sentence formation &amp; tone, or explain how WispCheck and the InSync add-on are managed.
                  </div>
                ) : (
                  askLog.map((entry, idx) => (
                    <div
                      key={idx}
                      className={`rounded-xl border p-3 text-xs leading-relaxed select-text ${
                        entry.role === 'user'
                          ? 'border-emerald-500/35 bg-emerald-500/12 text-wisp-text'
                          : 'border-wisp-border bg-wisp-input text-wisp-text-secondary'
                      }`}
                    >
                      <div className="mb-1 font-mono text-[10px] font-semibold text-wisp-text-muted">
                        {entry.role === 'user' ? 'YOU' : 'WISPCHECK'}
                      </div>
                      <div className="whitespace-pre-wrap">{entry.text}</div>
                      {entry.suggestedFixedText ? (
                        <button
                          type="button"
                          onClick={() => {
                            setText(entry.suggestedFixedText!)
                            setBanner({ tone: 'info', text: 'Applied WispCheck suggested fixes to editor.' })
                          }}
                          className="mt-2 rounded-md bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800"
                        >
                          Apply Suggested Fixes
                        </button>
                      ) : null}
                    </div>
                  ))
                )}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault()
                  void handleAskSubmit()
                }}
                className="mt-2.5 flex gap-2"
              >
                <input
                  type="text"
                  value={askInput}
                  onChange={(e) => setAskInput(e.target.value)}
                  placeholder="Ask WispCheck..."
                  className="wisp-input h-8 flex-1 rounded-lg px-2.5 text-xs"
                />
                <button
                  type="submit"
                  className="wisp-btn-primary grid h-8 w-8 place-items-center rounded-lg"
                  aria-label="Send query"
                >
                  <Send size={13} />
                </button>
              </form>
            </div>
          ) : (
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3.5 text-xs">
              {/* InSync Add-on Management */}
              <div className="rounded-xl border border-wisp-border bg-wisp-input p-3">
                <div className="mb-1.5 flex items-center justify-between">
                  <span className="font-semibold text-wisp-text">InSync Docs Add-on</span>
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px]">
                    <input
                      type="checkbox"
                      checked={status?.addonEnabledInInsync !== false}
                      onChange={(e) => void window.wisp.setWispCheckInsyncAddon(e.target.checked).then(setStatus)}
                    />
                    <span>{status?.addonEnabledInInsync !== false ? 'Active' : 'Disabled'}</span>
                  </label>
                </div>
                <p className="text-[11px] leading-relaxed text-wisp-text-secondary">
                  Embeds the WispCheck floating pill &amp; proofread drawer directly inside InSync Docs so you can proofread, apply CRDT fixes, post review comments, and ask questions inside InSync.
                </p>
              </div>

              {/* Storage Folder */}
              {status ? (
                <div className="rounded-xl border border-wisp-border bg-wisp-input p-3">
                  <div className="mb-1.5 font-semibold text-wisp-text">Local Storage &amp; Dictionary</div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => void window.wisp.openPath(status.dataDir)}
                      className="inline-flex min-w-0 items-center gap-1 font-mono text-[10px] text-emerald-700 underline dark:text-emerald-300"
                    >
                      <FolderOpen size={11} className="shrink-0" />
                      <span className="truncate">{status.dataDir}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void window.wisp.pickWispCheckDataDir().then(setStatus)}
                      className="rounded border border-wisp-border px-2 py-0.5 text-[10px] text-wisp-text-secondary"
                    >
                      Change
                    </button>
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault()
                      void handleAddWord(newWordInput)
                    }}
                    className="mb-2 flex gap-1.5"
                  >
                    <input
                      type="text"
                      value={newWordInput}
                      onChange={(e) => setNewWordInput(e.target.value)}
                      placeholder="Add word to dictionary..."
                      className="wisp-input h-7 flex-1 rounded px-2 text-[11px]"
                    />
                    <button type="submit" className="wisp-btn-primary rounded px-2.5 text-[11px]">
                      Add
                    </button>
                  </form>
                  {status.customWords.length > 0 ? (
                    <div className="flex flex-wrap gap-1">
                      {status.customWords.map((w) => (
                        <span
                          key={w}
                          className="inline-flex items-center gap-1 rounded-full border border-wisp-border bg-wisp-surface px-2 py-0.5 text-[10px]"
                        >
                          {w}
                          <button
                            type="button"
                            onClick={() => void handleRemoveWord(w)}
                            className="text-wisp-text-muted hover:text-rose-500"
                          >
                            ✕
                          </button>
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="text-[10px] text-wisp-text-muted">No custom words added yet.</div>
                  )}

                  {status.ignoredRuleIds.length > 0 ? (
                    <div className="mt-2.5 border-t border-wisp-border pt-2">
                      <div className="mb-1 text-[10px] font-semibold text-wisp-text-muted">Ignored Rules</div>
                      <div className="flex flex-wrap gap-1">
                        {status.ignoredRuleIds.map((r) => (
                          <button
                            key={r}
                            type="button"
                            onClick={() => void handleIgnoreRule(r, false)}
                            className="rounded border border-wisp-border px-1.5 py-0.5 font-mono text-[10px] text-wisp-text-secondary hover:text-wisp-text"
                          >
                            {r} ✕
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* System Requirements */}
              {status?.systemReport ? (
                <div className="rounded-xl border border-wisp-border bg-wisp-input p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-wisp-text">
                      <ShieldCheck size={13} className="text-emerald-500" />
                      System Requirements
                    </span>
                    <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                      {status.systemReport.ready ? 'All Met' : 'Check'}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {status.systemReport.checks.map((c) => (
                      <div key={c.name} className="flex items-center justify-between gap-2 border-t border-wisp-border pt-1.5 text-[11px]">
                        <span className="text-wisp-text-secondary">{c.name}</span>
                        <span className={c.passed ? 'font-mono text-[10px] text-emerald-700 dark:text-emerald-300' : 'text-rose-500'}>
                          {c.actual}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Recent History */}
              <div className="rounded-xl border border-wisp-border bg-wisp-input p-3">
                <div className="mb-2 flex items-center justify-between">
                  <span className="font-semibold text-wisp-text">Recent Checks ({history.length})</span>
                  {history.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => void window.wisp.clearWispCheckHistory().then(setHistory)}
                      className="inline-flex items-center gap-1 text-[10px] text-wisp-text-muted hover:text-rose-500"
                    >
                      <Trash2 size={10} />
                      Clear
                    </button>
                  ) : null}
                </div>
                {history.length === 0 ? (
                  <div className="text-[10px] text-wisp-text-muted">No saved proofread sessions yet.</div>
                ) : (
                  <div className="space-y-1.5">
                    {history.slice(0, 6).map((h) => (
                      <div key={h.id} className="flex items-center justify-between gap-2 rounded bg-wisp-surface px-2 py-1 text-[10px]">
                        <span className="truncate font-medium text-wisp-text">{h.title}</span>
                        <span className="shrink-0 font-mono text-wisp-text-muted">
                          {h.overallScore}/100 · {h.issueCount} iss · {h.elapsedMs}ms
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  )
}
