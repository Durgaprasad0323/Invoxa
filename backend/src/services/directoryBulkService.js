import { randomUUID } from 'crypto'
import { db } from '../config/db.js'

const text = value => String(value ?? '').trim()
const lower = value => text(value).toLowerCase()
const number = value => Number(text(value).replace(/,/g, ''))

function keysFor(kind, row, lookup = false) {
  if (kind === 'customers') {
    const keys = [
      row.gstin && 'gst:' + lower(row.gstin),
      row.email && 'email:' + lower(row.email),
      row.phone && 'phone:' + text(row.phone).replace(/\D/g, '')
    ].filter(Boolean)
    return lookup || !keys.length ? [...keys, 'name:' + lower(row.name)] : keys
  }
  const name = 'name:' + lower(row.itemType || (row.trackInventory ? 'product' : 'service')) + ':' + lower(row.name)
  const sku = row.sku && 'sku:' + lower(row.sku)
  return lookup || !sku ? [sku, name].filter(Boolean) : [sku]
}

function prepareRecord(kind, row, companyId) {
  if (!row || typeof row !== 'object' || !text(row.name)) throw new Error('Name is required.')
  const common = {
    id: (kind === 'customers' ? 'cust_' : 'prod_') + randomUUID(),
    companyId, name: text(row.name), createdAt: new Date().toISOString()
  }
  if (kind === 'customers') {
    const email = text(row.email)
    const gstin = text(row.gstin).toUpperCase()
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Invalid email address.')
    if (gstin && !/^[A-Z0-9]{15}$/.test(gstin)) throw new Error('GSTIN must have 15 characters.')
    return { ...common, email, gstin, phone: text(row.phone), address: text(row.address),
      city: text(row.city), state: text(row.state), pincode: text(row.pincode),
      creditPeriod: text(row.creditPeriod) || 'Due on receipt' }
  }
  const itemType = lower(row.itemType) || 'product'
  const price = number(row.price ?? row.rate)
  const taxRate = row.taxRate === '' || row.taxRate == null ? 18 : number(row.taxRate)
  const trackInventory = itemType === 'product' && row.trackInventory === true
  const stock = trackInventory ? number(row.stock || 0) : 0
  const minStock = trackInventory ? number(row.minStock || 0) : 0
  const buyPrice = itemType === 'product' ? number(row.buyPrice || 0) : 0
  if (!['product', 'service'].includes(itemType)) throw new Error('Type must be Product or Service.')
  if ((row.price ?? row.rate) == null || (row.price ?? row.rate) === '' || [price, taxRate, stock, minStock, buyPrice].some(value => !Number.isFinite(value) || value < 0) || taxRate > 100) {
    throw new Error('Enter valid price, GST and stock values.')
  }
  return { ...common, itemType, price, rate: price, taxRate, trackInventory, stock, minStock, buyPrice,
    sku: text(row.sku), hsnSac: text(row.hsnSac), category: text(row.category) || 'General',
    unit: text(row.unit) || (itemType === 'service' ? 'Job' : 'Pcs'), stockMovements: [] }
}

export const createDirectoryBulk = kind => async (req, res) => {
  try {
    const companyId = req.user.companyId
    const records = req.body?.records
    if (!companyId || !Array.isArray(records) || !records.length || records.length > 250) {
      return res.status(400).json({ error: 'Provide up to 250 records for your business.' })
    }
    const seen = new Set()
    for (const row of db.data[kind].filter(item => item.companyId === companyId)) {
      keysFor(kind, row, true).forEach(key => seen.add(key))
    }
    const created = [], skipped = []
    records.forEach((row, index) => {
      try {
        const record = prepareRecord(kind, row, companyId)
        if (keysFor(kind, record).some(key => seen.has(key))) {
          skipped.push({ index, reason: 'Duplicate record.' })
          return
        }
        keysFor(kind, record, true).forEach(key => seen.add(key))
        created.push(record)
      } catch (error) {
        skipped.push({ index, reason: error.message })
      }
    })
    if (created.length) await db.persistDirectoryEntries(kind, created)
    return res.status(201).json({ records: created, skipped })
  } catch (error) {
    console.error('Bulk directory save failed:', error.message)
    return res.status(500).json({ error: 'Could not save this batch. Please try again.' })
  }
}
