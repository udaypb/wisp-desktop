import Store from 'electron-store'

export type BuiltInServiceId = 'chatgpt' | 'claude' | 'gemini' | 'perplexity' | 'localhost'
export type ServiceId = BuiltInServiceId | (string & {})

export type CustomProvider = {
  id: string
  label: string
  url: string
}

export type WispSettings = {
  apiKey: string
  opacity: number
  defaultService: ServiceId
  audioMethod: 'native'
  visionModel: 'gpt-4o' | 'gpt-4o-mini'
  customVisionPrompt: string
  autoSendToBrowser: boolean
  tabUrls: Partial<Record<string, string>>
  customProviders: CustomProvider[]
  splitProviders: ServiceId[]
  insyncDataDir: string
  userName: string
  installedApps: Record<'wisp-desktop' | 'insync-docs', boolean>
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
    customProviders: [],
    splitProviders: ['chatgpt', 'gemini'],
    insyncDataDir: '',
    userName: '',
    installedApps: {
      'wisp-desktop': true,
      'insync-docs': true,
    },
  },
})
