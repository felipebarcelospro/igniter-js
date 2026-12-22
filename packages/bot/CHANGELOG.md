# @igniter-js/bot

## 0.2.101

### Patch Changes

- feat(bot): add sendVoice support for Telegram voice messages

  Adds dedicated `sendVoice` method and `BotVoiceContent` type for sending
  Telegram voice messages (microphone icon, waveform) via `/sendVoice` endpoint.
  - New `BotVoiceContent` type with `type: "voice"`
  - New `AdapterSendVoiceParams` and `sendVoice?` on `IBotAdapter`
  - Telegram adapter: capability `voice: true` + `sendVoice` implementation
  - Context helper `replyWithVoice()` for ergonomic usage
  - Discord/WhatsApp adapters marked `voice: false`
