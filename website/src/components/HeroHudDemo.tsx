import type { CSSProperties } from 'react'
import { ArrowUpRight, FileText, Layers, ScanText, Share2 } from 'lucide-react'
import { SUITE_APPS } from '../data/wispContent'
import {
  GraphWispVisual,
  InsyncVisual,
  OmniGlassVisual,
  PdfWispVisual,
} from './ProductVisuals'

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

export function HeroHudDemo() {
  return (
    <div className="suiteWindowCard">
      <div className="suiteWindowChrome">
        <div className="hudBrandCluster">
          <div className="hudTrafficLights" aria-hidden="true">
            <span className="hudTL" style={{ background: '#ff5f57' }} />
            <span className="hudTL" style={{ background: '#febc2e' }} />
            <span className="hudTL" style={{ background: '#28c840' }} />
          </div>
          <span className="hudBrandTitle">Wisp Desktop</span>
        </div>
        <span className="suiteWindowSubtitle">4 workspace apps under one roof</span>
      </div>

      <div className="suiteWindowGrid">
        {SUITE_APPS.map((app) => {
          const Icon = APP_ICONS[app.id]
          const Visual = APP_VISUALS[app.id]
          return (
            <a
              key={app.id}
              href={app.anchor}
              className="suiteBoxCard"
              style={{ '--card-accent': app.accent } as CSSProperties}
            >
              <div className="suiteBoxVisual">
                <Visual compact />
                <span className="suiteBoxBadge">{app.badge}</span>
              </div>

              <div className="suiteBoxBody">
                <div className="suiteBoxTop">
                  <div className="suiteBoxIcon">
                    <Icon size={17} />
                  </div>
                  <div className="suiteBoxTitles">
                    <span className="suiteBoxCategory">{app.category}</span>
                    <h3>{app.name}</h3>
                  </div>
                  <ArrowUpRight size={15} className="suiteBoxArrow" />
                </div>
                <p>{app.summary}</p>
              </div>
            </a>
          )
        })}
      </div>

      <div className="suiteWindowFooter">
        <span>macOS 13 Ventura or newer</span>
        <span>·</span>
        <span>Private local storage</span>
        <span>·</span>
        <span>All tools included in one download</span>
      </div>
    </div>
  )
}
