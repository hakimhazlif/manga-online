// Must stay first: it stops the process before anything connects
import './config/bootstrap'
import { setTimeout as sleep } from 'timers/promises'
import { PrismaManager } from './adapters/prisma/prisma.manager'
import { io, server } from './app'
import { Config } from './config/config'
import { RedisManager } from './config/redisManager'
import { startMailWorker } from './queue/startMailWorker'
import { Server } from 'http'
import { logger } from './config/logger'
import { isShuttingDown, setShuttingDown } from './features/health/health.state'
import { ensureUploadDirectories } from './config/storage'

const log = logger.child({ context: 'server' })

const config = Config.getInstance()
const port = config.port || 3000
const clientUrl = config.clientUrl || `http://localhost:${port}`

// Without a writable uploads directory every upload would fail later
try {
  ensureUploadDirectories()
} catch (error) {
  log.fatal({ err: error }, (error as Error).message)
  process.exit(1)
}

let httpServer: Server
// Set only with EMBEDDED_WORKER: otherwise `worker.ts` sends the mail
let mailWorker: ReturnType<typeof startMailWorker> | undefined
let shuttingDown = false

/** Listens only once the database answers. */
async function start(): Promise<void> {
  try {
    await PrismaManager.getInstance().connect()
  } catch (error) {
    // Prisma puts the cause on the last line of its message.
    const cause =
      error instanceof Error
        ? error.message.trim().split('\n').pop()
        : String(error)

    console.error(
      `Cannot connect to the database, exiting. Check that PostgreSQL is running and DATABASE_URL is correct.\n${cause}`
    )
    process.exit(1)
  }

  if (isShuttingDown()) return

  if (config.embeddedWorker) {
    mailWorker = startMailWorker()
    console.log('Mail worker is running inside the API process')
  }

  httpServer = server.listen(port, () => {
    log.info(`Server is running on ${clientUrl}`)
  })
}

async function gracefulShutdown(
  reason: string,
  exitCode: number = 0
): Promise<void> {
  // Guards against a second signal (or an error firing during shutdown itself) re-entering this and racing against the first attempt.
  if (isShuttingDown()) return
  log.info(`${reason} received. Shutting down gracefully...`)

  // From now on `/ready` answers 503, so that nginx stops sending traffic
  setShuttingDown()

  // Force-exit if something hangs (an open socket, a stuck connection) rather than leaving the process alive indefinitely. .unref() so this timer itself doesn't keep the process alive if shutdown finishes cleanly well before it fires.
  const forceExitTimer = setTimeout(() => {
    log.error('Graceful shutdown timed out – forcing exit')
    process.exit(1)
  }, config.shutdownDrainMs + 10000)

  forceExitTimer.unref()

  try {
    // Requests are still served while nginx takes this instance out
    await sleep(config.shutdownDrainMs)

    // Closes the sockets, then the HTTP server `io` is attached to, and
    // resolves once the requests in flight are done. Closing that server a
    // second time would fail and skip the rest of the cleanup.
    await new Promise<void>((resolve) => io.close(() => resolve()))

    // Stop accepting new HTTP connections; resolves once in-flight requests finish and existing connections close.
    if (httpServer.listening) {
      await new Promise<void>((resolve, reject) => {
        httpServer.close((err) => (err ? reject(err) : resolve()))
      })
    }

    // An embedded worker should
    // stop pulling new jobs and finish whatever it's mid-processing BEFORE
    // the DB connection it might need (for the rollback-on-failure path)
    // goes away.
    await mailWorker?.close()

    await PrismaManager.getInstance().disconnect()
    await RedisManager.getInstance().close()

    log.info('Cleanup complete. Exiting')
    process.exit(exitCode)
  } catch (error) {
    log.error({ err: error }, 'Error during graceful shutdown')
    process.exit(1)
  }
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'))
process.on('SIGINT', () => gracefulShutdown('SIGINT')) // Ctrl+C in dev

// Safety nets: an uncaught error anywhere shouldn't leave the process
// in an undefined state indefinitely — attempt the same clean shutdown
// rather than crashing without releasing DB/Redis connections.
process.on('uncaughtException', (error) => {
  log.fatal({ err: error }, 'Uncaught exception')
  void gracefulShutdown('uncaughtException', 1)
})

process.on('unhandledRejection', (reason) => {
  log.fatal({ err: reason }, 'Unhandled promise rejection')
  void gracefulShutdown('unhandledRejection', 1)
})

void start()
