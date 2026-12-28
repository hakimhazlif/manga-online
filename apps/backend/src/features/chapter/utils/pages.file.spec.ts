import path from 'path'
import os from 'os'
import { existsSync } from 'fs'
import { mkdir, mkdtemp, rm } from 'fs/promises'
import {
  chapterDirectory,
  MANGA_IMAGES_ROOT,
  moveChapterDirectory
} from './pages.file'

describe('chapterDirectory', () => {
  it('stays inside the manga images root', () => {
    expect(chapterDirectory('one-piece', 'chapter-1')).toBe(
      path.join(MANGA_IMAGES_ROOT, 'one-piece', 'chapter-1')
    )
  })

  it.each([
    ['..', 'chapter-1'],
    ['one-piece', '../x'],
    ['one-piece', 'a/b'],
    ['', 'chapter-1']
  ])('rejects %j/%j with 400', (manga, chapter) => {
    expect(() => chapterDirectory(manga, chapter)).toThrow(
      expect.objectContaining({ statusCode: 400 })
    )
  })
})

describe('moveChapterDirectory', () => {
  let root: string

  beforeEach(async () => {
    root = await mkdtemp(path.join(os.tmpdir(), 'pages-'))
  })

  afterEach(() => rm(root, { recursive: true, force: true }))

  it('moves the folder and returns true', async () => {
    const from = path.join(root, '1')
    const to = path.join(root, '2')
    await mkdir(from)

    await expect(moveChapterDirectory(from, to)).resolves.toBe(true)
    expect(existsSync(from)).toBe(false)
    expect(existsSync(to)).toBe(true)
  })

  it('returns false when there is no folder to move', async () => {
    await expect(
      moveChapterDirectory(path.join(root, '1'), path.join(root, '2'))
    ).resolves.toBe(false)
  })
})
