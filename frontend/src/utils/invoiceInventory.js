const isNonSaleDocument = invoice => ['quote', 'quotation', 'estimate'].includes(String(invoice?.docType || '').toLowerCase())
  || ['draft', 'void', 'voided', 'cancelled'].includes(String(invoice?.status || '').toLowerCase())

const getSavedConsumption = invoice => {
  if (!invoice?.inventorySynced || !invoice.inventoryProductQuantities || typeof invoice.inventoryProductQuantities !== 'object') return new Map()
  return new Map(Object.entries(invoice.inventoryProductQuantities).map(([id, quantity]) => [id, Number(quantity) || 0]))
}

const getTargetConsumption = (invoice, products, previousConsumption) => {
  const quantities = new Map()
  if (!invoice || isNonSaleDocument(invoice)) return { quantities }
  for (const item of invoice.items || []) {
    const id = String(item.productId || '')
    if (!id || !previousConsumption.has(id)) continue
    const product = products.find(candidate => String(candidate.id) === id)
    if (!product) {
      if (item.itemType === 'product' || previousConsumption.has(id)) {
        return { error: `The linked product for ${item.description || 'this invoice item'} could not be found. Refresh the catalog and try again.` }
      }
      continue
    }
    const itemType = item.itemType || product.itemType || (product.trackInventory ? 'product' : 'service')
    if (itemType !== 'product') continue
    const quantity = Number(item.quantity ?? item.qty)
    if (!Number.isFinite(quantity) || quantity <= 0) return { error: `Enter a product quantity greater than zero for ${item.description || product.name}.` }
    if (!product.trackInventory) {
      if (previousConsumption.has(id)) quantities.set(id, previousConsumption.get(id))
      continue
    }
    quantities.set(id, (quantities.get(id) || 0) + quantity)
  }
  return { quantities }
}

export const prepareLocalInvoiceInventory = (invoice, previousInvoice, products) => {
  const previousConsumption = getSavedConsumption(previousInvoice)
  const target = getTargetConsumption(invoice, products, previousConsumption)
  if (target.error) return target
  const nextConsumption = target.quantities
  const updates = []

  for (const id of new Set([...previousConsumption.keys(), ...nextConsumption.keys()])) {
    const delta = (nextConsumption.get(id) || 0) - (previousConsumption.get(id) || 0)
    if (!delta) continue
    const product = products.find(candidate => String(candidate.id) === id)
    if (!product) return { error: 'A linked inventory product could not be found. Refresh the invoice and try again.' }
    const previousStock = Number(product.stock) || 0
    const nextStock = previousStock - delta
    if (nextStock < -0.000001) {
      return { error: `Not enough ${product.name} in stock. Available: ${previousStock} ${product.unit || 'units'}.` }
    }
    const now = new Date().toISOString()
    updates.push({
      ...product,
      stock: Math.max(0, nextStock),
      stockMovements: [...(product.stockMovements || []), {
        id: `stock_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        quantity: Math.abs(delta),
        direction: delta > 0 ? 'remove' : 'add',
        reason: delta > 0 ? `Invoice issued · ${invoice.invoiceNumber || invoice.id}` : `Invoice quantity reduced · ${invoice.invoiceNumber || invoice.id}`,
        date: now,
        previousStock,
        newStock: Math.max(0, nextStock),
        sourceType: 'invoice',
        sourceId: invoice.id,
        sourceReference: invoice.invoiceNumber || invoice.id
      }]
    })
  }

  return {
    invoice: {
      ...invoice,
      inventorySynced: previousConsumption.size > 0,
      inventoryProductQuantities: Object.fromEntries(nextConsumption)
    },
    updates
  }
}

export const restoreLocalInvoiceInventory = (invoice, products) => {
  const consumed = getSavedConsumption(invoice)
  const updates = []
  for (const [id, quantity] of consumed) {
    if (!quantity) continue
    const product = products.find(candidate => String(candidate.id) === id)
    if (!product) return { error: 'A linked inventory product could not be found. Refresh and try again.' }
    const previousStock = Number(product.stock) || 0
    const newStock = previousStock + quantity
    const now = new Date().toISOString()
    updates.push({
      ...product,
      stock: newStock,
      stockMovements: [...(product.stockMovements || []), {
        id: `stock_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        quantity,
        direction: 'add',
        reason: `Invoice deleted · ${invoice.invoiceNumber || invoice.id}`,
        date: now,
        previousStock,
        newStock,
        sourceType: 'invoice-void',
        sourceId: invoice.id,
        sourceReference: invoice.invoiceNumber || invoice.id
      }]
    })
  }
  return { updates }
}
