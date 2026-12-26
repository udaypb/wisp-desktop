/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './renderer/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          '-apple-system',
          'BlinkMacSystemFont',
          '"SF Pro Text"',
          '"SF Pro Display"',
          'Inter',
          'ui-sans-serif',
          'system-ui',
          'sans-serif',
        ],
        mono: [
          'ui-monospace',
          'SFMono-Regular',
          'Menlo',
          'Monaco',
          'Consolas',
          'monospace',
        ],
      },
      colors: {
        wisp: {
          window: 'var(--wisp-window-tint)',
          chrome: 'var(--wisp-chrome-bg)',
          surface: 'var(--wisp-surface)',
          elevated: 'var(--wisp-surface-elevated)',
          hover: 'var(--wisp-surface-hover)',
          active: 'var(--wisp-surface-active)',
          input: 'var(--wisp-input-bg)',
          border: 'var(--wisp-border)',
          'border-strong': 'var(--wisp-border-strong)',
          text: 'var(--wisp-text)',
          'text-secondary': 'var(--wisp-text-secondary)',
          'text-muted': 'var(--wisp-text-muted)',
          accent: 'var(--wisp-accent)',
          'accent-solid': 'var(--wisp-accent-solid)',
          'accent-soft': 'var(--wisp-accent-soft)',
        },
      },
      boxShadow: {
        'wisp-popover': 'var(--wisp-shadow-popover)',
      },
    },
  },
  plugins: [],
}
