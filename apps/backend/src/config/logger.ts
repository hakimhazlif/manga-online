/**
 * The application's logger (pino). One JSON object per line; readable single
 * lines in development. Secrets are removed here, so no caller has to think
 * about it. Use a child to name the part of the app:
 * `logger.child({ context: 'cache' })`.
 */
import 'dotenv/config'
import { AsyncLocalStorage } from 'async_hooks'
import pino, { DestinationStream, LoggerOptions } from 'pino'
import { format } from 'util'

export const LOG_LEVELS = [
  'fatal',
  'error',
  'warn',
  'info',
  'debug',
  'trace',
  'silent'
]

const DEFAULT_LEVELS: Record<string, string> = {
  development: 'debug',
  test: 'silent',
  e2e: 'warn'
}

export const resolveLogLevel = (
  env: Record<string, string | undefined>
): string =>
  env.LOG_LEVEL && LOG_LEVELS.includes(env.LOG_LEVEL)
    ? env.LOG_LEVEL
    : (DEFAULT_LEVELS[env.NODE_ENV ?? ''] ?? 'info')

// ───────────────────────────────── Redaction ─────────────────────────────────

const CENSOR = '[Redacted]'
/** Also covers `refreshToken`, `passwordConfirm`, `set-cookie`, ... */
const SECRET_KEY = /password|token|secret|cookie|authorization/i
/** The mail links put their token in the path. */
const URL_TOKEN =
  /(confirm-signup|confirm-update-email|password-reset)\/[^/?#\s"']+/g
const BEARER = /Bearer\s+[\w.~+/=-]+/g
/** `password: "x"` or `token=x` inside a text, e.g. a Prisma error message. */
const ASSIGNMENT =
  /((?:password|token|secret)\w*["']?\s*[:=]\s*)("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|[^\s,&}\]]+)/gi
/** Parts of an error that carry request bodies or whole HTTP exchanges. */
const DROPPED_ERROR_KEYS = ['body', 'config', 'request', 'response']
const MAX_DEPTH = 8

export const scrubText = (text: string): string =>
  text
    .replace(URL_TOKEN, `$1/${CENSOR}`)
    .replace(BEARER, `Bearer ${CENSOR}`)
    .replace(ASSIGNMENT, `$1${CENSOR}`)

/** A copy without secrets, at any depth. The value itself is not changed. */
export function redact(value: unknown, depth = 0): unknown {
  if (typeof value === 'string') return scrubText(value)
  if (typeof value !== 'object' || value === null || value instanceof Date)
    return value
  if (Buffer.isBuffer(value)) return `[Buffer ${value.length} bytes]`
  if (depth >= MAX_DEPTH) return '[Truncated]'

  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1))

  const isError = value instanceof Error
  const source: object = isError
    ? pino.stdSerializers.err(value)
    : 'toJSON' in value && typeof value.toJSON === 'function'
      ? value.toJSON()
      : value

  if (typeof source !== 'object' || source === null)
    return redact(source, depth + 1)

  return Object.fromEntries(
    Object.entries(source)
      .filter(([key]) => !(isError && DROPPED_ERROR_KEYS.includes(key)))
      .map(([key, item]) => [
        key,
        SECRET_KEY.test(key) ? CENSOR : redact(item, depth + 1)
      ])
  )
}

// ────────────────────────────────── Logger ──────────────────────────────────

/** Carries the request id to every log written while a request is handled. */
export const requestContext = new AsyncLocalStorage<{ reqId: string }>()

const options: LoggerOptions = {
  level: resolveLogLevel(process.env),
  timestamp: pino.stdTimeFunctions.isoTime,
  // `redact` already serialized the errors
  serializers: { err: (err) => err },
  formatters: {
    level: (label) => ({ level: label }),
    log: (object) => {
      const reqId =
        requestContext.getStore()?.reqId ??
        (object.res as { req?: { id?: string } } | undefined)?.req?.id

      return {
        ...(reqId && { reqId }),
        // `req` and `res` have their own serializers (middlewares/requestLogger)
        ...Object.fromEntries(
          Object.entries(object).map(([key, value]) => [
            key,
            key === 'req' || key === 'res'
              ? value
              : SECRET_KEY.test(key)
                ? CENSOR
                : redact(value)
          ])
        )
      }
    }
  },
  hooks: {
    // Messages are not covered by `formatters.log`. They are formatted here, so
    // that a secret passed as a `%s` value is scrubbed with the rest
    logMethod(args, method) {
      const [first, ...rest] = args as unknown[]
      const isObject = typeof first === 'object' && first !== null
      // Without a message pino would copy the one of the error as it is
      const error =
        first instanceof Error ? first : (first as { err?: Error } | null)?.err
      const [template = error?.message, ...values] = isObject
        ? rest
        : (args as unknown[])
      const message =
        template === undefined ? [] : [scrubText(format(template, ...values))]

      return method.apply(
        this,
        (isObject ? [first, ...message] : message) as unknown as typeof args
      )
    }
  }
}

export const createLogger = (
  destination?: DestinationStream,
  level = options.level
) => pino({ ...options, level }, destination as DestinationStream)

/** A development dependency, so it is only loaded in development. */
const prettyStream = (): DestinationStream | undefined =>
  process.env.NODE_ENV === 'development'
    ? // eslint-disable-next-line @typescript-eslint/no-require-imports
      require('pino-pretty')({
        singleLine: true,
        sync: true,
        translateTime: 'SYS:HH:MM:ss.l',
        ignore: 'pid,hostname,req,res'
      })
    : undefined

export const logger = createLogger(prettyStream())
