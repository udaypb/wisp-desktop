export type DownloadConfig = {
  version: string
  fileName: string
  dmgUrl: string
  repoUrl: string
  hasDirectBinary: boolean
}

const configuredUrl = (import.meta.env.VITE_MAC_DMG_URL as string | undefined)?.trim()

export const DOWNLOAD_CONFIG: DownloadConfig = {
  version: 'v0.2.0',
  fileName: 'Wisp-Suite-0.1.0-arm64.dmg',
  dmgUrl:
    configuredUrl && configuredUrl.length > 0
      ? configuredUrl
      : 'https://github.com/udaypb/wisp-desktop/releases/latest/download/Wisp-Suite-0.1.0-arm64.dmg',
  repoUrl: 'https://github.com/udaypb/wisp-desktop',
  hasDirectBinary: Boolean(configuredUrl && configuredUrl.length > 0),
}

export type SuiteAppSummary = {
  id: 'insync' | 'omniglass' | 'graphwisp' | 'pdfwisp'
  name: string
  category: string
  badge: string
  accent: string
  summary: string
  anchor: string
}

export const SUITE_APPS: SuiteAppSummary[] = [
  {
    id: 'insync',
    name: 'InSync Docs',
    category: 'Documents & Writing',
    badge: 'Included',
    accent: '#0d9488',
    summary:
      'Write, edit, and review documents together with AI — with trackable suggestions, inline comments, and clean formatting.',
    anchor: '#insync',
  },
  {
    id: 'omniglass',
    name: 'Wisp OmniGlass',
    category: 'Floating AI Assistant',
    badge: 'Included',
    accent: '#6366f1',
    summary:
      'Keep ChatGPT, Claude, Gemini, and Perplexity floating quietly over any window — with instant screen capture and voice input.',
    anchor: '#omniglass',
  },
  {
    id: 'graphwisp',
    name: 'Graph Wisp',
    category: 'Knowledge Graph',
    badge: 'Included',
    accent: '#d97706',
    summary:
      'Turn folders of notes, PDFs, and documents into a visual map of ideas and connections with exact source quotes.',
    anchor: '#graphwisp',
  },
  {
    id: 'pdfwisp',
    name: 'PDF Wisp',
    category: 'PDF & Everyday Tools',
    badge: 'Included Soon',
    accent: '#0284c7',
    summary:
      'Convert PDFs to editable Word or Markdown files and turn scanned slides or handouts into searchable text offline.',
    anchor: '#pdfwisp',
  },
]

export type EverydayBenefit = {
  id: 'all-in-one' | 'private' | 'accounts' | 'shortcuts'
  title: string
  tag: string
  accent: string
  description: string
}

export const SUITE_PILLARS: EverydayBenefit[] = [
  {
    id: 'all-in-one',
    title: 'One simple Mac app',
    tag: 'All-in-one',
    accent: '#6366f1',
    description:
      'Open documents, floating AI chat, visual note maps, and PDF utilities from a single clean launcher without juggling separate apps or cluttered tabs.',
  },
  {
    id: 'private',
    title: 'Private by default',
    tag: 'On your Mac',
    accent: '#0d9488',
    description:
      'Your documents, notes, PDFs, and preferences stay saved on your Mac — no mandatory cloud account, no tracking, and no third-party file uploads.',
  },
  {
    id: 'accounts',
    title: 'Use the AI you already have',
    tag: 'Your accounts',
    accent: '#0284c7',
    description:
      'Sign in directly to ChatGPT, Claude, Gemini, or Perplexity using your existing accounts, and share context seamlessly across your files.',
  },
  {
    id: 'shortcuts',
    title: 'Fast keyboard controls',
    tag: 'macOS native',
    accent: '#d97706',
    description:
      'Show or hide your floating assistant (⌥⌘S), click right through it (⌥⌘C), or capture what is on your screen (⌥⌘H) in one keystroke.',
  },
]
