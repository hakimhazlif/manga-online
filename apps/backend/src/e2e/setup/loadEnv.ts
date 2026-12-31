import * as dotenv from 'dotenv'
import * as os from 'os'
import * as path from 'path'

/**
 * Runs in the SAME process/module-registry as the test file that
 * triggered it, BEFORE that file's own imports resolve. This is what
 * makes process.env.DATABASE_URL correct by the time the test file's
 * `import { app } from '../../app'` (or similar) pulls in
 * config/ormModule.ts, which constructs PrismaManager as a module-level
 * side effect on first import.
 *
 * NOTE: this is a SEPARATE dotenv load from globalSetup.ts's — they run
 * in different processes, env vars don't cross that boundary. Both need
 * to load .env.e2e independently, doing different jobs.
 */
// A value set in the shell wins over the file, so the whole suite can run with
// the cache on: `CACHE_ENABLED=true npm run test:e2e`
const cacheEnabled = process.env.CACHE_ENABLED

dotenv.config({
  path: path.resolve(__dirname, '../../../.env.e2e'),
  override: true
})

if (cacheEnabled !== undefined) process.env.CACHE_ENABLED = cacheEnabled

// Tests never write to the developer's `public/`: unless `UPLOADS_DIR` is set,
// uploads go to a temporary directory
process.env.UPLOADS_DIR ||= path.join(os.tmpdir(), 'manga-online-e2e-uploads')
