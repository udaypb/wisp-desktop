import Store from 'electron-store'

export type ServiceId = 'chatgpt' | 'claude' | 'gemini' | 'perplexity' | 'localhost'

export type WispSettings = {
  apiKey: string
  opacity: number
  defaultService: ServiceId
  audioMethod: 'native'
  visionModel: 'gpt-4o' | 'gpt-4o-mini'
  customVisionPrompt: string
  autoSendToBrowser: boolean
  tabUrls: Partial<Record<ServiceId, string>>
}

export const store = new Store<WispSettings>({
  defaults: {
    apiKey: '',
    opacity: 0.88,
    defaultService: 'chatgpt',
    audioMethod: 'native',
    visionModel: 'gpt-4o',
    customVisionPrompt: '',
    autoSendToBrowser: false,
    tabUrls: {},
  },
})
