import type { CorsOptions } from 'cors'

/**
 * CORS rules shared by Express and Socket.IO. An origin that is not listed gets
 * no `Access-Control-Allow-Origin`, so the browser blocks the response.
 */
export const createCorsOptions = (
  origins: string[],
  methods: string[]
): CorsOptions => ({
  origin: origins,
  methods,
  credentials: true
})
