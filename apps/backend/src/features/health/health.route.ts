import { Router } from 'express'
import { getHealth, getReady } from './health.controller'

const router = Router()

router.get('/health', getHealth)
router.get('/ready', getReady)

export default router
