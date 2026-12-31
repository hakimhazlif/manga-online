/**
 * The origin of the backend. The server side of Next.js uses `SERVER_URL`; the
 * browser uses `BROWSER_SERVER_URL`, which is empty behind nginx (same origin)
 * because it cannot resolve `http://backend:8500`. Unset, both are the same.
 */
export const SERVER_URL =
  typeof window === 'undefined'
    ? process.env.SERVER_URL
    : (process.env.BROWSER_SERVER_URL ?? process.env.SERVER_URL);
