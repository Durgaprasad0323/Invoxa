import { FORMATS, fmtOf } from './engineRenderer'

const productIndustries = new Set(['boutique', 'wholesale', 'mfg', 'kirana', 'pharmacy', 'jeweller'])
const standardMeta = new Set(['place of supply', 'reverse charge'])
const joinAddress = profile => [profile.address, profile.city, profile.state].filter(Boolean).join(', ')

export const joinTemplateAddress = address => [address.address, address.city, address.state].filter(Boolean).join(', ')
export function splitTemplateAddress(value) {
  const parts = String(value || '').split(',').map(part => part.trim()).filter(Boolean)
  if (parts.length >= 3) return { address: parts.slice(0, -2).join(', '), city: parts.at(-2), state: parts.at(-1) }
  if (parts.length === 2) return { address: '', city: parts[0], state: parts[1] }
  return { address: parts[0] || '', city: '', state: '' }
}

export const templateIndustryProfile = id => ({
  photo: 'services', ca: 'services', interior: 'construction', law: 'services', cater: 'hospitality',
  salon: 'services', boutique: 'standard', wholesale: 'wholesale', mfg: 'wholesale', it: 'services',
  agency: 'services', kirana: 'standard', build: 'construction', repair: 'construction', hotel: 'hospitality',
  coaching: 'services', pharmacy: 'pharmacy', jeweller: 'jewellery', transport: 'wholesale'
}[id] || 'standard')

export const emptyTemplateExtras = () => ({
  po: '', ship: '', eway: '', veh: '', siteName: '', workOrderNo: '', licenseNo: '',
  checkInDate: '', checkOutDate: '', guestCount: '', hallmarkNote: ''
})

export const emptyIndustryParty = () => ({ label: '', name: '', address: '', gstin: '', state: '' })

export function getTemplateStarterDetails(style, industryId, profile = {}) {
  const hasBusiness = Boolean(String(profile.name || '').trim())
  const format = fmtOf(style)
  const secondParty = FORMATS[style.id]?.parties?.[1]
  const meta = (FORMATS[style.id]?.meta || []).filter(([label]) => !standardMeta.has(String(label).toLowerCase())).map(([label, value]) => [label, value || ''])
  const items = format.rows.map(row => ({
    itemType: row.itemType || (row.hsn ? (/^99/.test(String(row.hsn)) ? 'service' : 'product')
      : (productIndustries.has(industryId) && !/charges|delivery|labou?r/i.test(row.desc || '') ? 'product' : 'service')),
    desc: row.desc || '', hsn: row.hsn || '', qty: row.qty ?? 1,
    sub: row.sub || '', rate: row.rate ?? 0, unit: row.unit || 'nos',
    gst: row.gst ?? style.gst ?? 18
  }))
  return {
    biz: hasBusiness ? profile.name : style.biz || '',
    city: hasBusiness ? joinAddress(profile) : style.city || '',
    sellerAddress: hasBusiness
      ? { address: profile.address || '', city: profile.city || '', state: profile.state || '' }
      : splitTemplateAddress(style.city),
    sellerContact: { phone: profile.phone || '', email: profile.email || '', pan: profile.pan || '', pincode: profile.pincode || '' },
    customerAddress: splitTemplateAddress(style.ccity),
    branch: profile.branch || '',
    industryType: templateIndustryProfile(industryId),
    gstin: hasBusiness ? profile.gstin || '' : style.gstin || '',
    sign: hasBusiness ? profile.authorizedSignatory || '' : style.sign || '',
    client: style.client || '', ccity: style.ccity || '', cg: style.cg || '',
    pos: style.pos || '', inter: !style.intra,
    bank: hasBusiness ? profile.bankName || '' : style.bank?.[0] || '',
    account: hasBusiness ? profile.accountNumber || '' : style.bank?.[1] || '',
    ifsc: hasBusiness ? profile.ifsc || '' : style.bank?.[2] || '',
    upi: hasBusiness ? profile.upiId || '' : style.upi || '',
    advance: 0, discount: 0, items,
    notes: Array.isArray(format.notes) ? format.notes.join('\n') : format.notes || '',
    meta,
    party: secondParty ? {
      label: secondParty.h || '', name: secondParty.n || '', address: secondParty.a || '',
      gstin: secondParty.g || '', state: secondParty.s || ''
    } : emptyIndustryParty(),
    extras: { ...emptyTemplateExtras(), ...(secondParty ? {} : { ship: style.ship || '' }) }
  }
}
