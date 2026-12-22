import type { ZodType } from 'zod'
import type { BotCommand, BotContext } from '../types/bot.types'
import type { BotCommandContent } from '../types/content'

/** Fields of an object schema, or undefined for any other schema kind. */
export function getSchemaFields(schema?: ZodType<any>): Record<string, ZodType<any>> | undefined {
  const shape = (schema as { shape?: unknown } | undefined)?.shape
  return shape && typeof shape === 'object' ? (shape as Record<string, ZodType<any>>) : undefined
}

/** Maps chat arguments to schema fields. The last field receives all remaining words. */
function toFields(names: string[], content: BotCommandContent, params: string[]): Record<string, unknown> {
  const input: Record<string, unknown> = {}

  if (content.namedParams) {
    const named = new Map(Object.entries(content.namedParams).map(([k, v]) => [k.toLowerCase(), v]))
    for (const name of names) {
      const value = named.get(name.toLowerCase())
      if (value !== undefined) input[name] = value
    }
    return input
  }

  names.forEach((name, index) => {
    const value = index === names.length - 1 ? params.slice(index).join(' ') : params[index]
    if (value) input[name] = value
  })
  return input
}

/** Chat input is always text: converts the fields the schema expected as number or boolean. */
function coerce(input: Record<string, unknown>, issues: readonly any[]): Record<string, unknown> {
  const output = { ...input }
  for (const issue of issues) {
    const key = String(issue.path?.[0])
    const value = output[key]
    if (issue.code !== 'invalid_type' || typeof value !== 'string') continue
    if (issue.expected === 'number' && value.trim() !== '' && !Number.isNaN(Number(value))) {
      output[key] = Number(value)
    } else if (issue.expected === 'boolean' && /^(true|false)$/i.test(value)) {
      output[key] = value.toLowerCase() === 'true'
    }
  }
  return output
}

const describeIssues = (issues: readonly any[]) =>
  issues.map((i) => [i.path?.join('.'), i.message].filter(Boolean).join(': ')).join('; ')

/**
 * Resolves which handler runs for a command message (including subcommands)
 * and validates its arguments. Commands without `args` receive the raw string array.
 *
 * @throws Error when the arguments do not match the `args` schema.
 */
export async function resolveCommandInput(
  command: BotCommand,
  content: BotCommandContent,
): Promise<{ handle: (ctx: BotContext, params: any) => Promise<void>; params: unknown }> {
  let target: Pick<BotCommand, 'handle' | 'args'> = command
  let params = content.params

  const requested = params[0]?.toLowerCase()
  const match = Object.entries(command.subcommands ?? {}).find(([name]) => name.toLowerCase() === requested)
  if (match) {
    target = match[1]
    params = params.slice(1)
  }

  const handle = target.handle.bind(target)
  if (!target.args) return { handle, params }

  const fields = getSchemaFields(target.args)
  if (!fields) {
    // Array/tuple schemas take the list; string schemas take the whole text
    const list = await target.args.safeParseAsync(params)
    const result = list.success ? list : await target.args.safeParseAsync(params.join(' '))
    if (!result.success) throw new Error(`Invalid arguments: ${describeIssues(result.error.issues)}`)
    return { handle, params: result.data }
  }

  const input = toFields(Object.keys(fields), content, params)
  let result = await target.args.safeParseAsync(input)
  if (!result.success) result = await target.args.safeParseAsync(coerce(input, result.error.issues))
  if (!result.success) throw new Error(`Invalid arguments: ${describeIssues(result.error.issues)}`)
  return { handle, params: result.data }
}
