import express from 'express'
import request from 'supertest'
import { createLogger } from '../../config/logger'
import { bindRequestContext, createRequestLogger } from './requestLogger'

const SECRET = 'S3cr3t-value'

describe('request logging', () => {
  const lines: string[] = []
  const log = createLogger(
    { write: (line: string) => lines.push(line) },
    'info'
  )
  const app = express()
  app.use(createRequestLogger(log))
  app.use(express.json())
  app.use(bindRequestContext)
  app.patch('/api/password-reset/:token', (_req, res) => {
    log.info('inside the handler')
    res.cookie('refreshToken', SECRET).status(204).end()
  })

  beforeEach(() => {
    lines.length = 0
  })

  const send = () =>
    request(app)
      .patch(`/api/password-reset/${SECRET}?token=${SECRET}`)
      .set('Cookie', `jwt=${SECRET}`)
      .set('Authorization', `Bearer ${SECRET}`)
      .send({ password: SECRET, note: 'body-marker' })

  const entries = () => lines.map((line) => JSON.parse(line))
  const settled = () => new Promise((resolve) => setImmediate(resolve))

  it('logs one line without secrets or body', async () => {
    const res = await send()
    await settled()
    const completed = entries().filter((entry) => entry.res)

    expect(completed).toHaveLength(1)
    expect(completed[0]).toMatchObject({
      level: 'info',
      context: 'http',
      reqId: res.headers['x-request-id'],
      msg: 'PATCH /api/password-reset/[Redacted]?token=[Redacted] 204'
    })
    expect(completed[0].req.headers.authorization).toBe('[Redacted]')
    expect(completed[0].req.headers.cookie).toBe('[Redacted]')
    expect(completed[0].res.headers['set-cookie']).toBe('[Redacted]')
    expect(lines.join('')).not.toContain(SECRET)
    expect(lines.join('')).not.toContain('body-marker')
  })

  it('uses the X-Request-Id of the proxy on every line of the request', async () => {
    const res = await send().set('X-Request-Id', 'nginx-42')
    await settled()

    expect(res.headers['x-request-id']).toBe('nginx-42')
    expect(entries().map((entry) => entry.reqId)).toEqual([
      'nginx-42',
      'nginx-42'
    ])
    // Exactly one `reqId` key per line
    for (const line of lines) expect(line.match(/"reqId"/g)).toHaveLength(1)
  })

  it('replaces an id that is not safe to log', async () => {
    const res = await send().set('X-Request-Id', 'a b"c')

    expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/)
  })
})
