import { Bot, BotError, BotErrorCodes } from '../../bot.provider'
import type {
    AdapterClient,
} from '../../types/bot.types'
import type { BotSendOptions } from '../../types/content'
import { tryCatch, isTryCatchError } from '../../utils/try-catch'
import { DiscordAdapterParams, DiscordInteractionSchema } from './discord.schemas'
import {
  buildDiscordCommand,
  buildDiscordInteractive,
  verifyDiscordSignature,
  parseDiscordMessageContent,
  getDiscordInteractionType,
  parseDiscordCommandData,
  getDiscordDisplayName,
  isBotMentioned,
} from './discord.helpers'
import { createDiscordClient } from './discord.client'

// Helper to build base payload with common options
function buildBasePayload(channel: string, options?: BotSendOptions) {
  const payload: any = {}
  if (options?.replyToMessageId) {
    payload.message_reference = {
      message_id: options.replyToMessageId,
      // A deleted message must not prevent the answer from being sent
      fail_if_not_exists: false,
    }
  }
  if (options?.disableNotification) {
    payload.flags = (payload.flags || 0) | 0x1000 // SUPPRESS_NOTIFICATIONS
  }
  return payload
}

/** Sends a channel message and returns its ID. */
async function postMessage(client: AdapterClient<any>, channel: string, body: object): Promise<string | undefined> {
  const sent = await client.post<{ id?: string }>(`/channels/${channel}/messages`, body)
  return sent?.id
}

/**
 * Discord adapter implementation.
 *
 * Responsibilities:
 *  - Interaction signature verification
 *  - Command synchronization (slash commands)
 *  - Incoming interaction parsing (messages, commands, components)
 *  - Message sending with embeds and attachments
 *
 * Logger Integration:
 *  All console logging replaced by structured logger (if provided).
 */
export const discord = Bot.adapter<typeof DiscordAdapterParams, AdapterClient<any>>({
  name: 'discord',
  parameters: DiscordAdapterParams,
  capabilities: {
    content: {
      text: true,
      rich: false,
      image: true,
      video: true,
      audio: true,
      document: true,
      voice: false, // Discord doesn't have a dedicated voice message type
      sticker: false, // Discord doesn't support sending stickers via API
      location: false, // Discord doesn't support location sharing
      contact: false, // Discord doesn't support contact sharing
      poll: true,
      interactive: true, // Discord supports buttons and select menus
    },
    actions: {
      edit: true,
      delete: true,
      react: true,
      pin: false, // Discord doesn't support pinning via bot API
      thread: true, // Discord supports threads
      streaming: false,
    },
    features: {
      webhooks: true, // Discord uses interactions, not traditional webhooks
      longPolling: false, // Discord doesn't support long polling
      commands: true, // Discord supports slash commands
      mentions: true, // Discord supports mentions
      groups: true, // Discord supports servers/guilds
      channels: true, // Discord supports channels
      users: true, // Discord supports DMs
      files: true, // Discord supports file attachments
    },
    limits: {
      maxMessageLength: 2000,
      maxFileSize: 20 * 1024 * 1024, // Default upload limit; boosted servers allow more
      maxButtonsPerMessage: 5, // Discord allows up to 5 buttons per row, 5 rows max
    },
  },
  /** Expected by Discord once the interaction was answered through the callback endpoint. */
  acknowledgeStatus: 202,
  /**
   * Returns a pre-configured HTTP client for the Discord API.
   */
  client: (config, logger, http) => {
    return createDiscordClient(config.token, logger, http)
  },
  /**
   * Initializes the adapter: registers slash commands.
   */
  init: async ({ config, commands, registerCommands: globalRegister = true, logger, client }) => {
    const registerCommands = config.registerCommands ?? globalRegister
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Discord client not provided')
    }

    if (!config.applicationId) {
      logger?.info?.('[discord] initialized without command registration (applicationId not provided)')
      return
    }

    // A bot without commands must not erase commands registered by other tools
    if (!registerCommands || commands.length === 0) return

    const endpoint = `/applications/${config.applicationId}/commands`
    const definitions = commands.map(buildDiscordCommand)

    // PUT replaces the whole list. POST creates or updates one command by name, leaving the others alone.
    const requests =
      registerCommands === 'replace'
        ? [() => client.request({ method: 'PUT', endpoint, body: definitions })]
        : definitions.map((definition) => () => client.post(endpoint, definition))

    let failures = 0
    for (const request of requests) {
      const result = await tryCatch(request)
      if (!isTryCatchError(result)) continue
      // Don't throw - command registration failure shouldn't break initialization
      failures++
      logger?.error?.('[discord] failed to register commands', result.error)
    }
    if (failures < requests.length) logger?.info?.('[discord] commands registered', { count: commands.length, failures })
  },
  // Send text message
  sendText: async ({ client, channel, text, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Discord client not provided')
    }

    const payload = { ...buildBasePayload(channel, options), content: text }
    const id = await postMessage(client, channel, payload)
    logger?.debug?.('[discord] text message sent', { channel })
    return id
  },

  // Send image
  sendImage: async ({ client, channel, image, caption, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Discord client not provided')
    }

    let id: string | undefined
    const basePayload = buildBasePayload(channel, options)

    // If image is a File, use multipart/form-data
    if (image instanceof File) {
      const formData = {
        file: image,
        payload_json: JSON.stringify({
          ...basePayload,
          content: caption || '',
        }),
      }
      id = await postMessage(client, channel, formData)
    } else {
      // URL or base64
      const payload = {
        ...basePayload,
        content: caption || '',
        embeds: [{
          image: {
            url: image,
          },
        }],
      }
      id = await postMessage(client, channel, payload)
    }

    logger?.debug?.('[discord] image sent', { channel })
    return id
  },

  // Send video
  sendVideo: async ({ client, channel, video, caption, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Discord client not provided')
    }

    let id: string | undefined
    const basePayload = buildBasePayload(channel, options)

    // If video is a File, use multipart/form-data
    if (video instanceof File) {
      const formData = {
        file: video,
        payload_json: JSON.stringify({
          ...basePayload,
          content: caption || '',
        }),
      }
      id = await postMessage(client, channel, formData)
    } else {
      // URL - Discord doesn't support video embeds, so we just send the URL
      const payload = {
        ...basePayload,
        content: caption ? `${caption}\n${video}` : video,
      }
      id = await postMessage(client, channel, payload)
    }

    logger?.debug?.('[discord] video sent', { channel })
    return id
  },

  // Send audio
  sendAudio: async ({ client, channel, audio, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Discord client not provided')
    }

    let id: string | undefined
    const basePayload = buildBasePayload(channel, options)

    // If audio is a File, use multipart/form-data
    if (audio instanceof File) {
      const formData = {
        file: audio,
        payload_json: JSON.stringify(basePayload),
      }
      id = await postMessage(client, channel, formData)
    } else {
      // URL
      const payload = {
        ...basePayload,
        content: audio,
      }
      id = await postMessage(client, channel, payload)
    }

    logger?.debug?.('[discord] audio sent', { channel })
    return id
  },

  // Send document
  sendDocument: async ({ client, channel, file, filename, caption, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Discord client not provided')
    }

    if (!file) {
      throw new BotError(BotErrorCodes.INVALID_CONTENT, 'File is required for document')
    }

    const basePayload = buildBasePayload(channel, options)
    const formData = {
      file: filename ? new File([file], filename, { type: file.type }) : file,
      payload_json: JSON.stringify({
        ...basePayload,
        content: caption || '',
      }),
    }

    const id = await postMessage(client, channel, formData)
    logger?.debug?.('[discord] document sent', { channel })
    return id
  },

  // Send sticker - Discord doesn't support sending stickers via API
  sendSticker: undefined,

  // Send location - Discord doesn't support location sharing
  sendLocation: undefined,

  // Send contact - Discord doesn't support contact sharing
  sendContact: undefined,

  // Send poll (open for 24 hours, Discord's default)
  sendPoll: async ({ client, channel, question, options, allowsMultipleAnswers, sendOptions, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Discord client not provided')
    }

    const id = await postMessage(client, channel, {
      ...buildBasePayload(channel, sendOptions),
      poll: {
        question: { text: question },
        answers: options.map((text) => ({ poll_media: { text } })),
        allow_multiselect: allowsMultipleAnswers ?? false,
      },
    })
    logger?.debug?.('[discord] poll sent', { channel })
    return id
  },

  // React to a message with an emoji (custom emojis use the name:id format)
  reactMessage: async ({ client, channel, messageId, emoji, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Discord client not provided')
    }

    await client.put(`/channels/${channel}/messages/${messageId}/reactions/${encodeURIComponent(emoji)}/@me`)
    logger?.debug?.('[discord] reaction sent', { channel, messageId, emoji })
  },

  // Send interactive message (with buttons/keyboard)
  sendInteractive: async ({ client, channel, options, logger, ...input }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Discord client not provided')
    }

    const id = await postMessage(client, channel, {
      ...buildBasePayload(channel, options),
      ...buildDiscordInteractive(input),
    })
    logger?.debug?.('[discord] interactive message sent', { channel })
    return id
  },

  // Send typing indicator
  sendTyping: async ({ client, channel, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Discord client not provided')
    }

    const result = await tryCatch(() => client.post(`/channels/${channel}/typing`, {}))

    if (isTryCatchError(result)) {
      logger?.warn?.('[discord] sendTyping error', result.error)
      // Don't throw - typing indicator failures are not critical
    } else {
      logger?.debug?.('[discord] typing indicator sent', { channel })
    }
  },

  // Edit an existing message
  editMessage: async ({ client, channel, messageId, content, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Discord client not provided')
    }

    const payload: any = {}

    // Handle different content types
    if (content.type === 'text') {
      payload.content = content.content
      await client.request({
        method: 'PATCH',
        endpoint: `/channels/${channel}/messages/${messageId}`,
        body: payload,
      })
      logger?.debug?.('[discord] message edited', { channel, messageId })
    } else if (content.type === 'interactive') {
      const { content: text, components } = buildDiscordInteractive(content)
      if (text) payload.content = text
      payload.components = components
      await client.request({
        method: 'PATCH',
        endpoint: `/channels/${channel}/messages/${messageId}`,
        body: payload,
      })
      logger?.debug?.('[discord] message components edited', { channel, messageId })
    } else {
      logger?.warn?.('[discord] content type not supported for editing', { contentType: content.type })
      throw new BotError(
        BotErrorCodes.CONTENT_TYPE_NOT_SUPPORTED,
        `Content type '${content.type}' cannot be edited`,
        { contentType: content.type }
      )
    }
  },

  // Delete a message
  deleteMessage: async ({ client, channel, messageId, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Discord client not provided')
    }

    const result = await tryCatch(() => client.delete(`/channels/${channel}/messages/${messageId}`))

    if (isTryCatchError(result)) {
      logger?.error?.('[discord] deleteMessage error', result.error)
      throw result.error
    }

    logger?.debug?.('[discord] message deleted', { channel, messageId })
  },

  // Handle Discord interaction: return bot context or null if unhandled
  handle: async ({ request, config, client, logger }) => {
    // 1. Verify signature. Discord also probes the endpoint with invalid ones and expects a 401.
    const body = await request.text()
    if (config.publicKey) {
      const signature = request.headers.get('X-Signature-Ed25519')
      const timestamp = request.headers.get('X-Signature-Timestamp')
      const isValid =
        signature && timestamp && (await verifyDiscordSignature(signature, timestamp, body, config.publicKey))

      if (!isValid) {
        logger?.warn?.('[discord] missing or invalid signature')
        return new Response('Unauthorized', { status: 401 })
      }
    } else {
      logger?.warn?.('[discord] publicKey not configured: request signature was not verified')
    }

    // 2. Parse Request Body
    const interactionDataResult = await tryCatch<any>(() => JSON.parse(body))
    if (isTryCatchError(interactionDataResult)) {
      logger?.warn?.('[discord] failed to parse JSON body', { error: interactionDataResult.error })
      return new Response('Bad Request', { status: 400 })
    }
    const interactionData = interactionDataResult.data

    // 3. Answer the endpoint handshake (PING -> PONG)
    if (interactionData.type === 1) {
      return Response.json({ type: 1 })
    }

    // 4. Validate Discord Interaction Structure
    const parsedInteraction = DiscordInteractionSchema.safeParse(interactionData)

    if (!parsedInteraction.success) {
      logger?.warn?.('[discord] ignoring interaction with unexpected structure', {
        errors: parsedInteraction.error.issues,
      })
      return new Response('Bad Request', { status: 400 })
    }

    const interaction = parsedInteraction.data
    const interactionType = getDiscordInteractionType(interaction.type)

    // 5. Acknowledge right away: Discord reports a failure to the user after 3 seconds.
    // Replies are sent as regular channel messages, so slash commands get a private
    // "thinking" state that is removed immediately.
    if (client && (interactionType === 'APPLICATION_COMMAND' || interactionType === 'MESSAGE_COMPONENT')) {
      const isCommand = interactionType === 'APPLICATION_COMMAND'
      const ack = await tryCatch(async () => {
        await client.post(
          `/interactions/${interaction.id}/${interaction.token}/callback`,
          isCommand ? { type: 5, data: { flags: 64 } } : { type: 6 },
        )
        if (isCommand) {
          await client.delete(`/webhooks/${interaction.application_id}/${interaction.token}/messages/@original`)
        }
      })
      if (isTryCatchError(ack)) logger?.warn?.('[discord] failed to acknowledge interaction', ack.error)
    }

    // 6. Handle APPLICATION_COMMAND (slash commands)
    if (interactionType === 'APPLICATION_COMMAND' && interaction.data) {
      const { command, params, namedParams } = parseDiscordCommandData(interaction.data)
      const user = interaction.member?.user || interaction.user
      const channelId = interaction.channel_id || 'unknown'
      const guildId = interaction.guild_id

      if (!user) {
        logger?.warn?.('[discord] interaction missing user')
        return null
      }

      return {
        deliveryId: interaction.id,
        event: 'message',
        provider: 'discord',
        channel: {
          id: channelId,
          name: guildId ? `guild-${guildId}` : 'dm',
          isGroup: !!guildId,
        },
        message: {
          // A slash command has no message to quote, edit or react to
          id: undefined,
          content: {
            type: 'command',
            command,
            params,
            namedParams,
            raw: `/${command} ${params.join(' ')}`,
          },
          author: {
            id: user.id,
            name: getDiscordDisplayName(user, interaction.member),
            username: user.username || 'unknown',
          },
          isMentioned: true, // Slash commands always mention the bot
        },
      }
    }

    // 7. Handle MESSAGE_COMPONENT (button clicks)
    if (interactionType === 'MESSAGE_COMPONENT' && interaction.data) {
      const user = interaction.member?.user || interaction.user
      const channelId = interaction.channel_id || 'unknown'
      const guildId = interaction.guild_id

      if (!user) {
        logger?.warn?.('[discord] interaction missing user')
        return null
      }

      return {
        deliveryId: interaction.id,
        event: 'message',
        provider: 'discord',
        channel: {
          id: channelId,
          name: guildId ? `guild-${guildId}` : 'dm',
          isGroup: !!guildId,
        },
        message: {
          id: interaction.message?.id,
          content: {
            type: 'callback',
            callbackId: interaction.id,
            data: interaction.data.values?.[0] ?? interaction.data.custom_id ?? '',
            messageId: interaction.message?.id,
            raw: interaction.data.custom_id || '',
          },
          author: {
            id: user.id,
            name: getDiscordDisplayName(user, interaction.member),
            username: user.username || 'unknown',
          },
          isMentioned: true,
        },
      }
    }

    // 8. Handle regular messages (if Discord sends message events)
    // Note: Discord bots typically receive interactions, not regular message events
    // This is a fallback for potential future message events
    if (interaction.message) {
      const msg = interaction.message
      const user = msg.author
      const channelId = msg.channel_id

      if (!user) {
        return null
      }

      const content = parseDiscordMessageContent(msg.content || '')
      if (!content) {
        return null
      }

      const isMentioned = isBotMentioned(
        msg.content || '',
        config.applicationId,
        msg.mentions || [],
      )

      return {
        deliveryId: interaction.id,
        event: 'message',
        provider: 'discord',
        channel: {
          id: channelId,
          name: `channel-${channelId}`,
          isGroup: true,
        },
        message: {
          id: msg.id,
          content,
          author: {
            id: user.id,
            name: getDiscordDisplayName(user),
            username: user.username || 'unknown',
          },
          isMentioned,
        },
      }
    }

    // Unhandled interaction type
    logger?.debug?.('[discord] unhandled interaction type', { type: interactionType })
    return null
  },
})
