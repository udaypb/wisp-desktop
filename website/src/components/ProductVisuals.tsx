import {
  ArrowRight,
  Bot,
  Camera,
  Check,
  FileText,
  MessageSquare,
  SlidersHorizontal,
  Sparkles,
  X,
} from 'lucide-react'

type VisualProps = {
  compact?: boolean
}

export function PreferencesVisual() {
  return (
    <div className="pvCanvas">
      <div className="pvDocCard">
        <div className="pvDocTop">
          <span className="pvDocFile" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <SlidersHorizontal size={13} style={{ color: '#0071e3' }} />
            Wisp Preferences
          </span>
          <span className="pvStdTag">macOS Standard</span>
        </div>

        <div className="pvPrefRows">
          <div className="pvPrefRow">
            <span>Default AI Assistant</span>
            <span className="pvSelectPill">ChatGPT ▾</span>
          </div>

          <div className="pvPrefRow">
            <span>Window Opacity</span>
            <div className="pvSliderTrack">
              <div className="pvSliderFill" style={{ width: '88%' }} />
              <div className="pvSliderThumb" style={{ left: '88%' }} />
            </div>
          </div>

          <div className="pvPrefRow">
            <span>Click-Through Mode</span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="pvKeycap">⌥⌘C</span>
              <span className="pvToggleOn">
                <span />
              </span>
            </div>
          </div>

          <div className="pvPrefRow">
            <span>Capture Behind Window</span>
            <span className="pvKeycap">⌥⌘H</span>
          </div>
        </div>
      </div>
    </div>
  )
}

export function InsyncVisual({ compact = false }: VisualProps) {
  return (
    <div className={`pvCanvas ${compact ? 'pvCanvas--compact' : ''}`}>
      <div className="pvDocCard">
        <div className="pvDocTop">
          <span className="pvDocFile">Project Brief.md</span>
          <div className="pvMiniPills">
            <span className="pvMiniPill active">Rich Text</span>
            <span className="pvMiniPill">Markdown</span>
          </div>
        </div>

        <div className="pvDocLines">
          <div className="pvDocLineRow">
            <span className="pvDocText">
              Launch checklist covers onboarding, offline backups
              <span className="pvCursor" style={{ '--c': '#0d9488' } as React.CSSProperties}>
                <span className="pvCursorTag">Maya</span>
              </span>
            </span>
          </div>

          <div className="pvDiffChip">
            <span className="pvDiffDel">- Ship Friday</span>
            <span className="pvDiffAdd">+ Ship Friday after final review</span>
            <span className="pvDiffBtns" aria-hidden="true">
              <span className="pvDiffBtn accept">
                <Check size={10} />
              </span>
              <span className="pvDiffBtn reject">
                <X size={10} />
              </span>
            </span>
          </div>

          {!compact && (
            <div className="pvCommentCard">
              <span className="pvCommentAuthor">
                <Bot size={11} />
                Comment from Maya
              </span>
              <span className="pvCommentBody">
                Let's add a backup check before Friday's release.
              </span>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

export function OmniGlassVisual({ compact = false }: VisualProps) {
  return (
    <div className={`pvCanvas ${compact ? 'pvCanvas--compact' : ''}`}>
      {/* Background workspace window behind Wisp */}
      <div className="pvBgWindow" aria-hidden="true">
        <div className="pvBgBar">
          <span />
          <span />
          <span />
        </div>
        <div className="pvBgLines">
          <div style={{ width: '68%' }} />
          <div style={{ width: '88%' }} />
          <div style={{ width: '54%' }} />
        </div>
      </div>

      {/* Floating light frosted Wisp OmniGlass card */}
      <div className="pvFloatGlass">
        <div className="pvFloatTabs">
          <span className="pvFloatTab active">ChatGPT</span>
          <span className="pvFloatTab">Claude</span>
          <span className="pvFloatTab">Gemini</span>
          <span className="pvFloatTab">Perp</span>
        </div>

        <div className="pvFloatBody">
          <div className="pvFloatCapture">
            <Camera size={11} />
            <span>Screen behind window attached</span>
          </div>
          <div className="pvFloatReply">
            <Sparkles size={11} style={{ flexShrink: 0, marginTop: 2, color: '#0071e3' }} />
            <span>
              {compact
                ? 'Explaining the highlighted section right over your app.'
                : 'Reading the chart behind Wisp and summarizing the three key takeaways without switching windows.'}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

export function GraphWispVisual({ compact = false }: VisualProps) {
  return (
    <div className={`pvCanvas ${compact ? 'pvCanvas--compact' : ''}`}>
      <svg
        viewBox="0 0 360 170"
        className="pvGraphSvg"
        role="img"
        aria-label="Visual map of connected notes, PDFs, and citations"
      >
        <path d="M 78 52 C 125 52, 130 85, 180 85" className="pvEdge pvEdge--amber" />
        <path d="M 78 122 C 125 122, 130 85, 180 85" className="pvEdge pvEdge--teal" />
        <path d="M 180 85 C 230 85, 235 46, 282 46" className="pvEdge pvEdge--sky" />
        <path d="M 180 85 C 230 85, 235 124, 282 124" className="pvEdge pvEdge--amber" />

        <g transform="translate(18, 34)">
          <rect width="100" height="34" rx="9" className="pvSvgNode" />
          <circle cx="16" cy="17" r="4.5" fill="#d97706" />
          <text x="27" y="21" className="pvSvgText">
            Lecture.pdf
          </text>
        </g>

        <g transform="translate(18, 104)">
          <rect width="100" height="34" rx="9" className="pvSvgNode" />
          <circle cx="16" cy="17" r="4.5" fill="#0d9488" />
          <text x="27" y="21" className="pvSvgText">
            Study Notes
          </text>
        </g>

        <g transform="translate(132, 65)">
          <rect width="96" height="40" rx="11" className="pvSvgNode pvSvgNode--hub" />
          <circle cx="17" cy="20" r="5" fill="#d97706" />
          <text x="29" y="24" className="pvSvgText pvSvgText--bold">
            Key Idea
          </text>
        </g>

        <g transform="translate(242, 28)">
          <rect width="102" height="34" rx="9" className="pvSvgNode" />
          <circle cx="16" cy="17" r="4.5" fill="#0071e3" />
          <text x="27" y="21" className="pvSvgText">
            Draft Spec
          </text>
        </g>

        <g transform="translate(242, 106)">
          <rect width="102" height="34" rx="9" className="pvSvgNode" />
          <circle cx="16" cy="17" r="4.5" fill="#d97706" />
          <text x="27" y="21" className="pvSvgText">
            Page 4 Quote
          </text>
        </g>
      </svg>

      {!compact && (
        <div className="pvCitationBar">
          <MessageSquare size={11} />
          <span>Lecture.pdf, page 4: &quot;Direct link verified from your folder&quot;</span>
        </div>
      )}
    </div>
  )
}

export function PdfWispVisual({ compact = false }: VisualProps) {
  return (
    <div className={`pvCanvas ${compact ? 'pvCanvas--compact' : ''}`}>
      <div className="pvConvertFlow">
        <div className="pvSheet pvSheet--pdf">
          <div className="pvSheetBadge">PDF</div>
          <div className="pvSheetLine strong" style={{ width: '72%' }} />
          <div className="pvSheetLine" style={{ width: '90%' }} />
          <div className="pvSheetBox" />
          <div className="pvSheetLine" style={{ width: '64%' }} />
        </div>

        <div className="pvFlowArrow">
          <ArrowRight size={14} />
          <span>Offline</span>
        </div>

        <div className="pvSheet pvSheet--out">
          <div className="pvSheetBadge out">
            <FileText size={10} />
            DOCX / MD
          </div>
          <div className="pvSheetLine strong" style={{ width: '78%' }} />
          <div className="pvSheetBullets">
            <span />
            <div className="pvSheetLine" style={{ width: '76%' }} />
          </div>
          <div className="pvSheetBullets">
            <span />
            <div className="pvSheetLine" style={{ width: '62%' }} />
          </div>
          {!compact && <div className="pvOcrPill">Searchable OCR Text</div>}
        </div>
      </div>
    </div>
  )
}
