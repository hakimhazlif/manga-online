import 'dotenv/config'
import { parseClientUrls } from '../../config/env'

export function buildMailUrl(
  path: string, // no leading slash, e.g. 'password-reset/TOKEN'
  query: Record<string, string | null | undefined> = {}
): string {
  const [base] = parseClientUrls(process.env.CLIENT_URL)

  if (!base) throw new Error('CLIENT_URL is not set')

  const url = new URL(path, base.endsWith('/') ? base : `${base}/`)

  for (const [key, value] of Object.entries(query)) {
    if (value) url.searchParams.set(key, value)
  }

  return url.toString()
}
