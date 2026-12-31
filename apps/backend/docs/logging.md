# Logging

All logs go through one [pino](https://getpino.io) logger, `src/config/logger.ts`. In production each line is one JSON object; in development it is printed by `pino-pretty` as a readable line.

## Using the Logger

```ts
import { logger } from '../../config/logger'

const log = logger.child({ context: 'chapter' })

log.warn({ err: error, fileName }, 'could not remove a page file')
```

Pass data and errors (as `err`) in the first argument and a message in the second. Do not use `console` in application code. Seed scripts, migration scripts and tests may.

## Levels

`LOG_LEVEL` sets the level. Without it: `info` in production, `debug` in development, `warn` in e2e, `silent` in unit tests. The startup configuration check is printed even with `silent`.

| Level   | Used for                                                   |
| ------- | ---------------------------------------------------------- |
| `fatal` | uncaught errors that stop the process                      |
| `error` | 5xx answers and failed operations                          |
| `warn`  | something was skipped, the request still succeeds          |
| `info`  | one line per request, 4xx errors, audit entries, startup   |
| `debug` | socket events                                              |
| `trace` | the arguments of repository queries (they contain e-mails) |

## Requests

`createRequestLogger` (`src/middlewares/requests/requestLogger.ts`) writes one line when a request ends, with `reqId`, method, URL, headers, status and `responseTime`. A failed request has a second line from the error handler, with the same `reqId` and the error.

- **Request id:** `X-Request-Id` from nginx when it is 1–128 characters of letters, digits and `_ . : -`; otherwise a new UUID. It is returned in the `X-Request-Id` response header.
- **Other logs** written while a request is handled get the same `reqId` (`AsyncLocalStorage`, bound after the body parsers). Logs of startup, the mail worker and socket events have none.
- nginx needs `proxy_set_header X-Request-Id $request_id;` to send its id.

## Secrets

Removed by the logger itself:

- the value of any key containing `password`, `token`, `secret`, `cookie` or `authorization`, at any depth;
- the token in the path of `confirm-signup`, `confirm-update-email` and `password-reset`;
- `Bearer ...`, and `password: ...` or `token=...` inside messages and error texts;
- `body`, `config`, `request` and `response` of error objects. Request bodies are never logged.

This works by name. A secret under another key, or in free text without such a label, is **not** detected: do not put one in a message.
