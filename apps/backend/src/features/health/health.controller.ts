import { RequestHandler } from 'express'
import { checkReadiness } from './health.checks'
import { isShuttingDown } from './health.state'

/** The process answers. Touches nothing external. */
export const getHealth: RequestHandler = (_req, res) => {
  res.set('Cache-Control', 'no-store').status(200).json({ status: 'ok' })
}

/** Whether this instance should receive traffic. */
export const getReady: RequestHandler = async (_req, res) => {
  res.set('Cache-Control', 'no-store')

  if (isShuttingDown()) {
    res.status(503).json({ status: 'shutting_down' })
    return
  }

  const readiness = await checkReadiness()

  res.status(readiness.status === 'unavailable' ? 503 : 200).json(readiness)
}
