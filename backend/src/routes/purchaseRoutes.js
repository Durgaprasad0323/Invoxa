import { Router } from 'express'
import { deletePurchase, getPurchases, recordPurchasePayment, savePurchase } from '../controllers/purchaseController.js'
import { requirePlan, verifyToken } from '../middleware/authMiddleware.js'

const router = Router()
router.use(verifyToken)

router.get('/', getPurchases)
router.post('/', requirePlan('pro', { consumeTrialCreation: true, feature: 'Purchase record' }), savePurchase)
router.put('/:id', requirePlan('pro'), savePurchase)
router.post('/:id/payments', requirePlan('pro'), recordPurchasePayment)
router.delete('/:id', requirePlan('pro'), deletePurchase)

export default router
