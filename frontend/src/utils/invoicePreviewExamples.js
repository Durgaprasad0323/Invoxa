// Display-only examples. The editor and saved documents always use the original invoice.
const hasDetails = value => Object.values(value || {}).some(entry => String(entry ?? '').trim())

export function buildExampleInvoicePreview(invoice) {
  if (!invoice) return invoice
  const seller = invoice.seller || {}
  const client = invoice.client || {}
  const payment = invoice.paymentDetails || {}
  const items = invoice.items || []
  const hasItems = items.some(item => String(item.description || item.name || '').trim() || item.productId)
  const firstItem = items[0] || {}
  const firstItemIsService = firstItem.itemType === 'service'
  return {
    ...invoice,
    seller: hasDetails(seller) ? seller : {
      name: 'Example Business', address: '24 Example Road', city: 'Mumbai',
      state: 'Maharashtra', pincode: '400001', gstin: 'Example GSTIN',
      phone: 'Example phone', email: 'billing@example.com'
    },
    client: hasDetails(client) ? client : {
      name: 'Example Customer', address: '12 Example Street', city: 'Mumbai',
      state: 'Maharashtra', pincode: '400001', gstin: 'Example GSTIN',
      phone: 'Example phone', email: 'customer@example.com'
    },
    paymentDetails: hasDetails(payment) ? payment : {
      bankName: 'Example Bank', accountNumber: 'Example account number',
      ifsc: 'Example IFSC', branch: 'Example branch'
    },
    items: !hasItems && items.length ? [{
      ...firstItem, itemType: firstItem.itemType || 'product',
      description: firstItemIsService ? 'Example service' : 'Example product',
      hsnSac: firstItem.hsnSac || '0000',
      quantity: Number(firstItem.quantity) > 1 ? firstItem.quantity : firstItemIsService ? 1 : 2,
      rate: Number(firstItem.rate) > 0 ? firstItem.rate : 1500,
      taxRate: firstItem.taxRate ?? 18,
      unit: firstItem.unit || (firstItemIsService ? 'job' : 'Pcs')
    }, ...items.slice(1)] : items,
    notes: invoice.notes || 'Thank you for your business.',
    terms: invoice.terms || 'Payment due within 15 days of the invoice date.'
  }
}

// The template engine uses a different shape from the invoice form.
export function buildExampleTemplatePreview(style, hideBank = false) {
  const hasItems = (style.items || []).some(item => String(item[0] || '').trim())
  const firstItem = style.items?.[0] || []
  const firstItemIsService = style.itemTypes?.[0] === 'service'
  const hasBuyer = Boolean(style.client || style.ccity || style.cg || style.clientPhone || style.clientEmail)
  const hasBank = Boolean(style.upi || style.qrImg || (style.bank || []).some(Boolean))
  const hasSeller = Boolean(style.biz || style.city || style.gstin || style.phone || style.email)
  return {
    ...style,
    biz: hasSeller ? style.biz : 'Example Business',
    city: hasSeller ? style.city : '24 Example Road, Mumbai, Maharashtra',
    gstin: style.gstin || 'Example GSTIN',
    phone: style.phone || 'Example phone',
    email: style.email || 'billing@example.com',
    client: hasBuyer ? style.client : 'Example Customer',
    ccity: hasBuyer ? style.ccity : '12 Example Street, Mumbai',
    cg: hasBuyer ? style.cg : 'Example GSTIN',
    ...(hasItems ? {} : {
      items: [[firstItemIsService ? 'Example service' : 'Example product', firstItem[1] || (firstItemIsService ? '998314' : '0000'), Number(firstItem[2]) > 1 ? firstItem[2] : firstItemIsService ? 1 : 2, Number(firstItem[3]) > 0 ? firstItem[3] : 1500, firstItem[4] || (firstItemIsService ? 'job' : 'Pcs'), firstItem[5] ?? 18]],
      itemTypes: [firstItemIsService ? 'service' : 'product'], itemSubtitles: ['']
    }),
    ...(hasBank || hideBank ? {} : {
      bank: ['Example Bank', 'Example account number', 'Example IFSC', 'Example branch'],
      showBankDetails: true
    }),
    notes: style.notes?.length ? style.notes : ['Thank you for your business.'],
    terms: style.terms || 'Payment due within 15 days of the invoice date.'
  }
}
