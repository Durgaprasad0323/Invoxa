const INVOICE_SOURCE_STORAGE_KEY = 'invoxa_invoice_creation_sources_v1'

const readInvoiceSources = () => {
  try {
    const value = JSON.parse(localStorage.getItem(INVOICE_SOURCE_STORAGE_KEY) || '{}')
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {}
  } catch {
    return {}
  }
}

export const getInvoiceCreationSource = invoice => {
  // Template Mixer invoices carry their template data with the saved record.
  // This is stronger evidence than the model's default `invoice-editor` value,
  // which can be present on older records created before source tracking.
  if (invoice?.templateId || invoice?.templateStyle) return 'template-mixer'

  const savedSources = readInvoiceSources()
  const sourceId = invoice?.id || invoice?._id
  const storedSource = sourceId ? savedSources[String(sourceId)] : null
  if (storedSource === 'template-mixer' || storedSource === 'invoice-editor') return storedSource

  const explicitSource = invoice?.creationSource
  if (explicitSource === 'template-mixer' || explicitSource === 'invoice-editor') return explicitSource

  // Before creation-source tracking was added, every saved invoice's Edit
  // action opened in Template & Mixers. Keep that behavior for records whose
  // origin cannot be recovered; newly saved invoices always carry a marker.
  return 'template-mixer'
}

export const rememberInvoiceCreationSource = (invoice, source) => {
  if (typeof window === 'undefined' || !invoice || !['template-mixer', 'invoice-editor'].includes(source)) return
  const keys = [invoice.id, invoice._id].filter(Boolean).map(String)
  if (!keys.length) return

  try {
    const savedSources = readInvoiceSources()
    keys.forEach(key => { savedSources[key] = source })
    localStorage.setItem(INVOICE_SOURCE_STORAGE_KEY, JSON.stringify(savedSources))
  } catch {
    // Source markers also travel on the invoice itself when backend storage supports them.
  }
}
