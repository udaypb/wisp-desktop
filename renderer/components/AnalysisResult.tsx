type Props = {
  analysis: string
  error: string
}

export function AnalysisResult({ analysis, error }: Props) {
  if (!analysis && !error) {
    return null
  }

  return (
    <div className="wisp-glass-card no-scrollbar max-h-32 shrink-0 overflow-y-auto rounded-lg border-x-0 border-b-0 border-t border-wisp-border px-3 py-2">
      {error ? <div className="text-xs text-rose-600 dark:text-rose-300">{error}</div> : null}
      {analysis ? (
        <pre className="whitespace-pre-wrap font-sans text-xs leading-5 text-wisp-text-secondary">{analysis}</pre>
      ) : null}
    </div>
  )
}
