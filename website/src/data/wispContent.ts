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

export type SuiteAppId = 'insync' | 'omniglass' | 'graphwisp' | 'pdfwisp'

export type ProductFeatureDetail = {
  title: string
  detail: string
}

export type SuiteAppDetail = {
  id: SuiteAppId
  name: string
  category: string
  badge: string
  accent: string
  tagline: string
  summary: string
  longDescription: string
  idealFor: string
  anchor: string
  highlights: ProductFeatureDetail[]
}

export const SUITE_APPS: SuiteAppDetail[] = [
  {
    id: 'insync',
    name: 'InSync Docs',
    category: 'Writing & Docs',
    badge: 'Included',
    accent: '#0d9488',
    tagline: 'Write and edit documents side by side with AI.',
    summary:
      'Write and edit documents with AI. Review suggested changes and inline comments before anything changes in your file.',
    longDescription:
      'InSync Docs is a clean editor where you and AI assistants work on the same document. Suggestions appear as clear edits you can accept or reject, and comments stay attached to the exact line you picked.',
    idealFor: 'Essays, project notes, meeting summaries, and team drafts',
    anchor: '#insync',
    highlights: [
      {
        title: 'Rich Text & Markdown',
        detail: 'Write with headings, lists, and tables, or switch to plain Markdown anytime.',
      },
      {
        title: 'You Approve Every Edit',
        detail: 'Assistants suggest changes instead of overwriting your paragraphs.',
      },
      {
        title: 'Inline Comments',
        detail: 'Highlight any sentence to leave a note or ask for a quick rewrite.',
      },
      {
        title: 'Saved on Your Mac',
        detail: 'Keep files inside any Mac folder with automatic backups, or share live.',
      },
    ],
  },
  {
    id: 'omniglass',
    name: 'Wisp OmniGlass',
    category: 'Floating Window',
    badge: 'Included',
    accent: '#0071e3',
    tagline: 'Keep ChatGPT, Claude, and Gemini floating above any app.',
    summary:
      'Keep ChatGPT, Claude, Gemini, and Perplexity floating over any window, with quick screen capture and voice input.',
    longDescription:
      'Wisp OmniGlass sits over whatever you have open on your Mac. Sign in once with your own AI accounts, make the window see-through or click-through, and send what is on your screen with one shortcut.',
    idealFor: 'Quick questions while reading, side-by-side answers, and voice notes',
    anchor: '#omniglass',
    highlights: [
      {
        title: '4 AI Apps & Split View',
        detail: 'Switch between ChatGPT, Claude, Gemini, and Perplexity, or open two side by side.',
      },
      {
        title: 'See-Through & Click-Through',
        detail: 'Lower window opacity or turn on click-through (⌥⌘C) to click apps behind it.',
      },
      {
        title: 'One-Key Screen Capture',
        detail: 'Press ⌥⌘H to grab what is behind the window and attach it to your chat.',
      },
      {
        title: 'Voice & Terminal',
        detail: 'Dictate with your mic or open the built-in terminal tab when you need one.',
      },
    ],
  },
  {
    id: 'graphwisp',
    name: 'Graph Wisp',
    category: 'Note Maps',
    badge: 'Included',
    accent: '#d97706',
    tagline: 'Turn any folder into a map of linked ideas.',
    summary:
      'Turn folders of notes, PDFs, and files into a visual map of connected topics with exact page quotes.',
    longDescription:
      'Pick any folder on your Mac and Graph Wisp builds a clickable map of how your notes, PDFs, and files relate. Every link shows the exact file, line, or page number it came from.',
    idealFor: 'Class notes, research papers, project folders, and reading logs',
    anchor: '#graphwisp',
    highlights: [
      {
        title: 'No Setup Needed',
        detail: 'Works right away without API keys. Pick a folder and see your map in seconds.',
      },
      {
        title: 'Real Page Citations',
        detail: 'Click any connection to read the exact quote and page number behind it.',
      },
      {
        title: 'Find Related Notes',
        detail: 'Search topics and see how ideas in separate files connect.',
      },
      {
        title: 'Send Notes to AI',
        detail: 'Pass a short summary with sources straight to InSync Docs or OmniGlass.',
      },
    ],
  },
  {
    id: 'pdfwisp',
    name: 'PDF Wisp',
    category: 'PDF Tools',
    badge: 'Offline Tool',
    accent: '#0284c7',
    tagline: 'Convert PDFs and read scanned pages offline.',
    summary:
      'Convert PDFs to Word or Markdown and copy text from scanned slides without uploading your files.',
    longDescription:
      'PDF Wisp handles everyday PDF jobs right on your Mac so you do not have to upload private papers, contracts, or handouts to websites. Turn PDFs into editable files and pull text from scans offline.',
    idealFor: 'Contracts, research PDFs, scanned handouts, and lecture slides',
    anchor: '#pdfwisp',
    highlights: [
      {
        title: 'PDF to Word & Markdown',
        detail: 'Turn PDFs into editable documents while keeping headings and tables intact.',
      },
      {
        title: 'Scan Text Offline (OCR)',
        detail: 'Copy text from scanned pages, photos, and lecture slides without internet.',
      },
      {
        title: 'Works With Docs & Graph',
        detail: 'Open converted files in InSync Docs or add them to Graph Wisp.',
      },
      {
        title: 'Files Stay Private',
        detail: 'Everything runs on your Mac. Nothing gets uploaded to a server.',
      },
    ],
  },
]

export type CarouselSlide = {
  id: string
  tabLabel: string
  eyebrow: string
  title: string
  description: string
  metaTag: string
  visualId: 'preferences' | SuiteAppId
  targetAppId?: SuiteAppId
}

export const HERO_CAROUSEL_SLIDES: CarouselSlide[] = [
  {
    id: 'settings',
    tabLabel: 'Preferences',
    eyebrow: 'Preferences',
    title: 'Pick your defaults in seconds.',
    description:
      'Choose your main AI app, adjust window transparency, and see every shortcut in one place.',
    metaTag: 'macOS App',
    visualId: 'preferences',
    targetAppId: 'omniglass',
  },
  {
    id: 'omniglass',
    tabLabel: 'OmniGlass',
    eyebrow: 'Floating Window',
    title: 'Keep ChatGPT, Claude, and Gemini floating above your screen.',
    description:
      'Pin a see-through AI window over any app. Click through it when reading, or grab a screenshot with one shortcut.',
    metaTag: 'Always on Top',
    visualId: 'omniglass',
    targetAppId: 'omniglass',
  },
  {
    id: 'insync',
    tabLabel: 'InSync Docs',
    eyebrow: 'Writing & Docs',
    title: 'Write and edit docs side by side with AI.',
    description:
      'Work in rich text or plain Markdown. Assistants suggest changes and leave comments, and you decide what stays.',
    metaTag: 'Saved on Mac',
    visualId: 'insync',
    targetAppId: 'insync',
  },
  {
    id: 'graphwisp',
    tabLabel: 'Graph Wisp',
    eyebrow: 'Note Maps',
    title: 'Turn any folder into a map of linked ideas.',
    description:
      'Open a folder of notes and PDFs to see how topics connect, with links back to the exact file and page.',
    metaTag: 'Works Offline',
    visualId: 'graphwisp',
    targetAppId: 'graphwisp',
  },
  {
    id: 'pdfwisp',
    tabLabel: 'PDF Wisp',
    eyebrow: 'PDF Tools',
    title: 'Convert PDFs and read scanned pages offline.',
    description:
      'Turn PDFs into Word or Markdown files and copy text from scanned slides without uploading anything online.',
    metaTag: 'Private Files',
    visualId: 'pdfwisp',
    targetAppId: 'pdfwisp',
  },
]

export type EverydayBenefit = {
  id: 'all-in-one' | 'private' | 'accounts' | 'shortcuts'
  title: string
  tag: string
  description: string
}

export const SUITE_PILLARS: EverydayBenefit[] = [
  {
    id: 'all-in-one',
    title: 'One Mac download',
    tag: 'All-in-one',
    description:
      'Get documents, a floating AI window, note maps, and PDF tools inside a single app.',
  },
  {
    id: 'private',
    title: 'Saved on your Mac',
    tag: 'Local files',
    description:
      'Your documents, notes, PDFs, and settings stay on your computer, not on our servers.',
  },
  {
    id: 'accounts',
    title: 'Your own AI logins',
    tag: 'No middleman',
    description:
      'Log in directly to ChatGPT, Claude, Gemini, or Perplexity using the accounts you already have.',
  },
  {
    id: 'shortcuts',
    title: 'Fast Mac shortcuts',
    tag: 'Keyboard',
    description:
      'Hide Wisp (⌥⌘S), click through it (⌥⌘C), or capture your screen (⌥⌘H) from anywhere.',
  },
]
