import { randomUUID } from 'crypto'
import { IncomingMessage, ServerResponse } from 'http'
import { NextFunction, Request, Response } from 'express'
import pino, { Logger } from 'pino'
import pinoHttp from 'pino-http'
import { logger, redact, requestContext } from '../../config/logger'

/** nginx sends its own id. Anything odd is replaced: it ends up in the logs. */
const VALID_REQUEST_ID = /^[\w.:-]{1,128}$/

const line = (req: IncomingMessage, res: ServerResponse) =>
  `${req.method} ${(req as Request).originalUrl ?? req.url} ${res.statusCode}`

/**
 * One line per finished request, with its id. Headers are redacted and bodies
 * are never logged.
 */
export const createRequestLogger = (target: Logger = logger) =>
  pinoHttp({
    logger: target.child({ context: 'http' }),
    genReqId: (req, res) => {
      const header = req.headers['x-request-id']
      const id =
        typeof header === 'string' && VALID_REQUEST_ID.test(header)
          ? header
          : randomUUID()
      res.setHeader('X-Request-Id', id)

      return id
    },
    wrapSerializers: false,
    serializers: {
      req: (req) => redact({ ...pino.stdSerializers.req(req) }),
      res: (res) => redact({ ...pino.stdSerializers.res(res) })
    },
    // Unexpected errors are logged by the error handler, with their cause
    customLogLevel: (_req, res, err) =>
      err || res.statusCode >= 500 ? 'error' : 'info',
    customSuccessMessage: line,
    customErrorMessage: line
  })

/**
 * Makes the request id part of every log written while the request is handled.
 * Mount it after the body parsers: their stream events lose the context.
 */
export const bindRequestContext = (
  req: Request,
  _res: Response,
  next: NextFunction
) => requestContext.run({ reqId: String(req.id) }, next)
