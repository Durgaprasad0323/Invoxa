export const INDUSTRY_PROFILES = [
  { id: 'standard', label: 'Standard (Default)', category: 'General' },
  { id: 'wholesale', label: 'Wholesale / Manufacturing / Logistics', category: 'Wholesale / Logistics' },
  { id: 'pharmacy', label: 'Pharmacy / Medical / Food (FMCG)', category: 'Pharmacy / Medical / Food' },
  { id: 'jewellery', label: 'Jewellery', category: 'Jewellery' },
  { id: 'construction', label: 'Construction / Interior / Contractors', category: 'Construction / Interior' },
  { id: 'hospitality', label: 'Hotels / Events / Rentals', category: 'Hotels / Events / Rentals' },
  { id: 'services', label: 'Freelancers / IT / Agencies / CA', category: 'Freelancers / IT / Agencies' }
]

export function resolveProductIndustry(product) {
  if (product?.industry && INDUSTRY_PROFILES.some(p => p.id === product.industry)) {
    return product.industry
  }
  const cat = String(product?.category || '').toLowerCase()
  if (/wholesale|logistic|freight|manufactur|distribut/.test(cat)) return 'wholesale'
  if (/pharma|medical|chemist|food|fmcg|clinic/.test(cat)) return 'pharmacy'
  if (/jewel|gold|silver|diamond/.test(cat)) return 'jewellery'
  if (/construct|interior|architect|contractor|build/.test(cat)) return 'construction'
  if (/hotel|event|rental|travel|hospitality/.test(cat)) return 'hospitality'
  if (/freelance|agency|consult|software|it|ca|legal|service/.test(cat)) return 'services'
  return 'standard'
}

export function buildItemSubtitle(item) {
  if (!item) return ''
  const parts = []
  if (item.batchNo) parts.push(`Batch: ${item.batchNo}`)
  if (item.expiryDate) parts.push(`Exp: ${item.expiryDate}`)
  if (item.mrp) parts.push(`MRP: ₹${Number(item.mrp).toLocaleString('en-IN')}`)
  if (item.purity) parts.push(`Purity: ${item.purity}`)
  if (item.grossWeight) parts.push(`Wt: ${item.grossWeight}g`)
  if (item.makingCharges) parts.push(`Making: ₹${Number(item.makingCharges).toLocaleString('en-IN')}`)
  if (item.itemSpec) parts.push(item.itemSpec)
  if (!parts.length && item.sub) return item.sub
  return parts.join(' · ')
}
