import { checkEnv, parseAllowedOrigins, validateEnv, type Env } from './env'

const good: Env = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgresql://user:password@db:5432/manga',
  REDIS_URL: 'redis://:password@redis:6379',
  CLIENT_URL: 'https://manga.example.com,https://www.manga.example.com',
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'r'.repeat(32),
  JWT_VERIFICATION_SECRET: 'v'.repeat(32),
  EMAIL_FROM: 'no-reply@manga.example.com',
  BREVO_HOST: 'smtp-relay.brevo.com',
  BREVO_PORT: '587',
  BREVO_USERNAME: 'user',
  BREVO_PASSWORD: 'password'
}

const run = (env: Env) => {
  const logger = { warn: jest.fn(), error: jest.fn() }
  const exit = jest.fn()
  checkEnv(env, logger, exit)

  return { ...logger, exit }
}

describe('validateEnv', () => {
  it('accepts a good production environment', () => {
    expect(validateEnv(good)).toEqual([])
  })

  it('lists every missing variable at once', () => {
    const required = Object.keys(good).filter((name) => name !== 'NODE_ENV')

    expect(validateEnv({ NODE_ENV: 'production' })).toEqual(
      expect.arrayContaining(required.map((name) => `${name} is missing`))
    )
    expect(validateEnv({ NODE_ENV: 'production' })).toHaveLength(
      required.length
    )
  })

  it('lists every unsafe value at once, without printing any', () => {
    const problems = validateEnv({
      ...good,
      CLIENT_URL: 'https://manga.example.com,*',
      JWT_ACCESS_SECRET: 'short-secret',
      JWT_REFRESH_SECRET: 'x'.repeat(40),
      JWT_VERIFICATION_SECRET: 'x'.repeat(40),
      JWT_ACCESS_EXPIRATION: '15m',
      SHUTDOWN_DRAIN_SECONDS: '5s',
      BREVO_PORT: 'smtp',
      EMBEDDED_WORKER: 'yes',
      CACHE_ENABLED: 'true'
    })

    expect(problems).toEqual([
      'CLIENT_URL must only contain http(s) URLs',
      'JWT_ACCESS_SECRET must be at least 32 characters',
      'JWT_VERIFICATION_SECRET must differ from JWT_REFRESH_SECRET',
      'JWT_ACCESS_EXPIRATION must be a positive whole number',
      'SHUTDOWN_DRAIN_SECONDS must be a whole number, 0 or more',
      'BREVO_PORT must be a port number',
      'EMBEDDED_WORKER must be true or false',
      'CACHE_REDIS_URL is missing (CACHE_ENABLED is true)'
    ])
    expect(problems.join()).not.toContain('short-secret')
  })

  it('treats a blank value as missing', () => {
    expect(validateEnv({ ...good, REDIS_URL: '  ' })).toEqual([
      'REDIS_URL is missing'
    ])
  })
})

describe('checkEnv', () => {
  it('says nothing about a good environment', () => {
    const { warn, error, exit } = run(good)

    expect([warn, error, exit].map((f) => f.mock.calls.length)).toEqual([
      0, 0, 0
    ])
  })

  it.each(['production', undefined, 'staging'])(
    'exits with code 1 and the whole list when NODE_ENV is %s',
    (NODE_ENV) => {
      const { error, exit } = run({
        ...good,
        NODE_ENV,
        JWT_ACCESS_SECRET: undefined,
        REDIS_URL: undefined
      })

      expect(exit).toHaveBeenCalledWith(1)
      expect(error.mock.calls[0][0]).toContain('JWT_ACCESS_SECRET is missing')
      expect(error.mock.calls[0][0]).toContain('REDIS_URL is missing')
    }
  )

  it.each(['development', 'e2e', 'test'])('only warns in %s', (NODE_ENV) => {
    const { warn, exit } = run({ NODE_ENV })

    expect(warn).toHaveBeenCalledTimes(1)
    expect(exit).not.toHaveBeenCalled()
  })
})

describe('parseAllowedOrigins', () => {
  it('reads a comma-separated list as origins and drops what is not a URL', () => {
    expect(
      parseAllowedOrigins(
        ' https://a.example.com/ , http://b.example.com:8080/app,, *, ftp://c'
      )
    ).toEqual(['https://a.example.com', 'http://b.example.com:8080'])
  })
})

describe('validateEnv SERVE_STATIC', () => {
  const problem = 'SERVE_STATIC must be true or false'

  it.each(['true', 'false', undefined, ''])('accepts %j', (value) => {
    expect(validateEnv({ SERVE_STATIC: value })).not.toContain(problem)
  })

  it.each(['yes', '1', 'True'])('rejects %j', (value) => {
    expect(validateEnv({ SERVE_STATIC: value })).toContain(problem)
  })
})
