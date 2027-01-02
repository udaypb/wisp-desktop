import { useState } from 'react'
import { Download, FileText, Layers, ScanText, Share2 } from 'lucide-react'
import { DOWNLOAD_CONFIG } from '../data/wispContent'
import './mocks.css'

type MockId = 'editorial' | 'swiss' | 'maccraft' | 'poster' | 'darkpro'

const MOCK_OPTIONS: Array<{ id: MockId; label: string }> = [
  { id: 'editorial', label: '1. Broadsheet (37signals / iA)' },
  { id: 'swiss', label: '2. Swiss Grid (Braun / TE)' },
  { id: 'maccraft', label: '3. Classic Mac (Things 3 / Apple)' },
  { id: 'poster', label: '4. Indie Print (Hard Borders)' },
  { id: 'darkpro', label: '5. Dark Studio (Panic Nova)' },
]

const SUITE_ITEMS = [
  {
    num: '01',
    name: 'InSync Docs',
    role: 'Documents & Writing',
    summary:
      'Write and review documents alongside AI with clear change suggestions, inline comments, and automatic Mac backups.',
    bullets: ['Rich text & clean Markdown', 'Accept or decline every edit', 'Private folders on your Mac'],
    color: '#0d9488',
    tint: '#dff3e4',
    icon: FileText,
  },
  {
    num: '02',
    name: 'Wisp OmniGlass',
    role: 'Floating Assistant',
    summary:
      'Keep ChatGPT, Claude, Gemini, and Perplexity floating quietly over any window with click-through and screen capture.',
    bullets: ['Sign in once to all 4 AIs', 'Hidden from screen sharing', 'Capture behind the window'],
    color: '#0071e3',
    tint: '#dbeafe',
    icon: Layers,
  },
  {
    num: '03',
    name: 'Graph Wisp',
    role: 'Knowledge Map',
    summary:
      'Point it at any folder of notes, PDFs, and documents to map how ideas connect — backed by exact quotes and pages.',
    bullets: ['Works offline out of the box', 'Every link cites the source page', 'Search ideas across folders'],
    color: '#d97706',
    tint: '#fef3c7',
    icon: Share2,
  },
  {
    num: '04',
    name: 'PDF Wisp',
    role: 'PDF & Everyday Tools',
    summary:
      'Convert PDFs into editable Word or Markdown documents and extract text from scanned slides privately offline.',
    bullets: ['PDF to Word, Markdown & text', 'Offline OCR for scans & slides', 'Zero file uploads'],
    color: '#dc2626',
    tint: '#fee2e2',
    icon: ScanText,
  },
]

type Props = {
  onOpenDownload: () => void
}

export function MockGallery({ onOpenDownload }: Props) {
  const [activeMock, setActiveMock] = useState<MockId>('editorial')

  return (
    <div>
      {/* Sticky Mock Switcher */}
      <div className="mockPickerBar">
        <div className="mockPickerTitle">
          <span>5 Non-AI Design Directions</span>
        </div>
        <div className="mockPickerTabs" role="tablist" aria-label="Mock design options">
          {MOCK_OPTIONS.map((opt) => (
            <button
              key={opt.id}
              type="button"
              role="tab"
              aria-selected={activeMock === opt.id}
              className={`mockTabBtn ${activeMock === opt.id ? 'active' : ''}`}
              onClick={() => setActiveMock(opt.id)}
            >
              {opt.label}
            </button>
          ))}
        </div>
        <a href="?" className="mockPickerBack">
          Exit Mocks
        </a>
      </div>

      {/* OPTION 1: Editorial Broadsheet */}
      {activeMock === 'editorial' && (
        <div className="m1Shell">
          <div className="m1Wrap">
            <nav className="m1Nav">
              <div className="m1Brand">
                <img src="/wisp-mark.svg" alt="Wisp" width={30} height={30} />
                <span>Wisp Desktop</span>
                <span className="m1Mono">macOS Suite</span>
              </div>
              <div className="m1NavLinks">
                <a href="#m1-suite">InSync Docs</a>
                <a href="#m1-suite">OmniGlass</a>
                <a href="#m1-suite">Graph Wisp</a>
                <a href="#m1-suite">PDF Wisp</a>
              </div>
              <button type="button" className="m1Btn" onClick={onOpenDownload}>
                <Download size={15} />
                Download for Mac
              </button>
            </nav>

            <header className="m1Hero">
              <div>
                <span className="m1Mono">Edition 0.2 · Mac Desktop Software</span>
                <h1 className="m1Title">
                  Four quiet tools for <em>everyday work</em>, built into one Mac app.
                </h1>
              </div>
              <div className="m1HeroAside">
                <p>
                  Wisp Desktop brings documents, a floating AI window, visual note maps, and offline
                  PDF tools together — saved privately on your Mac without monthly clutter.
                </p>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button type="button" className="m1Btn" onClick={onOpenDownload}>
                    <Download size={16} />
                    Download Wisp ({DOWNLOAD_CONFIG.version})
                  </button>
                  <button type="button" className="m1BtnOutline" onClick={onOpenDownload}>
                    Requirements
                  </button>
                </div>
              </div>
            </header>

            <section id="m1-suite" className="m1Boxes">
              {SUITE_ITEMS.map((item) => (
                <article key={item.num} className="m1Box">
                  <div className="m1BoxHead">
                    <h2>{item.name}</h2>
                    <span className="m1Mono">
                      {item.num} · {item.role}
                    </span>
                  </div>
                  <p>{item.summary}</p>
                  <ul className="m1RuleList">
                    {item.bullets.map((b) => (
                      <li key={b}>{b}</li>
                    ))}
                  </ul>
                </article>
              ))}
            </section>
          </div>
        </div>
      )}

      {/* OPTION 2: Swiss Grid / Industrial Spec */}
      {activeMock === 'swiss' && (
        <div className="m2Shell">
          <div className="m2Wrap">
            <div className="m2Frame">
              <nav className="m2Nav">
                <div className="m2NavCell">
                  <img src="/wisp-mark.svg" alt="Wisp" width={28} height={28} />
                  <strong>WISP DESKTOP</strong>
                </div>
                <div className="m2NavCell m2NavLinks">
                  <a href="#m2-grid">01 Docs</a>
                  <a href="#m2-grid">02 OmniGlass</a>
                  <a href="#m2-grid">03 Graph</a>
                  <a href="#m2-grid">04 PDF</a>
                </div>
                <div className="m2NavCell">
                  <button type="button" className="m2Btn" onClick={onOpenDownload}>
                    <Download size={14} />
                    Download .DMG
                  </button>
                </div>
              </nav>

              <header className="m2Hero">
                <div className="m2HeroMain">
                  <span className="m2SpecTag">
                    <span className="m2OrangeDot" />
                    System Suite // macOS 13+
                  </span>
                  <h1>One Mac host. Four everyday instruments.</h1>
                  <p>
                    Write in InSync Docs, float your AI chats with OmniGlass, connect folders in
                    Graph Wisp, and convert PDFs offline — cleanly packaged in one desktop app.
                  </p>
                </div>

                <div className="m2HeroActionPane">
                  <div className="m2SpecTable">
                    <div className="m2SpecRow">
                      <span>VERSION</span>
                      <strong>{DOWNLOAD_CONFIG.version}</strong>
                    </div>
                    <div className="m2SpecRow">
                      <span>PLATFORM</span>
                      <strong>macOS 13+</strong>
                    </div>
                    <div className="m2SpecRow">
                      <span>APPS INCLUDED</span>
                      <strong>04 MODULES</strong>
                    </div>
                    <div className="m2SpecRow">
                      <span>STORAGE</span>
                      <strong>ON DEVICE</strong>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="m2Btn"
                    style={{ width: '100%', justifyContent: 'center', height: 'auto' }}
                    onClick={onOpenDownload}
                  >
                    <Download size={15} />
                    Download Wisp Desktop
                  </button>
                </div>
              </header>

              <section id="m2-grid" className="m2Grid">
                {SUITE_ITEMS.map((item) => (
                  <article key={item.num} className="m2Module">
                    <div className="m2ModuleTop">
                      <span>WP-{item.num}</span>
                      <span>{item.role.toUpperCase()}</span>
                    </div>
                    <h2>{item.name}</h2>
                    <p>{item.summary}</p>
                    <div className="m2ChipRow">
                      {item.bullets.map((b) => (
                        <span key={b} className="m2Chip">
                          {b}
                        </span>
                      ))}
                    </div>
                  </article>
                ))}
              </section>
            </div>
          </div>
        </div>
      )}

      {/* OPTION 3: Classic Mac Craft (Things 3 / Apple Style) */}
      {activeMock === 'maccraft' && (
        <div className="m3Shell">
          <nav className="m3Nav">
            <div className="m3Brand">
              <img src="/wisp-mark.svg" alt="Wisp" width={32} height={32} />
              <span>Wisp Desktop</span>
            </div>
            <button type="button" className="m3Btn" onClick={onOpenDownload}>
              <Download size={15} />
              Download for Mac
            </button>
          </nav>

          <header className="m3Hero">
            <span style={{ fontSize: '0.85rem', fontWeight: 600, color: '#0071e3' }}>
              Designed for macOS
            </span>
            <h1>Everything you write, read, and organize — in one calm Mac app.</h1>
            <p>
              Wisp Desktop brings together collaborative documents, a quiet floating AI window,
              visual note maps, and offline PDF conversion with native Mac simplicity.
            </p>
            <button
              type="button"
              className="m3Btn"
              style={{ padding: '14px 28px', fontSize: '1rem' }}
              onClick={onOpenDownload}
            >
              <Download size={17} />
              Download Wisp Desktop for macOS
            </button>

            <div className="m3WindowPreview">
              <img src="/images/wisp-settings.png" alt="Real Wisp Desktop Settings window" />
              <div className="m3WindowCopy">
                <span style={{ fontSize: '0.78rem', fontWeight: 600, color: '#0071e3' }}>
                  Native Preferences &amp; Controls
                </span>
                <h3 style={{ margin: 0, fontSize: '1.35rem', letterSpacing: '-0.02em' }}>
                  Simple controls that stay out of your way.
                </h3>
                <p style={{ margin: 0, fontSize: '0.92rem', color: '#6e6e73', lineHeight: 1.55 }}>
                  Adjust translucency, pick your default AI assistant, and switch between every
                  tool in the suite from one clean Mac window.
                </p>
              </div>
            </div>
          </header>

          <section className="m3Band">
            <div className="m3Boxes">
              {SUITE_ITEMS.map((item) => {
                const Icon = item.icon
                return (
                  <article key={item.num} className="m3Card">
                    <div className="m3CardTop">
                      <div className="m3AppIcon" style={{ background: item.color }}>
                        <Icon size={20} />
                      </div>
                      <span style={{ fontSize: '0.78rem', fontWeight: 600, color: '#6e6e73' }}>
                        {item.role}
                      </span>
                    </div>
                    <h2>{item.name}</h2>
                    <p>{item.summary}</p>
                  </article>
                )
              })}
            </div>
          </section>
        </div>
      )}

      {/* OPTION 4: Indie Neo-Brutalist Print */}
      {activeMock === 'poster' && (
        <div className="m4Shell">
          <div className="m4Wrap">
            <nav className="m4Nav">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <img src="/wisp-mark.svg" alt="Wisp" width={36} height={36} />
                <strong style={{ fontSize: '1.25rem' }}>Wisp Desktop</strong>
              </div>
              <button type="button" className="m4Btn" onClick={onOpenDownload}>
                <Download size={16} />
                Download for Mac
              </button>
            </nav>

            <header className="m4Hero">
              <div>
                <h1>Four useful Mac apps. Zero AI clutter.</h1>
                <p>
                  Write documents together, keep ChatGPT or Claude floating quietly, turn folders
                  into visual maps, and convert PDFs without uploading a single file.
                </p>
                <button type="button" className="m4Btn" onClick={onOpenDownload}>
                  <Download size={17} />
                  Download Wisp Desktop (.dmg)
                </button>
              </div>
              <div className="m4PosterNote">
                <strong>What’s inside the box:</strong>
                <br />• InSync Docs (Writing &amp; Edits)
                <br />• Wisp OmniGlass (Floating AI)
                <br />• Graph Wisp (Note Maps)
                <br />• PDF Wisp (Offline PDF Tools)
              </div>
            </header>

            <section className="m4Grid">
              {SUITE_ITEMS.map((item) => {
                const Icon = item.icon
                return (
                  <article key={item.num} className="m4Box">
                    <div className="m4BoxBanner" style={{ background: item.tint }}>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                        <Icon size={16} />
                        {item.role}
                      </span>
                      <span>#{item.num}</span>
                    </div>
                    <div className="m4BoxBody">
                      <h2>{item.name}</h2>
                      <p>{item.summary}</p>
                    </div>
                  </article>
                )
              })}
            </section>
          </div>
        </div>
      )}

      {/* OPTION 5: Dark Studio Pro Tool (Panic Nova Style) */}
      {activeMock === 'darkpro' && (
        <div className="m5Shell">
          <div className="m5Wrap">
            <nav className="m5Nav">
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <img src="/wisp-mark.svg" alt="Wisp" width={34} height={34} />
                <strong style={{ fontSize: '1.15rem' }}>Wisp Desktop</strong>
                <span style={{ fontSize: '0.75rem', color: '#9ca3af' }}>for macOS</span>
              </div>
              <button type="button" className="m5Btn" onClick={onOpenDownload}>
                <Download size={15} />
                Download .dmg
              </button>
            </nav>

            <header className="m5Hero">
              <div>
                <span
                  style={{
                    fontFamily: 'JetBrains Mono, monospace',
                    fontSize: '0.74rem',
                    color: '#f5b942',
                    letterSpacing: '0.08em',
                  }}
                >
                  MAC DESKTOP SUITE · {DOWNLOAD_CONFIG.version}
                </span>
                <h1>Serious Mac tools, unified under one roof.</h1>
                <p>
                  Collaborative documents, a stealth floating AI window, local knowledge graphs, and
                  offline PDF conversion — built to feel fast, quiet, and native on macOS.
                </p>
                <button type="button" className="m5Btn" onClick={onOpenDownload}>
                  <Download size={16} />
                  Download Wisp Desktop for macOS
                </button>
              </div>
              <div className="m5Screenshot">
                <img src="/images/wisp-codex.png" alt="Real Wisp Desktop window screenshot" />
              </div>
            </header>

            <section className="m5Grid">
              {SUITE_ITEMS.map((item) => (
                <article key={item.num} className="m5Card">
                  <div className="m5CardTop">
                    <span>{item.role.toUpperCase()}</span>
                    <span>{item.num}</span>
                  </div>
                  <h2>{item.name}</h2>
                  <p>{item.summary}</p>
                </article>
              ))}
            </section>
          </div>
        </div>
      )}
    </div>
  )
}
