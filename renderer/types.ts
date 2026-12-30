export type ServiceId = 'chatgpt' | 'claude' | 'gemini' | 'perplexity' | 'localhost' | (string & {})

export type CustomProvider = {
  id: string
  label: string
  url: string
}

export type Settings = {
  apiKey: string
  opacity: number
  defaultService: ServiceId
  audioMethod: 'native'
  visionModel: 'gpt-4o' | 'gpt-4o-mini'
  customVisionPrompt: string
  autoSendToBrowser: boolean
  orchestratorModel?: string
  orchestratorBaseUrl?: string
  customProviders?: CustomProvider[]
  splitProviders?: ServiceId[]
  userName?: string
  installedApps?: Record<'wisp-desktop' | 'insync-docs' | 'graph-wisp', boolean>
}

export type ScreenshotPreview = {
  id: string
  dataUrl: string
  takenAt: number
}

export type TranscriptLine = {
  source: 'mic' | 'system'
  text: string
  at: number
}

export type RemoteInfo = {
  enabled: boolean
  port: number
  urls: string[]
  error?: string
}
