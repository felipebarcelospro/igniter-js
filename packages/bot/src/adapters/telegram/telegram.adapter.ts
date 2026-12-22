import { Bot, BotError, BotErrorCodes } from '../../bot.provider'
import type {
    AdapterClient,
  BotAttachmentContent,
  BotImageContent,
} from '../../types/bot.types'
import type { BotInboundContent, BotSendOptions, BotVideoContent, BotCallbackContent, BotPollAnswerContent } from '../../types/content'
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

export { isRichContent } from './telegram.helpers'

// Helper to build base payload with common options
function buildBasePayload(channel: string, options?: BotSendOptions) {
  const payload: any = { chat_id: channel }
  if (options?.replyToMessageId) payload.reply_parameters = { message_id: parseInt(options.replyToMessageId) }
  if (options?.disableNotification) payload.disable_notification = true
  if (options?.disableWebPagePreview) payload.link_preview_options = { is_disabled: true }
  if (options?.protectContent) payload.protect_content = true
  return payload
}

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
      thread: false, // Telegram doesn't support threads in the same way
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
  client: (config, logger) => {
    return createTelegramClient(config.token, logger)
  },
  /**
   * Initializes the adapter: cleans previous webhook, registers commands, sets new webhook.
   */
  init: async ({ config, commands, logger, client }) => {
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

    const basePayload = buildBasePayload(channel, options)
    const formatted = formatTelegramText(text, options)
    const truncated = truncateForTelegram(formatted.text, TELEGRAM_MESSAGE_LIMIT, formatted.parse_mode)
    const payload = {
      ...basePayload,
      text: truncated,
      ...(formatted.parse_mode ? { parse_mode: formatted.parse_mode } : {}),
    }
    await client.post('/sendMessage', payload)
    logger?.debug?.('[telegram] text message sent', { channel })
  },

  // Show a live preview of a message still being generated (private chats only)
  sendDraft: async ({ client, channel, draftId, text, options }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    // Markup chosen by the user may still be incomplete at this point, so it is shown as plain text
    const formatted = options?.parseMode ? { text } : formatTelegramText(text, options)
    await client.post('/sendMessageDraft', {
      chat_id: parseInt(channel),
      draft_id: draftId,
      text: truncateForTelegram(formatted.text, TELEGRAM_MESSAGE_LIMIT, formatted.parse_mode),
      ...(formatted.parse_mode ? { parse_mode: formatted.parse_mode } : {}),
    })
  },

  // Send image
  sendImage: async ({ client, channel, image, caption, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const basePayload = buildBasePayload(channel, options)
    const payload: any = { ...basePayload, photo: image }
    if (caption) {
      const formatted = formatTelegramText(caption, options)
      payload.caption = truncateForTelegram(formatted.text, TELEGRAM_CAPTION_LIMIT, formatted.parse_mode)
      if (formatted.parse_mode) payload.parse_mode = formatted.parse_mode
    }
    await client.post('/sendPhoto', payload)
    logger?.debug?.('[telegram] image sent', { channel })
  },

  // Send video
  sendVideo: async ({ client, channel, video, caption, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const basePayload = buildBasePayload(channel, options)
    const payload: any = { ...basePayload, video }
    if (caption) {
      const formatted = formatTelegramText(caption, options)
      payload.caption = truncateForTelegram(formatted.text, TELEGRAM_CAPTION_LIMIT, formatted.parse_mode)
      if (formatted.parse_mode) payload.parse_mode = formatted.parse_mode
    }
    await client.post('/sendVideo', payload)
    logger?.debug?.('[telegram] video sent', { channel })
  },

  // Send audio
  sendAudio: async ({ client, channel, audio, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const basePayload = buildBasePayload(channel, options)
    const payload: any = { ...basePayload, audio }
    // Note: Telegram doesn't support captions for audio, only for voice messages
    await client.post('/sendAudio', payload)
    logger?.debug?.('[telegram] audio sent', { channel })
  },

  // Send voice message
  sendVoice: async ({ client, channel, voice, caption, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const basePayload = buildBasePayload(channel, options)
    const payload: any = { ...basePayload, voice }
    if (caption) {
      const formatted = formatTelegramText(caption, options)
      payload.caption = truncateForTelegram(formatted.text, TELEGRAM_CAPTION_LIMIT, formatted.parse_mode)
      if (formatted.parse_mode) payload.parse_mode = formatted.parse_mode
    }
    await client.post('/sendVoice', payload)
    logger?.debug?.('[telegram] voice message sent', { channel })
  },

  // Send document
  sendDocument: async ({ client, channel, file, filename, caption, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const basePayload = buildBasePayload(channel, options)
    const payload: any = { ...basePayload, document: file }
    if (filename) payload.filename = filename
    if (caption) {
      const formatted = formatTelegramText(caption, options)
      payload.caption = truncateForTelegram(formatted.text, TELEGRAM_CAPTION_LIMIT, formatted.parse_mode)
      if (formatted.parse_mode) payload.parse_mode = formatted.parse_mode
    }
    await client.post('/sendDocument', payload)
    logger?.debug?.('[telegram] document sent', { channel })
  },

  // Send sticker
  sendSticker: async ({ client, channel, sticker, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const basePayload = buildBasePayload(channel, options)
    const payload = { ...basePayload, sticker }
    await client.post('/sendSticker', payload)
    logger?.debug?.('[telegram] sticker sent', { channel })
  },

  // Send location
  sendLocation: async ({ client, channel, latitude, longitude, name, address, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const basePayload = buildBasePayload(channel, options)
    const payload: any = { ...basePayload, latitude, longitude }
    if (name) payload.name = name
    if (address) payload.address = address
    await client.post('/sendLocation', payload)
    logger?.debug?.('[telegram] location sent', { channel })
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
    await client.post('/sendContact', payload)
    logger?.debug?.('[telegram] contact sent', { channel })
  },

  // Send poll
  sendPoll: async ({ client, channel, question, options: pollOptions, allowsMultipleAnswers, isAnonymous, correctOptionId, sendOptions, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const basePayload = buildBasePayload(channel, sendOptions)
    const payload: any = { ...basePayload, question, options: pollOptions }
    if (allowsMultipleAnswers) payload.allows_multiple_answers = true
    if (isAnonymous !== undefined) payload.is_anonymous = isAnonymous
    if (correctOptionId !== undefined) payload.correct_option_id = correctOptionId
    await client.post('/sendPoll', payload)
    logger?.debug?.('[telegram] poll sent', { channel })
  },

  // Send interactive message (with buttons/keyboard)
  sendInteractive: async ({ client, channel, text, buttons, inlineKeyboard, options, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const basePayload = buildBasePayload(channel, options)
    const formatted = formatTelegramText(text, options)
    const truncated = truncateForTelegram(formatted.text, TELEGRAM_MESSAGE_LIMIT, formatted.parse_mode)
    const payload: any = {
      ...basePayload,
      text: truncated,
      ...(formatted.parse_mode ? { parse_mode: formatted.parse_mode } : {}),
    }

    // Convert BotButton[] to Telegram inline_keyboard format
    if (inlineKeyboard && inlineKeyboard.length > 0) {
      payload.reply_markup = {
        inline_keyboard: inlineKeyboard.map(row =>
          row.map(button => {
            const telegramButton: any = { text: button.label }

            switch (button.action) {
              case 'url':
                telegramButton.url = typeof button.data === 'string' ? button.data : (button.data as any)?.url
                break
              case 'callback':
                telegramButton.callback_data = typeof button.data === 'string' ? button.data : button.id
                break
              case 'phone':
                telegramButton.callback_data = `phone:${typeof button.data === 'string' ? button.data : (button.data as any)?.phone}`
                break
              case 'location':
                telegramButton.callback_data = 'location'
                break
              case 'share':
                telegramButton.switch_inline_query = typeof button.data === 'string' ? button.data : ''
                break
            }

            return telegramButton
          })
        ),
      }
    }
    // Regular buttons as reply keyboard
    else if (buttons && buttons.length > 0) {
      payload.reply_markup = {
        keyboard: buttons.map(button => [{ text: button.label }]),
        resize_keyboard: true,
        one_time_keyboard: true,
      }
    }

    await client.post('/sendMessage', payload)
    logger?.debug?.('[telegram] interactive message sent', { channel })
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
    await client.post('/sendRichMessage', payload)
    logger?.debug?.('[telegram] rich message sent', { channel })
  },

  // Send typing indicator to show the bot is processing
  sendTyping: async ({ client, channel, logger }) => {
    if (!client) {
      throw new BotError(BotErrorCodes.CLIENT_NOT_PROVIDED, 'Telegram client not provided')
    }

    const result = await tryCatch(() => client.post('/sendChatAction', {
      chat_id: channel,
      action: 'typing',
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
      const formatted = formatTelegramText(content.content, options)
      payload.text = truncateForTelegram(formatted.text, TELEGRAM_MESSAGE_LIMIT, formatted.parse_mode)
      if (formatted.parse_mode) payload.parse_mode = formatted.parse_mode
      if (options?.disableWebPagePreview) payload.link_preview_options = { is_disabled: true }

      await client.post('/editMessageText', payload)
      logger?.debug?.('[telegram] message edited', { channel, messageId })
    } else if (content.type === 'image' || content.type === 'video') {
      // For media messages, we can only edit the caption
      const mediaContent = content as BotImageContent | BotVideoContent
      if (mediaContent.caption !== undefined) {
        const formatted = formatTelegramText(mediaContent.caption, options)
        await client.post('/editMessageCaption', {
          ...payload,
          caption: truncateForTelegram(formatted.text, TELEGRAM_CAPTION_LIMIT, formatted.parse_mode),
          ...(formatted.parse_mode ? { parse_mode: formatted.parse_mode } : {}),
        })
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
      // For interactive messages, we can edit the reply markup
      const replyMarkup: any = {}

      if (content.inlineKeyboard && content.inlineKeyboard.length > 0) {
        replyMarkup.inline_keyboard = content.inlineKeyboard.map(row =>
          row.map(button => {
            const telegramButton: any = { text: button.label }

            switch (button.action) {
              case 'url':
                telegramButton.url = typeof button.data === 'string' ? button.data : (button.data as any)?.url
                break
              case 'callback':
                telegramButton.callback_data = typeof button.data === 'string' ? button.data : button.id
                break
              case 'phone':
                telegramButton.callback_data = `phone:${typeof button.data === 'string' ? button.data : (button.data as any)?.phone}`
                break
              case 'location':
                telegramButton.callback_data = 'location'
                break
              case 'share':
                telegramButton.switch_inline_query = typeof button.data === 'string' ? button.data : ''
                break
            }

            return telegramButton
          })
        )
      }

      await client.post('/editMessageReplyMarkup', {
        ...payload,
        reply_markup: replyMarkup,
      })
      logger?.debug?.('[telegram] message reply markup edited', { channel, messageId })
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
        throw new Error('Unauthorized: Invalid secret token.')
      }
    }

    // 2. Parse Request Body
    const updateDataResult = await tryCatch(request.json())
    if (isTryCatchError(updateDataResult)) {
      logger?.warn?.('[telegram] failed to parse JSON body', { error: updateDataResult.error })
      throw updateDataResult.error
    }
    const updateData = updateDataResult.data

    // 3. Validate Telegram Update Structure
    const parsedUpdate = TelegramUpdateSchema.safeParse(updateData)

    if (!parsedUpdate.success) {
      logger?.warn?.('[telegram] invalid update structure', {
        errors: parsedUpdate.error.issues,
      })
      throw new Error(
        `Invalid Telegram update structure: ${parsedUpdate.error.message}`,
      )
    }

    const update = parsedUpdate.data
    const attachments: BotAttachmentContent[] = []
    let content: BotInboundContent | undefined

    if (update.message) {
      const msg = update.message
      const author = msg.from
      const chat = msg.chat

      // Determine if this is a group chat
      const isGroup = ['group', 'supergroup'].includes(chat.type)

      // Determine if bot was mentioned
      let isMentioned = false
      const messageText = msg.text || msg.caption || ''

      if (isGroup) {
        // Use adapter handle or fallback to bot handle
        const handle = config.handle || botHandle || ''
        const botUsername = handle.replace('@', '')
        isMentioned =
          messageText.includes(`@${botUsername}`) || messageText.startsWith('/')
      } else {
        isMentioned = true
      }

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
          const username = (config.handle || botHandle || '').replace('@', '').toLowerCase()
          if (username && target.toLowerCase() !== username) {
            logger?.debug?.('[telegram] ignoring command addressed to another bot', { target })
            return null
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
          event: 'message',
          provider: 'telegram',
          channel: {
            id: String(chat.id),
            name: chat.title || chat.first_name || String(chat.id),
            isGroup,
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
        event: 'message',
        provider: 'telegram',
        channel: {
          id: String(chat.id),
          name: chat.title || chat.first_name || String(chat.id),
          isGroup: ['group', 'supergroup'].includes(chat.type),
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
