import { useEffect } from 'react'
import { ArrowDown, CheckCircle2, Download, FileText, Layers, ScanText, Share2, X } from 'lucide-react'
import { DOWNLOAD_CONFIG, SUITE_APPS, type SuiteAppId } from '../data/wispContent'
import {
  GraphWispVisual,
  InsyncVisual,
  OmniGlassVisual,
  PdfWispVisual,
} from './ProductVisuals'

type Props = {
  productId: SuiteAppId | null
  onClose: () => void
  onOpenDownload: () => void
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

export function ProductDetailModal({ productId, onClose, onOpenDownload }: Props) {
  useEffect(() => {
    if (!productId) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [productId, onClose])

  if (!productId) return null
  const product = SUITE_APPS.find((p) => p.id === productId)
  if (!product) return null

  const Icon = APP_ICONS[product.id]
  const Visual = APP_VISUALS[product.id]

  return (
    <div
      className="appleModalScrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="product-detail-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="appleModalSheet">
        <div className="appleModalHeader">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div className="appleAppIcon" style={{ background: product.accent }}>
              <Icon size={20} />
            </div>
            <div>
              <span className="appleModalCategory">{product.category}</span>
              <h3 id="product-detail-title">{product.name}</h3>
            </div>
          </div>

          <button
            type="button"
            className="appleModalClose"
            onClick={onClose}
            aria-label={`Close ${product.name} details`}
          >
            <X size={18} />
          </button>
        </div>

        <div className="appleModalBody">
          <p className="appleModalLead">{product.tagline}</p>
          <p className="appleModalDesc">{product.longDescription}</p>

          <div className="appleModalVisual">
            <Visual />
          </div>

          <div className="appleModalMeta">
            <strong>Best for:</strong> {product.idealFor}
          </div>

          <div className="appleModalHighlights">
            {product.highlights.map((h) => (
              <div key={h.title} className="appleModalHighlightCard">
                <h4>
                  <CheckCircle2 size={15} style={{ color: product.accent, flexShrink: 0 }} />
                  {h.title}
                </h4>
                <p>{h.detail}</p>
              </div>
            ))}
          </div>

          <div className="appleModalActions">
            <a
              href={DOWNLOAD_CONFIG.dmgUrl}
              download={DOWNLOAD_CONFIG.fileName}
              className="appleBtn appleBtn--primary"
              onClick={(e) => {
                if (!DOWNLOAD_CONFIG.hasDirectBinary) e.preventDefault()
                onClose()
                onOpenDownload()
              }}
            >
              <Download size={16} />
              Download Wisp Desktop
            </a>
            <a
              href={product.anchor}
              className="appleBtn appleBtn--secondary"
              onClick={onClose}
            >
              <ArrowDown size={15} />
              See section below
            </a>
          </div>
        </div>
      </div>
    </div>
  )
}
