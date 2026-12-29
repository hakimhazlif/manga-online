import request from 'supertest'
import { app } from '../app'
import { Config } from '../config/config'

// The wiring of the real app; the rules are unit tested in config/cors.spec.ts
describe('CORS of the application', () => {
  const [listed] = Config.getInstance().allowedOrigins
  const preflight = (origin: string) =>
    request(app)
      .options('/api/v4/manga')
      .set('Origin', origin)
      .set('Access-Control-Request-Method', 'POST')

  it('allows the origin of CLIENT_URL, with credentials', async () => {
    const res = await preflight(listed)

    expect(res.headers['access-control-allow-origin']).toBe(listed)
    expect(res.headers['access-control-allow-credentials']).toBe('true')
  })

  it('rejects an unlisted origin', async () => {
    const res = await preflight('https://evil.example.com')

    expect(res.headers['access-control-allow-origin']).toBeUndefined()
  })
})
