import type { CSSProperties } from 'react'
import {
  Camera,
  Columns2,
  EyeOff,
  FileCheck2,
  FileCode2,
  FileText,
  FolderOpen,
  GitMerge,
  Layers,
  MessageSquare,
  Mic,
  ScanText,
  Search,
  Share2,
  ShieldCheck,
  Sparkles,
  TerminalSquare,
  Users,
} from 'lucide-react'
import {
  GraphWispVisual,
  InsyncVisual,
  OmniGlassVisual,
  PdfWispVisual,
} from './ProductVisuals'

export function ProductSections() {
  return (
    <div className="productShowcaseStack">
      {/* 1. InSync Docs */}
      <section
        id="insync"
        className="productSection"
        style={{ '--section-accent': '#0d9488' } as CSSProperties}
      >
        <div className="productSectionHeader">
          <div className="productSectionTitleBlock">
            <div className="productPillRow">
              <span className="productCategoryPill">
                <FileText size={12} />
                Documents &amp; Collaborative Editor
              </span>
              <span className="productVersionPill">Included in Wisp Desktop</span>
            </div>
            <h3 className="productSectionTitle">
              InSync Docs — Write, edit, and review together with AI.
            </h3>
            <p className="productSectionDesc">
              A calm, modern document workspace built for both people and AI assistants. Draft
              notes, essays, project plans, or specs in one shared document where every suggestion,
              comment, and change is clearly attributed and always under your control.
            </p>
          </div>
        </div>

        <div className="productShowcaseSplit">
          <div className="productArtworkFrame">
            <div className="productArtworkChrome">
              <span>InSync Docs · Live Collaborative Workspace</span>
              <span className="artworkStatusDot" />
            </div>
            <div className="productVisualSlot">
              <InsyncVisual />
            </div>
          </div>

          <div className="standardBoxGrid">
            <div className="productFeatureBox">
              <h4>
                <span className="boxIconChip">
                  <Sparkles size={14} />
                </span>
                Rich Text &amp; Clean Formatting
              </h4>
              <p>
                Write naturally with headings, lists, tables, and task checklists, or switch cleanly
                to Markdown whenever you want plain text.
              </p>
            </div>
            <div className="productFeatureBox">
              <h4>
                <span className="boxIconChip">
                  <GitMerge size={14} />
                </span>
                Approve Changes First
              </h4>
              <p>
                AI helpers never silently overwrite your writing. Every revision arrives as a clear
                suggestion you can accept or decline.
              </p>
            </div>
            <div className="productFeatureBox">
              <h4>
                <span className="boxIconChip">
                  <MessageSquare size={14} />
                </span>
                Context-Aware Comments
              </h4>
              <p>
                Highlight any sentence to leave feedback or ask for a rewrite. Comments stay
                anchored to the exact paragraph you selected.
              </p>
            </div>
            <div className="productFeatureBox">
              <h4>
                <span className="boxIconChip">
                  <Users size={14} />
                </span>
                Local or Shared Live
              </h4>
              <p>
                Keep documents saved privately in any folder on your Mac with automatic backups, or
                invite teammates into a shared space.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Wisp OmniGlass */}
      <section
        id="omniglass"
        className="productSection"
        style={{ '--section-accent': '#6366f1' } as CSSProperties}
      >
        <div className="productSectionHeader">
          <div className="productSectionTitleBlock">
            <div className="productPillRow">
              <span className="productCategoryPill">
                <Layers size={12} />
                Floating AI Assistant
              </span>
              <span className="productVersionPill">Included in Wisp Desktop</span>
            </div>
            <h3 className="productSectionTitle">
              Wisp OmniGlass — Keep every AI assistant right beside your work.
            </h3>
            <p className="productSectionDesc">
              A sleek, translucent window that floats cleanly above your browser, slides, or code.
              Sign in once to ChatGPT, Claude, Gemini, or Perplexity, fade the window out of your
              way when reading, and share what is on your screen in one shortcut.
            </p>
          </div>
        </div>

        <div className="productShowcaseSplit productShowcaseSplit--reverse">
          <div className="productArtworkFrame">
            <div className="productArtworkChrome">
              <span>Wisp OmniGlass · Transparent Overlay &amp; Screen Capture</span>
              <span className="artworkStatusDot" />
            </div>
            <div className="productVisualSlot">
              <OmniGlassVisual />
            </div>
          </div>

          <div className="standardBoxGrid">
            <div className="productFeatureBox">
              <h4>
                <span className="boxIconChip">
                  <EyeOff size={14} />
                </span>
                Quiet &amp; Click-Through
              </h4>
              <p>
                Adjust transparency to match your workflow, hide the window in one keypress, or
                turn on click-through to interact behind it.
              </p>
            </div>
            <div className="productFeatureBox">
              <h4>
                <span className="boxIconChip">
                  <Columns2 size={14} />
                </span>
                All AI Accounts &amp; Split View
              </h4>
              <p>
                Switch instantly between ChatGPT, Claude, Gemini, and Perplexity — or view two
                assistants side by side in the same window.
              </p>
            </div>
            <div className="productFeatureBox">
              <h4>
                <span className="boxIconChip">
                  <Camera size={14} />
                </span>
                Instant Screen Context
              </h4>
              <p>
                Press ⌥⌘H to capture what is behind Wisp and send it straight to your active AI chat
                without manually uploading screenshots.
              </p>
            </div>
            <div className="productFeatureBox">
              <h4>
                <span className="boxIconChip">
                  <Mic size={14} />
                </span>
                Voice &amp; Built-In Terminal
              </h4>
              <p>
                Speak naturally with local transcription on your Mac, or switch to the integrated
                terminal tab for coding help anytime.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Graph Wisp */}
      <section
        id="graphwisp"
        className="productSection"
        style={{ '--section-accent': '#d97706' } as CSSProperties}
      >
        <div className="productSectionHeader">
          <div className="productSectionTitleBlock">
            <div className="productPillRow">
              <span className="productCategoryPill">
                <Share2 size={12} />
                Knowledge Graphs &amp; Research
              </span>
              <span className="productVersionPill">Included in Wisp Desktop</span>
            </div>
            <h3 className="productSectionTitle">
              Graph Wisp — See how your notes, PDFs, and ideas connect.
            </h3>
            <p className="productSectionDesc">
              Point Graph Wisp at any folder on your Mac and turn scattered notes, documents, PDFs,
              and project files into a clear visual map — complete with exact quotes and page
              references so you always know where every idea came from.
            </p>
          </div>
        </div>

        <div className="productShowcaseSplit">
          <div className="productArtworkFrame">
            <div className="productArtworkChrome">
              <span>Graph Wisp · Citation-Backed Knowledge Map</span>
              <span className="artworkStatusDot" />
            </div>
            <div className="productVisualSlot">
              <GraphWispVisual />
            </div>
          </div>

          <div className="standardBoxGrid">
            <div className="productFeatureBox">
              <h4>
                <span className="boxIconChip">
                  <FolderOpen size={14} />
                </span>
                Pick Any Folder, Instant Map
              </h4>
              <p>
                Works immediately out of the box with no API keys or setup. Index hundreds of notes,
                handouts, and files in seconds on your Mac.
              </p>
            </div>
            <div className="productFeatureBox">
              <h4>
                <span className="boxIconChip">
                  <Search size={14} />
                </span>
                Find Hidden Connections
              </h4>
              <p>
                Search across topics, trace how two concepts link across different files, and jump
                straight to the matching paragraph.
              </p>
            </div>
            <div className="productFeatureBox">
              <h4>
                <span className="boxIconChip">
                  <ShieldCheck size={14} />
                </span>
                Verified Citations Only
              </h4>
              <p>
                Every connection shows the exact source file, line, or PDF page behind it — never
                guesswork or unverified summaries.
              </p>
            </div>
            <div className="productFeatureBox">
              <h4>
                <span className="boxIconChip">
                  <TerminalSquare size={14} />
                </span>
                Share Context With Your AI
              </h4>
              <p>
                Send a clean summary of connected notes and citations straight to InSync Docs or
                Wisp OmniGlass without pasting files by hand.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* 4. PDF Wisp & Everyday Needs */}
      <section
        id="pdfwisp"
        className="productSection"
        style={{ '--section-accent': '#0284c7' } as CSSProperties}
      >
        <div className="productSectionHeader">
          <div className="productSectionTitleBlock">
            <div className="productPillRow">
              <span className="productCategoryPill">
                <ScanText size={12} />
                PDF Converter &amp; Everyday Needs
              </span>
              <span className="productVersionPill">Offline Suite Tool</span>
            </div>
            <h3 className="productSectionTitle">
              PDF Wisp — Convert PDFs and scan slides privately offline.
            </h3>
            <p className="productSectionDesc">
              Built for everyday document tasks without uploading personal contracts, papers, or
              class handouts to random websites. Convert files cleanly and read scanned pages right
              on your Mac.
            </p>
          </div>
        </div>

        <div className="productShowcaseSplit productShowcaseSplit--reverse">
          <div className="productArtworkFrame">
            <div className="productArtworkChrome">
              <span>PDF Wisp · Offline Converter &amp; Local OCR</span>
              <span className="artworkStatusDot" />
            </div>
            <div className="productVisualSlot">
              <PdfWispVisual />
            </div>
          </div>

          <div className="standardBoxGrid standardBoxGrid--stack">
            <div className="productFeatureBox">
              <h4>
                <span className="boxIconChip">
                  <FileCode2 size={14} />
                </span>
                PDF to Word &amp; Markdown
              </h4>
              <p>
                Turn static PDFs into editable Word documents, Markdown notes, or clean plain text
                while keeping headings, lists, and tables intact.
              </p>
            </div>
            <div className="productFeatureBox">
              <h4>
                <span className="boxIconChip">
                  <ScanText size={14} />
                </span>
                Built-In Offline OCR
              </h4>
              <p>
                Extract searchable, copyable text from scanned handouts, lecture slides, and photos
                with zero internet connection required.
              </p>
            </div>
            <div className="productFeatureBox">
              <h4>
                <span className="boxIconChip">
                  <FileCheck2 size={14} />
                </span>
                Ready for Docs &amp; Knowledge Maps
              </h4>
              <p>
                Open converted pages directly in InSync Docs for editing or pull them into Graph
                Wisp with page numbers preserved.
              </p>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
