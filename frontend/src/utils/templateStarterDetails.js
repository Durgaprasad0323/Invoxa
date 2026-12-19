import { FORMATS } from './engineRenderer'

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
  const secondParty = FORMATS[style.id]?.parties?.[1]
  const meta = (FORMATS[style.id]?.meta || []).filter(([label]) => !standardMeta.has(String(label).toLowerCase())).map(([label]) => [label, ''])
  const items = [{ itemType: '', desc: '', hsn: '', qty: 1, sub: '', rate: 0, unit: 'nos', gst: 18 }]
  return {
    biz: profile.companyName || profile.name || '',
    city: joinAddress(profile),
    sellerAddress: { address: profile.address || '', city: profile.city || '', state: profile.state || '' },
    sellerContact: { phone: profile.phone || '', email: profile.email || '', pan: profile.pan || '', pincode: profile.pincode || '' },
    customerAddress: { address: '', city: '', state: '' },
    branch: profile.branch || '',
    industryType: templateIndustryProfile(industryId),
    gstin: profile.gstin || '', sign: profile.authorizedSignatory || '',
    client: '', ccity: '', cg: '', pos: '', inter: false,
    bank: profile.bankName || '', account: profile.accountNumber || '',
    ifsc: profile.ifsc || '', upi: profile.upiId || '',
    advance: 0, discount: 0, items,
    notes: '', meta,
    party: { ...emptyIndustryParty(), label: secondParty?.h || '' },
    extras: emptyTemplateExtras()
  }
}
