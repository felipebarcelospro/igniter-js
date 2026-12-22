/**
 * Zaileys Adapter Helpers
 *
 * Pure utility functions for translating zaileys message contexts
 * into the @igniter-js/bot framework's BotContext shape, and for
 * formatting outgoing content into zaileys builder calls.
 *
 * Design Goals:
 *  - No side effects (pure functions)
 *  - Explicit, strongly typed return values
 *  - Complete mapping of zaileys events to BotContext
 *  - Safe fallbacks for unsupported content types
 *
 * @module zaileys.helpers
 */

import type { BotContext, BotAttachmentContent, BotLogger } from '../../types/bot.types'
import type { BotInboundContent } from '../../types/content'
import { parseMessageText } from '../../utils/message-text'

/** A click runs the command with the same name, or arrives as a callback. */
function buildClickContent(id: string, clickId: string | undefined, isCommand: (id: string) => boolean): BotInboundContent {
  return isCommand(id)
    ? { type: 'command', command: id, params: [], raw: id }
    : { type: 'callback', callbackId: clickId ?? id, data: id, raw: id }
}

/** Finds the quoted message inside whichever content type carries it. */
function getQuoted(ctx: any): BotContext['message']['replyTo'] {
  const contents: any[] = Object.values(ctx.message?.()?.message ?? {})
  const info = contents.find((content) => content?.contextInfo?.stanzaId)?.contextInfo
  if (!info) return undefined
  const { conversation, extendedTextMessage, imageMessage, videoMessage } = info.quotedMessage ?? {}
  return {
    id: info.stanzaId,
    authorId: info.participant ?? undefined,
    text: conversation ?? extendedTextMessage?.text ?? imageMessage?.caption ?? videoMessage?.caption ?? undefined,
  }
}

/** Clicks inside a group belong to the group chat, not to a private chat with whoever clicked. */
function resolveClickChannel(ctx: any, authorId: string, authorName: string) {
  const roomId: string | undefined = ctx.key?.remoteJid
  return roomId?.endsWith('@g.us')
    ? { id: roomId, name: `Group ${roomId}`, isGroup: true }
    : { id: authorId, name: authorName, isGroup: false }
}

/**
 * Collection of helper functions for the zaileys adapter.
 *
 * @internal — Subject to evolution during alpha.
 */
export const zaileysHelpers = {
  /**
   * Extracts message text from a zaileys MessageContext.
   * Handles both text messages and media captions.
   */
  getTextFromCtx(ctx: any): string {
    return ctx.text || ctx.body || ctx.caption || ''
  },

  /**
   * Detects if the bot was mentioned in a group message.
   * Uses zaileys' built-in isTagMe flag and falls back to
   * text-based heuristic.
   */
 isBotMentioned(ctx: any, botHandle?: string): boolean {
    // Broadcasts and status updates are never addressed to the bot
    if (ctx.isBroadcast || ctx.isStory || ctx.isGroupStatus) return false

    // Use zaileys' built-in mention detection
    if (ctx.isTagMe) return true

    // Fallback: text-based mention detection for groups
    if (ctx.isGroup && botHandle) {
      const text = zaileysHelpers.getTextFromCtx(ctx).toLowerCase()
      const cleanHandle = botHandle.replace('@', '').toLowerCase()
      return cleanHandle !== '' && text.includes(cleanHandle)
    }

    // In DMs, every message is implicitly addressed to the bot
    if (!ctx.isGroup) return true

    return false
  },

  /**
   * Parses a zaileys message into BotInboundContent.
   * Maps zaileys chatType to the corresponding BotInboundContent variant.
   */
  parseContent(ctx: any): BotInboundContent | undefined {
    const text = zaileysHelpers.getTextFromCtx(ctx)

    switch (ctx.chatType) {
      case 'text':
        return parseMessageText(text) ?? { type: 'text', content: text, raw: text }

      case 'image':
        return {
          type: 'image',
          content: text, // caption goes in content for compat
          caption: text || undefined,
          raw: text,
        }

      case 'video':
        return {
          type: 'video',
          content: text,
          caption: text || undefined,
          raw: text,
        }

      case 'audio':
        return {
          type: 'audio',
          content: text,
          raw: text,
        }

      case 'document':
        return {
          type: 'document',
          content: text,
          raw: text,
        }

      case 'sticker':
        return {
          type: 'sticker',
          content: text,
          raw: text,
        }

      case 'poll':
        // zaileys poll info is in ctx.media
        if (ctx.media?.type === 'poll' && ctx.media.options) {
          return {
            type: 'poll',
            question: ctx.media.name || text || '',
            options: ctx.media.options?.map((o: any) => o.name || o) || [],
            allowsMultipleAnswers: ctx.media.selectableCount > 1,
          }
        }
        return {
          type: 'text',
          content: text || '[Poll received]',
          raw: text,
        }

      case 'contact': {
        const vcard: string = ctx.media?.vcard ?? ctx.media?.contacts?.[0]?.vcard ?? ''
        return {
          type: 'contact',
          phoneNumber: vcard.match(/waid=(\d+)/i)?.[1] ?? vcard.match(/^(?:item\d+\.)?TEL[^:\r\n]*:(.+)$/im)?.[1]?.trim() ?? '',
          firstName: ctx.media?.displayName ?? ctx.media?.contacts?.[0]?.displayName ?? '',
        }
      }

      case 'location':
      case 'live-location':
        if (ctx.media?.latitude != null && ctx.media?.longitude != null) {
          return {
            type: 'location',
            latitude: ctx.media.latitude,
            longitude: ctx.media.longitude,
            name: ctx.media.name || undefined,
            address: ctx.media.address || undefined,
          }
        }
        return {
          type: 'text',
          content: text || '[Location shared]',
          raw: text,
        }

      case 'event':
        return {
          type: 'text',
          content: text || `[Event: ${ctx.media?.name || 'Untitled'}]`,
          raw: text,
        }

      case 'buttons':
      case 'list':
      case 'interactive':
        return {
          type: 'interactive',
          text: text || '',
        }

      default:
        // Fallback for unknown types
        if (text) {
          return {
            type: 'text',
            content: text,
            raw: text,
          }
        }
        return {
          type: 'text',
          content: `[${ctx.chatType || 'unknown'} message received]`,
          raw: '',
        }
    }
  },

  /**
   * Downloads media from a zaileys context and returns as BotAttachmentContent.
   * Uses zaileys' lazy media.buffer() API.
   */
  async downloadAttachments(ctx: any): Promise<BotAttachmentContent[]> {
    const attachments: BotAttachmentContent[] = []

    if (!ctx.media || !ctx.media.buffer) return attachments

    try {
      const buf: Buffer = await ctx.media.buffer()
      const mimeType = ctx.media.mimetype || 'application/octet-stream'
      const fileName = ctx.media.fileName || `attachment-${Date.now()}`

      attachments.push({
        name: fileName,
        type: mimeType,
        content: buf.toString('base64'),
      })
    } catch {
      // Media download failed — continue without attachment
    }

    return attachments
  },

  /**
   * Builds a raw BotContext (before framework enrichment) from a zaileys
   * MessageContext. The framework's createContextHelpers will add bot,
   * session, reply, and other helper methods.
   */
  async buildRawContext(
    zaileysCtx: any,
    logger?: BotLogger,
    botHandle?: string,
  ): Promise<Omit<BotContext, 'bot' | 'session' | 'reply' | 'replyStream' | 'replyWithButtons' | 'replyWithImage' | 'replyWithVoice' | 'replyWithDocument' | 'replyRich' | 'sendTyping'> | null> {
   // Skip own messages when ignoreMe is not explicitly overridden
   if (zaileysCtx.isFromMe) {
     logger?.debug?.('[zaileys] skipping own message')
     return null
   }

    // Skip WhatsApp status / stories, broadcast lists, and group status updates
    const remoteJid = zaileysCtx.key?.remoteJid || zaileysCtx.roomId || ''
    if (
      zaileysCtx.isBroadcast ||
      zaileysCtx.isStory ||
      zaileysCtx.isGroupStatus ||
      remoteJid === 'status@broadcast' ||
      (typeof remoteJid === 'string' && remoteJid.endsWith('@broadcast'))
    ) {
      logger?.debug?.('[zaileys] skipping status/broadcast update', { remoteJid })
      return null
    }

    // Skip history sync / historical messages
    if (zaileysCtx.isOld) {
      logger?.debug?.('[zaileys] skipping historical message (history sync)')
      return null
    }

    // Skip newsletter / channel updates unless explicitly supported
    if (zaileysCtx.isNewsletter || (typeof remoteJid === 'string' && remoteJid.endsWith('@newsletter'))) {
      logger?.debug?.('[zaileys] skipping newsletter update', { remoteJid })
      return null
    }

    const isGroup = zaileysCtx.isGroup === true
    const isMentioned = zaileysHelpers.isBotMentioned(zaileysCtx, botHandle)

    // Determine channel ID: in groups, use roomId (group JID);
    // in DMs, use senderId (the user's JID).
    const channelId = isGroup
      ? (zaileysCtx.roomId || zaileysCtx.senderId)
      : (zaileysCtx.roomId || zaileysCtx.senderId)

    const authorId = zaileysCtx.senderId || 'unknown'
    const authorName = zaileysCtx.senderName || authorId.split('@')[0]
    const authorUsername = zaileysCtx.senderId || authorId

    const content = zaileysHelpers.parseContent(zaileysCtx)
    const attachments = await zaileysHelpers.downloadAttachments(zaileysCtx)

    // Same shape as the other adapters: media content carries the downloaded file
    const [media] = attachments
    if (media && content && ['image', 'video', 'audio', 'document', 'sticker'].includes(content.type)) {
      Object.assign(content, {
        file: new File([Buffer.from(media.content, 'base64')], media.name, { type: media.type }),
      })
    }

    logger?.debug?.('[zaileys] inbound message', {
      chatType: zaileysCtx.chatType,
      isGroup,
      isMentioned,
      hasContent: Boolean(content),
      hasAttachments: attachments.length > 0,
    })

    return {
      event: 'message',
      provider: 'zaileys',
      channel: {
        id: channelId as string,
        name: isGroup ? `Group ${channelId}` : authorName,
        isGroup,
      },
      message: {
        id: zaileysCtx.uniqueId || zaileysCtx.chatId || undefined,
        content,
        attachments,
        author: {
          id: authorId,
          name: authorName,
          username: authorUsername,
        },
        isMentioned,
        replyTo: getQuoted(zaileysCtx),
      },
    }
  },

  /**
   * Builds a raw BotContext for a button-click event from zaileys.
   */
  buildButtonClickContext(
    zaileysCtx: any,
    isCommand: (id: string) => boolean,
    logger?: BotLogger,
  ): Omit<BotContext, 'bot' | 'session' | 'reply' | 'replyStream' | 'replyWithButtons' | 'replyWithImage' | 'replyWithVoice' | 'replyWithDocument' | 'replyRich' | 'sendTyping'> | null {
    const sender = zaileysCtx.sender
    if (!sender?.jid) {
      logger?.debug?.('[zaileys] button-click without sender')
      return null
    }

    const authorId = sender.jid
    const authorName = sender.pushName || authorId.split('@')[0]

    logger?.debug?.('[zaileys] button-click', {
      buttonId: zaileysCtx.buttonId,
      authorId,
    })

    return {
      event: 'message',
      provider: 'zaileys',
      channel: resolveClickChannel(zaileysCtx, authorId, authorName),
      message: {
        id: zaileysCtx.key?.id || undefined,
        content: buildClickContent(zaileysCtx.buttonId || '', zaileysCtx.key?.id, isCommand),
        attachments: [],
        author: {
          id: authorId,
          name: authorName,
          username: authorId,
        },
        isMentioned: true,
      },
    }
  },

  /**
   * Builds a raw BotContext for a list-select event from zaileys.
   */
  buildListSelectContext(
    zaileysCtx: any,
    isCommand: (id: string) => boolean,
    logger?: BotLogger,
  ): Omit<BotContext, 'bot' | 'session' | 'reply' | 'replyStream' | 'replyWithButtons' | 'replyWithImage' | 'replyWithVoice' | 'replyWithDocument' | 'replyRich' | 'sendTyping'> | null {
    const sender = zaileysCtx.sender
    if (!sender?.jid) {
      logger?.debug?.('[zaileys] list-select without sender')
      return null
    }

    const authorId = sender.jid
    const authorName = sender.pushName || authorId.split('@')[0]

    logger?.debug?.('[zaileys] list-select', {
      rowId: zaileysCtx.rowId,
      authorId,
    })

    return {
      event: 'message',
      provider: 'zaileys',
      channel: resolveClickChannel(zaileysCtx, authorId, authorName),
      message: {
        id: zaileysCtx.key?.id || undefined,
        content: buildClickContent(zaileysCtx.rowId || '', zaileysCtx.key?.id, isCommand),
        attachments: [],
        author: {
          id: authorId,
          name: authorName,
          username: authorId,
        },
        isMentioned: true,
      },
    }
  },
}
