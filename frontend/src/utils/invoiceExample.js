// Example values are kept in the draft until the user chooses their own details.
// Clearing them preserves fields the user has already changed.
const exampleCustomer = {
  name: 'Example Customer',
  gstin: '27EXAMP1234F1Z0',
  address: '12 Example Street',
  city: 'Mumbai',
  state: 'Maharashtra',
  pincode: '400001',
  phone: '0000000000',
  email: 'customer@example.com'
}

const exampleBusiness = {
  name: 'Example Business',
  gstin: '27DEMOX1234F1Z0',
  address: '24 Example Road',
  city: 'Mumbai',
  state: 'Maharashtra',
  pincode: '400001',
  phone: '0000000000',
  email: 'billing@example.com'
}

const exampleBank = {
  bankName: 'Example Bank',
  accountNumber: 'Example account number',
  ifsc: 'Example IFSC',
  branch: 'Example branch'
}

const exampleItem = {
  itemType: 'product',
  description: 'Example product',
  hsnSac: '0000',
  quantity: 2,
  rate: 1500,
  taxRate: 18,
  unit: 'Pcs'
}

const missingFields = (current, examples) => Object.fromEntries(
  Object.entries(examples).filter(([key]) => !String(current?.[key] || '').trim())
)

export function addInvoiceExample(invoice) {
  const item = invoice.items?.[0]
  if (!item) return invoice

  const seller = missingFields(invoice.seller, exampleBusiness)
  const paymentDetails = missingFields(invoice.paymentDetails, exampleBank)
  const values = {
    client: exampleCustomer,
    ...(Object.keys(seller).length ? { seller: { ...invoice.seller, ...seller } } : {}),
    ...(Object.keys(paymentDetails).length ? { paymentDetails: { ...invoice.paymentDetails, ...paymentDetails } } : {}),
    ...(!invoice.notes ? { notes: 'Thank you for your business.' } : {}),
    ...(!invoice.terms ? { terms: 'Payment due within 15 days of the invoice date.' } : {})
  }
  return {
    ...invoice,
    ...values,
    items: [{ ...item, ...exampleItem }, ...invoice.items.slice(1)],
    exampleDetails: {
      values,
      original: Object.fromEntries(Object.keys(values).map(key => [key, invoice[key]])),
      itemId: item.id,
      originalItem: item
    }
  }
}

function restoreUnchanged(current, example, original) {
  if (typeof example !== 'object' || example === null) return current === example ? original : current
  const result = { ...(current || {}) }
  for (const [key, value] of Object.entries(example)) {
    if (result[key] === value) {
      if (original?.[key] === undefined) delete result[key]
      else result[key] = original[key]
    }
  }
  return result
}

export function removeInvoiceExample(invoice) {
  if (!invoice?.exampleDetails) return invoice
  const { exampleDetails, ...result } = invoice
  for (const [key, value] of Object.entries(exampleDetails.values)) {
    if (key === 'client' && invoice.customerId) continue
    result[key] = restoreUnchanged(result[key], value, exampleDetails.original[key])
  }
  result.items = (result.items || []).map(item => {
    if (item.id !== exampleDetails.itemId || item.productId) return item
    const cleaned = restoreUnchanged(item, exampleItem, exampleDetails.originalItem)
    if (item.description && item.description !== exampleItem.description) cleaned.itemType = item.itemType
    return cleaned
  })
  return result
}
