import { useState } from 'react'
import {
  ArrowRight,
  Download,
  FileText,
  KeyRound,
  Keyboard,
  Layers,
  Lock,
  ScanText,
  Share2,
  Sparkles,
} from 'lucide-react'
import { HeroCarousel } from './components/HeroCarousel'
import { ProductSections } from './components/ProductSections'
import { ProductDetailModal } from './components/ProductDetailModal'
import { DownloadModal } from './components/DownloadModal'
import { MockGallery } from './mocks/MockGallery'
import {
  DOWNLOAD_CONFIG,
  SUITE_APPS,
  SUITE_PILLARS,
  type SuiteAppId,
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
  const [downloadModalOpen, setDownloadModalOpen] = useState(false)
  const [selectedProductId, setSelectedProductId] = useState<SuiteAppId | null>(null)

  const isMockGallery =
    typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('mocks') === '1'

  if (isMockGallery) {
    return (
      <>
        <MockGallery onOpenDownload={() => setDownloadModalOpen(true)} />
        <DownloadModal open={downloadModalOpen} onClose={() => setDownloadModalOpen(false)} />
      </>
    )
  }

  function handlePrimaryDownloadClick(e: React.MouseEvent<HTMLAnchorElement>) {
    if (!DOWNLOAD_CONFIG.hasDirectBinary) {
      e.preventDefault()
    }
    setDownloadModalOpen(true)
  }

  return (
    <div className="appleShell">
      {/* Top Navigation */}
      <header className="appleNavBar">
        <div className="appleNavInner">
          <a href="#" className="appleBrand">
            <img src="/wisp-mark.svg" alt="Wisp Desktop Logo" width={32} height={32} />
            <span>Wisp Desktop</span>
          </a>

          <nav className="appleNavLinks" aria-label="Main navigation">
            <a href="#suite">Apps</a>
            <a href="#insync">InSync Docs</a>
            <a href="#omniglass">OmniGlass</a>
            <a href="#graphwisp">Graph Wisp</a>
            <a href="#pdfwisp">PDF Wisp</a>
            <a href="#why-wisp">Privacy</a>
          </nav>

          <a
            href={DOWNLOAD_CONFIG.dmgUrl}
            download={DOWNLOAD_CONFIG.fileName}
            onClick={handlePrimaryDownloadClick}
            className="appleBtn appleBtn--primary appleBtn--sm appleNavDownload"
          >
            <Download size={14} />
            Download for Mac
          </a>
        </div>
      </header>

      <main>
        {/* Hero + Multi-Card Carousel */}
        <section className="appleHeroSection">
          <div className="appleHeroIntro">
            <span className="appleHeroTag">For macOS 13 and newer</span>
            <h1>Your documents, AI chats, notes, and PDFs in one Mac app.</h1>
            <p>
              Wisp Desktop puts four everyday tools inside one fast download. Keep your files on
              your Mac and use the AI accounts you already have.
            </p>

            <div className="appleHeroCtas">
              <a
                href={DOWNLOAD_CONFIG.dmgUrl}
                download={DOWNLOAD_CONFIG.fileName}
                onClick={handlePrimaryDownloadClick}
                className="appleBtn appleBtn--primary appleBtn--lg"
              >
                <Download size={17} />
                Download for macOS
              </a>
              <button
                type="button"
                onClick={() => setDownloadModalOpen(true)}
                className="appleBtn appleBtn--secondary appleBtn--lg"
              >
                How to install
              </button>
            </div>

            <div className="appleHeroMeta">
              <span>{DOWNLOAD_CONFIG.version}</span>
              <span>·</span>
              <span>macOS 13+</span>
              <span>·</span>
              <span>Free download (.dmg)</span>
            </div>
          </div>

          <div className="appleHeroCarouselWrap">
            <HeroCarousel onSelectProduct={(id) => setSelectedProductId(id)} />
          </div>
        </section>

        {/* Clickable 2x2 Suite Directory Cards */}
        <section id="suite" className="appleBand appleBand--grey">
          <div className="appleSectionContainer">
            <div className="appleSectionHead">
              <span className="appleEyebrow">Inside Wisp Desktop</span>
              <h2>Four tools included in one download.</h2>
              <p>Click any card to read more about what each tool does.</p>
            </div>

            <div className="appleCardsGrid">
              {SUITE_APPS.map((app) => {
                const Icon = SUITE_ICONS[app.id]
                return (
                  <button
                    key={app.id}
                    type="button"
                    className="appleProductCard"
                    onClick={() => setSelectedProductId(app.id)}
                  >
                    <div className="appleProductCardTop">
                      <div className="appleAppIcon" style={{ background: app.accent }}>
                        <Icon size={20} />
                      </div>
                      <span className="appleCardRole">{app.category}</span>
                    </div>

                    <h3>{app.name}</h3>
                    <p>{app.summary}</p>

                    <div className="appleCardFooter">
                      <span className="appleCardLink">
                        Read more <ArrowRight size={14} />
                      </span>
                      <span className="appleSpreadBadge">{app.badge}</span>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        </section>

        {/* Dedicated Alternating Product Spreads */}
        <ProductSections onSelectProduct={(id) => setSelectedProductId(id)} />

        {/* Built for Everyone */}
        <section id="why-wisp" className="appleBand appleBand--grey">
          <div className="appleSectionContainer">
            <div className="appleSectionHead">
              <span className="appleEyebrow">Why Wisp Desktop</span>
              <h2>Direct, fast, and private.</h2>
              <p>
                No extra accounts to create, no servers to set up, and no cloud uploads required.
              </p>
            </div>

            <div className="appleCardsGrid">
              {SUITE_PILLARS.map((pillar) => {
                const Icon = PILLAR_ICONS[pillar.id]
                return (
                  <div key={pillar.id} className="applePillarCard">
                    <div className="appleProductCardTop">
                      <div className="applePillarIcon">
                        <Icon size={18} />
                      </div>
                      <span className="appleSpreadBadge">{pillar.tag}</span>
                    </div>
                    <h3>{pillar.title}</h3>
                    <p>{pillar.description}</p>
                  </div>
                )
              })}
            </div>
          </div>
        </section>

        {/* Bottom Download CTA */}
        <section id="download" className="appleBottomCta">
          <h2>Download Wisp Desktop</h2>
          <p>
            Free to install on macOS 13 and newer. Includes InSync Docs, Wisp OmniGlass, Graph
            Wisp, and PDF tools.
          </p>
          <div className="appleHeroCtas">
            <a
              href={DOWNLOAD_CONFIG.dmgUrl}
              download={DOWNLOAD_CONFIG.fileName}
              onClick={handlePrimaryDownloadClick}
              className="appleBtn appleBtn--primary appleBtn--lg"
            >
              <Download size={17} />
              Download for macOS ({DOWNLOAD_CONFIG.version})
            </a>
            <button
              type="button"
              onClick={() => setDownloadModalOpen(true)}
              className="appleBtn appleBtn--secondary appleBtn--lg"
            >
              How to install
            </button>
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="appleFooter">
        <div className="appleFooterInner">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <img src="/wisp-mark.svg" alt="Wisp Desktop" width={22} height={22} />
            <span>Wisp Desktop for macOS</span>
          </div>
          <div className="appleFooterLinks">
            <a href="#insync">InSync Docs</a>
            <a href="#omniglass">Wisp OmniGlass</a>
            <a href="#graphwisp">Graph Wisp</a>
            <a href="#pdfwisp">PDF Wisp</a>
            <a href="#why-wisp">Privacy</a>
            <a href={DOWNLOAD_CONFIG.repoUrl} target="_blank" rel="noreferrer">
              GitHub
            </a>
          </div>
        </div>
      </footer>

      <ProductDetailModal
        productId={selectedProductId}
        onClose={() => setSelectedProductId(null)}
        onOpenDownload={() => setDownloadModalOpen(true)}
      />

      <DownloadModal open={downloadModalOpen} onClose={() => setDownloadModalOpen(false)} />
    </div>
  )
}
