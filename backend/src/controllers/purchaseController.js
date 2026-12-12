import { randomUUID } from 'crypto'
import { db } from '../config/db.js'

const roundMoney = amount => Math.round((Number(amount || 0) + Number.EPSILON) * 100) / 100
const today = () => new Date().toISOString().slice(0, 10)
let purchaseMutationQueue = Promise.resolve()
const serializeMutation = handler => (req, res) => {
  const operation = purchaseMutationQueue.then(() => handler(req, res), () => handler(req, res))
  purchaseMutationQueue = operation.catch(() => {})
  return operation
}
const belongsToCompany = (record, user) => user.role === 'super_admin' || record.companyId === user.companyId
const getCompanyPurchases = user => (db.data.purchases || []).filter(purchase => belongsToCompany(purchase, user))
const getPaidAmount = purchase => {
  const payments = (purchase.payments || []).reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0)
  const legacyPaid = purchase.legacyPaidAmount !== undefined
    ? Number(purchase.legacyPaidAmount) || 0
    : purchase.status === 'Paid' ? Number(purchase.total) || 0 : 0
  return Math.min(Number(purchase.total) || 0, roundMoney(payments + legacyPaid))
}
const presentPurchase = purchase => {
  const total = Number(purchase.total) || 0
  const paidAmount = getPaidAmount(purchase)
  const balanceDue = Math.max(0, roundMoney(total - paidAmount))
  const paymentStatus = balanceDue <= 0.009
    ? 'Paid'
    : purchase.dueDate && purchase.dueDate < today() ? 'Overdue'
      : paidAmount > 0 ? 'Partially paid' : 'Unpaid'
  const { _id, __v, ...data } = purchase
  return { ...data, paidAmount, balanceDue, paymentStatus }
}

const normalizeItems = (rawItems, existing = null) => {
  if (!Array.isArray(rawItems)) return { error: 'Add at least one item to this purchase.' }
  const existingById = new Map((existing?.items || []).map(item => [String(item.id), item]))
  const items = rawItems.map((raw, index) => {
    const id = String(raw?.id || `pitem_${randomUUID()}`).slice(0, 100)
    const previous = existingById.get(id)
    const description = String(raw?.description || '').trim().slice(0, 200)
    const productId = String(raw?.productId || '').trim().slice(0, 120)
    const quantity = Number(raw?.quantity)
    const rate = Number(raw?.rate)
    const taxRate = Number(raw?.taxRate) || 0
    const receivedQuantity = raw?.receivedQuantity === undefined
      ? Number(previous?.receivedQuantity) || 0
      : Number(raw.receivedQuantity)
    return {
      id,
      productId,
      description,
      hsnSac: String(raw?.hsnSac || '').trim().slice(0, 20),
      unit: String(raw?.unit || '').trim().slice(0, 20),
      quantity,
      receivedQuantity,
      rate,
      taxRate,
      index
    }
  }).filter(item => item.description)

  if (!items.length) return { error: 'Add at least one item to this purchase.' }
  const seenIds = new Set()
  for (const item of items) {
    if (seenIds.has(item.id)) return { error: 'Each purchase line must have a unique item ID.' }
    seenIds.add(item.id)
    if (!Number.isFinite(item.quantity) || item.quantity <= 0 || !Number.isFinite(item.rate) || item.rate < 0 || !Number.isFinite(item.taxRate) || item.taxRate < 0 || item.taxRate > 100) {
      return { error: 'Enter valid quantities, rates, and GST rates for each purchase item.' }
    }
    if (!Number.isFinite(item.receivedQuantity) || item.receivedQuantity < 0 || item.receivedQuantity > item.quantity + 0.000001) {
      return { error: `Received quantity for ${item.description} must be between 0 and the billed quantity.` }
    }
  }
  return { items: items.map(({ index, ...item }) => item) }
}

const calculateTotals = items => {
  const subtotal = roundMoney(items.reduce((sum, item) => sum + item.quantity * item.rate, 0))
  const gstPaid = roundMoney(items.reduce((sum, item) => sum + item.quantity * item.rate * item.taxRate / 100, 0))
  return { subtotal, gstPaid, total: roundMoney(subtotal + gstPaid) }
}

const buildStockUpdates = (purchase, existing, user) => {
  const previousReceipts = new Map()
  const targetReceipts = new Map()
  const targetItemsByProduct = new Map()

  for (const item of existing?.items || []) {
    if (!item.productId) continue
    previousReceipts.set(item.productId, (previousReceipts.get(item.productId) || 0) + (Number(item.receivedQuantity) || 0))
  }
  for (const item of purchase.items || []) {
    if (!item.productId) continue
    targetReceipts.set(item.productId, (targetReceipts.get(item.productId) || 0) + (Number(item.receivedQuantity) || 0))
    if ((Number(item.receivedQuantity) || 0) > 0) targetItemsByProduct.set(item.productId, item)
  }

  const productIds = new Set([...previousReceipts.keys(), ...targetReceipts.keys()])
  const updates = []
  for (const productId of productIds) {
    const delta = roundMoney((targetReceipts.get(productId) || 0) - (previousReceipts.get(productId) || 0))
    if (!delta) continue
    const product = (db.data.products || []).find(item => item.id === productId && (user.role === 'super_admin' || item.companyId === user.companyId))
    if (!product) return { error: 'A linked inventory product could not be found in this business account.' }
    if (delta > 0 && !product.trackInventory) return { error: `${product.name} is no longer tracked in inventory. Enable stock tracking before receiving more units.` }
    const previousStock = Number(product.stock) || 0
    const newStock = roundMoney(previousStock + delta)
    if (newStock < -0.000001) {
      return { error: `This receipt correction would reduce ${product.name} below zero stock. Adjust inventory or review the received quantity first.` }
    }
    const movementDate = new Date().toISOString()
    const sourceItem = targetItemsByProduct.get(productId)
    const movement = {
      id: `stock_${randomUUID()}`,
      quantity: Math.abs(delta),
      direction: delta > 0 ? 'add' : 'remove',
      reason: delta > 0 ? `Purchase received · ${purchase.purchaseNo}` : `Purchase receipt correction · ${purchase.purchaseNo}`,
      date: movementDate,
      previousStock,
      newStock: Math.max(0, newStock),
      sourceType: 'purchase',
      sourceId: purchase.id,
      sourceReference: purchase.purchaseNo,
      sourceItemId: sourceItem?.id || ''
    }
    updates.push({
      ...product,
      stock: Math.max(0, newStock),
      stockMovements: [...(product.stockMovements || []), movement],
      ...(delta > 0 && sourceItem ? { buyPrice: sourceItem.rate } : {}),
      updatedAt: movementDate
    })
  }
  return { updates }
}

export const getPurchases = (req, res) => {
  return res.json({ purchases: getCompanyPurchases(req.user).map(presentPurchase) })
}

const savePurchaseMutation = async (req, res) => {
  try {
    const body = req.body || {}
    const vendor = String(body.vendor || '').trim().slice(0, 160)
    const vendorBillNo = String(body.vendorBillNo || '').trim().slice(0, 80)
    if (!vendor || !vendorBillNo) return res.status(400).json({ error: 'Enter the supplier name and supplier bill number.' })

    const routeId = req.method === 'PUT' ? String(req.params.id || '').trim() : ''
    if (routeId && body.id && String(body.id) !== routeId) {
      return res.status(400).json({ error: 'The purchase ID in the request does not match the selected purchase.' })
    }
    const requestedId = String(routeId || body.id || '').trim().slice(0, 120)
    const idCollision = requestedId ? (db.data.purchases || []).find(item => item.id === requestedId) : null
    if (idCollision && !belongsToCompany(idCollision, req.user)) {
      return res.status(409).json({ error: 'This purchase ID is already used by another account.' })
    }
    const existing = requestedId ? getCompanyPurchases(req.user).find(item => item.id === requestedId) : null
    if (req.method === 'POST' && existing) {
      const linkedIds = new Set((existing.items || []).map(item => item.productId).filter(Boolean))
      const linkedProducts = (db.data.products || []).filter(product => linkedIds.has(product.id) && (req.user.role === 'super_admin' || product.companyId === req.user.companyId))
      return res.json({ purchase: presentPurchase(existing), products: linkedProducts, message: 'This purchase was already saved.' })
    }
    if (req.method === 'PUT' && !existing) return res.status(404).json({ error: 'Purchase not found in this account.' })

    const { items, error: itemError } = normalizeItems(body.items, existing)
    if (itemError) return res.status(400).json({ error: itemError })
    for (const item of items) {
      if (!item.productId) continue
      const product = (db.data.products || []).find(entry => entry.id === item.productId && (req.user.role === 'super_admin' || entry.companyId === req.user.companyId))
      if (!product) return res.status(400).json({ error: 'Choose a valid inventory product from this account.' })
      if (item.receivedQuantity > 0 && !product.trackInventory && !(existing?.items || []).some(previous => previous.productId === item.productId && Number(previous.receivedQuantity) > 0)) {
        return res.status(400).json({ error: `${product.name} does not have stock tracking enabled.` })
      }
    }

    const totals = calculateTotals(items)
    const payments = existing?.payments || []
    const legacyPaidAmount = existing
      ? (Number(existing.legacyPaidAmount) || (existing.status === 'Paid' && !payments.length ? Number(existing.total) || 0 : 0))
      : body.legacyImport && body.status === 'Paid' ? totals.total : 0
    const amountPaid = roundMoney(legacyPaidAmount + payments.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0))
    if (amountPaid > totals.total + 0.01) {
      return res.status(400).json({ error: 'The new bill total is lower than payments already recorded. Review the bill or payment history.' })
    }

    const year = new Date().getFullYear()
    const companyPurchases = getCompanyPurchases(req.user)
    const nextNumber = companyPurchases.reduce((max, item) => {
      const match = String(item.purchaseNo || '').match(new RegExp(`^PUR-${year}-(\\d+)$`))
      return match ? Math.max(max, Number(match[1])) : max
    }, 0) + 1
    const purchase = {
      ...(existing || {}),
      id: existing?.id || requestedId || `pur_${randomUUID()}`,
      companyId: existing?.companyId || req.user.companyId,
      userId: existing?.userId || req.user.id,
      purchaseNo: String(body.purchaseNo || existing?.purchaseNo || `PUR-${year}-${String(nextNumber).padStart(3, '0')}`).trim().slice(0, 60),
      vendorBillNo,
      vendor,
      vendorGstin: String(body.vendorGstin || '').trim().toUpperCase().slice(0, 15),
      date: String(body.date || existing?.date || today()).slice(0, 10),
      dueDate: String(body.dueDate || '').slice(0, 10),
      notes: String(body.notes || '').trim().slice(0, 2000),
      items,
      payments,
      legacyPaidAmount,
      ...totals,
      updatedAt: new Date().toISOString()
    }

    const { updates, error: stockError } = buildStockUpdates(purchase, existing, req.user)
    if (stockError) return res.status(400).json({ error: stockError })
    await db.persistPurchaseBundle(purchase, updates)
    return res.status(existing ? 200 : 201).json({
      message: existing ? 'Purchase updated successfully.' : 'Purchase saved successfully.',
      purchase: presentPurchase(purchase),
      products: updates
    })
  } catch (error) {
    console.error('Save purchase error:', error)
    return res.status(503).json({ error: 'Purchase and stock changes could not be saved. Please try again.' })
  }
}

export const savePurchase = serializeMutation(savePurchaseMutation)

const recordPurchasePaymentMutation = async (req, res) => {
  try {
    const existing = getCompanyPurchases(req.user).find(item => item.id === req.params.id)
    if (!existing) return res.status(404).json({ error: 'Purchase not found in this account.' })

    const body = req.body || {}
    const requestId = String(body.id || '').trim().slice(0, 120)
    if (requestId) {
      const alreadyRecorded = (existing.payments || []).find(payment => payment.id === requestId)
      if (alreadyRecorded) return res.json({ message: 'This supplier payment was already recorded.', purchase: presentPurchase(existing), payment: alreadyRecorded })
    }
    const amount = roundMoney(body.amount)
    const remaining = Math.max(0, roundMoney(Number(existing.total) - getPaidAmount(existing)))
    if (!Number.isFinite(amount) || amount <= 0) return res.status(400).json({ error: 'Enter a payment amount greater than zero.' })
    if (amount > remaining + 0.01) return res.status(400).json({ error: `Payment cannot be more than the remaining balance of ₹${remaining.toFixed(2)}.` })

    const allowedMethods = new Set(['Bank Transfer', 'UPI', 'Cash', 'Cheque', 'Card', 'Other'])
    const method = String(body.method || 'Bank Transfer')
    if (!allowedMethods.has(method)) return res.status(400).json({ error: 'Choose a valid payment method.' })
    const payment = {
      id: requestId || `ppay_${randomUUID()}`,
      amount,
      date: String(body.date || today()).slice(0, 10),
      method,
      reference: String(body.reference || '').trim().slice(0, 120),
      notes: String(body.notes || '').trim().slice(0, 500),
      createdAt: new Date().toISOString()
    }
    const updated = { ...existing, payments: [...(existing.payments || []), payment], updatedAt: new Date().toISOString() }
    await db.persistPurchaseBundle(updated, [])
    return res.status(201).json({ message: 'Supplier payment recorded.', purchase: presentPurchase(updated), payment })
  } catch (error) {
    console.error('Record supplier payment error:', error)
    return res.status(503).json({ error: 'Supplier payment could not be recorded. Please try again.' })
  }
}

export const recordPurchasePayment = serializeMutation(recordPurchasePaymentMutation)

const deletePurchaseMutation = async (req, res) => {
  try {
    const purchase = getCompanyPurchases(req.user).find(item => item.id === req.params.id)
    if (!purchase) return res.status(404).json({ error: 'Purchase not found in this account.' })
    const hasReceivedStock = (purchase.items || []).some(item => Number(item.receivedQuantity) > 0)
    const hasPayments = (purchase.payments || []).length > 0 || getPaidAmount(purchase) > 0
    if (hasReceivedStock || hasPayments) {
      return res.status(409).json({ error: 'This purchase has received quantities or payments recorded, so it cannot be deleted. Reverse those records first.' })
    }
    await db.removePurchase(purchase)
    return res.json({ message: 'Purchase deleted.' })
  } catch (error) {
    console.error('Delete purchase error:', error)
    return res.status(503).json({ error: 'Purchase could not be deleted. Please try again.' })
  }
}

export const deletePurchase = serializeMutation(deletePurchaseMutation)
