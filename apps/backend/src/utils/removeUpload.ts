import { unlink } from 'fs/promises'
import type { Logger } from 'pino'
import { resolveUploadUrl } from '../config/storage'

/**
 * Deletes the file behind a public URL path, only if it is inside `directory`
 * (one of the roots of `config/storage`). Never throws: a leftover file is not
 * worth failing a request for.
 */
export const removeUpload = async (
  urlPath: string,
  directory: string,
  log: Logger
): Promise<void> => {
  const file = resolveUploadUrl(urlPath, directory)

  if (!file) {
    log.warn({ urlPath }, 'refused to delete a file outside its directory')
    return
  }

  try {
    await unlink(file)
  } catch (error) {
    log.error({ err: error }, 'could not delete an uploaded file')
  }
}
