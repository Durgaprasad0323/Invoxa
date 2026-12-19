export const INDUSTRY_PROFILES = [
  { id: 'standard', label: 'Standard (Default)', category: 'General' },
  { id: 'wholesale', label: 'Wholesale / Manufacturing / Logistics', category: 'Wholesale / Logistics' },
  { id: 'pharmacy', label: 'Pharmacy / Medical / Food (FMCG)', category: 'Pharmacy / Medical / Food' },
  { id: 'jewellery', label: 'Jewellery', category: 'Jewellery' },
  { id: 'construction', label: 'Construction / Interior / Contractors', category: 'Construction / Interior' },
  { id: 'hospitality', label: 'Hotels / Events / Rentals', category: 'Hotels / Events / Rentals' },
  { id: 'services', label: 'Freelancers / IT / Agencies / CA', category: 'Freelancers / IT / Agencies' }
]

export const INDUSTRY_DETAIL_FIELDS = {
  wholesale: ['ship', 'eway', 'veh'],
  pharmacy: ['licenseNo'],
  jewellery: ['hallmarkNote'],
  construction: ['siteName', 'workOrderNo'],
  hospitality: ['checkInDate', 'checkOutDate', 'guestCount', 'licenseNo'],
  services: []
}

const INDUSTRY_META_RULES = [
  { industries: ['wholesale'], pattern: /e.?way bill|vehicle|\blr\b|transporter|route|consignment|consignor|consignee|weight\s*\/\s*packages|mode|ship to/i },
  { industries: ['pharmacy', 'hospitality'], pattern: /licen[cs]e|fssai/i },
  { industries: ['pharmacy'], pattern: /patient|prescrib|medicine|batch|expiry|\bmrp\b/i },
  { industries: ['construction'], pattern: /site|project|work order|ra bill|measurement book|\bstage\b/i },
  { industries: ['hospitality'], pattern: /check.?in|check.?out|guest|room|event|menu|booking/i },
  { industries: ['jewellery'], pattern: /hallmark|huid|gold rate|purity/i },
  { industries: ['services'], pattern: /engagement|matter ref|job card|work date|technician|warranty|client id|visit date|therapist|shoot date|deliverables|course|instalment|billing period|\bsow\b/i }
]

export function isIndustryDetailFieldActive(key, industryType) {
  return (INDUSTRY_DETAIL_FIELDS[industryType] || []).includes(key)
}

export function isIndustryMetaVisible(label, industryType) {
  const rule = INDUSTRY_META_RULES.find(candidate => candidate.pattern.test(String(label || '')))
  return !rule || rule.industries.includes(industryType)
}

export function isIndustryDetailMetaLabel(label) {
  return /e.?way bill|vehicle|\blr\b|ship to|site|project|work order|ra bill|licen[cs]e|fssai|check.?in|check.?out|guest|room|hallmark|huid/i.test(String(label || ''))
}

export function filterIndustryMeta(meta, industryType) {
  return Array.isArray(meta)
    ? meta.filter(entry => Array.isArray(entry) && isIndustryMetaVisible(entry[0], industryType))
    : []
}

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
