/**
 * Where uploaded and generated files live. Every file path of the app is built
 * here, from `UPLOADS_DIR`, so that a deployment mounts a single volume.
 *
 * A file under `UPLOADS_ROOT` has the same public URL path:
 * `<UPLOADS_ROOT>/img/users/a.webp` is `/img/users/a.webp`.
 */
import { accessSync, constants, mkdirSync } from 'fs'
import path from 'path'
import { isPathSegment } from '../utils/isPathSegment'
import type { Env } from './env'

export const UPLOADS_ROOT = path.resolve(
  process.env.UPLOADS_DIR?.trim() || path.join(process.cwd(), 'public')
)

export const MANGA_IMAGES_ROOT = path.join(UPLOADS_ROOT, 'img', 'manga')
export const AVATARS_ROOT = path.join(UPLOADS_ROOT, 'img', 'users')
export const COMMENT_IMAGES_ROOT = path.join(UPLOADS_ROOT, 'img', 'comments')

export const UPLOAD_DIRECTORIES = [
  MANGA_IMAGES_ROOT,
  AVATARS_ROOT,
  COMMENT_IMAGES_ROOT
]

/**
 * Whether the app itself serves the files (see `SERVE_STATIC`). In production
 * nginx does, unless the variable says otherwise.
 */
export const shouldServeStatic = (env: Env): boolean => {
  const value = env.SERVE_STATIC?.trim()
  if (value) return value === 'true'

  return (env.NODE_ENV || 'production') !== 'production'
}

/**
 * Joins `segments` under `root`. `null` when a segment is not a single
 * directory level, or the result would not be inside `root`.
 */
export const resolveInside = (
  root: string,
  ...segments: string[]
): string | null => {
  if (!segments.length || !segments.every(isPathSegment)) return null

  const resolved = path.resolve(root, ...segments)

  return resolved.startsWith(root + path.sep) ? resolved : null
}

/**
 * The file behind a public URL path such as `/img/users/a.webp`. `null` when
 * the value is not such a path, or does not point inside `directory`: a stored
 * or submitted URL can never reach another file.
 */
export const resolveUploadUrl = (
  urlPath: string,
  directory: string = UPLOADS_ROOT
): string | null => {
  if (typeof urlPath !== 'string' || !urlPath.startsWith('/')) return null

  const file = resolveInside(UPLOADS_ROOT, ...urlPath.slice(1).split('/'))

  return file?.startsWith(directory + path.sep) ? file : null
}

/**
 * Creates the missing upload directories. Throws, with a message saying what to
 * fix, when one cannot be created or written to.
 */
export const ensureUploadDirectories = (
  directories: string[] = UPLOAD_DIRECTORIES
): void => {
  for (const directory of directories) {
    try {
      mkdirSync(directory, { recursive: true })
      accessSync(directory, constants.W_OK | constants.X_OK)
    } catch (error) {
      const { code } = error as NodeJS.ErrnoException

      throw new Error(
        `The uploads directory "${directory}" is not writable (${code}). ` +
          'Set UPLOADS_DIR to a directory this process can write to.'
      )
    }
  }
}
