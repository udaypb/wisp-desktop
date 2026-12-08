type Props = {
  analysis: string
  error: string
}

export function AnalysisResult({ analysis, error }: Props) {
  if (!analysis && !error) {
    return null
  }

  return (
    <div className="no-scrollbar max-h-32 shrink-0 overflow-y-auto border-t border-white/10 bg-zinc-950/75 px-3 py-2">
      {error ? <div className="text-xs text-red-300">{error}</div> : null}
      {analysis ? <pre className="whitespace-pre-wrap text-xs leading-5 text-white/85">{analysis}</pre> : null}
    </div>
  )
}
