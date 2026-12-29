/**
 * The first import of `server.ts`: loads `.env` and checks it before any other
 * module reads the environment or opens a connection.
 */
import 'dotenv/config'
import { checkEnv } from './env'

checkEnv(process.env)
