import { Worker } from 'bullmq'
import { callFailedEvent } from './failedEvent'
import { MailJobData } from './mail.queue'
import { createMailWorker, workerLog } from './mail.worker'

/**
 * Creates the mail worker and attaches its listeners. Used by the worker
 * process (`worker.ts`), by `server.ts` when `EMBEDDED_WORKER` is on and by the
 * e2e tests. The caller closes the worker it gets back.
 */
export function startMailWorker(): Worker<MailJobData> {
  const mailWorker = createMailWorker()

  mailWorker.on('completed', (job) => {
    workerLog.info(
      {
        jobId: job.id,
        data: {
          email: job.data.email,
          template: job.data.template
        }
      },
      `Mail job ${job.id} completed (${job.data.template})`
    )
  })

  mailWorker.on('failed', callFailedEvent)

  // Without a listener BullMQ prints the errors as plain text itself
  mailWorker.on('error', (err) => workerLog.error({ err }, 'mailWorker error'))

  return mailWorker
}
