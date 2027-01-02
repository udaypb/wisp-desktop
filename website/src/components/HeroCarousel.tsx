import { useEffect, useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react'
import { HERO_CAROUSEL_SLIDES, type SuiteAppId } from '../data/wispContent'
import {
  GraphWispVisual,
  InsyncVisual,
  OmniGlassVisual,
  PdfWispVisual,
  PreferencesVisual,
} from './ProductVisuals'

type Props = {
  onSelectProduct: (id: SuiteAppId) => void
}

const VISUAL_MAP = {
  preferences: PreferencesVisual,
  insync: InsyncVisual,
  omniglass: OmniGlassVisual,
  graphwisp: GraphWispVisual,
  pdfwisp: PdfWispVisual,
}

const AUTO_ROTATE_MS = 4500

export function HeroCarousel({ onSelectProduct }: Props) {
  const [index, setIndex] = useState(0)
  const [isPaused, setIsPaused] = useState(false)
  const slide = HERO_CAROUSEL_SLIDES[index] ?? HERO_CAROUSEL_SLIDES[0]

  useEffect(() => {
    if (isPaused) return
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return
    }

    const timer = window.setInterval(() => {
      setIndex((prev) => (prev + 1) % HERO_CAROUSEL_SLIDES.length)
    }, AUTO_ROTATE_MS)

    return () => window.clearInterval(timer)
  }, [index, isPaused])

  function goPrev() {
    setIndex((prev) => (prev - 1 + HERO_CAROUSEL_SLIDES.length) % HERO_CAROUSEL_SLIDES.length)
  }

  function goNext() {
    setIndex((prev) => (prev + 1) % HERO_CAROUSEL_SLIDES.length)
  }

  const VisualComponent = VISUAL_MAP[slide.visualId]

  return (
    <div
      className="appleCarouselShell"
      aria-roledescription="carousel"
      aria-label="Wisp Desktop app highlights"
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocusCapture={() => setIsPaused(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsPaused(false)
        }
      }}
    >
      {/* Top tab strip + prev/next controls */}
      <div className="appleCarouselTop">
        <div className="appleCarouselTraffic" aria-hidden="true">
          <span style={{ background: '#ff5f57' }} />
          <span style={{ background: '#febc2e' }} />
          <span style={{ background: '#28c840' }} />
        </div>

        <div className="appleCarouselTabs" role="tablist" aria-label="Preview slides">
          {HERO_CAROUSEL_SLIDES.map((s, i) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={i === index}
              className={`appleCarouselTab ${i === index ? 'active' : ''}`}
              onClick={() => setIndex(i)}
            >
              {s.tabLabel}
            </button>
          ))}
        </div>

        <div className="appleCarouselArrows">
          <button
            type="button"
            className="appleArrowBtn"
            onClick={goPrev}
            aria-label="Previous slide"
            title="Previous card"
          >
            <ChevronLeft size={16} />
          </button>
          <button
            type="button"
            className="appleArrowBtn"
            onClick={goNext}
            aria-label="Next slide"
            title="Next card"
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      {/* Main 2-column Apple Window Preview */}
      <div className="appleCarouselBody" key={slide.id}>
        <div className="appleCarouselMedia">
          <div className="appleCarouselVisualWrap">
            <VisualComponent />
          </div>
        </div>

        <div className="appleCarouselCopy">
          <div className="appleCarouselEyebrowRow">
            <span className="appleEyebrow">{slide.eyebrow}</span>
            <span className="appleMetaPill">{slide.metaTag}</span>
          </div>

          <h3>{slide.title}</h3>
          <p>{slide.description}</p>

          <div className="appleCarouselFooter">
            {slide.targetAppId && (
              <button
                type="button"
                className="appleTextLink"
                onClick={() => onSelectProduct(slide.targetAppId!)}
              >
                Explore this app <ArrowRight size={14} />
              </button>
            )}

            <div className="appleCarouselDots" aria-label="Slide indicators">
              {HERO_CAROUSEL_SLIDES.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  aria-label={`Show ${s.tabLabel}`}
                  className={`appleDot ${i === index ? 'active' : ''}`}
                  onClick={() => setIndex(i)}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
