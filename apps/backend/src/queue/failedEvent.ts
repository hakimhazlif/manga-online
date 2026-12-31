import { Job, JobProgress } from 'bullmq'
import { MailJobData } from './mail.queue'
import { userRepository } from '../features/user/user.module'
import { logger } from '../config/logger'

const log = logger.child({ context: 'queue' })

export async function callFailedEvent(
  job: Job<MailJobData, any, string, JobProgress> | undefined,
  err: Error
): Promise<void> {
  if (!job) return

  const maxAttempts = job.opts.attempts ?? 1
  const isFinalAttempt = job.attemptsMade >= maxAttempts

  log.error(
    { err, jobId: job.id, template: job.data.template },
    `Mail job ${job.id} failed (attempt ${job.attemptsMade}/${maxAttempts}, ${job.data.template})`
  )

  if (!isFinalAttempt) return

  try {
    await userRepository.update({
      where: { id: job.data.userId },
      data: job.data.resetOnFailure
    })
    log.info(
      `Rolled back token for user ${job.data.userId} after permanent mail failure`
    )
  } catch (rollbackError) {
    log.error(
      { err: rollbackError, userId: job.data.userId },
      'Failed to roll back the token after a mail failure'
    )
  }
}
