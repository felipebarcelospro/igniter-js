/**
 * Telegram Adapter Schemas
 *
 * Provides runtime validation + static typing for:
 *  - Adapter configuration (token + optional webhook config)
 *  - Incoming update payloads (subset of Telegram Bot API Update object)
 *
 * Design Notes:
 *  - Keep schema focused only on the fields consumed by the adapter.
 *  - Use .describe() to aid future OpenAPI / doc generation.
 *  - Optional fields remain optional; no silent coercion.
 *  - Extend cautiously: adding fields is non‑breaking; removing is breaking.
 *
 * Reference: https://core.telegram.org/bots/api#update
 *
 * @module telegram.schemas
 * @alpha
 */
import { z } from 'zod'

export const TelegramAdapterParams = z
  .object({
    token: z
      .string()
      .optional()
      .default(process.env.TELEGRAM_TOKEN || '')
      .describe('Telegram Bot API token (defaults to TELEGRAM_BOT_TOKEN env var if not provided)'),
    handle: z
      .string()
      .optional()
      .describe('Extra keyword that mentions the bot in groups, besides its real username. Defaults to the global bot handle.'),
    registerCommands: z
      .boolean()
      .optional()
      .describe('Whether bot.start() registers the commands on Telegram. Defaults to the autoRegisterCommands option of the bot.'),
    webhook: z
      .object({
        url: z
          .string()
          .optional()
          .default(process.env.TELEGRAM_WEBHOOK_URL || '')
          .describe('Public HTTPS endpoint for Telegram to POST updates (defaults to TELEGRAM_WEBHOOK_URL env var if not provided)'),
        secret: z
          .string()
          .optional()
          .default(process.env.TELEGRAM_WEBHOOK_SECRET || '')
          .describe('Optional secret token to validate webhook authenticity (defaults to TELEGRAM_WEBHOOK_SECRET env var if not provided)'),
        dropPendingUpdates: z
          .boolean()
          .optional()
          .describe('Whether to drop pending updates when setting the webhook (default: true)'),
      })
      .optional()
      // Without this, the variables would be ignored when `webhook` is not passed
      .default(() => ({ url: process.env.TELEGRAM_WEBHOOK_URL || '', secret: process.env.TELEGRAM_WEBHOOK_SECRET || '' }))
      .describe('Webhook configuration'),
  })
  .describe('Configuration parameters for the Telegram adapter. Supports environment variables: TELEGRAM_BOT_TOKEN, TELEGRAM_BOT_HANDLE, TELEGRAM_WEBHOOK_URL, TELEGRAM_WEBHOOK_SECRET')

/** Only the user of `text_mention` entities is needed */
const MessageEntitiesSchema = z
  .array(z.object({ type: z.string(), user: z.object({ id: z.number() }).optional() }))
  .optional()

export const TelegramUpdateSchema = z
  .object({
    update_id: z.number().describe('Unique identifier for this update'),
    message: z
      .object({
        message_id: z.number().describe('Unique message identifier inside this chat'),
        from: z
          .object({
            id: z.number().describe('Unique Telegram user identifier'),
            is_bot: z.boolean().describe('Whether the sender is a bot'),
            first_name: z.string().describe('Sender first name'),
            last_name: z.string().optional().describe('Sender last name'),
            username: z.string().optional().describe('Sender @username'),
            language_code: z.string().optional().describe('IETF language code'),
          })
          .optional()
          .describe('Sender of the message (absent in channel posts)'),
        message_thread_id: z.number().optional().describe('Topic or reply thread identifier'),
        is_topic_message: z.boolean().optional().describe('Whether the message belongs to a topic'),
        reply_to_message: z
          .object({
            message_id: z.number(),
            from: z.object({ id: z.number(), username: z.string().optional() }).optional(),
            text: z.string().optional(),
            caption: z.string().optional(),
          })
          .optional()
          .describe('Quoted message'),
        chat: z
          .object({
            id: z.number().describe('Unique chat identifier'),
            first_name: z.string().optional().describe('Private chat first name'),
            last_name: z.string().optional().describe('Private chat last name'),
            username: z.string().optional().describe('Private chat username'),
            title: z.string().optional().describe('Group/channel title'),
            type: z
              .enum(['private', 'group', 'supergroup', 'channel'])
              .describe('Chat type discriminator'),
          })
          .describe('Chat to which the message belongs'),
        date: z.number().describe('Message date (Unix time)'),
        text: z.string().optional().describe('Text of the message (if text message)'),
        entities: MessageEntitiesSchema.describe('Special parts of the text, such as mentions'),
        caption_entities: MessageEntitiesSchema.describe('Special parts of the caption'),
        photo: z
          .array(
            z.object({
              file_id: z.string().describe('File identifier to download or reuse'),
              file_unique_id: z.string().describe('Unique file identifier'),
              file_size: z.number().optional(),
              width: z.number().optional(),
              height: z.number().optional(),
            }),
          )
          .optional()
          .describe('Array of PhotoSize objects (different sizes)'),
        document: z
          .object({
            file_id: z.string(),
            file_unique_id: z.string(),
            file_name: z.string().optional(),
            mime_type: z.string().optional(),
            file_size: z.number().optional(),
          })
          .optional()
          .describe('Document message attachment'),
        audio: z
          .object({
            file_id: z.string(),
            file_unique_id: z.string(),
            duration: z.number().optional(),
            mime_type: z.string().optional(),
            file_size: z.number().optional(),
            file_name: z.string().optional(),
          })
          .optional()
          .describe('Audio file attachment'),
        voice: z
          .object({
            file_id: z.string(),
            file_unique_id: z.string(),
            duration: z.number().optional(),
            mime_type: z.string().optional(),
            file_size: z.number().optional(),
          })
          .optional()
          .describe('Voice message attachment'),
        video: z
          .object({
            file_id: z.string(),
            duration: z.number().optional(),
            width: z.number().optional(),
            height: z.number().optional(),
            mime_type: z.string().optional(),
            file_name: z.string().optional(),
          })
          .optional()
          .describe('Video message attachment'),
        sticker: z
          .object({ file_id: z.string(), emoji: z.string().optional() })
          .optional()
          .describe('Sticker message'),
        location: z
          .object({ latitude: z.number(), longitude: z.number() })
          .optional()
          .describe('Shared location'),
        venue: z
          .object({ title: z.string(), address: z.string() })
          .optional()
          .describe('Place name and address of a shared location'),
        contact: z
          .object({
            phone_number: z.string(),
            first_name: z.string(),
            last_name: z.string().optional(),
            user_id: z.number().optional(),
          })
          .optional()
          .describe('Shared contact'),
        caption: z.string().optional().describe('Media caption'),
      })
      .optional()
      .describe('Message data (present for message updates)'),

    /**
     * Callback query — sent when a user clicks an inline keyboard button.
     * Reference: https://core.telegram.org/bots/api#callbackquery
     */
    callback_query: z
      .object({
        id: z.string().describe('Unique identifier for this query'),
        from: z
          .object({
            id: z.number().describe('User identifier'),
            is_bot: z.boolean().describe('Whether the user is a bot'),
            first_name: z.string().describe('First name'),
            last_name: z.string().optional().describe('Last name'),
            username: z.string().optional().describe('Username'),
            language_code: z.string().optional().describe('Language code'),
          })
          .describe('Sender of the callback query'),
        message: z
          .object({
            message_id: z.number().describe('Message identifier'),
            chat: z
              .object({
                id: z.number().describe('Chat identifier'),
                first_name: z.string().optional(),
                last_name: z.string().optional(),
                username: z.string().optional(),
                title: z.string().optional(),
                type: z.enum(['private', 'group', 'supergroup', 'channel']),
              })
              .describe('Chat where the message was sent'),
            message_thread_id: z.number().optional().describe('Topic or reply thread identifier'),
            is_topic_message: z.boolean().optional().describe('Whether the message belongs to a topic'),
          })
          .optional()
          .describe('Message with the callback button (absent for inline keyboards in inline mode)'),
        data: z.string().optional().describe('Callback data associated with the button'),
      })
      .optional()
      .describe('Callback query (present for button press updates)'),

    /**
     * Poll answer — sent when a user votes in a poll.
     * Reference: https://core.telegram.org/bots/api#pollanswer
     */
    poll_answer: z
      .object({
        poll_id: z.string().describe('Unique poll identifier'),
        voter_chat: z
          .object({
            id: z.number().describe('Chat identifier'),
            type: z.enum(['private', 'group', 'supergroup', 'channel']).describe('Chat type'),
            title: z.string().optional().describe('Group/channel title'),
            username: z.string().optional().describe('Username'),
            first_name: z.string().optional().describe('Private chat first name'),
            last_name: z.string().optional().describe('Private chat last name'),
          })
          .optional()
          .describe('Chat that changed the answer (for anonymous polls in supergroups)'),
        user: z
          .object({
            id: z.number().describe('User identifier'),
            is_bot: z.boolean().describe('Whether the user is a bot'),
            first_name: z.string().describe('First name'),
            last_name: z.string().optional().describe('Last name'),
            username: z.string().optional().describe('Username'),
            language_code: z.string().optional().describe('Language code'),
          })
          .optional()
          .describe('User that changed the answer (absent for anonymous polls)'),
        option_ids: z.array(z.number()).describe('0-based identifiers of chosen options (empty if retracted)'),
      })
      .optional()
      .describe('Poll answer (present for poll vote updates)'),
  })
  .describe('Telegram Update object subset leveraged by the adapter')
