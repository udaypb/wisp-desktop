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
  defaultOpaqueMigrated?: boolean
  defaultService: ServiceId
  audioMethod: 'native'
  visionModel: 'gpt-4o' | 'gpt-4o-mini'
  customVisionPrompt: string
  autoSendToBrowser: boolean
  orchestratorModel: string
  orchestratorBaseUrl: string
  tabUrls: Partial<Record<string, string>>
  customProviders: CustomProvider[]
  splitProviders: ServiceId[]
  insyncDataDir: string
  graphWispDataDir: string
  wispCheckDataDir: string
  wispCheckInsyncAddon: boolean
  userName: string
  installedApps: Record<'wisp-desktop' | 'insync-docs' | 'graph-wisp' | 'wisp-check', boolean>
}

export const store = new Store<WispSettings>({
  defaults: {
    apiKey: '',
    opacity: 1,
    defaultOpaqueMigrated: false,
    defaultService: 'chatgpt',
    audioMethod: 'native',
    visionModel: 'gpt-4o',
    customVisionPrompt: '',
    autoSendToBrowser: false,
    orchestratorModel: 'gpt-4o-mini',
    orchestratorBaseUrl: 'https://api.openai.com/v1',
    tabUrls: {},
    customProviders: [],
    splitProviders: ['chatgpt', 'gemini'],
    insyncDataDir: '',
    graphWispDataDir: '',
    wispCheckDataDir: '',
    wispCheckInsyncAddon: true,
    userName: '',
    installedApps: {
      'wisp-desktop': true,
      'insync-docs': true,
      'graph-wisp': true,
      'wisp-check': true,
    },
  },
})

if (!store.get('defaultOpaqueMigrated')) {
  store.set('opacity', 1)
  store.set('defaultOpaqueMigrated', true)
}

const existingInstalled = store.get('installedApps')
if (existingInstalled && existingInstalled['wisp-check'] === undefined) {
  store.set('installedApps', { ...existingInstalled, 'wisp-check': true })
}
