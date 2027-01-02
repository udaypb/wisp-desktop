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
      className="appleModalScrim"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wisp-download-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="appleModalSheet appleModalSheet--narrow">
        <div className="appleModalHeader">
          <div>
            <span className="appleModalCategory">macOS 13 Ventura or newer</span>
            <h3 id="wisp-download-title">Download Wisp Desktop</h3>
          </div>
          <button
            type="button"
            className="appleModalClose"
            onClick={onClose}
            aria-label="Close download modal"
          >
            <X size={18} />
          </button>
        </div>

        <div className="appleModalBody">
          <div className="appleDownloadCard">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <strong>macOS Desktop Installer (.dmg)</strong>
              <span className="appleSpreadBadge">{DOWNLOAD_CONFIG.version}</span>
            </div>
            <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--apple-text-secondary)', lineHeight: 1.55 }}>
              One download installs Wisp Desktop with InSync Docs, Wisp OmniGlass, and Graph Wisp on
              your Mac.
            </p>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginTop: 4 }}>
              <a
                href={DOWNLOAD_CONFIG.dmgUrl}
                download={DOWNLOAD_CONFIG.fileName}
                className="appleBtn appleBtn--primary"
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
                className="appleBtn appleBtn--secondary"
              >
                <ExternalLink size={15} />
                Release Notes
              </a>
            </div>

            {startedDownload && (
              <div style={{ fontSize: '0.8rem', color: '#0d9488', fontWeight: 500 }}>
                Download started ({DOWNLOAD_CONFIG.fileName}). Open the DMG and drag Wisp into Applications.
              </div>
            )}
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              gap: 10,
              fontSize: '0.84rem',
              lineHeight: 1.55,
              color: 'var(--apple-text-secondary)',
            }}
          >
            <ShieldCheck size={17} style={{ flexShrink: 0, marginTop: 2, color: '#0071e3' }} />
            <div>
              <strong style={{ color: 'var(--apple-text)' }}>First time opening on Mac:</strong>{' '}
              Right-click <strong>Wisp Suite</strong> in Applications and choose{' '}
              <strong>Open</strong>, then allow <strong>Screen Recording</strong> and{' '}
              <strong>Microphone</strong> access when prompted.
            </div>
          </div>

          <details className="appleDownloadCard">
            <summary
              style={{
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                fontSize: '0.86rem',
                fontWeight: 600,
              }}
            >
              <Terminal size={14} />
              Developer option: build from source
            </summary>
            <div className="codeCopyBox" style={{ marginTop: 10 }}>
              <code style={{ whiteSpace: 'nowrap' }}>{BUILD_COMMAND}</code>
              <button
                type="button"
                className="appleBtn appleBtn--secondary appleBtn--sm"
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
