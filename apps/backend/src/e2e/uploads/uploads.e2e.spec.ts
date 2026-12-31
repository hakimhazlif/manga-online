import { existsSync } from 'fs'
import { readdir, rm, writeFile } from 'fs/promises'
import path from 'path'
import sharp from 'sharp'
import request from 'supertest'
import { app } from '../../app'
import {
  AVATARS_ROOT,
  COMMENT_IMAGES_ROOT,
  UPLOADS_ROOT
} from '../../config/storage'
import { SEED_USERS } from '../../seed/e2e/seed.constants'
import { loginAsSeedAdmin, signupVerifyAndLogin } from '../helpers/auth.helpers'
import { onCleanup, runCleanups, uniq } from '../helpers/db.helpers'
import { createOwnedManga } from '../helpers/manga.helpers'

afterEach(runCleanups)

const png = () =>
  sharp({
    create: { width: 8, height: 8, channels: 3, background: 'red' }
  })
    .png()
    .toBuffer()

describe('Comment images in UPLOADS_DIR', () => {
  it('writes an upload there and serves it at /img/comments', async () => {
    const { cookieHeader } = await loginAsSeedAdmin()
    const manga = await createOwnedManga(SEED_USERS.admin.id)

    // The response is a 500 (known gap: a comment cannot be created with
    // images). The file is written before that, which is what matters here
    await request(app)
      .post(`/api/v4/manga/${manga.id}/comments`)
      .set('Cookie', cookieHeader)
      .field('content', 'with an image')
      .attach('images', await png(), 'a.png')

    const written = (await readdir(COMMENT_IMAGES_ROOT)).filter((name) =>
      name.startsWith(`comment-${manga.id}-`)
    )
    onCleanup(async () => {
      for (const name of written)
        await rm(path.join(COMMENT_IMAGES_ROOT, name), { force: true })
    })

    expect(written).toHaveLength(1)
    const res = await request(app).get(`/img/comments/${written[0]}`)
    expect(res.status).toBe(200)
  })
})

describe('Avatars in UPLOADS_DIR', () => {
  const upload = async (cookie: string) =>
    request(app)
      .patch('/api/v4/users/me/update')
      .set('Cookie', cookie)
      .attach('avatar', await png(), 'a.png')

  const fileOf = (url: string) => path.join(AVATARS_ROOT, path.basename(url))

  it('writes the avatar there and removes the previous one', async () => {
    const { cookieHeader } = await signupVerifyAndLogin()

    const first = await upload(cookieHeader)
    expect(first.status).toBe(200)
    const oldUrl = first.body.data.avatar
    expect(oldUrl).toMatch(/^\/img\/users\/avatar-.+\.webp$/)
    expect(existsSync(fileOf(oldUrl))).toBe(true)
    expect((await request(app).get(oldUrl)).status).toBe(200)

    const second = await upload(cookieHeader)
    const newUrl = second.body.data.avatar
    onCleanup(() => rm(fileOf(newUrl), { force: true }))

    expect(existsSync(fileOf(newUrl))).toBe(true)
    expect(existsSync(fileOf(oldUrl))).toBe(false)
  })

  it('never deletes a file outside the avatars through a submitted URL', async () => {
    const { cookieHeader } = await signupVerifyAndLogin()
    const name = `sentinel-${uniq()}`
    const file = path.join(UPLOADS_ROOT, name)
    await writeFile(file, 'keep me')
    onCleanup(() => rm(file, { force: true }))

    // The profile accepts any string as `avatar`
    const set = await request(app)
      .patch('/api/v4/users/me/update')
      .set('Cookie', cookieHeader)
      .send({ avatar: `/img/users/../../${name}` })
    expect(set.status).toBe(200)

    const res = await upload(cookieHeader)
    onCleanup(() => rm(fileOf(res.body.data.avatar), { force: true }))

    expect(res.status).toBe(200)
    expect(existsSync(file)).toBe(true)
  })
})
