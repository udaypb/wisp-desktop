import { ArrowRight, CheckCircle2, FileText, Layers, ScanText, Share2 } from 'lucide-react'
import { SUITE_APPS, type SuiteAppId } from '../data/wispContent'
import {
  GraphWispVisual,
  InsyncVisual,
  OmniGlassVisual,
  PdfWispVisual,
} from './ProductVisuals'

type Props = {
  onSelectProduct: (id: SuiteAppId) => void
}

const APP_ICONS = {
  insync: FileText,
  omniglass: Layers,
  graphwisp: Share2,
  pdfwisp: ScanText,
}

const APP_VISUALS = {
  insync: InsyncVisual,
  omniglass: OmniGlassVisual,
  graphwisp: GraphWispVisual,
  pdfwisp: PdfWispVisual,
}

export function ProductSections({ onSelectProduct }: Props) {
  return (
    <div className="appleSpreadsWrap">
      {SUITE_APPS.map((app, idx) => {
        const Icon = APP_ICONS[app.id]
        const Visual = APP_VISUALS[app.id]
        const isReversed = idx % 2 === 1
        const isGreyBand = idx % 2 === 1

        return (
          <section
            key={app.id}
            id={app.anchor.replace('#', '')}
            className={`appleSpreadBand ${isGreyBand ? 'appleSpreadBand--grey' : ''}`}
          >
            <div className={`appleSpreadGrid ${isReversed ? 'appleSpreadGrid--reverse' : ''}`}>
              {/* Story + Clickable Feature Boxes */}
              <div className="appleSpreadCopy">
                <div className="appleSpreadHeader">
                  <div className="appleAppIcon appleAppIcon--sm" style={{ background: app.accent }}>
                    <Icon size={17} />
                  </div>
                  <span className="appleSpreadCategory">{app.category}</span>
                  <span className="appleSpreadBadge">{app.badge}</span>
                </div>

                <h3>{app.name}</h3>
                <p className="appleSpreadLead">{app.tagline}</p>
                <p className="appleSpreadDesc">{app.longDescription}</p>

                <div className="appleSpreadBoxes">
                  {app.highlights.map((h) => (
                    <div key={h.title} className="appleMiniFeatureBox">
                      <h4>
                        <CheckCircle2 size={14} style={{ color: app.accent, flexShrink: 0 }} />
                        {h.title}
                      </h4>
                      <p>{h.detail}</p>
                    </div>
                  ))}
                </div>

                <div>
                  <button
                    type="button"
                    className="appleTextLink"
                    onClick={() => onSelectProduct(app.id)}
                  >
                    Open full {app.name} overview <ArrowRight size={14} />
                  </button>
                </div>
              </div>

              {/* Clean Product Frame */}
              <div className="appleSpreadVisualCard">
                <div className="appleSpreadVisualChrome">
                  <div className="appleCarouselTraffic" aria-hidden="true">
                    <span style={{ background: '#ff5f57' }} />
                    <span style={{ background: '#febc2e' }} />
                    <span style={{ background: '#28c840' }} />
                  </div>
                  <span>{app.name}</span>
                </div>
                <div className="appleSpreadVisualBody">
                  <Visual />
                </div>
              </div>
            </div>
          </section>
        )
      })}
    </div>
  )
}
