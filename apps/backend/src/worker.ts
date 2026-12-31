// Must stay first: it stops the process before anything connects
import './config/bootstrap'
// The user module below reaches classes with decorators; app.ts loads this for the API
import 'reflect-metadata'
import { PrismaManager } from './adapters/prisma/prisma.manager'
import { RedisManager } from './config/redisManager'
import { startMailWorker } from './queue/startMailWorker'
import { workerLog } from './queue/mail.worker'

/** The mail worker as its own process: no HTTP server, no Socket.IO. */
let mailWorker: ReturnType<typeof startMailWorker> | undefined
let shuttingDown = false

/** Takes jobs only once the database answers: the rollback path needs it. */
async function start(): Promise<void> {
  try {
    await PrismaManager.getInstance().connect()
  } catch (error) {
    // Prisma puts the cause on the last line of its message.
    const cause =
      error instanceof Error
        ? error.message.trim().split('\n').pop()
        : String(error)

    workerLog.error(
      { err: error, cause },
      `Cannot connect to the database, exiting. Check that PostgreSQL is running and DATABASE_URL is correct.`
    )
    process.exit(1)
  }

  if (shuttingDown) return

  mailWorker = startMailWorker()
  workerLog.info('Mail worker is running')
}

async function gracefulShutdown(
  reason: string,
  exitCode: number = 0
): Promise<void> {
  if (shuttingDown) return
  shuttingDown = true

  workerLog.warn({ reason }, `Shutting down the mail worker...`)

  // Same guard as server.ts: never hang on a stuck send or connection
  const forceExitTimer = setTimeout(() => {
    workerLog.warn('Graceful shutdown timed out – forcing exit')
    process.exit(1)
  }, 10000)

  forceExitTimer.unref()

  try {
    // Finish the jobs in progress before the connections they use go away
    await mailWorker?.close()

    await PrismaManager.getInstance().disconnect()
    await RedisManager.getInstance().close()

    workerLog.info('Cleanup complete. Exiting')
    process.exit(exitCode)
  } catch (error) {
    workerLog.error({ err: error }, 'Error during graceful shutdown:')
    process.exit(1)
  }
}

process.on('SIGTERM', () => gracefulShutdown('SIGTERM'))
process.on('SIGINT', () => gracefulShutdown('SIGINT'))

process.on('uncaughtException', (error) => {
  workerLog.error({ err: error }, 'Uncaught exception:')
  void gracefulShutdown('uncaughtException', 1)
})

process.on('unhandledRejection', (reason) => {
  workerLog.warn({ reason }, 'Unhandled promise rejection:')
  void gracefulShutdown('unhandledRejection', 1)
})

void start()
