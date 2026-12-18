import { db } from '../config/db.js'
import { randomUUID } from 'crypto'

const roundMoney = amount => Math.round((Number(amount || 0) + Number.EPSILON) * 100) / 100
const customerKey = customer => String(customer?.name || '').trim().replace(/\s+/g, ' ').toLowerCase()

const validateCustomerCreditApplications = (data, user, replacingInvoiceId = '') => {
  const appliedAmount = roundMoney(data.customerCreditApplied)
  const applications = Array.isArray(data.customerCreditApplications) ? data.customerCreditApplications : []
  if (appliedAmount <= 0 && !applications.length) return null
  if (appliedAmount <= 0 || !applications.length) return 'Choose the customer credit to apply again before saving this invoice.'

  const identity = customerKey(data.client)
  if (!identity) return 'Add the customer name before applying customer credit.'

  const eligibleNotes = (db.data.creditNotes || []).filter(note => (
    note.companyId === user.companyId &&
    note.settlementMethod === 'account-credit' &&
    (note.status || 'Issued') !== 'Voided' &&
    customerKey(note.customer) === identity
  ))
  const usedByNote = new Map()
  db.data.invoices
    .filter(invoice => invoice.id !== replacingInvoiceId && invoice.companyId === user.companyId)
    .flatMap(invoice => invoice.customerCreditApplications || [])
    .forEach(application => {
      const id = String(application.creditNoteId || '')
      usedByNote.set(id, roundMoney((usedByNote.get(id) || 0) + Number(application.amount || 0)))
    })

  const availableById = new Map(eligibleNotes.map(note => [String(note.id), Math.max(0, roundMoney(Number(note.total) - (usedByNote.get(String(note.id)) || 0)))]))
  const seen = new Set()
  let total = 0
  for (const application of applications) {
    const id = String(application.creditNoteId || '')
    const amount = roundMoney(application.amount)
    if (!id || seen.has(id) || !Number.isFinite(amount) || amount <= 0) {
      return 'The customer credit allocation is invalid. Review the credit amount and try again.'
    }
    seen.add(id)
    const available = availableById.get(id)
    if (available === undefined) return 'One of the selected credits is no longer available for this customer.'
    if (amount > available + 0.01) return 'One of the selected customer credits has already been used on another invoice.'
    total = roundMoney(total + amount)
  }
  if (Math.abs(total - appliedAmount) > 0.01) return 'The customer credit total does not match its allocations.'

  const subtotal = (data.items || []).reduce((sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.rate) || 0), 0)
  const tax = (data.items || []).reduce((sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.rate) || 0) * (Number(item.taxRate) || 0) / 100, 0)
  const invoiceTotal = Math.round(Math.max(0, subtotal - subtotal * (Number(data.discountRate) || 0) / 100) + tax)
  if (appliedAmount > invoiceTotal + 0.01) return 'Customer credit cannot exceed the invoice total.'
  return null
}

const getInvoiceProductQuantities = invoice => {
  if (!invoice?.inventorySynced || !invoice.inventoryProductQuantities || typeof invoice.inventoryProductQuantities !== 'object') return new Map()
  return new Map(Object.entries(invoice.inventoryProductQuantities).map(([id, quantity]) => [id, Number(quantity) || 0]))
}

const isNonSaleDocument = invoice => ['quote', 'quotation', 'estimate'].includes(String(invoice?.docType || '').toLowerCase())
  || ['draft', 'void', 'voided', 'cancelled'].includes(String(invoice?.status || '').toLowerCase())

export const prepareInvoiceInventory = (invoice, previousInvoice, user) => {
  const previousQuantities = getInvoiceProductQuantities(previousInvoice)
  const nextQuantities = new Map()
  if (!isNonSaleDocument(invoice)) {
    for (const item of invoice.items || []) {
      const productId = String(item.productId || '')
      if (!productId || !previousQuantities.has(productId)) continue
      const product = (db.data.products || []).find(entry => entry.id === productId && entry.companyId === user.companyId)
      const itemType = item.itemType || product?.itemType || (product?.trackInventory ? 'product' : 'service')
      if (itemType !== 'product') continue
      if (!product) return { error: `The linked product for “${item.description || 'invoice item'}” could not be found. Refresh the catalog and try again.` }
      const quantity = Number(item.quantity ?? item.qty)
      if (!Number.isFinite(quantity) || quantity <= 0) return { error: `Enter a product quantity greater than zero for ${item.description || product.name}.` }
      if (!product.trackInventory) {
        if (previousQuantities.has(productId)) nextQuantities.set(productId, previousQuantities.get(productId))
        continue
      }
      nextQuantities.set(productId, (nextQuantities.get(productId) || 0) + quantity)
    }
  }

  const productUpdates = []
  for (const productId of new Set([...previousQuantities.keys(), ...nextQuantities.keys()])) {
    const delta = (nextQuantities.get(productId) || 0) - (previousQuantities.get(productId) || 0)
    if (!delta) continue
    const product = (db.data.products || []).find(entry => entry.id === productId && entry.companyId === user.companyId)
    if (!product) return { error: 'A product linked to this invoice could not be found in this business account.' }
    const previousStock = Number(product.stock) || 0
    const nextStock = previousStock - delta
    if (nextStock < -0.000001) return { error: `Not enough ${product.name} in stock. Available: ${previousStock} ${product.unit || 'units'}.` }
    const timestamp = new Date().toISOString()
    productUpdates.push({
      ...product,
      stock: Math.max(0, nextStock),
      stockMovements: [...(product.stockMovements || []), {
        id: `stock_${randomUUID()}`,
        quantity: Math.abs(delta),
        direction: delta > 0 ? 'remove' : 'add',
        reason: delta > 0 ? `Invoice issued · ${invoice.invoiceNumber || invoice.id}` : `Invoice quantity reduced · ${invoice.invoiceNumber || invoice.id}`,
        date: timestamp,
        previousStock,
        newStock: Math.max(0, nextStock),
        sourceType: 'invoice',
        sourceId: invoice.id,
        sourceReference: invoice.invoiceNumber || invoice.id
      }],
      updatedAt: timestamp
    })
  }

  return {
    invoice: {
      ...invoice,
      inventorySynced: previousQuantities.size > 0,
      inventoryProductQuantities: Object.fromEntries(nextQuantities)
    },
    productUpdates
  }
}

const prepareInvoiceInventoryRestore = invoice => {
  const quantities = getInvoiceProductQuantities(invoice)
  const productUpdates = []
  for (const [productId, quantity] of quantities) {
    if (!quantity) continue
    const product = (db.data.products || []).find(entry => entry.id === productId && entry.companyId === invoice.companyId)
    if (!product) return { error: 'A product linked to this invoice could not be found. Inventory was not changed.' }
    const previousStock = Number(product.stock) || 0
    const nextStock = previousStock + quantity
    const timestamp = new Date().toISOString()
    productUpdates.push({
      ...product,
      stock: nextStock,
      stockMovements: [...(product.stockMovements || []), {
        id: `stock_${randomUUID()}`,
        quantity,
        direction: 'add',
        reason: `Invoice deleted · ${invoice.invoiceNumber || invoice.id}`,
        date: timestamp,
        previousStock,
        newStock: nextStock,
        sourceType: 'invoice-void',
        sourceId: invoice.id,
        sourceReference: invoice.invoiceNumber || invoice.id
      }],
      updatedAt: timestamp
    })
  }
  return { productUpdates }
}

export const getInvoices = (req, res) => {
  try {
    const isSuper = req.user.role === 'super_admin'
    const companyId = req.user.companyId

    const invoices = isSuper
      ? db.data.invoices
      : db.data.invoices.filter(inv => inv.companyId === companyId || inv.userId === req.user.id)

    return res.json({ count: invoices.length, invoices })
  } catch (err) {
    return res.status(500).json({ error: 'Failed to retrieve invoices.' })
  }
}

export const getInvoiceById = (req, res) => {
  try {
    const { id } = req.params
    const invoice = db.data.invoices.find(inv => inv.id === id)
    if (!invoice) {
      return res.status(404).json({ error: 'Invoice not found.' })
    }

    if (req.user.role !== 'super_admin' && invoice.companyId !== req.user.companyId && invoice.userId !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized to view this invoice.' })
    }

    return res.json(invoice)
  } catch (err) {
    return res.status(500).json({ error: 'Failed to retrieve invoice.' })
  }
}

export const createInvoice = async (req, res) => {
  try {
    const data = req.body
    const creditError = validateCustomerCreditApplications(data, req.user)
    if (creditError) return res.status(400).json({ error: creditError })
    const companyInvoices = db.data.invoices.filter(i => i.companyId === req.user.companyId)
    const nextNum = `INV-2026-${String(companyInvoices.length + 1).padStart(3, '0')}`

    const newInvoice = {
      ...data,
      id: `inv_${randomUUID()}`,
      creationSource: data.creationSource || (data.templateId || data.templateStyle ? 'template-mixer' : 'invoice-editor'),
      companyId: req.user.companyId,
      userId: req.user.id,
      invoiceNumber: data.invoiceNumber || nextNum,
      invoiceDate: data.invoiceDate || new Date().toISOString().split('T')[0],
      dueDate: data.dueDate || new Date(Date.now() + 15 * 86400000).toISOString().split('T')[0],
      status: data.status || 'Unpaid',
      items: data.items || [],
      client: data.client || {},
      theme: data.theme || 'emerald',
      layout: data.layout || 'band',
      createdAt: new Date().toISOString()
    }

    const inventory = prepareInvoiceInventory(newInvoice, null, req.user)
    if (inventory.error) return res.status(400).json({ error: inventory.error })
    const invoiceToSave = inventory.invoice
    await db.persistInvoiceBundle(invoiceToSave, inventory.productUpdates)

    return res.status(201).json({ message: 'Invoice created successfully!', invoice: invoiceToSave, products: inventory.productUpdates })
  } catch (err) {
    console.error('Create invoice error:', err)
    return res.status(503).json({ error: 'Invoice could not be saved. Please try again when the database is available.' })
  }
}

export const updateInvoice = async (req, res) => {
  try {
    const { id } = req.params
    const idx = db.data.invoices.findIndex(inv => inv.id === id)
    if (idx === -1) {
      return res.status(404).json({ error: 'Invoice not found.' })
    }

    const existing = db.data.invoices[idx]
    if (req.user.role !== 'super_admin' && existing.companyId !== req.user.companyId && existing.userId !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized to update this invoice.' })
    }

    const creditError = validateCustomerCreditApplications(req.body, req.user, id)
    if (creditError) return res.status(400).json({ error: creditError })

    if (Object.prototype.hasOwnProperty.call(req.body, 'payments')) {
      if (!Array.isArray(req.body.payments)) {
        return res.status(400).json({ error: 'Invoice payment history must be a list.' })
      }
      const paymentIds = new Set()
      for (const payment of req.body.payments) {
        const amount = Number(payment?.amount)
        const paymentId = String(payment?.id || '')
        if (!paymentId || paymentIds.has(paymentId) || !Number.isFinite(amount) || amount <= 0) {
          return res.status(400).json({ error: 'Each payment needs a unique ID and an amount greater than zero.' })
        }
        paymentIds.add(paymentId)
      }
      const paymentData = { ...existing, ...req.body }
      const subtotal = (paymentData.items || []).reduce((sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.rate) || 0), 0)
      const tax = (paymentData.items || []).reduce((sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.rate) || 0) * (Number(item.taxRate) || 0) / 100, 0)
      const invoiceTotal = Math.round(Math.max(0, subtotal - subtotal * (Number(paymentData.discountRate) || 0) / 100) + tax)
      const amountDue = Math.max(0, invoiceTotal - Math.min(invoiceTotal, Number(paymentData.customerCreditApplied) || 0))
      const legacyPaid = paymentData.legacyPaidAmount !== undefined
        ? Number(paymentData.legacyPaidAmount) || 0
        : String(existing.status || '').toLowerCase() === 'paid' && !(existing.payments || []).length ? amountDue : 0
      const totalPaid = legacyPaid + req.body.payments.reduce((sum, payment) => sum + Number(payment.amount), 0)
      if (totalPaid > amountDue + 0.01) {
        return res.status(400).json({ error: 'Recorded payments cannot exceed the remaining invoice amount.' })
      }
    }

    const updated = {
      ...existing,
      ...req.body,
      id: existing.id,
      companyId: existing.companyId,
      updatedAt: new Date().toISOString()
    }

    const inventory = prepareInvoiceInventory(updated, existing, req.user)
    if (inventory.error) return res.status(400).json({ error: inventory.error })
    const invoiceToSave = inventory.invoice
    await db.persistInvoiceBundle(invoiceToSave, inventory.productUpdates)

    return res.json({ message: 'Invoice updated successfully!', invoice: invoiceToSave, products: inventory.productUpdates })
  } catch (err) {
    console.error('Update invoice persistence error:', err)
    return res.status(503).json({ error: 'Invoice changes could not be saved. Please try again when the database is available.' })
  }
}

export const deleteInvoice = async (req, res) => {
  try {
    const { id } = req.params
    const idx = db.data.invoices.findIndex(inv => inv.id === id)
    if (idx === -1) {
      return res.status(404).json({ error: 'Invoice not found.' })
    }

    const existing = db.data.invoices[idx]
    if (req.user.role !== 'super_admin' && existing.companyId !== req.user.companyId && existing.userId !== req.user.id) {
      return res.status(403).json({ error: 'Unauthorized to delete this invoice.' })
    }

    const inventory = prepareInvoiceInventoryRestore(existing)
    if (inventory.error) return res.status(409).json({ error: inventory.error })
    await db.removeInvoiceBundle(existing, inventory.productUpdates)

    return res.json({ message: 'Invoice deleted successfully!', products: inventory.productUpdates })
  } catch (err) {
    return res.status(503).json({ error: 'Invoice could not be deleted. Please try again when the database is available.' })
  }
}
