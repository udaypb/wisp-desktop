import { useEffect, useState, type CSSProperties } from 'react'
import {
  ArrowDown,
  ArrowRight,
  Download,
  FileText,
  KeyRound,
  Keyboard,
  Layers,
  Lock,
  Moon,
  ScanText,
  Share2,
  Sparkles,
  Sun,
} from 'lucide-react'
import { HeroHudDemo } from './components/HeroHudDemo'
import { ProductSections } from './components/ProductSections'
import { DownloadModal } from './components/DownloadModal'
import {
  DOWNLOAD_CONFIG,
  SUITE_APPS,
  SUITE_PILLARS,
} from './data/wispContent'

const SUITE_ICONS = {
  insync: FileText,
  omniglass: Layers,
  graphwisp: Share2,
  pdfwisp: ScanText,
}

const PILLAR_ICONS = {
  'all-in-one': Sparkles,
  private: Lock,
  accounts: KeyRound,
  shortcuts: Keyboard,
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof document !== 'undefined') {
      const attr = document.documentElement.getAttribute('data-theme')
      if (attr === 'dark' || attr === 'light') return attr
    }
    return 'light'
  })
  const [downloadModalOpen, setDownloadModalOpen] = useState(false)

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    document.documentElement.style.colorScheme = theme
    try {
      localStorage.setItem('wisp_site_theme', theme)
    } catch {
      // Ignore storage failures
    }
  }, [theme])

  function handlePrimaryDownloadClick(e: React.MouseEvent<HTMLAnchorElement>) {
    if (!DOWNLOAD_CONFIG.hasDirectBinary) {
      e.preventDefault()
    }
    setDownloadModalOpen(true)
  }

  return (
    <div className="landingContainer">
      {/* Subtle drifting grid + wash background matching Insync */}
      <div className="landingBackground" aria-hidden="true">
        <div className="backgroundWash" />
        <div className="backgroundGrid" />
        <div className="backgroundLines" />
      </div>

      <main className="landingContent">
        {/* Top Navigation */}
        <nav className="landingNav">
          <a href="#" className="landingLogo">
            <div className="logoIcon">
              <img src="/wisp-mark.svg" alt="Wisp Desktop Logo" width={42} height={42} />
            </div>
            <div className="landingLogoText">
              <h1>Wisp Desktop</h1>
              <span className="navOsPill">macOS</span>
            </div>
          </a>

          <div className="navLinks">
            <a href="#suite">Suite</a>
            <a href="#insync">Docs</a>
            <a href="#omniglass">OmniGlass</a>
            <a href="#graphwisp">Graph</a>
            <a href="#pdfwisp">PDF Tools</a>
            <a href="#why-wisp">Why Wisp</a>
          </div>

          <div className="navAction">
            <button
              type="button"
              aria-label="Toggle theme"
              title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              className="themeTogglePill"
              onClick={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
            >
              {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
            </button>

            <a
              href={DOWNLOAD_CONFIG.dmgUrl}
              download={DOWNLOAD_CONFIG.fileName}
              onClick={handlePrimaryDownloadClick}
              className="uiButton uiButton--primary uiButton--md navDownloadBtn"
            >
              <Download size={15} />
              Download for Mac
            </a>
          </div>
        </nav>

        {/* Hero Section */}
        <header className="heroSection">
          <h1 className="heroTitle">
            Your everyday AI workspace,
            <br />
            <span className="textGradient">all inside one Mac app.</span>
          </h1>

          <p className="heroSubtitle">
            Wisp Desktop brings together collaborative documents, a floating AI assistant, visual
            knowledge graphs, and offline PDF tools under one clean roof — built for writing,
            research, studying, and everyday work.
          </p>

          <div className="heroActions">
            <a
              href={DOWNLOAD_CONFIG.dmgUrl}
              download={DOWNLOAD_CONFIG.fileName}
              onClick={handlePrimaryDownloadClick}
              className="uiButton uiButton--primary uiButton--lg heroCtaBtn"
            >
              <Download size={18} />
              Download Wisp Desktop for macOS
            </a>

            <button
              type="button"
              onClick={() => setDownloadModalOpen(true)}
              className="uiButton uiButton--ghost uiButton--lg"
            >
              Install guide &amp; requirements
            </button>
          </div>

          <div className="heroMetaSub">
            <span>{DOWNLOAD_CONFIG.version}</span>
            <span>·</span>
            <span>macOS 13 Ventura+</span>
            <span>·</span>
            <span>Free local desktop app (.dmg)</span>
          </div>

          <div className="heroDemoInline">
            <div className="heroDemoShell">
              <HeroHudDemo />
            </div>
          </div>

          <div aria-label="Wisp Desktop suite highlights" className="heroProofRow">
            <span>One Mac download</span>
            <span>4 integrated apps</span>
            <span>Private on your device</span>
          </div>

          <a href="#suite" aria-label="Scroll to explore the suite" className="scrollHint">
            <ArrowDown size={16} />
            <span>Explore the suite</span>
          </a>
        </header>

        {/* Suite Directory Strip */}
        <section id="suite" className="featuresSection">
          <div className="featuresIntro">
            <p>
              Everything you need for day-to-day work in one place — pick any app below to see how
              it fits into Wisp Desktop.
            </p>
          </div>

          <div className="suiteGrid">
            {SUITE_APPS.map((app) => {
              const Icon = SUITE_ICONS[app.id]
              return (
                <a
                  key={app.id}
                  href={app.anchor}
                  className="featureCard"
                  style={{ '--card-accent': app.accent } as CSSProperties}
                >
                  <div className="featureTop">
                    <div className="featureTopLeft">
                      <div className="featureIcon">
                        <Icon size={17} />
                      </div>
                      <span className="featureLabel">{app.category}</span>
                    </div>
                  </div>
                  <h3>{app.name}</h3>
                  <p>{app.summary}</p>
                  <span className="featureJumpLink">
                    Explore {app.name} <ArrowRight size={13} />
                  </span>
                </a>
              )
            })}
          </div>
        </section>
      </main>

      {/* Dedicated Sections for Every Product in the Suite */}
      <div id="products" className="landingAboutWrap">
        <div className="landingAboutHero">
          <h2 className="landingAboutH2">
            <span>Four focused tools,</span>
            <br />
            <span className="heroGradient">one unified desktop suite.</span>
          </h2>
          <p className="aboutSubtitle">
            Download Wisp Desktop once and open any app from a single home screen — whether you are
            writing a paper, asking an assistant over your screen, organizing PDFs, or mapping your
            notes.
          </p>
        </div>

        <ProductSections />

        {/* Standardized Everyday-User Benefits Boxes */}
        <section id="why-wisp" className="aclSection">
          <div className="aclSectionHeader">
            <div className="aclSectionPill">Built for Everyone</div>
            <h2 className="aclSectionTitle">Simple on the surface. Private underneath.</h2>
            <p className="aclSectionSubtitle">
              Designed so anyone can sit down and get work done immediately — without setting up
              servers, configuring developer tools, or handing files over to the cloud.
            </p>
          </div>

          <div className="pillarsBoxGrid">
            {SUITE_PILLARS.map((pillar) => {
              const Icon = PILLAR_ICONS[pillar.id]
              return (
                <div
                  key={pillar.title}
                  className="pillarBox"
                  style={{ '--card-accent': pillar.accent } as CSSProperties}
                >
                  <div className="pillarBoxTop">
                    <div className="pillarTitleGroup">
                      <span className="pillarIconBadge">
                        <Icon size={16} />
                      </span>
                      <h3>{pillar.title}</h3>
                    </div>
                    <span className="aclKindTag">{pillar.tag}</span>
                  </div>
                  <p>{pillar.description}</p>
                </div>
              )
            })}
          </div>
        </section>

        {/* Bottom Download CTA */}
        <section id="download" className="aboutCta">
          <h2>Ready when you are.</h2>
          <p>
            Download Wisp Desktop to get InSync Docs, Wisp OmniGlass, Graph Wisp, and PDF tools
            together in one clean Mac app.
          </p>
          <div className="heroActions">
            <a
              href={DOWNLOAD_CONFIG.dmgUrl}
              download={DOWNLOAD_CONFIG.fileName}
              onClick={handlePrimaryDownloadClick}
              className="uiButton uiButton--primary uiButton--lg heroCtaBtn"
            >
              <Download size={18} />
              Download Wisp Desktop for macOS ({DOWNLOAD_CONFIG.version})
            </a>
            <button
              type="button"
              onClick={() => setDownloadModalOpen(true)}
              className="uiButton uiButton--ghost uiButton--lg"
            >
              Install guide
            </button>
          </div>
        </section>
      </div>

      {/* Footer */}
      <footer className="landingContent">
        <div className="siteFooter">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <img src="/wisp-mark.svg" alt="Wisp Desktop" width={22} height={22} />
            <span>Wisp Desktop · All-in-one AI workspace for macOS</span>
          </div>
          <div className="siteFooterLinks">
            <a href="#insync">InSync Docs</a>
            <a href="#omniglass">Wisp OmniGlass</a>
            <a href="#graphwisp">Graph Wisp</a>
            <a href="#pdfwisp">PDF Wisp</a>
            <a href="#why-wisp">Why Wisp</a>
            <a href={DOWNLOAD_CONFIG.repoUrl} target="_blank" rel="noreferrer">
              GitHub
            </a>
          </div>
        </div>
      </footer>

      <DownloadModal open={downloadModalOpen} onClose={() => setDownloadModalOpen(false)} />
    </div>
  )
}
