import cors from 'cors'
import express from 'express'
import http from 'http'
import { Server } from 'socket.io'
import request from 'supertest'
import { createCorsOptions } from './cors'

const LISTED = 'https://manga.example.com'
const UNLISTED = 'https://evil.example.com'

describe('createCorsOptions', () => {
  const options = createCorsOptions([LISTED], ['GET', 'POST'])
  const app = express()
  app.use(cors(options))
  app.get('/', (_req, res) => {
    res.send('ok')
  })

  const server = http.createServer(app)
  const io = new Server(server, { cors: options })

  // supertest listens and closes the server itself
  afterAll(() => {
    io.engine.close()
  })

  const handshake = '/socket.io/?EIO=4&transport=polling'

  it.each(['/', handshake])('allows a listed origin on %s', async (url) => {
    const res = await request(server).get(url).set('Origin', LISTED)

    expect(res.headers['access-control-allow-origin']).toBe(LISTED)
    expect(res.headers['access-control-allow-credentials']).toBe('true')
  })

  it.each(['/', handshake])('rejects an unlisted origin on %s', async (url) => {
    const res = await request(server).get(url).set('Origin', UNLISTED)

    expect(res.headers['access-control-allow-origin']).toBeUndefined()
  })

  it('rejects the preflight of an unlisted origin', async () => {
    const res = await request(server)
      .options('/')
      .set('Origin', UNLISTED)
      .set('Access-Control-Request-Method', 'POST')

    expect(res.headers['access-control-allow-origin']).toBeUndefined()
  })
})
