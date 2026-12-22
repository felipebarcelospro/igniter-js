import { IgniterBot } from '../src/builder'

export const command = (handle: (ctx: any, args: any) => Promise<void> = async () => {}, extra: object = {}) => ({
  name: 'run', description: 'run', help: 'help text', handle, ...extra,
})

/** In-memory platform: records what the bot sends and replays one inbound text. */
export const fakeAdapter = (text = '/run', extra: object = {}) => {
  const sent: any[] = []
  const adapter: any = {
    name: 'fake',
    parameters: {},
    capabilities: { content: {}, actions: {}, features: {}, limits: { maxMessageLength: 10 } },
    init: async () => {},
    sendText: async ({ text, options }: any) => { sent.push({ text, options }) },
    handle: async () => {
      const [name, ...params] = text.slice(1).split(' ')
      const content = text.startsWith('/')
        ? { type: 'command', command: name, params, raw: text }
        : { type: 'text', content: text, raw: text }
      return {
        event: 'message', provider: 'fake',
        channel: { id: 'c', name: 'c', isGroup: false },
        message: { id: '1', content, attachments: [], author: { id: 'u', name: 'u', username: 'u' }, isMentioned: true },
      }
    },
    ...extra,
  }
  return { adapter, sent }
}

export const createBuilder = (adapter: any) => IgniterBot.create().withHandle('@my_bot').addAdapter('fake', adapter) as any

export const post = (body: unknown = {}, headers: Record<string, string> = {}) =>
  new Request('http://localhost', { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) })
