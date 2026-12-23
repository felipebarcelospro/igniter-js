import { describe, expectTypeOf, it } from 'vitest'
import { z } from 'zod'
import type { IgniterCallerClient } from './interfaces/client'
import type {
  IgniterCallerClientSessionOptions,
  IgniterCallerClientUseSessionResult,
} from './interfaces/session'
import type { IgniterCallerClientEvent } from './interfaces/events'
import { IgniterCaller } from '../builders/main.builder'

const AppSessionSchema = z.object({
  id: z.string(),
  name: z.string(),
})

type AppSession = z.infer<typeof AppSessionSchema>

const schemas = {
  '/me': {
    GET: {
      responses: { 200: AppSessionSchema },
      tags: ['Accounts'] as const,
      operationId: 'me' as const,
    },
  },
}

const apiManager = IgniterCaller.create().withSchemas(schemas).build()

type Client = IgniterCallerClient<typeof apiManager, AppSession>

describe('session typing', () => {
  it('types session options resolve data from schema infer', () => {
    type Options = IgniterCallerClientSessionOptions<AppSession, typeof AppSessionSchema>
    type ResolveReturn = Awaited<ReturnType<Options['resolve']>>
    expectTypeOf<ResolveReturn['data']>().toEqualTypeOf<AppSession | undefined>()
  })

  it('types useSession data as AppSession', () => {
    type Result = IgniterCallerClientUseSessionResult<AppSession>
    expectTypeOf<Result['data']>().toEqualTypeOf<AppSession | null>()
  })

  it('types Client with second generic Session', () => {
    expectTypeOf<Client['session']['get']>().toEqualTypeOf<
      () => AppSession | null
    >()

    const useSession = (() => ({
      data: null as AppSession | null,
      error: null,
      isLoading: false,
      set: () => {},
      refresh: async () => {},
      clear: () => {},
    })) as unknown as Client['useSession']

    expectTypeOf(useSession().data).toEqualTypeOf<AppSession | null>()
  })

  it('types CallerEvent session branch', () => {
    type Ev = IgniterCallerClientEvent<AppSession>
    type SessionEv = Extract<Ev, { type: 'session' }>
    expectTypeOf<SessionEv['data']>().toEqualTypeOf<AppSession | null | undefined>()
  })
})
