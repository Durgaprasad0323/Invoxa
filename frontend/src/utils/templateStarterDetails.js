import { FORMATS, fmtOf } from './engineRenderer'

const productIndustries = new Set(['boutique', 'wholesale', 'mfg', 'kirana', 'pharmacy', 'jeweller'])
const standardMeta = new Set(['place of supply', 'reverse charge'])
const joinAddress = profile => [profile.address, profile.city, profile.state].filter(Boolean).join(', ')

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
