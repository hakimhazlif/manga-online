import { mkdtempSync, rmSync, statSync, writeFileSync } from 'fs'
import os from 'os'
import path from 'path'

type Storage = typeof import('./storage')

/* eslint-disable @typescript-eslint/no-require-imports */

/** The module reads `UPLOADS_DIR` when it is first imported. */
const loadStorage = (uploadsDir?: string): Storage => {
  const previous = process.env.UPLOADS_DIR
  let storage!: Storage

  if (uploadsDir === undefined) delete process.env.UPLOADS_DIR
  else process.env.UPLOADS_DIR = uploadsDir

  jest.isolateModules(() => {
    storage = require('./storage')
  })

  if (previous === undefined) delete process.env.UPLOADS_DIR
  else process.env.UPLOADS_DIR = previous

  return storage
}

const temporary = mkdtempSync(path.join(os.tmpdir(), 'storage-spec-'))

afterAll(() => rmSync(temporary, { recursive: true, force: true }))

describe('UPLOADS_ROOT', () => {
  it('defaults to <cwd>/public', () => {
    expect(loadStorage().UPLOADS_ROOT).toBe(path.join(process.cwd(), 'public'))
  })

  it('takes UPLOADS_DIR and makes it absolute', () => {
    expect(loadStorage(temporary).UPLOADS_ROOT).toBe(temporary)
    expect(loadStorage('data/uploads').UPLOADS_ROOT).toBe(
      path.resolve('data/uploads')
    )
  })
})

describe('resolveUploadUrl', () => {
  const storage = loadStorage(temporary)

  it('maps a public URL path to the file', () => {
    expect(storage.resolveUploadUrl('/img/users/a.webp')).toBe(
      path.join(temporary, 'img', 'users', 'a.webp')
    )
  })

  it.each([
    '/../secret',
    '/img/comments/../../../secret',
    '/img/comments/..',
    '/img//comments/a.webp',
    '/img/comments/a\\..\\b',
    '/img/comments/a\0.webp',
    'img/comments/a.webp',
    'https://example.com/a.webp',
    '/',
    ''
  ])('refuses %j', (url) => {
    expect(storage.resolveUploadUrl(url)).toBeNull()
  })

  it('refuses a file outside the given directory', () => {
    const { resolveUploadUrl, AVATARS_ROOT } = storage

    expect(resolveUploadUrl('/img/manga/a/cover.webp', AVATARS_ROOT)).toBeNull()
    expect(resolveUploadUrl('/img/users', AVATARS_ROOT)).toBeNull()
  })

  it('refuses a value that is not a string', () => {
    expect(storage.resolveUploadUrl(undefined as unknown as string)).toBeNull()
  })
})

describe('ensureUploadDirectories', () => {
  it('creates the missing directories', () => {
    const storage = loadStorage(path.join(temporary, 'new'))

    storage.ensureUploadDirectories()

    for (const directory of storage.UPLOAD_DIRECTORIES)
      expect(statSync(directory).isDirectory()).toBe(true)
  })

  it('says what to fix when a directory cannot be used', () => {
    const file = path.join(temporary, 'a-file')
    writeFileSync(file, '')
    const storage = loadStorage(file)

    expect(() => storage.ensureUploadDirectories()).toThrow(
      /is not writable \(ENOTDIR\).*UPLOADS_DIR/
    )
  })
})

describe('shouldServeStatic', () => {
  const { shouldServeStatic } = loadStorage()

  it.each([
    [{ NODE_ENV: 'development' }, true],
    [{ NODE_ENV: 'e2e' }, true],
    [{ NODE_ENV: 'production' }, false],
    [{}, false],
    [{ NODE_ENV: 'production', SERVE_STATIC: 'true' }, true],
    [{ NODE_ENV: 'development', SERVE_STATIC: 'false' }, false]
  ])('%j → %j', (env, expected) => {
    expect(shouldServeStatic(env)).toBe(expected)
  })
})
