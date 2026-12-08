export type AudioSource = 'mic' | 'system'

export async function transcribeChunk(
  audioBuffer: ArrayBuffer,
  source: AudioSource,
  apiKey: string,
  mimeType = 'audio/webm',
): Promise<string> {
  const form = new FormData()
  const extension = mimeType === 'audio/wav' ? 'wav' : 'webm'
  form.append('file', new Blob([audioBuffer], { type: mimeType }), `${source}-chunk.${extension}`)
  form.append('model', 'whisper-1')
  form.append('response_format', 'text')

  const res = await fetch('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  })

  if (!res.ok) throw new Error(await res.text())
  return res.text()
}
