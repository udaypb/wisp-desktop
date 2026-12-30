import { useEffect, useState } from 'react'
import { Check, Copy, Download, ExternalLink, ShieldCheck, Terminal, X } from 'lucide-react'
import { DOWNLOAD_CONFIG } from '../data/wispContent'

type Props = {
  open: boolean
  onClose: () => void
}

const BUILD_COMMAND =
  'git clone https://github.com/udaypb/wisp-desktop.git && cd wisp-desktop && npm install && npm run build:sck && npm run package-mac'

export function DownloadModal({ open, onClose }: Props) {
  const [copied, setCopied] = useState(false)
  const [startedDownload, setStartedDownload] = useState(false)

  useEffect(() => {
    if (!open) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(BUILD_COMMAND)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  }

  return (
    <div
      className="uiModalScrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wisp-download-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="uiModalContent">
        <div className="uiModalHeader">
          <h3 id="wisp-download-title">Download Wisp Desktop for macOS</h3>
          <button
            type="button"
            className="uiModalCloseBtn"
            onClick={onClose}
            aria-label="Close download modal"
          >
            <X size={16} />
          </button>
        </div>

        <div className="uiModalBody">
          <div className="downloadOptionCard">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <strong style={{ color: 'var(--wisp-text)', fontSize: '0.96rem' }}>
                macOS Desktop App (.dmg)
              </strong>
              <span className="navOsPill">{DOWNLOAD_CONFIG.version} · macOS 13+</span>
            </div>
            <p style={{ margin: 0, fontSize: '0.84rem', lineHeight: 1.55 }}>
              One installer includes Wisp Desktop along with InSync Docs, Wisp OmniGlass, and
              Graph Wisp — ready to run locally on your Mac.
            </p>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
              <a
                href={DOWNLOAD_CONFIG.dmgUrl}
                download={DOWNLOAD_CONFIG.fileName}
                className="uiButton uiButton--primary uiButton--md"
                onClick={() => setStartedDownload(true)}
                style={{ flex: '1 1 220px' }}
              >
                <Download size={16} />
                Download {DOWNLOAD_CONFIG.fileName}
              </a>
              <a
                href={DOWNLOAD_CONFIG.repoUrl}
                target="_blank"
                rel="noreferrer"
                className="uiButton uiButton--ghost uiButton--md"
              >
                <ExternalLink size={15} />
                Release Notes
              </a>
            </div>

            {startedDownload && (
              <div
                style={{
                  fontSize: '0.78rem',
                  color: 'var(--color-success)',
                  fontFamily: 'var(--font-mono)',
                }}
              >
                Download started ({DOWNLOAD_CONFIG.fileName}). Open the file and drag Wisp into Applications.
              </div>
            )}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 10,
              fontSize: '0.8rem',
              lineHeight: 1.55,
              color: 'var(--wisp-text-secondary)',
            }}
          >
            <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 2, color: 'var(--color-success)' }} />
            <div>
              <strong style={{ color: 'var(--wisp-text)' }}>First time opening on Mac:</strong>{' '}
              Right-click <strong>Wisp Suite</strong> in Applications and choose{' '}
              <strong>Open</strong>, then allow <strong>Screen Recording</strong> and{' '}
              <strong>Microphone</strong> access when prompted so screenshots and voice input work.
            </div>
          </div>

          <details className="downloadOptionCard" style={{ gap: 8 }}>
            <summary
              style={{
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: '0.84rem',
                fontWeight: 600,
                color: 'var(--wisp-text)',
              }}
            >
              <Terminal size={14} />
              Developer option: build from source
            </summary>
            <div className="codeCopyBox" style={{ marginTop: 10 }}>
              <code style={{ whiteSpace: 'nowrap' }}>{BUILD_COMMAND}</code>
              <button
                type="button"
                className="uiButton uiButton--ghost uiButton--sm"
                onClick={handleCopy}
                aria-label="Copy build command"
              >
                {copied ? <Check size={13} /> : <Copy size={13} />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </details>
        </div>
      </div>
    </div>
  )
}
