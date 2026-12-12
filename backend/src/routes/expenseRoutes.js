import { Router } from 'express'
import { deleteExpense, getExpenseReceipt, getExpenses, recordExpensePayment, saveExpense } from '../controllers/expenseController.js'
import { requirePlan, verifyToken } from '../middleware/authMiddleware.js'

const router = Router()
router.use(verifyToken)

router.get('/', getExpenses)
router.get('/:id/receipt', getExpenseReceipt)
router.post('/', requirePlan('pro', { consumeTrialCreation: true, feature: 'Expense record' }), saveExpense)
router.put('/:id', requirePlan('pro'), saveExpense)
router.post('/:id/payments', requirePlan('pro'), recordExpensePayment)
router.delete('/:id', requirePlan('pro'), deleteExpense)

export default router
