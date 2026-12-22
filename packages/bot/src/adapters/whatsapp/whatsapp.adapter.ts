import { Bot, BotError, BotErrorCodes } from '../../bot.provider'
import type { AdapterClient, BotAttachmentContent, BotContent, BotLogger } from '../../types/bot.types'
import { tryCatch, isTryCatchError } from '../../utils/try-catch'
import { buildInteractive, buildRecipient, parsers, verifyWhatsAppSignature } from './whatsapp.helpers'
import {
  WhatsAppAdapterParams,
  type WhatsAppAdapterParamsType,
  type WhatsAppMessage,
  type WhatsAppWebhook,
  type WhatsAppWebhookValue,
} from './whatsapp.schemas'
import { createWhatsAppClient } from './whatsapp.client'

/**
 * Resolves outbound media to what the Cloud API accepts: public URLs are sent as links,
 * files and data URLs are uploaded first, and numeric strings are existing media IDs.
 */
async function resolveMedia(
  client: AdapterClient<any>,
  media: string | File,
): Promise<{ id: string } | { link: string }> {
  let file: Blob
  if (typeof media !== 'string') file = media
  else if (/^\d+$/.test(media)) return { id: media }
  else if (media.startsWith('data:')) file = await (await fetch(media)).blob()
  else return { link: media }

  const form = new FormData()
  form.append('messaging_product', 'whatsapp')
  form.append('type', file.type)
  form.append('file', file, (file as File).name || 'file')
  const { id } = await client.post<{ id: string }>('/media', form)
  return { id }
}

/**
 * WhatsApp adapter implementation.
 *
 * Responsibilities:
 *  - Outgoing message dispatch through the Meta WhatsApp Cloud API
 *  - Parsing inbound webhook updates into a normalized BotContext
 *  - Basic media retrieval (delegated to helpers)
 *  - Mention detection heuristics for group contexts
 *
 * Logger Usage:
 *  - Uses structured logger (if provided) instead of console.* calls
 *  - Debug for flow traces, info for lifecycle, warn for recoverable anomalies, error for failures
 *
 * Notes:
 *  - Set `verifyToken` to answer Meta's webhook verification and `appSecret` to reject forged webhooks
 *  - `init` is a noop because WhatsApp Cloud API may use manual / external webhook setup
 */
export const whatsapp = Bot.adapter({
  name: 'whatsapp',
  parameters: WhatsAppAdapterParams,
  capabilities: {
    content: {
      text: true,
      rich: false,
      image: true,
      video: true,
      audio: true,
      document: true,
      voice: true,
      sticker: true,
      location: true,
      contact: true,
      poll: false, // WhatsApp doesn't support polls via Cloud API yet
      interactive: true, // WhatsApp supports buttons and lists
    },
    actions: {
      edit: false, // WhatsApp doesn't support editing messages
      delete: false, // WhatsApp doesn't support deleting via API
      react: true, // WhatsApp supports reactions
      pin: false,
      thread: false,
      streaming: false,
    },
    features: {
      webhooks: true,
      longPolling: false,
      commands: false, // WhatsApp doesn't have built-in commands
      mentions: true,
      groups: true,
      channels: false,
      users: true,
      files: true,
    },
    limits: {
      maxMessageLength: 4096,
      maxFileSize: 100 * 1024 * 1024, // 100MB
      maxButtonsPerMessage: 10, // Up to 3 as buttons, 4 to 10 as a list
    },
  },

  /**
   * Returns a pre-configured HTTP client for the WhatsApp Cloud API.
   */
  client: (config, logger) => {
    return createWhatsAppClient(config.phone, config.token, logger)
  },

  /**
   * Initialization hook (noop for now). Kept for parity with other adapters.
   */
  init: async ({ logger }) => {
    logger?.info?.('[whatsapp] adapter initialized (manual webhook management)')
  },

  // Send text message
  sendText: async ({ client, channel, text, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'WhatsApp client not provided')
    }

    const baseBody: any = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...buildRecipient(channel),
      type: 'text',
      text: { body: text },
    }

    if (options?.replyToMessageId) {
      baseBody.context = { message_id: options.replyToMessageId }
    }

    await client.post('/messages', baseBody)
    logger?.debug?.('[whatsapp] text message sent', { channel })
  },

  // Send image
  sendImage: async ({ client, channel, image, caption, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'WhatsApp client not provided')
    }

    const media = await resolveMedia(client, image)

    const baseBody: any = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...buildRecipient(channel),
      type: 'image',
      image: {
        ...media,
        ...(caption && { caption }),
      },
    }

    if (options?.replyToMessageId) {
      baseBody.context = { message_id: options.replyToMessageId }
    }

    await client.post('/messages', baseBody)
    logger?.debug?.('[whatsapp] image sent', { channel })
  },

  // Send video
  sendVideo: async ({ client, channel, video, caption, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'WhatsApp client not provided')
    }

    const media = await resolveMedia(client, video)

    const baseBody: any = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...buildRecipient(channel),
      type: 'video',
      video: {
        ...media,
        ...(caption && { caption }),
      },
    }

    if (options?.replyToMessageId) {
      baseBody.context = { message_id: options.replyToMessageId }
    }

    await client.post('/messages', baseBody)
    logger?.debug?.('[whatsapp] video sent', { channel })
  },

  // Send audio
  sendAudio: async ({ client, channel, audio, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'WhatsApp client not provided')
    }

    const media = await resolveMedia(client, audio)

    const baseBody: any = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...buildRecipient(channel),
      type: 'audio',
      audio: {
        ...media,
      },
    }

    if (options?.replyToMessageId) {
      baseBody.context = { message_id: options.replyToMessageId }
    }

    await client.post('/messages', baseBody)
    logger?.debug?.('[whatsapp] audio sent', { channel })
  },

  // Send document
  sendDocument: async ({ client, channel, file, filename, caption, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'WhatsApp client not provided')
    }

    const media = await resolveMedia(client, file)

    const baseBody: any = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...buildRecipient(channel),
      type: 'document',
      document: {
        ...media,
        ...(filename && { filename }),
        ...(caption && { caption }),
      },
    }

    if (options?.replyToMessageId) {
      baseBody.context = { message_id: options.replyToMessageId }
    }

    await client.post('/messages', baseBody)
    logger?.debug?.('[whatsapp] document sent', { channel })
  },

  // Send sticker
  sendSticker: async ({ client, channel, sticker, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'WhatsApp client not provided')
    }

    const media = await resolveMedia(client, sticker)

    const baseBody: any = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...buildRecipient(channel),
      type: 'sticker',
      sticker: {
        ...media,
      },
    }

    if (options?.replyToMessageId) {
      baseBody.context = { message_id: options.replyToMessageId }
    }

    await client.post('/messages', baseBody)
    logger?.debug?.('[whatsapp] sticker sent', { channel })
  },

  // Send location
  sendLocation: async ({ client, channel, latitude, longitude, name, address, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'WhatsApp client not provided')
    }

    const baseBody: any = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...buildRecipient(channel),
      type: 'location',
      location: {
        latitude,
        longitude,
        ...(name && { name }),
        ...(address && { address }),
      },
    }

    if (options?.replyToMessageId) {
      baseBody.context = { message_id: options.replyToMessageId }
    }

    await client.post('/messages', baseBody)
    logger?.debug?.('[whatsapp] location sent', { channel })
  },

  // Send contact
  sendContact: async ({ client, channel, phoneNumber, firstName, lastName, userId, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'WhatsApp client not provided')
    }

    const baseBody: any = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...buildRecipient(channel),
      type: 'contacts',
      contacts: [{
        name: {
          formatted_name: `${firstName}${lastName ? ` ${lastName}` : ''}`,
          first_name: firstName,
          ...(lastName && { last_name: lastName }),
        },
        phones: [{
          phone: phoneNumber,
          type: 'CELL',
          ...(userId && { wa_id: userId }),
        }],
      }],
    }

    if (options?.replyToMessageId) {
      baseBody.context = { message_id: options.replyToMessageId }
    }

    await client.post('/messages', baseBody)
    logger?.debug?.('[whatsapp] contact sent', { channel })
  },

  // Send interactive message (with buttons/keyboard)
  sendInteractive: async ({ client, channel, text, buttons, inlineKeyboard, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'WhatsApp client not provided')
    }

    const all = inlineKeyboard?.length ? inlineKeyboard.flat() : buttons ?? []
    const payload = buildInteractive(text, all)
    const baseBody: any = {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...buildRecipient(channel),
      ...('interactive' in payload
        ? { type: 'interactive', interactive: payload.interactive }
        : { type: 'text', text: { body: payload.text } }),
    }

    if (options?.replyToMessageId) {
      baseBody.context = { message_id: options.replyToMessageId }
    }

    await client.post('/messages', baseBody)
    logger?.debug?.('[whatsapp] interactive message sent', { channel })
  },

  // Send voice message (OGG/Opus files are shown as voice notes by WhatsApp)
  sendVoice: async ({ client, channel, voice, caption, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'WhatsApp client not provided')
    }
    if (caption) logger?.warn?.('[whatsapp] voice messages do not support captions')

    await client.post('/messages', {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...buildRecipient(channel),
      type: 'audio',
      audio: await resolveMedia(client, voice),
      ...(options?.replyToMessageId && { context: { message_id: options.replyToMessageId } }),
    })
    logger?.debug?.('[whatsapp] voice message sent', { channel })
  },

  // React to a message with an emoji (an empty string removes the reaction)
  reactMessage: async ({ client, channel, messageId, emoji, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'WhatsApp client not provided')
    }

    await client.post('/messages', {
      messaging_product: 'whatsapp',
      recipient_type: 'individual',
      ...buildRecipient(channel),
      type: 'reaction',
      reaction: { message_id: messageId, emoji },
    })
    logger?.debug?.('[whatsapp] reaction sent', { channel, messageId, emoji })
  },

  // Send typing indicator to show the bot is processing
  sendTyping: async ({ client, channel, messageId, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'WhatsApp client not provided')
    }

    // The Cloud API binds the indicator to an inbound message (and marks it as read)
    if (!messageId) {
      logger?.debug?.('[whatsapp] typing indicator skipped: no inbound message id', { channel })
      return
    }

    const result = await tryCatch(() => client.post('/messages', {
      messaging_product: 'whatsapp',
      status: 'read',
      message_id: messageId,
      typing_indicator: { type: 'text' },
    }))

    if (isTryCatchError(result)) {
      logger?.warn?.('[whatsapp] sendTyping error', result.error)
      // Don't throw - typing indicator failures are not critical
    } else {
      logger?.debug?.('[whatsapp] typing indicator sent', { channel })
    }
  },
  /**
   * Answers the verification request Meta sends when the webhook is configured.
   */
  verify: async ({ request, config, logger }) => {
    const query = new URL(request.url).searchParams
    if (query.get('hub.mode') !== 'subscribe') return null

    if (!config.verifyToken) {
      logger?.warn?.('[whatsapp] webhook verification received but verifyToken is not configured')
      return new Response('Forbidden', { status: 403 })
    }
    if (query.get('hub.verify_token') !== config.verifyToken) {
      logger?.warn?.('[whatsapp] invalid webhook verify token')
      return new Response('Forbidden', { status: 403 })
    }
    return new Response(query.get('hub.challenge') ?? '', { status: 200 })
  },

  /**
   * Parses an inbound WhatsApp webhook. Meta may batch several messages in one request.
   *
   * @returns One context per message, or null when there is none (e.g. delivery statuses)
   */
  handle: async ({ request, config, logger, botHandle }) => {
    const rawBody = await request.text()

    if (config.appSecret) {
      const signature = request.headers.get('X-Hub-Signature-256')
      if (!(await verifyWhatsAppSignature(signature, rawBody, config.appSecret))) {
        logger?.warn?.('[whatsapp] missing or invalid signature')
        return new Response('Unauthorized', { status: 401 })
      }
    }

    const updateDataResult = await tryCatch<any>(() => JSON.parse(rawBody))
    if (isTryCatchError(updateDataResult)) {
      logger?.warn?.('[whatsapp] failed to parse JSON body', { error: updateDataResult.error })
      throw updateDataResult.error
    }

    const entries: { changes?: Partial<WhatsAppWebhook>[] }[] = updateDataResult.data?.entry ?? []
    const contexts = []
    for (const change of entries.flatMap((entry) => entry.changes ?? [])) {
      for (const message of change.value?.messages ?? []) {
        const context = await parseMessage({ message, value: change.value!, config, logger, botHandle })
        if (context) contexts.push(context)
      }
    }

    if (contexts.length === 0) {
      logger?.debug?.('[whatsapp] ignoring update without message')
      return null
    }
    return contexts
  },
})

/** Normalizes one inbound message, or returns null when its sender is unknown. */
async function parseMessage(params: {
  message: WhatsAppMessage
  value: WhatsAppWebhookValue
  config: WhatsAppAdapterParamsType
  logger?: BotLogger
  botHandle?: string
}) {
  const { message, value, logger } = params
  const attachments: BotAttachmentContent[] = []

  // Users with a username may hide their phone number: fall back to the business-scoped user ID
  const contact =
    value.contacts?.length === 1
      ? value.contacts[0]
      : value.contacts?.find(
          (c) =>
            (message.from && c.wa_id === message.from) ||
            (message.from_user_id && c.user_id === message.from_user_id),
        )
  const authorId = message.from || message.from_user_id || contact?.user_id
  if (!authorId) {
    logger?.warn?.('[whatsapp] ignoring message without sender id', { messageId: message.id })
    return null
  }
  const authorName = contact?.profile?.name || authorId
  // For WhatsApp, the channel is the sender (from field)
  // In groups, message.from is the sender, but we need the group ID from metadata
  const channelId = authorId

  // Determine if this is a group chat
  const isGroup = channelId.includes('@g.us')

  // Determine if bot was mentioned
  let isMentioned = false
  let messageText = ''

  if (message.type === 'text' && message.text?.body) {
    messageText = message.text.body
  }

  if (isGroup) {
    // Use adapter handle or fallback to bot handle
    const handle = params.config.handle || params.botHandle || ''
    const cleanHandle = handle.replace('@', '')
    isMentioned = messageText.toLowerCase().includes(cleanHandle.toLowerCase())
  } else {
    isMentioned = true
  }

  let content: BotContent | undefined
  switch (message.type) {
    case 'text':
      content = parsers.text(message)
      break
    case 'interactive':
    case 'button':
      content = parsers.callback(message)
      break
    case 'location':
      content = parsers.location(message)
      break
    case 'contacts':
      content = parsers.contact(message)
      break
    case 'image':
    case 'video':
    case 'document':
    case 'audio':
    case 'sticker': {
      const media = await tryCatch(() => parsers.media(message, params.config.token, attachments))
      if (isTryCatchError(media)) {
        // Failing here would make Meta resend the webhook over and over
        logger?.warn?.('[whatsapp] media download failed', media.error)
        content = { type: message.type, content: '', caption: (message as any)[message.type]?.caption }
      } else {
        content = media.data
      }
      break
    }
    default:
      content = undefined
  }

  logger?.debug?.('[whatsapp] inbound message parsed', {
    type: message.type,
    hasContent: Boolean(content),
    isGroup,
    isMentioned,
  })

  return {
    event: 'message' as const,
    provider: 'whatsapp',
    channel: {
      id: channelId,
      name: value.metadata?.display_phone_number || channelId,
      isGroup,
    },
    message: {
      id: message.id,
      content,
      attachments,
      author: {
        id: authorId,
        name: authorName,
        username: contact?.profile?.username || authorId,
      },
      isMentioned,
    },
  }
}
