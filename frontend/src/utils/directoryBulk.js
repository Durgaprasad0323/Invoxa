export const DIRECTORY_FIELDS = {
  customers: [
    { key: 'name', label: 'Customer name', aliases: ['name', 'business name', 'company name'] },
    { key: 'phone', label: 'Phone', aliases: ['mobile', 'phone number', 'mobile number'] },
    { key: 'email', label: 'Email', aliases: ['email address'] },
    { key: 'gstin', label: 'GSTIN', aliases: ['gst number', 'gst no'] },
    { key: 'address', label: 'Address', aliases: ['billing address'] },
    { key: 'city', label: 'City' },
    { key: 'state', label: 'State' },
    { key: 'pincode', label: 'Pincode', aliases: ['pin code', 'postal code'] },
    { key: 'creditPeriod', label: 'Payment terms', aliases: ['credit period'] }
  ],
  products: [
    { key: 'name', label: 'Item name', aliases: ['name', 'product name', 'service name', 'description'] },
    { key: 'itemType', label: 'Type', aliases: ['item type', 'product or service'] },
    { key: 'sku', label: 'SKU', aliases: ['code', 'sku code'] },
    { key: 'hsnSac', label: 'HSN/SAC', aliases: ['hsn', 'sac', 'hsn code', 'sac code'] },
    { key: 'unit', label: 'Unit' },
    { key: 'rate', label: 'Selling price', aliases: ['price', 'rate', 'selling rate'] },
    { key: 'taxRate', label: 'GST rate', aliases: ['gst', 'gst percent', 'tax rate'] },
    { key: 'category', label: 'Category' },
    { key: 'trackInventory', label: 'Track stock', aliases: ['track inventory'] },
    { key: 'stock', label: 'Opening stock', aliases: ['stock', 'quantity'] },
    { key: 'minStock', label: 'Low stock alert', aliases: ['min stock'] },
    { key: 'buyPrice', label: 'Buy price', aliases: ['cost', 'cost price'] }
  ]
}

const text = value => String(value ?? '').trim()
const headingKey = value => text(value).toLowerCase().replace(/[^a-z0-9]/g, '')
const truthy = value => ['yes', 'true', '1', 'y'].includes(text(value).toLowerCase())
const number = value => Number(text(value).replace(/,/g, ''))

export const emptyDirectoryRow = kind => kind === 'customers'
  ? { name: '', phone: '', email: '', gstin: '', address: '', city: '', state: '', pincode: '', creditPeriod: 'Due on receipt' }
  : { name: '', itemType: 'product', sku: '', hsnSac: '', unit: 'Pcs', rate: '', taxRate: '18', category: 'General', trackInventory: false, stock: '0', minStock: '0', buyPrice: '0' }

export function normalizeDirectoryRow(kind, row) {
  if (kind === 'customers') {
    const result = Object.fromEntries(DIRECTORY_FIELDS.customers.map(({ key }) => [key, text(row[key])]))
    result.gstin = result.gstin.toUpperCase()
    result.creditPeriod ||= 'Due on receipt'
    return result
  }
  const itemType = text(row.itemType).toLowerCase() || 'product'
  const trackInventory = itemType === 'product' && truthy(row.trackInventory)
  return {
    name: text(row.name), itemType, sku: text(row.sku), hsnSac: text(row.hsnSac),
    unit: text(row.unit) || (itemType === 'service' ? 'Job' : 'Pcs'),
    rate: number(row.rate), price: number(row.rate), taxRate: text(row.taxRate) ? number(row.taxRate) : 18,
    category: text(row.category) || 'General', trackInventory,
    stock: trackInventory ? number(row.stock || 0) : 0,
    minStock: trackInventory ? number(row.minStock || 0) : 0,
    buyPrice: itemType === 'product' ? number(row.buyPrice || 0) : 0
  }
}

export function directoryRowError(kind, row) {
  const normalized = normalizeDirectoryRow(kind, row)
  if (!normalized.name) return 'Name is required.'
  if (kind === 'customers') {
    if (normalized.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized.email)) return 'Enter a valid email address.'
    if (normalized.gstin && !/^[A-Z0-9]{15}$/.test(normalized.gstin)) return 'GSTIN must have 15 characters.'
    return ''
  }
  if (!['product', 'service'].includes(normalized.itemType)) return 'Type must be Product or Service.'
  if (!text(row.rate) || !Number.isFinite(normalized.rate) || normalized.rate < 0) return 'Enter a valid selling price.'
  if (!Number.isFinite(normalized.taxRate) || normalized.taxRate < 0 || normalized.taxRate > 100) return 'Enter a valid GST rate.'
  if ([normalized.stock, normalized.minStock, normalized.buyPrice].some(value => !Number.isFinite(value) || value < 0)) return 'Stock and cost must be zero or more.'
  return ''
}

function directoryKeys(kind, row, lookup = false) {
  const lower = value => text(value).toLowerCase()
  if (kind === 'customers') {
    const keys = [
      row.gstin && 'gst:' + lower(row.gstin),
      row.email && 'email:' + lower(row.email),
      row.phone && 'phone:' + text(row.phone).replace(/\D/g, '')
    ].filter(Boolean)
    return lookup || !keys.length ? [...keys, 'name:' + lower(row.name)] : keys
  }
  const nameKey = 'name:' + lower(row.itemType || 'product') + ':' + lower(row.name)
  const skuKey = row.sku && 'sku:' + lower(row.sku)
  return lookup || !skuKey ? [skuKey, nameKey].filter(Boolean) : [skuKey]
}

export function reviewDirectoryRows(kind, rows, existing = []) {
  const seen = new Set()
  existing.forEach(row => directoryKeys(kind, row, true).forEach(key => seen.add(key)))
  return rows.map(entry => {
    const error = directoryRowError(kind, entry.values)
    if (error) return { ...entry, status: 'error', message: error }
    const values = normalizeDirectoryRow(kind, entry.values)
    const keys = directoryKeys(kind, values)
    if (keys.some(key => seen.has(key))) return { ...entry, status: 'duplicate', message: 'Matches an existing or earlier row.' }
    directoryKeys(kind, values, true).forEach(key => seen.add(key))
    return { ...entry, status: 'ready', valuesToSave: values, message: 'Ready' }
  })
}

function parseCsv(content) {
  const source = content.replace(/^\uFEFF/, '')
  const firstLine = source.split(/\r?\n/, 1)[0]
  const delimiter = [',', ';', '\t'].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0]
  const rows = []
  let row = [], field = '', quoted = false
  for (let index = 0; index < source.length; index++) {
    const char = source[index]
    if (char === '"') {
      if (quoted && source[index + 1] === '"') { field += '"'; index++ }
      else quoted = !quoted
    } else if (!quoted && char === delimiter) { row.push(field); field = '' }
    else if (!quoted && (char === '\n' || char === '\r')) {
      row.push(field); rows.push(row); row = []; field = ''
      if (char === '\r' && source[index + 1] === '\n') index++
    } else field += char
  }
  if (quoted) throw new Error('The CSV has an unfinished quoted value.')
  if (field || row.length) { row.push(field); rows.push(row) }
  return rows
}

export async function readDirectoryFile(kind, file) {
  const extension = file.name.split('.').pop().toLowerCase()
  if (!['csv', 'xlsx'].includes(extension)) throw new Error('Choose an Excel .xlsx or .csv file.')
  if (file.size > 15 * 1024 * 1024) throw new Error('Choose a file smaller than 15 MB.')
  const matrix = extension === 'csv'
    ? parseCsv(await file.text())
    : await (await import('read-excel-file/browser')).readSheet(file)
  if (!matrix.length) throw new Error('The file is empty.')
  const fields = DIRECTORY_FIELDS[kind]
  const headers = matrix[0].map(headingKey)
  const indexes = fields.map(field => ({
    key: field.key,
    index: headers.findIndex(header => [field.key, field.label, ...(field.aliases || [])].map(headingKey).includes(header))
  }))
  if (indexes.find(field => field.key === 'name').index < 0) throw new Error('The first row must include the name column. Download the template for the expected headings.')
  const rows = matrix.slice(1).filter(row => row.some(value => text(value))).map(row => {
    const values = emptyDirectoryRow(kind)
    indexes.forEach(({ key, index }) => {
      if (index >= 0) values[key] = key === 'trackInventory' ? truthy(row[index]) : text(row[index])
    })
    if (kind === 'products' && text(values.itemType).toLowerCase() === 'service') {
      const unitColumn = indexes.find(field => field.key === 'unit').index
      if (unitColumn < 0 || !text(row[unitColumn])) values.unit = 'Job'
    }
    return values
  })
  if (!rows.length) throw new Error('The file has no data rows.')
  if (rows.length > 10000) throw new Error('Import up to 10,000 rows at a time.')
  return rows
}

export async function downloadDirectoryTemplate(kind, format) {
  const fields = DIRECTORY_FIELDS[kind]
  const headings = fields.map(field => field.label)
  let blob
  if (format === 'xlsx') {
    const { default: writeExcelFile } = await import('write-excel-file/browser')
    blob = await writeExcelFile([
      { sheet: kind === 'customers' ? 'Customers' : 'Products', data: [headings], columns: headings.map(() => ({ width: 20 })) },
      { sheet: 'Instructions', data: [
        ['Enter one record per row on the first sheet. Keep the column headings.'],
        ['Name is required. For products and services, enter Product or Service and a selling price.'],
        ['Use Yes or No for Track stock. Leave optional fields blank when they do not apply.'],
        ['Enter phone numbers, GSTINs, pincodes and codes as text.']
      ] }
    ]).toBlob()
  } else {
    blob = new Blob([headings.join(',') + '\r\n'], { type: 'text/csv;charset=utf-8' })
  }
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = kind + '-template.' + format
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
