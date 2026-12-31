import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import os from 'os'
import path from 'path'
import type { Logger } from 'pino'

const temporary = mkdtempSync(path.join(os.tmpdir(), 'remove-upload-'))
const previous = process.env.UPLOADS_DIR

process.env.UPLOADS_DIR = temporary

// Required after the variable is set: the module reads it when imported
/* eslint-disable @typescript-eslint/no-require-imports */
const { COMMENT_IMAGES_ROOT, ensureUploadDirectories } =
  require('../config/storage') as typeof import('../config/storage')
const { removeUpload } =
  require('./removeUpload') as typeof import('./removeUpload')

const log = { warn: jest.fn(), error: jest.fn() }
const remove = (url: string) =>
  removeUpload(url, COMMENT_IMAGES_ROOT, log as unknown as Logger)

beforeAll(() => ensureUploadDirectories())

beforeEach(() => jest.clearAllMocks())

afterAll(() => {
  if (previous === undefined) delete process.env.UPLOADS_DIR
  else process.env.UPLOADS_DIR = previous

  rmSync(temporary, { recursive: true, force: true })
})

describe('removeUpload', () => {
  it('deletes the file behind the URL', async () => {
    const file = path.join(COMMENT_IMAGES_ROOT, 'a.webp')
    writeFileSync(file, 'content')

    await remove('/img/comments/a.webp')

    expect(existsSync(file)).toBe(false)
    expect(log.error).not.toHaveBeenCalled()
  })

  it.each(['/img/comments/../../keep', '/img/comments/../../../keep', '/keep'])(
    'leaves a file outside the directory alone: %j',
    async (url) => {
      const file = path.join(temporary, 'keep')
      writeFileSync(file, 'content')

      await remove(url)

      expect(existsSync(file)).toBe(true)
      expect(log.warn).toHaveBeenCalled()
    }
  )

  it('only logs when the file is already gone', async () => {
    await expect(remove('/img/comments/missing.webp')).resolves.toBeUndefined()
    expect(log.error).toHaveBeenCalled()
  })
})
