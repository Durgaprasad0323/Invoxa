import { randomUUID } from 'crypto'
import { db } from '../config/db.js'

const roundMoney = amount => Math.round((Number(amount || 0) + Number.EPSILON) * 100) / 100
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
const allowedMethods = new Set(['Bank transfer', 'UPI', 'Cash', 'Cheque', 'Card', 'Other'])
const allowedReceiptTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
const maxReceiptBytes = 2 * 1024 * 1024
let expenseMutationQueue = Promise.resolve()

const isValidDate = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

const serializeMutation = handler => (req, res) => {
  const operation = expenseMutationQueue.then(() => handler(req, res), () => handler(req, res))
  expenseMutationQueue = operation.catch(() => {})
  return operation
}

const belongsToCompany = (record, user) => user.role === 'super_admin' || record.companyId === user.companyId
const getCompanyExpenses = user => (db.data.expenses || []).filter(expense => belongsToCompany(expense, user))
const getExpenseTotal = expense => roundMoney((Number(expense.amount) || 0) * (1 + (Number(expense.taxRate) || 0) / 100))

const getPaidAmount = expense => {
  const payments = (expense.payments || []).reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0)
  const legacyPaid = expense.legacyPaidAmount !== undefined
    ? Number(expense.legacyPaidAmount) || 0
    : expense.status === 'Paid' ? getExpenseTotal(expense) : 0
  return Math.min(getExpenseTotal(expense), roundMoney(payments + legacyPaid))
}

const getExpenseStatus = expense => {
  const total = getExpenseTotal(expense)
  const paid = getPaidAmount(expense)
  if (total - paid <= 0.009) return 'Paid'
  if (expense.dueDate && expense.dueDate < today()) return 'Overdue'
  return paid > 0 ? 'Partially paid' : 'Unpaid'
}

const presentExpense = expense => {
  const total = getExpenseTotal(expense)
  const paidAmount = getPaidAmount(expense)
  const balanceDue = Math.max(0, roundMoney(total - paidAmount))
  const paymentStatus = balanceDue <= 0.009 ? 'Paid' : paidAmount > 0 ? 'Partially paid' : 'Unpaid'
  const status = getExpenseStatus(expense)
  const { _id, __v, receipt, ...data } = expense
  return {
    ...data,
    receipt: receipt ? { name: receipt.name, mimeType: receipt.mimeType, available: Boolean(receipt.dataUrl) } : null,
    total,
    paidAmount,
    balanceDue,
    paymentStatus,
    status
  }
}

const normalizeReceipt = (raw, existing) => {
  if (raw === undefined) return { receipt: existing || null }
  if (raw === null) return { receipt: null }
  const name = String(raw?.name || '').trim().slice(0, 180)
  const mimeType = String(raw?.mimeType || '')
  const dataUrl = String(raw?.dataUrl || '')
  const match = dataUrl.match(/^data:([\w.+-]+\/[\w.+-]+);base64,([A-Za-z0-9+/]*={0,2})$/)
  if (!name || !allowedReceiptTypes.has(mimeType) || !match || match[1] !== mimeType) {
    return { error: 'Choose a JPG, PNG, WebP, or PDF receipt file.' }
  }
  const bytes = Buffer.from(match[2], 'base64')
  if (!bytes.length || bytes.length > maxReceiptBytes || bytes.toString('base64') !== match[2]) {
    return { error: 'Receipt files must be smaller than 2 MB and use a supported format.' }
  }
  return { receipt: { name, mimeType, dataUrl } }
}

const normalizePayment = (raw, index = 0) => {
  const amount = roundMoney(raw?.amount)
  const method = String(raw?.method || raw?.paymentMode || 'Bank transfer').trim()
  const date = String(raw?.date || today()).slice(0, 10)
  if (!Number.isFinite(amount) || amount <= 0 || !allowedMethods.has(method) || !isValidDate(date)) {
    return { error: 'Enter a valid payment amount, date, and method.' }
  }
  return {
    id: String(raw?.id || `expay_${randomUUID()}_${index}`).slice(0, 120),
    amount,
    date,
    method,
    reference: String(raw?.reference || '').trim().slice(0, 120),
    notes: String(raw?.notes || '').trim().slice(0, 500),
    createdAt: raw?.createdAt || new Date().toISOString()
  }
}

export const getExpenses = (req, res) => {
  return res.json({ expenses: getCompanyExpenses(req.user).map(presentExpense) })
}

export const getExpenseReceipt = (req, res) => {
  const expense = getCompanyExpenses(req.user).find(item => item.id === req.params.id)
  if (!expense?.receipt?.dataUrl) return res.status(404).json({ error: 'Receipt not found for this expense.' })
  return res.json({ receipt: expense.receipt })
}

const saveExpenseMutation = async (req, res) => {
  try {
    const body = req.body || {}
    const routeId = req.method === 'PUT' ? String(req.params.id || '').trim() : ''
    if (routeId && body.id && String(body.id) !== routeId) {
      return res.status(400).json({ error: 'The expense ID does not match the selected expense.' })
    }
    const requestedId = String(routeId || body.id || '').trim().slice(0, 120)
    const idCollision = requestedId ? (db.data.expenses || []).find(item => item.id === requestedId) : null
    if (idCollision && !belongsToCompany(idCollision, req.user)) {
      return res.status(409).json({ error: 'This expense ID is already used by another account.' })
    }
    const existing = requestedId ? getCompanyExpenses(req.user).find(item => item.id === requestedId) : null
    if (req.method === 'POST' && existing) {
      return res.json({ expense: presentExpense(existing), message: 'This expense was already saved.' })
    }
    if (req.method === 'PUT' && !existing) return res.status(404).json({ error: 'Expense not found in this account.' })

    const payee = String(body.payee || existing?.payee || '').trim().slice(0, 160)
    const amount = roundMoney(body.amount ?? existing?.amount)
    const taxRate = Number(body.taxRate ?? existing?.taxRate ?? 0)
    const date = String(body.date || existing?.date || today()).slice(0, 10)
    const dueDate = body.dueDate !== undefined ? String(body.dueDate || '').slice(0, 10) : String(existing?.dueDate || '')
    const vendorGstin = String(body.vendorGstin ?? existing?.vendorGstin ?? '').trim().toUpperCase().slice(0, 15)
    if (!payee || !Number.isFinite(amount) || amount <= 0 || !Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100 || !isValidDate(date) || (dueDate && !isValidDate(dueDate))) {
      return res.status(400).json({ error: 'Enter a payee, valid expense date, amount, and GST rate.' })
    }
    if (vendorGstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(vendorGstin)) {
      return res.status(400).json({ error: 'Enter a valid 15-character supplier GSTIN or leave it blank.' })
    }
    const receiptResult = normalizeReceipt(body.receipt, existing?.receipt)
    if (receiptResult.error) return res.status(400).json({ error: receiptResult.error })

    const payments = existing?.payments || []
    const initialPayments = !existing && Array.isArray(body.payments)
      ? body.payments.map(normalizePayment)
      : []
    const invalidPayment = initialPayments.find(payment => payment.error)
    if (invalidPayment) return res.status(400).json({ error: invalidPayment.error })
    const legacyPaidAmount = existing
      ? (Number(existing.legacyPaidAmount) || (existing.status === 'Paid' && !payments.length ? getExpenseTotal(existing) : 0))
      : body.legacyImport && body.status === 'Paid' && !initialPayments.length ? roundMoney((amount * (1 + taxRate / 100))) : 0
    const allPayments = [...payments, ...initialPayments]
    const total = roundMoney(amount * (1 + taxRate / 100))
    const paidAmount = roundMoney(legacyPaidAmount + allPayments.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0))
    if (paidAmount > total + 0.01) {
      return res.status(400).json({ error: 'The expense total is lower than payments already recorded. Review the expense or payment history.' })
    }

    const expense = {
      ...(existing || {}),
      id: existing?.id || requestedId || `exp_${randomUUID()}`,
      companyId: existing?.companyId || req.user.companyId || req.user.id,
      userId: existing?.userId || req.user.id,
      expenseNo: String(body.expenseNo || existing?.expenseNo || '').trim().slice(0, 60),
      date,
      dueDate,
      billNumber: String(body.billNumber ?? existing?.billNumber ?? '').trim().slice(0, 80),
      vendorGstin,
      category: String(body.category || existing?.category || 'Other').trim().slice(0, 80),
      payee,
      amount,
      taxRate,
      paymentMode: String(body.paymentMode || existing?.paymentMode || 'Bank transfer').trim().slice(0, 40),
      note: String(body.note || existing?.note || '').trim().slice(0, 2000),
      receipt: receiptResult.receipt,
      payments: allPayments,
      legacyPaidAmount,
      updatedAt: new Date().toISOString()
    }
    if (!expense.expenseNo) expense.expenseNo = `EXP-${new Date().getFullYear()}-${String(getCompanyExpenses(req.user).length + 1).padStart(3, '0')}`

    await db.persistExpense(expense)
    return res.status(existing ? 200 : 201).json({
      message: existing ? 'Expense updated successfully.' : 'Expense saved successfully.',
      expense: presentExpense(expense)
    })
  } catch (error) {
    console.error('Save expense error:', error)
    return res.status(503).json({ error: 'Expense could not be saved. Please try again.' })
  }
}

export const saveExpense = serializeMutation(saveExpenseMutation)

const recordExpensePaymentMutation = async (req, res) => {
  try {
    const existing = getCompanyExpenses(req.user).find(item => item.id === req.params.id)
    if (!existing) return res.status(404).json({ error: 'Expense not found in this account.' })
    const body = req.body || {}
    const requestId = String(body.id || '').trim().slice(0, 120)
    const alreadyRecorded = requestId && (existing.payments || []).find(payment => payment.id === requestId)
    if (alreadyRecorded) return res.json({ message: 'This expense payment was already recorded.', expense: presentExpense(existing), payment: alreadyRecorded })

    const remaining = Math.max(0, roundMoney(getExpenseTotal(existing) - getPaidAmount(existing)))
    const payment = normalizePayment({ ...body, method: body.method || body.paymentMode })
    if (payment.error) return res.status(400).json({ error: payment.error })
    if (payment.amount > remaining + 0.01) return res.status(400).json({ error: `Payment cannot be more than the remaining balance of ₹${remaining.toFixed(2)}.` })
    payment.id = requestId || payment.id

    const updated = { ...existing, payments: [...(existing.payments || []), payment], updatedAt: new Date().toISOString() }
    await db.persistExpense(updated)
    return res.status(201).json({ message: 'Expense payment recorded.', expense: presentExpense(updated), payment })
  } catch (error) {
    console.error('Record expense payment error:', error)
    return res.status(503).json({ error: 'Expense payment could not be recorded. Please try again.' })
  }
}

export const recordExpensePayment = serializeMutation(recordExpensePaymentMutation)

const deleteExpenseMutation = async (req, res) => {
  try {
    const expense = getCompanyExpenses(req.user).find(item => item.id === req.params.id)
    if (!expense) return res.status(404).json({ error: 'Expense not found in this account.' })
    await db.removeExpense(expense)
    return res.json({ message: 'Expense deleted.' })
  } catch (error) {
    console.error('Delete expense error:', error)
    return res.status(503).json({ error: 'Expense could not be deleted. Please try again.' })
  }
}

export const deleteExpense = serializeMutation(deleteExpenseMutation)
