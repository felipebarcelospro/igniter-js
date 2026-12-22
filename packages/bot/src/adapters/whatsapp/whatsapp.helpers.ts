/**
 * WhatsApp Adapter Helpers
 *
 * Provides parsing utilities for text and media messages coming from
 * the WhatsApp Cloud API webhook payloads and normalizes them into
 * framework BotContent shapes.
 *
 * Design Goals:
 *  - No side effects (pure functions)
 *  - Explicit, strongly typed return values
 *  - Safe fallbacks (undefined when parsing not possible)
 *
 * NOTE:
 *  - Network retrieval of media is intentionally colocated (fetchWhatsAppMedia)
 *    to keep adapter logic slim.
 *  - If media volume grows significantly, consider extraction + caching layer.
 *
 * @module whatsapp.helpers
 * @alpha
 */
import type {
  BotAttachmentContent,
  BotAudioContent,
  BotCommandContent,
  BotDocumentContent,
  BotImageContent,
  BotTextContent,
} from '../../types/bot.types'
import type { BotButton, BotCallbackContent, BotContactContent, BotLocationContent, BotStickerContent, BotVideoContent } from '../../types/content'
import { parseMessageText } from '../../utils/message-text'
import { WHATSAPP_GRAPH_API_URL } from './whatsapp.constants'

/** Business-scoped user IDs look like `US.1349...` (or `US.ENT.1349...` for parent portfolios). */
const BSUID_PATTERN = /^[A-Z]{2}\.(ENT\.)?[A-Za-z0-9]+$/

/**
 * Builds the addressing field of an outbound message.
 * Phone numbers go in `to`; business-scoped user IDs must go in `recipient`.
 *
 * @param channel Phone number, group ID or business-scoped user ID.
 */
export function buildRecipient(
  channel: string,
): { to: string } | { recipient: string } {
  return BSUID_PATTERN.test(channel) ? { recipient: channel } : { to: channel }
}

/**
 * Collection of helper parser functions for WhatsApp message payloads.
 *
 * All functions are side‑effect free and return either a specific
 * BotContent implementation or undefined when the input is not applicable.
 *
 * @internal - Subject to evolution during alpha.
 */
export const parsers = {
  /**
   * Parses a WhatsApp text message object and returns either:
   *  - BotCommandContent (if starts with '/')
   *  - BotTextContent   (plain text)
   *
   * Ignores non-text messages.
   *
   * @param message Raw WhatsApp message object (single message entity).
   * @returns BotCommandContent | BotTextContent | undefined
   */
  text(message: any): BotTextContent | BotCommandContent | undefined {
    if (message?.text?.body) {
      return parseMessageText(message.text.body)
    }
    return undefined
  },

  /** Parses button and list replies. `data` is the id of the option chosen by the user. */
  callback(message: any): BotCallbackContent | undefined {
    const reply = message?.interactive?.button_reply ?? message?.interactive?.list_reply
    const data = reply?.id ?? message?.button?.payload
    if (!data) return undefined
    return { type: 'callback', callbackId: message.id, data, messageId: message.context?.id, raw: data }
  },

  /** Parses a shared location. */
  location(message: any): BotLocationContent | undefined {
    if (!message?.location) return undefined
    const { latitude, longitude, name, address } = message.location
    return { type: 'location', latitude, longitude, name, address }
  },

  /** Parses the first shared contact card. */
  contact(message: any): BotContactContent | undefined {
    const card = message?.contacts?.[0]
    if (!card) return undefined
    const phone = card.phones?.[0]
    return {
      type: 'contact',
      phoneNumber: phone?.phone ?? phone?.wa_id ?? '',
      firstName: card.name?.first_name ?? card.name?.formatted_name ?? '',
      lastName: card.name?.last_name,
      userId: phone?.wa_id,
    }
  },

  /**
   * Parses WhatsApp media messages (image, video, document, audio, sticker), downloads
   * the underlying binary via the Cloud API, converts it to a base64 representation
   * and returns the corresponding BotContent variant.
   *
   * Side Effect:
   *  - Pushes an attachment descriptor to the provided attachments array.
   *
   * @throws Error if the download fails.
   */
  async media(
    message: any,
    token: string,
    attachments: BotAttachmentContent[],
  ): Promise<
    BotImageContent | BotVideoContent | BotDocumentContent | BotAudioContent | BotStickerContent | undefined
  > {
    /**
     * Downloads a media asset referenced by its WhatsApp media ID.
     *
     * Flow:
     *  1. Resolve direct download URL
     *  2. Fetch binary
     *  3. Encode base64 + construct File abstraction
     *
     * @param mediaId WhatsApp media identifier.
     * @param token   WhatsApp API token (Bearer auth).
     * @throws Error if resolution or download fails.
     * @returns Object containing base64, mimeType and File instance.
     * @internal
     */
    async function fetchWhatsAppMedia(
      mediaId: string,
      token: string,
    ): Promise<{ base64: string; mimeType: string; file: File }> {
      const mediaUrlRes = await fetch(
        `${WHATSAPP_GRAPH_API_URL}/${mediaId}`,
        {
          headers: { Authorization: `Bearer ${token}` },
        },
      )
      const mediaUrlData = await mediaUrlRes.json()
      if (!mediaUrlRes.ok || !mediaUrlData.url) {
        throw new Error('Failed to fetch WhatsApp media URL')
      }
      const mediaRes = await fetch(mediaUrlData.url, {
        headers: { Authorization: `Bearer ${token}` },
      })
      if (!mediaRes.ok) {
        throw new Error('Failed to download WhatsApp media file')
      }

      const arrayBuffer = await mediaRes.arrayBuffer()
      const buffer = Buffer.from(arrayBuffer)
      const base64 = buffer.toString('base64')
      const mimeType =
        mediaRes.headers.get('content-type') || 'application/octet-stream'
      const fileName = mediaId

      let file: File
      try {
        file = new File([arrayBuffer], fileName, { type: mimeType })
      } catch {
        file = { name: fileName, type: mimeType, size: buffer.length } as any
      }

      return { base64, mimeType, file }
    }

    const mediaType = (['image', 'video', 'document', 'audio', 'sticker'] as const).find(
      (type) => message?.[type]?.id,
    )
    if (!mediaType) return undefined

    const { id, caption, filename } = message[mediaType]
    const media = await fetchWhatsAppMedia(id, token)
    attachments.push({ name: filename ?? id, type: media.mimeType, content: media.base64 })

    const base = { content: media.base64, file: media.file }
    switch (mediaType) {
      case 'document':
        return { type: mediaType, ...base, caption, filename, mimeType: media.mimeType }
      case 'image':
      case 'video':
        return { type: mediaType, ...base, caption }
      default:
        return { type: mediaType, ...base }
    }
  },
}

/** Checks the `X-Hub-Signature-256` header (HMAC-SHA256 of the raw body) sent by Meta. */
export async function verifyWhatsAppSignature(
  header: string | null,
  body: string,
  appSecret: string,
): Promise<boolean> {
  const hex = header?.match(/^sha256=([0-9a-f]{64})$/i)?.[1]
  if (!hex) return false
  const encoder = new TextEncoder()
  const { subtle } = globalThis.crypto ?? (await import('node:crypto')).webcrypto
  const key = await subtle.importKey('raw', encoder.encode(appSecret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  const signature = new Uint8Array(hex.match(/../g)!.map((byte) => parseInt(byte, 16)))
  return subtle.verify('HMAC', key, signature, encoder.encode(body))
}

const buttonUrl = (button: BotButton) =>
  typeof button.data === 'string' ? button.data : (button.data as { url?: string } | undefined)?.url

const replyId = (button: BotButton, index: number) =>
  (button.action === 'callback' && typeof button.data === 'string' && button.data) || button.id || `btn_${index}`

/**
 * Builds the `interactive` payload that fits the given buttons:
 *  - a single link: call-to-action button
 *  - up to 3 options: reply buttons
 *  - 4 to 10 options: list menu
 *
 * WhatsApp cannot mix links with reply options, so in that case links go in the text.
 *
 * @returns The interactive payload, or plain text when there are no options.
 */
export function buildInteractive(
  text: string,
  buttons: BotButton[],
): { interactive: Record<string, unknown> } | { text: string } {
  const links = buttons.filter((button) => button.action === 'url')
  const options = buttons.filter((button) => button.action !== 'url')

  if (links.length === 1 && options.length === 0) {
    return {
      interactive: {
        type: 'cta_url',
        body: { text },
        action: {
          name: 'cta_url',
          parameters: { display_text: links[0]!.label.slice(0, 20), url: buttonUrl(links[0]!) },
        },
      },
    }
  }

  const body = [text, ...links.map((link) => `${link.label}: ${buttonUrl(link)}`)].join('\n')
  if (options.length === 0) return { text: body }

  if (options.length <= 3) {
    return {
      interactive: {
        type: 'button',
        body: { text: body },
        action: {
          buttons: options.map((option, index) => ({
            type: 'reply',
            reply: { id: replyId(option, index), title: option.label.slice(0, 20) },
          })),
        },
      },
    }
  }

  return {
    interactive: {
      type: 'list',
      body: { text: body },
      action: {
        button: 'Menu',
        sections: [{
          title: 'Menu',
          rows: options.slice(0, 10).map((option, index) => ({
            id: replyId(option, index),
            title: option.label.slice(0, 24),
          })),
        }],
      },
    },
  }
}
