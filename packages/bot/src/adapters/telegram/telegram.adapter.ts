import { Bot, BotError, BotErrorCodes } from '../../bot.provider'
import type {
    AdapterClient,
  BotAttachmentContent,
  BotImageContent,
} from '../../types/bot.types'
import type { BotButton, BotInboundContent, BotSendOptions, BotVideoContent, BotCallbackContent, BotPollAnswerContent } from '../../types/content'
import type { BotLogger } from '../../types/bot.types'
import { tryCatch, isTryCatchError } from '../../utils/try-catch'
import { TelegramAdapterParams, TelegramUpdateSchema } from './telegram.schemas'
import {
  fetchTelegramFileAsFile,
  parseTelegramMessageContent,
  formatTelegramText,
  truncateForTelegram,
  TELEGRAM_MESSAGE_LIMIT,
  TELEGRAM_CAPTION_LIMIT,
} from './telegram.helpers'
import { createTelegramClient } from './telegram.client'
import { BotApiError } from '../../utils/http-client'
import { getButtonValue, getCallbackData, joinLines, quickReplyToButton, toButtonRows } from '../../utils/interactive'

export { isRichContent } from './telegram.helpers'

// Helper to build base payload with common options
function buildBasePayload(channel: string, options?: BotSendOptions) {
  const payload: any = { chat_id: channel }
  if (options?.replyToMessageId) {
    // A deleted message must not prevent the answer from being sent
    payload.reply_parameters = {
      message_id: parseInt(options.replyToMessageId),
      allow_sending_without_reply: true,
    }
  }
  if (options?.threadId) payload.message_thread_id = parseInt(options.threadId)
  if (options?.disableNotification) payload.disable_notification = true
  if (options?.disableWebPagePreview) payload.link_preview_options = { is_disabled: true }
  if (options?.protectContent) payload.protect_content = true
  return payload
}

/**
 * Sends a request whose `field` holds formatted text and returns the message ID.
 * If Telegram rejects the markup generated from the original Markdown, the text
 * is sent without formatting instead of being lost.
 */
async function postFormatted(
  client: AdapterClient<any>,
  endpoint: string,
  payload: Record<string, any>,
  field: 'text' | 'caption',
  original: string | undefined,
  options?: BotSendOptions,
): Promise<string | undefined> {
  if (!original) return getMessageId(await client.post(endpoint, payload))

  const limit = field === 'text' ? TELEGRAM_MESSAGE_LIMIT : TELEGRAM_CAPTION_LIMIT
  const formatted = { ...payload, ...formatWithin(original, limit, field, options) }
  try {
    return getMessageId(await client.post(endpoint, formatted))
  } catch (error) {
    if (!(error instanceof BotApiError)) throw error
    // Editing a message to what it already shows is not a failure
    if (/message is not modified/i.test(error.message)) return undefined
    if (!/can't parse entities/i.test(error.message) || options?.parseMode) throw error
    return getMessageId(await client.post(endpoint, { ...payload, [field]: original.slice(0, limit) }))
  }
}

/** Formats text within a limit, which Telegram applies to the visible text, without the markup. */
function formatWithin(original: string, limit: number, field: 'text' | 'caption', options?: BotSendOptions) {
  // Cutting the generated HTML could break a tag, so the original is cut instead
  const isGenerated = !options?.parseMode
  const source = isGenerated ? truncateForTelegram(original, limit) : original
  const { text, parse_mode } = formatTelegramText(source, options)
  return {
    [field]: isGenerated ? text : truncateForTelegram(text, limit, parse_mode),
    ...(parse_mode && { parse_mode }),
  }
}

const getMessageId = (sent: any): string | undefined =>
  sent?.message_id === undefined ? undefined : String(sent.message_id)

/** Topic of a message. Regular replies also carry a thread ID, which must be ignored. */
const getThreadId = (message: { message_thread_id?: number; is_topic_message?: boolean }) =>
  message.is_topic_message && message.message_thread_id ? String(message.message_thread_id) : undefined

/** Converts button rows to an inline keyboard. */
function buildInlineKeyboard(rows: BotButton[][]) {
  return rows.map((row) =>
    row.map((button) => ({
      text: button.label,
      ...(button.style && { style: button.style }),
      ...getButtonAction(button),
    })),
  )
}

function getButtonAction(button: BotButton) {
  const value = getButtonValue(button)
  switch (button.action) {
    case 'url':
      return { url: value }
    case 'copy':
      return { copy_text: { text: value } }
    case 'share':
      return { switch_inline_query: value }
    case 'phone':
      return { callback_data: `phone:${value}` }
    case 'location':
      return { callback_data: 'location' }
    default:
      return { callback_data: getCallbackData(button) }
  }
}

/** How long a webhook waits for the bot's username before going on without it. */
const USERNAME_TIMEOUT_MS = 5_000

/** Username of each bot, by token. Asked on demand: on serverless, `init` runs in another process. */
const usernames = new Map<string, Promise<string | undefined>>()

/** Resolves the real username of the bot, or undefined when Telegram does not answer. */
async function getUsername(token: string, client?: AdapterClient<any>, logger?: BotLogger): Promise<string | undefined> {
  if (!client) return undefined

  let lookup = usernames.get(token)
  if (!lookup) {
    lookup = client.get('/getMe').then(
      (me: { username?: string }) => me?.username?.toLowerCase(),
      (error: unknown) => {
        logger?.warn?.('[telegram] failed to resolve the bot username', error)
        return undefined
      },
    )
    usernames.set(token, lookup)
    // A failure must not be remembered: the next message tries again
    void lookup.then((username) => { if (!username) usernames.delete(token) })
  }

  const pending = lookup
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(undefined), USERNAME_TIMEOUT_MS)
    void pending.then((username) => {
      clearTimeout(timer)
      resolve(username)
    })
  })
}

const mentions = (text: string, username?: string): boolean =>
  Boolean(username) && new RegExp(`@${username!.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?!\\w)`, 'i').test(text)

/**
 * Telegram adapter implementation.
 *
 * Responsibilities:
 *  - Webhook registration (optional; only if webhook.url provided)
 *  - Command synchronization
 *  - Incoming update parsing (messages, media, commands)
 *  - Safe MarkdownV2 escaping for outgoing messages
 *
 * Logger Integration:
 *  All console logging replaced by structured logger (if provided).
 */
export const telegram = Bot.adapter<typeof TelegramAdapterParams, AdapterClient<any>>({
  name: 'telegram',
  parameters: TelegramAdapterParams,
  capabilities: {
    content: {
      text: true,
      rich: true, // Telegram supports Rich Messages (API 10.1+)
      image: true,
      video: true,
      audio: true,
      voice: true,
      document: true,
      sticker: true,
      location: true,
      contact: true,
      poll: true,
      interactive: true, // Telegram supports inline keyboards
    },
    actions: {
      edit: true,
      delete: true,
      react: true, // Telegram supports setMessageReaction (API 10.1+)
      pin: true,
      thread: true, // Forum topics
      streaming: true, // Telegram supports sendRichMessageDraft
    },
    features: {
      webhooks: true,
      longPolling: true,
      commands: true,
      mentions: true,
      groups: true,
      channels: true,
      users: true,
      files: true,
    },
    limits: {
      maxMessageLength: 4096,
      maxFileSize: 50 * 1024 * 1024, // 50MB
      maxButtonsPerMessage: 8,
    },
  },
  /**
   * Returns a pre-configured HTTP client for the Telegram API.
   */
  client: (config, logger, http) => {
    return createTelegramClient(config.token, logger, http)
  },
  /**
   * Initializes the adapter: cleans previous webhook, registers commands, sets new webhook.
   */
  init: async ({ config, commands, registerCommands: globalRegister = true, logger, client }) => {
    const registerCommands = config.registerCommands ?? globalRegister
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    if (!config.webhook || !config.webhook?.url) {
      logger?.info?.('[telegram] initialized without webhook (URL not provided)')
      return
    }

    // Build body for webhook configuration
    const body: { url: string; secret_token?: string, drop_pending_updates: boolean } = { url: config.webhook.url, drop_pending_updates: config.webhook.dropPendingUpdates ?? true }

    // Add secret token if provided
    if (config.webhook.secret) body.secret_token = config.webhook.secret

    // Delete existing webhook (ignore errors silently)
    await tryCatch(client.post('/deleteWebhook', {}))

    if (registerCommands) {
      // Set bot commands for every chat. Older versions registered them only for groups,
      // and that scope would take precedence, so it is cleared first.
      await tryCatch(client.post('/deleteMyCommands', { scope: { type: 'all_group_chats' } }))
      const commandsResult = await tryCatch(() => client.post('/setMyCommands', {
        commands: commands.map(cmd => ({
          command: cmd.name.toLowerCase(),
          description: cmd.description,
        })),
      }))
      if (isTryCatchError(commandsResult)) {
        logger?.warn?.('[telegram] failed to register commands', commandsResult.error)
      }
    }

    // Set webhook
    const setWebhookResult = await tryCatch(() => client.post('/setWebhook', body))
    if (isTryCatchError(setWebhookResult)) {
      logger?.error?.('[telegram] initialization error', setWebhookResult.error)
      throw setWebhookResult.error
    }

    logger?.info?.('[telegram] webhook configured')
  },
  // Send text message
  sendText: async ({ client, channel, text, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const id = await postFormatted(client, '/sendMessage', buildBasePayload(channel, options), 'text', text, options)
    logger?.debug?.('[telegram] text message sent', { channel })
    return id
  },

  // Show a live preview of a message still being generated (private chats only)
  sendDraft: async ({ client, channel, draftId, text, options }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    // Markup chosen by the user may still be incomplete at this point, so it is shown as plain text
    const draftOptions = options?.parseMode ? { autoFormat: false } : options
    await client.post('/sendMessageDraft', {
      chat_id: parseInt(channel),
      draft_id: draftId,
      ...(options?.threadId && { message_thread_id: parseInt(options.threadId) }),
      ...formatWithin(text, TELEGRAM_MESSAGE_LIMIT, 'text', draftOptions),
    })
  },

  // Send image
  sendImage: async ({ client, channel, image, caption, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const basePayload = buildBasePayload(channel, options)
    const payload: any = { ...basePayload, photo: image }
    const id = await postFormatted(client, '/sendPhoto', payload, 'caption', caption, options)
    logger?.debug?.('[telegram] image sent', { channel })
    return id
  },

  // Send video
  sendVideo: async ({ client, channel, video, caption, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const basePayload = buildBasePayload(channel, options)
    const payload: any = { ...basePayload, video }
    const id = await postFormatted(client, '/sendVideo', payload, 'caption', caption, options)
    logger?.debug?.('[telegram] video sent', { channel })
    return id
  },

  // Send audio
  sendAudio: async ({ client, channel, audio, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const basePayload = buildBasePayload(channel, options)
    const payload: any = { ...basePayload, audio }
    const sent = await client.post('/sendAudio', payload)
    logger?.debug?.('[telegram] audio sent', { channel })
    return getMessageId(sent)
  },

  // Send voice message
  sendVoice: async ({ client, channel, voice, caption, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const basePayload = buildBasePayload(channel, options)
    const payload: any = { ...basePayload, voice }
    const id = await postFormatted(client, '/sendVoice', payload, 'caption', caption, options)
    logger?.debug?.('[telegram] voice message sent', { channel })
    return id
  },

  // Send document
  sendDocument: async ({ client, channel, file, filename, caption, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const basePayload = buildBasePayload(channel, options)
    const payload: any = { ...basePayload, document: filename ? new File([file], filename, { type: file.type }) : file }
    const id = await postFormatted(client, '/sendDocument', payload, 'caption', caption, options)
    logger?.debug?.('[telegram] document sent', { channel })
    return id
  },

  // Send sticker
  sendSticker: async ({ client, channel, sticker, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const basePayload = buildBasePayload(channel, options)
    const payload = { ...basePayload, sticker }
    const sent = await client.post('/sendSticker', payload)
    logger?.debug?.('[telegram] sticker sent', { channel })
    return getMessageId(sent)
  },

  // Send location
  sendLocation: async ({ client, channel, latitude, longitude, name, address, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const basePayload = buildBasePayload(channel, options)
    // Named places are sent as venues, which require both fields
    const isVenue = Boolean(name || address)
    const sent = await client.post(isVenue ? '/sendVenue' : '/sendLocation', {
      ...basePayload,
      latitude,
      longitude,
      ...(isVenue && { title: name || address, address: address || name }),
    })
    logger?.debug?.('[telegram] location sent', { channel })
    return getMessageId(sent)
  },

  // Send contact
  sendContact: async ({ client, channel, phoneNumber, firstName, lastName, userId, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const basePayload = buildBasePayload(channel, options)
    const payload: any = { ...basePayload, phone_number: phoneNumber, first_name: firstName }
    if (lastName) payload.last_name = lastName
    if (userId) payload.user_id = parseInt(userId)
    const sent = await client.post('/sendContact', payload)
    logger?.debug?.('[telegram] contact sent', { channel })
    return getMessageId(sent)
  },

  // Send poll
  sendPoll: async ({ client, channel, question, options: pollOptions, allowsMultipleAnswers, isAnonymous, correctOptionId, sendOptions, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const basePayload = buildBasePayload(channel, sendOptions)
    const payload: any = { ...basePayload, question, options: pollOptions.map((text) => ({ text })) }
    if (allowsMultipleAnswers) payload.allows_multiple_answers = true
    if (isAnonymous !== undefined) payload.is_anonymous = isAnonymous
    if (correctOptionId !== undefined) {
      payload.type = 'quiz'
      payload.correct_option_ids = [correctOptionId]
    }
    const sent = await client.post('/sendPoll', payload)
    logger?.debug?.('[telegram] poll sent', { channel })
    return getMessageId(sent)
  },

  // Send interactive message (with buttons/keyboard)
  sendInteractive: async ({ client, channel, options, logger, ...input }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const payload = buildBasePayload(channel, options)
    const rows = toButtonRows({ ...input, quickReplies: undefined })
    if (rows.length > 0) {
      const quickReplies = (input.quickReplies ?? []).map((reply) => [quickReplyToButton(reply)])
      payload.reply_markup = { inline_keyboard: buildInlineKeyboard([...rows, ...quickReplies]) }
    } else if (input.quickReplies?.length) {
      // Tapping a quick reply sends its label as a regular message
      payload.reply_markup = {
        keyboard: input.quickReplies.map((reply) => [{ text: reply.label }]),
        resize_keyboard: true,
        one_time_keyboard: true,
      }
    }

    const id = await postFormatted(client, '/sendMessage', payload, 'text', joinLines(input.text, input.footer), options)
    logger?.debug?.('[telegram] interactive message sent', { channel })
    return id
  },

  // Send rich structured message (headings, tables, media blocks, etc)
  sendRichMessage: async ({ client, channel, markdown, html, isRtl, skipEntityDetection, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const basePayload = buildBasePayload(channel, options)
    const rich_message: any = {}

    if (markdown) rich_message.markdown = markdown
    if (html) rich_message.html = html
    if (isRtl) rich_message.is_rtl = true
    if (skipEntityDetection) rich_message.skip_entity_detection = true

    const payload: any = { ...basePayload, rich_message }
    const sent = await client.post('/sendRichMessage', payload)
    logger?.debug?.('[telegram] rich message sent', { channel })
    return getMessageId(sent)
  },

  // Send typing indicator to show the bot is processing
  sendTyping: async ({ client, channel, threadId, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const result = await tryCatch(() => client.post('/sendChatAction', {
      chat_id: channel,
      action: 'typing',
      ...(threadId && { message_thread_id: parseInt(threadId) }),
    }))

    if (isTryCatchError(result)) {
      logger?.warn?.('[telegram] sendTyping error', result.error)
      // Don't throw - typing indicator failures are not critical
    } else {
      logger?.debug?.('[telegram] typing indicator sent', { channel })
    }
  },

  // Edit an existing message
  editMessage: async ({ client, channel, messageId, content, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const payload: any = {
      chat_id: channel,
      message_id: parseInt(messageId),
    }

    // Handle different content types
    if (content.type === 'text') {
      if (options?.disableWebPagePreview) payload.link_preview_options = { is_disabled: true }
      await postFormatted(client, '/editMessageText', payload, 'text', content.content, options)
      logger?.debug?.('[telegram] message edited', { channel, messageId })
    } else if (content.type === 'image' || content.type === 'video') {
      // For media messages, we can only edit the caption
      const mediaContent = content as BotImageContent | BotVideoContent
      if (mediaContent.caption !== undefined) {
        await postFormatted(client, '/editMessageCaption', payload, 'caption', mediaContent.caption, options)
        logger?.debug?.('[telegram] message caption edited', { channel, messageId })
      } else {
        logger?.warn?.('[telegram] cannot edit media message without caption', { channel, messageId })
        throw new BotError(
          BotErrorCodes.INVALID_CONTENT,
          'Cannot edit media message: only caption can be edited',
          { contentType: content.type }
        )
      }
    } else if (content.type === 'interactive') {
      payload.reply_markup = { inline_keyboard: buildInlineKeyboard(toButtonRows(content)) }
      const text = joinLines(content.text, content.footer)
      if (text) await postFormatted(client, '/editMessageText', payload, 'text', text, options)
      else await client.post('/editMessageReplyMarkup', payload)
      logger?.debug?.('[telegram] interactive message edited', { channel, messageId })
    } else {
      logger?.warn?.('[telegram] content type not supported for editing', { contentType: content.type })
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
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const result = await tryCatch(() => client.post('/deleteMessage', {
      chat_id: channel,
      message_id: parseInt(messageId),
    }))

    if (isTryCatchError(result)) {
      logger?.error?.('[telegram] deleteMessage error', result.error)
      throw result.error
    }

    logger?.debug?.('[telegram] message deleted', { channel, messageId })
  },

  // React to a message with an emoji
  reactMessage: async ({ client, channel, messageId, emoji, isBig, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const payload: any = {
      chat_id: channel,
      message_id: parseInt(messageId),
      reaction: [{ type: 'emoji', emoji }],
    }
    if (isBig) payload.is_big = true

    await client.post('/setMessageReaction', payload)
    logger?.debug?.('[telegram] reaction sent', { channel, messageId, emoji })
  },

  // Handle Telegram webhook: return bot context or null if unhandled
  handle: async ({ request, client, config, logger, botHandle }) => {
    // 1. Verify Secret Token (if configured)
    if (config.webhook?.secret) {
      const secretTokenHeader = request.headers.get(
        'X-Telegram-Bot-Api-Secret-Token',
      )
      if (secretTokenHeader !== config.webhook.secret) {
        logger?.warn?.('[telegram] invalid secret token received')
        return new Response('Unauthorized', { status: 401 })
      }
    }

    // 2. Parse Request Body
    const updateDataResult = await tryCatch(request.json())
    if (isTryCatchError(updateDataResult)) {
      logger?.warn?.('[telegram] failed to parse JSON body', { error: updateDataResult.error })
      return new Response('Bad Request', { status: 400 })
    }
    const updateData = updateDataResult.data

    // 3. Validate Telegram Update Structure
    const parsedUpdate = TelegramUpdateSchema.safeParse(updateData)

    if (!parsedUpdate.success) {
      // An error would make Telegram resend the same update over and over
      logger?.warn?.('[telegram] ignoring update with unexpected structure', {
        errors: parsedUpdate.error.issues,
      })
      return null
    }

    const update = parsedUpdate.data
    const deliveryId = String(update.update_id)
    const attachments: BotAttachmentContent[] = []
    let content: BotInboundContent | undefined

    if (update.message?.from) {
      const msg = update.message
      const author = update.message.from
      const chat = msg.chat

      // Determine if this is a group chat
      const isGroup = ['group', 'supergroup'].includes(chat.type)

      // The handle can be any keyword; the ID in the token and the username identify the bot
      const handle = (config.handle || botHandle || '').replace('@', '').toLowerCase()
      const botId = config.token.split(':')[0]

      // Determine if bot was mentioned
      let isMentioned = false
      const messageText = msg.text || msg.caption || ''

      if (isGroup) {
        // Commands and answers to the bot's own messages are also addressed to it
        const isBot = (id?: number) => id !== undefined && String(id) === botId
        isMentioned =
          messageText.startsWith('/') ||
          isBot(msg.reply_to_message?.from?.id) ||
          (handle !== '' && msg.reply_to_message?.from?.username?.toLowerCase() === handle) ||
          [...(msg.entities ?? []), ...(msg.caption_entities ?? [])].some((entity) => isBot(entity.user?.id)) ||
          mentions(messageText, handle) ||
          (messageText.includes('@') && mentions(messageText, await getUsername(config.token, client, logger)))
      } else {
        isMentioned = true
      }

      const threadId = getThreadId(msg)
      const quoted = msg.reply_to_message
      // In topics, every message "replies" to the one that created the topic
      const replyTo =
        quoted && String(quoted.message_id) !== threadId
          ? {
              id: String(quoted.message_id),
              authorId: quoted.from && String(quoted.from.id),
              text: quoted.text ?? quoted.caption,
            }
          : undefined

      // Files above Telegram's 20MB download limit still reach the handler, without the binary
      const download = async (fileId: string, name?: string, mime?: string, forceJpeg = false) => {
        try {
          const media = await fetchTelegramFileAsFile(fileId, config.token, name, mime, forceJpeg)
          attachments.push({ name: media.fileName, type: media.mimeType, content: media.base64 })
          return { content: media.base64, file: media.file }
        } catch (error) {
          logger?.warn?.('[telegram] media download failed', error)
          return { content: '' }
        }
      }

      const { caption } = msg
      if (msg.text) {
        content = parseTelegramMessageContent(msg.text)
        if (content?.type === 'command' && content.command.includes('@')) {
          // Groups append the target bot to the command: /start@my_bot
          const [command, target] = content.command.split('@') as [string, string]
          if (target.toLowerCase() !== handle) {
            const username = await getUsername(config.token, client, logger)
            // Without the username there is no way to tell, so the command is kept
            if (username && target.toLowerCase() !== username) {
              logger?.debug?.('[telegram] ignoring command addressed to another bot', { target })
              return null
            }
          }
          content = { ...content, command }
        }
      } else if (msg.photo && msg.photo.length > 0) {
        const photo = msg.photo[msg.photo.length - 1]!
        content = { type: 'image', caption, ...(await download(photo.file_id, undefined, undefined, true)) }
      } else if (msg.video) {
        const { file_id, file_name, mime_type, duration, width, height } = msg.video
        content = { type: 'video', caption, duration, width, height, ...(await download(file_id, file_name, mime_type)) }
      } else if (msg.document) {
        const { file_id, file_name, mime_type } = msg.document
        content = {
          type: 'document',
          caption,
          filename: file_name,
          mimeType: mime_type,
          ...(await download(file_id, file_name, mime_type)),
        }
      } else if (msg.audio) {
        const { file_id, file_name, mime_type } = msg.audio
        content = { type: 'audio', ...(await download(file_id, file_name, mime_type)) }
      } else if (msg.voice) {
        content = { type: 'audio', ...(await download(msg.voice.file_id, undefined, msg.voice.mime_type)) }
      } else if (msg.sticker) {
        content = { type: 'sticker', emoji: msg.sticker.emoji, ...(await download(msg.sticker.file_id)) }
      } else if (msg.location) {
        content = { type: 'location', ...msg.location, name: msg.venue?.title, address: msg.venue?.address }
      } else if (msg.contact) {
        content = {
          type: 'contact',
          phoneNumber: msg.contact.phone_number,
          firstName: msg.contact.first_name,
          lastName: msg.contact.last_name,
          userId: msg.contact.user_id ? String(msg.contact.user_id) : undefined,
        }
      }

      if (content) {
        return {
          deliveryId,
          event: 'message',
          provider: 'telegram',
          channel: {
            id: String(chat.id),
            name: chat.title || chat.first_name || String(chat.id),
            isGroup,
            threadId,
          },
          message: {
            id: String(msg.message_id),
            content,
            attachments,
            author: {
              id: String(author.id),
              name: `${author.first_name}${author.last_name ? ` ${author.last_name}` : ''}`,
              username: author.username || 'unknown',
            },
            isMentioned,
            replyTo,
          },
        }
      }
    }

    // Callback query (button press on inline keyboard)
    if (update.callback_query) {
      const cb = update.callback_query

      // Auto-answer to stop Telegram loading indicator
      // (fire-and-forget — user can send a custom answer via the client if needed)
      client?.post('/answerCallbackQuery', {
        callback_query_id: cb.id,
      }).catch(() => { /* non-critical, ignore */ })

      if (!cb.message) {
        logger?.warn?.('[telegram] callback without message context (inline mode not supported yet)')
        return null
      }

      const chat = cb.message.chat

      return {
        deliveryId,
        event: 'message',
        provider: 'telegram',
        channel: {
          id: String(chat.id),
          name: chat.title || chat.first_name || String(chat.id),
          isGroup: ['group', 'supergroup'].includes(chat.type),
          threadId: getThreadId(cb.message),
        },
        message: {
          id: String(cb.message.message_id),
          content: {
            type: 'callback',
            callbackId: cb.id,
            data: cb.data || '',
            messageId: String(cb.message.message_id),
            raw: cb.data || '',
          } as BotCallbackContent,
          attachments: [],
          author: {
            id: String(cb.from.id),
            name: `${cb.from.first_name}${cb.from.last_name ? ` ${cb.from.last_name}` : ''}`,
            username: cb.from.username || 'unknown',
          },
          isMentioned: true,
        },
      }
    }

    // Poll answer (someone voted in a poll)
    if (update.poll_answer) {
      const pa = update.poll_answer

      // Determine channel and author
      // - Anonymous polls in supergroups: voter_chat present
      // - Non-anonymous polls: user present
      const voterChat = pa.voter_chat
      const user = pa.user

      return {
        deliveryId,
        event: 'message',
        provider: 'telegram',
        channel: {
          id: voterChat
            ? String(voterChat.id)
            : user
              ? String(user.id)
              : 'unknown',
          name: voterChat
            ? voterChat.title || voterChat.first_name || String(voterChat.id)
            : user
              ? user.first_name || String(user.id)
              : 'unknown',
          isGroup: voterChat
            ? ['group', 'supergroup', 'channel'].includes(voterChat.type)
            : false,
        },
        message: {
          content: {
            type: 'poll_answer',
            pollId: pa.poll_id,
            optionIds: pa.option_ids,
            raw: pa.poll_id,
          } as BotPollAnswerContent,
          attachments: [],
          author: {
            id: user ? String(user.id) : voterChat ? String(voterChat.id) : 'unknown',
            name: user
              ? `${user.first_name}${user.last_name ? ` ${user.last_name}` : ''}`
              : voterChat
                ? voterChat.title || voterChat.first_name || String(voterChat.id)
                : 'unknown',
            username: user?.username || voterChat?.username || 'unknown',
          },
          isMentioned: false,
        },
      }
    }

    // Unhandled / unsupported update type
    return null
  },
})
