import React, { useState, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import {
  STYLES,
  FORMATS,
  INDUSTRIES,
  LAYOUTS,
  ARTS,
  OCCS,
  OUTS,
  LVLS,
  SIZES,
  TABLES,
  PAPERS,
  STAMPS,
  SIGS,
  QRS,
  MSGS,
  PAL_FAM,
  FONTPAIRS,
  LANGS,
  palFrom,
  fmtOf,
  render,
  msgDefault,
  INVOICE_RENDER_VERSION,
  getGstStateCode
} from '../utils/engineRenderer'
import { addFreeInvoiceWatermark } from '../utils/invoiceWatermark'
import { sanitizeInvoiceHtml } from '../utils/sanitizeInvoiceHtml'
import { loadHtml2Pdf } from '../utils/pdfGenerator'
import Icon from './ui/Icon'
import { calculateInvoiceTotals, formatINR } from '../utils/calculations'
import { allocateCustomerCredits, getAvailableCustomerCredits, sumAvailableCustomerCredits } from '../utils/customerCredits'
import { buildItemSubtitle, INDUSTRY_DETAIL_FIELDS, filterIndustryMeta, isIndustryDetailFieldActive, isIndustryMetaVisible } from '../utils/industryProfiles'
import { emptyIndustryParty, emptyTemplateExtras, getTemplateStarterDetails, joinTemplateAddress, splitTemplateAddress, templateIndustryProfile } from '../utils/templateStarterDetails'
import { INDUSTRY_PROFILES } from '../utils/industryProfiles'
import BillingUnitSelect from './BillingUnitSelect'
import '../templateEngine.css'

const getCustomizerItems = (style) => fmtOf(style).rows.map(row => ({
  desc: row.desc || 'Item',
  hsn: row.hsn || '',
  qty: row.qty ?? 1,
  sub: row.sub || '',
  rate: row.rate || 0,
  unit: row.unit || 'nos',
  gst: row.gst !== undefined ? row.gst : (style.gst || 18)
}))
const localDateValue = () => {
  const date = new Date()
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset())
  return date.toISOString().slice(0, 10)
}
const customerDueDate = (dateValue, creditPeriod) => {
  const date = new Date((dateValue || localDateValue()) + 'T12:00:00')
  if (Number.isNaN(date.getTime())) return dateValue || localDateValue()
  date.setDate(date.getDate() + Number(String(creditPeriod || '').match(/^\d+/)?.[0] || 0))
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}
const makeMixerPaymentId = () => `invpay_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
const templateExtraLabels = {
  ship: 'Ship to', eway: 'E-way bill', veh: 'Vehicle / LR', siteName: 'Site / Project',
  workOrderNo: 'Work order', licenseNo: 'License / FSSAI', checkInDate: 'Check-in',
  checkOutDate: 'Check-out', guestCount: 'Guests / Rooms', hallmarkNote: 'Hallmark / HUID'
}
const industryFieldKeys = INDUSTRY_DETAIL_FIELDS
const industryMetaMatchesField = (label, key) => ({
  eway: /e.?way bill/i, veh: /vehicle|\bLR\b/i, siteName: /site|project/i,
  workOrderNo: /work order|ra bill/i, licenseNo: /licen[cs]e/i,
  checkInDate: /check.?in/i, checkOutDate: /check.?out/i, guestCount: /guest|room/i,
  hallmarkNote: /hallmark|huid/i, ship: /ship to/i
}[key]?.test(String(label || '')))
const itemExtraKeys = ['batchNo', 'expiryDate', 'mrp', 'purity', 'grossWeight', 'makingCharges', 'itemSpec']
const emptyBusinessProfile = {}
const mixerSteps = [
  { key: 'items', title: 'Products & Services', icon: 'receipt' },
  { key: 'customer', title: 'Billed To (Customer)', icon: 'users' },
  { key: 'document', title: 'Invoice / Quotation Details', icon: 'fileText' },
  { key: 'seller', title: 'Billed By (Your Business)', icon: 'building' },
  { key: 'payment', title: 'Bank & UPI Payment', icon: 'settings' },
  { key: 'branding', title: 'Branding, Seal & Sign', icon: 'image', optional: 'branding' },
  { key: 'notes', title: 'Notes & Terms', icon: 'fileText', optional: 'notesTerms' }
]
const renderIndustryTemplateExample = (industry, style) => {
  const namedPalette = industry.pal
    ? Object.values(PAL_FAM).flatMap(palettes => palettes).find(palette => palette[0] === industry.pal)
    : null
  const fontPairIndex = industry.fp
    ? FONTPAIRS.findIndex(fontPair => fontPair.fd === industry.fp[0] && fontPair.fb === industry.fp[1])
    : -1
  return sanitizeInvoiceHtml(render(
    { ...style, industryId: industry.id, industryType: templateIndustryProfile(industry.id) },
    {
      l: industry.l || 'band', out: 'a4', lvl: industry.lvl || '1', size: 1,
      pal: namedPalette ? palFrom(namedPalette[1], namedPalette[2]) : null,
      fp: fontPairIndex >= 0 ? String(fontPairIndex) : '',
      lang: industry.lang || style.lang || 'en', tb: industry.tb || 'clean',
      cols: industry.cols || {}, stamp: industry.stamp ?? style.stamp ?? 'brand',
      sig: style.sig || 'script', sigImg: style.sigImg || null,
      qr: industry.qr || style.qr || 'classic', qrImg: style.qrImg || null,
      reviewQrImg: style.reviewQrImg || null,
      msg: industry.msg || style.msg || 'none', art: industry.art || style.art || 'none',
      occ: industry.occ || style.occ || 'none', seal: true, status: 'sent',
      showUpiQrPlaceholder: true, showReviewQrPlaceholder: true
    }
  ))
}
function MixerFormStep({ step, number, expanded, onToggle, onContinue, continueLabel, children }) {
  return (
    <section id={'mixer-fill-' + step.key} className="form-card accordion-card mixer-form-step" data-preview-section={step.key === 'branding' ? 'seller' : step.key === 'notes' ? 'payment' : step.key}>
      <button type="button" className="accordion-card-header" aria-expanded={expanded} onClick={onToggle}>
        <h4 className="card-title"><span className="accordion-step">{String(number).padStart(2, '0')}</span><Icon name={step.icon} size={16} /> {step.title}</h4>
        <span className={'accordion-chevron ' + (expanded ? 'is-open' : '')} aria-hidden="true">›</span>
      </button>
      {expanded && <div className="accordion-card-body">
        {children}
        <div className="invoice-step-actions mixer-step-actions">
          <button type="button" className="chip cuPri" onClick={onContinue}>
            {continueLabel} <Icon name="arrowRight" size={14} />
          </button>
        </div>
      </div>}
    </section>
  )
}
const updateStarterValue = (setter, previous, next, force = false) => {
  setter(current => force || JSON.stringify(current) === JSON.stringify(previous) ? next : current)
}

export default function TemplateMixer({
  invoiceToEdit,
  showPreviewExamples = !invoiceToEdit,
  onClearEditInvoice,
  onSaveInvoice,
  onStyleChange,
  onNavigateToInvoices,
  isPro = false,
  onUpgrade,
  businessProfile = emptyBusinessProfile,
  customers = [],
  products = [],
  invoices = [],
  creditNotes = [],
  initialIndustry = 'interior'
}) {
  const initialIndObj = INDUSTRIES.find(x => x.id === initialIndustry) || INDUSTRIES[0]
  const initialStyleObj = STYLES.find(x => x.id === (initialIndObj?.s || 'studio')) || STYLES[0]
  const initialDetails = getTemplateStarterDetails(initialStyleObj, initialIndObj.id, businessProfile)
  const starterDetailsRef = useRef(initialDetails)
  const industryMetaDrafts = useRef(new Map())
  const industryPartyDrafts = useRef(new Map())
  const industryContentDrafts = useRef(new Map())
  const initialNamedPalette = initialIndObj?.pal
    ? Object.entries(PAL_FAM).flatMap(([family, palettes]) => palettes.map(palette => ({ family, palette }))).find(({ palette }) => palette[0] === initialIndObj.pal)
    : null
  const initialFontPairIndex = initialIndObj?.fp
    ? FONTPAIRS.findIndex(fontPair => fontPair.fd === initialIndObj.fp[0] && fontPair.fb === initialIndObj.fp[1])
    : -1

  const [activeTab, setActiveTab] = useState('start')
  const [showTemplateGallery, setShowTemplateGallery] = useState(() => !invoiceToEdit)
  const [showTemplatePreview, setShowTemplatePreview] = useState(false)
  const [mobileMixerTab, setMobileMixerTab] = useState('controls') // 'controls' | 'stage'
  const [activePreviewHighlight, setActivePreviewHighlight] = useState({ section: '', itemIndex: null })

  const handleTemplatePreviewFocus = event => {
    const field = event.target.closest('[data-preview-section]')
    if (!field) return
    setActivePreviewHighlight({
      section: field.dataset.previewSection,
      itemIndex: field.dataset.previewItemIndex === undefined ? null : Number(field.dataset.previewItemIndex)
    })
  }
  
  // Mixer State
  const [currentStyleId, setCurrentStyleId] = useState(initialStyleObj.id)
  const [currentIndustryId, setCurrentIndustryId] = useState(initialIndObj.id)
  const [industryStarterHasBeenApplied, setIndustryStarterHasBeenApplied] = useState(false)
  const [layout, setLayout] = useState(initialIndObj.l || 'band')
  const [output, setOutput] = useState('a4')
  const [detailLevel, setDetailLevel] = useState(initialIndObj.lvl || '1')
  const [invoiceCopy, setInvoiceCopy] = useState('0')
  const [textSize, setTextSize] = useState('1')
  
  const [palFamily, setPalFamily] = useState(initialNamedPalette?.family || 'Indian heritage')
  const [activePalette, setActivePalette] = useState(() => initialNamedPalette ? palFrom(initialNamedPalette.palette[1], initialNamedPalette.palette[2]) : null)
  const [paletteName, setPaletteName] = useState(initialNamedPalette?.palette[0] || null)
  const [paperFinish, setPaperFinish] = useState('white')
  const [paperColor, setPaperColor] = useState(null)
  
  const [fontPairIdx, setFontPairIdx] = useState(initialFontPairIndex >= 0 ? String(initialFontPairIndex) : '')
  const [selectedLang, setSelectedLang] = useState(initialIndObj.lang || initialStyleObj.lang || 'en')
  
  const [tableStyle, setTableStyle] = useState(initialIndObj.tb || 'clean')
  const [colRenames, setColRenames] = useState({ ...(initialIndObj.cols || {}) })
  
  const [stampStyle, setStampStyle] = useState(initialIndObj.stamp || 'brand')
  const [sigType, setSigType] = useState('script')
  const [sigImgData, setSigImgData] = useState(null)
  const [qrStyle, setQrStyle] = useState(initialIndObj.qr || 'classic')
  const [footerMsgType, setFooterMsgType] = useState(initialIndObj.msg || 'none')
  const [footerCustomMsg, setFooterCustomMsg] = useState('')
  
  const [brandArt, setBrandArt] = useState(initialIndObj.art || initialStyleObj.art || 'none')
  const [artVariation, setArtVariation] = useState(0)
  const [festiveOcc, setFestiveOcc] = useState(initialIndObj.occ || initialStyleObj.occ || 'none')
  const [verifiedSeal, setVerifiedSeal] = useState(true)
  
  const [logoImgUrl, setLogoImgUrl] = useState(null)
  const [upiQrUrl, setUpiQrUrl] = useState(() => invoiceToEdit?.paymentDetails?.upiQrUrl || invoiceToEdit?.upiQrUrl || (businessProfile.upiQrUrl !== undefined ? businessProfile.upiQrUrl || null : invoiceToEdit?.templateStyle?.qrImg || null))
  const [reviewQrUrl, setReviewQrUrl] = useState(() => invoiceToEdit?.reviewQrUrl || invoiceToEdit?.templateStyle?.reviewQrImg || null)
  const [logoPalettes, setLogoPalettes] = useState([])
  const [baseStarterName, setBaseStarterName] = useState(`${initialIndObj.name.split('/')[0].trim()} starter`)
  
  // Customizer Modal State - keep closed until user explicitly clicks Fill Details
  const [modalOpen, setModalOpen] = useState(false)
  const [fillStep, setFillStep] = useState('items')
  const [fillStepError, setFillStepError] = useState('')
  const [cuDocType, setCuDocType] = useState('invoice')
  const [cuQuoteStatus, setCuQuoteStatus] = useState(invoiceToEdit?.status || 'Draft')
  const [cuBiz, setCuBiz] = useState(initialDetails.biz)
  const [cuCity, setCuCity] = useState(initialDetails.city)
  const [cuSellerAddress, setCuSellerAddress] = useState(initialDetails.sellerAddress)
  const [cuSellerContact, setCuSellerContact] = useState(initialDetails.sellerContact)
  const [cuClientAddress, setCuClientAddress] = useState(initialDetails.customerAddress)
  const [cuBranch, setCuBranch] = useState(initialDetails.branch)
  const [cuIndustryType, setCuIndustryType] = useState(initialDetails.industryType)
  const [cuCreditApplied, setCuCreditApplied] = useState(Number(invoiceToEdit?.customerCreditApplied) || 0)
  const [cuGstin, setCuGstin] = useState(initialDetails.gstin)
  const [cuSign, setCuSign] = useState(initialDetails.sign)
  const [cuClient, setCuClient] = useState(initialDetails.client)
  const [cuCustomerId, setCuCustomerId] = useState('')
  const [cuCcity, setCuCcity] = useState(initialDetails.ccity)
  const [cuCg, setCuCg] = useState(initialDetails.cg)
  const [cuClientPhone, setCuClientPhone] = useState('')
  const [cuClientEmail, setCuClientEmail] = useState('')
  const [cuClientPincode, setCuClientPincode] = useState('')
  const [cuPos, setCuPos] = useState(initialDetails.pos)
  const [cuInter, setCuInter] = useState(initialDetails.inter)
  const [cuRcm, setCuRcm] = useState(Boolean(invoiceToEdit?.rcm))
  const [cuNo, setCuNo] = useState(`INV-2026-${String(100 + (initialStyleObj.id ? initialStyleObj.id.length * 17 : 34) + (initialIndObj.l ? initialIndObj.l.length * 7 : 28)).padStart(4, '0')}`)
  const [cuDate, setCuDate] = useState(() => new Date().toISOString().split('T')[0])
  const [cuDue, setCuDue] = useState(() => new Date(Date.now() + 15 * 86400000).toISOString().split('T')[0])
  const [cuPaymentAmount, setCuPaymentAmount] = useState('')
  const [cuPaymentDate, setCuPaymentDate] = useState(localDateValue())
  const [cuPaymentMethod, setCuPaymentMethod] = useState('Bank Transfer')
  const [cuBank, setCuBank] = useState(initialDetails.bank)
  const [cuAc, setCuAc] = useState(initialDetails.account)
  const [cuIfsc, setCuIfsc] = useState(initialDetails.ifsc)
  const [cuUpi, setCuUpi] = useState(initialDetails.upi)
  const [cuItems, setCuItems] = useState(initialDetails.items)
  const [cuAdv, setCuAdv] = useState(invoiceToEdit?.advancePaid ?? initialDetails.advance)
  const [cuDiscount, setCuDiscount] = useState(invoiceToEdit?.discountRate ?? initialDetails.discount)
  const [cuIndustryMeta, setCuIndustryMeta] = useState(initialDetails.meta)
  const [cuIndustryParty, setCuIndustryParty] = useState(initialDetails.party)
  const [cuExtras, setCuExtras] = useState(initialDetails.extras)
  const [hiddenSections, setHiddenSections] = useState(() => invoiceToEdit?.hiddenSections || {})
  const visibleMixerSteps = mixerSteps.filter(step => !step.optional || !hiddenSections[step.optional])
  const goToMixerStep = key => {
    setFillStep(key)
    requestAnimationFrame(() => document.getElementById('mixer-fill-' + key)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }))
  }
  const getMixerItemError = () => !cuItems.length
    ? 'Add at least one product or service.'
    : cuItems.some(item => !item.itemType) ? 'Choose Product or Service for every item.'
      : cuItems.some(item => !String(item.desc || '').trim()) ? 'Enter a name or description for every item.' : ''
  const continueFromMixerStep = key => {
    if (key === 'items') {
      const error = getMixerItemError()
      setFillStepError(error)
      if (error) return
    }
    const index = visibleMixerSteps.findIndex(step => step.key === key)
    const nextStep = visibleMixerSteps[index + 1]
    if (nextStep) goToMixerStep(nextStep.key)
    else document.querySelector('.cuBd-live-preview')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
  }
  const renderMixerStep = (key, content) => {
    const index = visibleMixerSteps.findIndex(step => step.key === key)
    if (index < 0) return null
    const step = visibleMixerSteps[index]
    const nextStep = visibleMixerSteps[index + 1]
    return <MixerFormStep step={step} number={index + 1} expanded={fillStep === key}
      onToggle={() => setFillStep(current => current === key ? '' : key)}
      onContinue={() => continueFromMixerStep(key)}
      continueLabel={`Continue to ${nextStep?.title || 'invoice preview'}`}>{content}</MixerFormStep>
  }
  const handleMixerIndustryTypeChange = industryType => {
    const itemFieldsByIndustry = {
      pharmacy: ['batchNo', 'expiryDate', 'mrp'],
      jewellery: ['purity', 'grossWeight', 'makingCharges'],
      wholesale: ['itemSpec'],
      construction: ['itemSpec'],
      hospitality: ['itemSpec']
    }
    const allowedItemFields = itemFieldsByIndustry[industryType] || []
    setCuIndustryType(industryType)
    setCuItems(previous => previous.map(item => {
      const updated = { ...item, industry: industryType }
      ;['batchNo', 'expiryDate', 'mrp', 'purity', 'grossWeight', 'makingCharges', 'itemSpec'].forEach(key => {
        if (!allowedItemFields.includes(key)) updated[key] = ''
      })
      return updated
    }))
    setCustomPreviewHtml(null)
  }
  const changeSellerAddress = (key, value) => {
    const address = { ...cuSellerAddress, [key]: value }
    setCuSellerAddress(address)
    setCuCity(joinTemplateAddress(address))
    if (key === 'state' && value && cuClientAddress.state) setCuInter(value.trim().toLowerCase() !== cuClientAddress.state.trim().toLowerCase())
  }
  const changeClientAddress = (key, value) => {
    const address = { ...cuClientAddress, [key]: value }
    setCuCustomerId('')
    setCuCreditApplied(0)
    setCuClientAddress(address)
    setCuCcity(joinTemplateAddress(address))
    if (key === 'state') {
      setCuPos(value)
      if (value && cuSellerAddress.state) setCuInter(value.trim().toLowerCase() !== cuSellerAddress.state.trim().toLowerCase())
    }
  }
  const MIXER_OPTIONAL_SECTIONS = [
    { key: 'branding', label: 'Branding & Signature' },
    { key: 'customerDetails', label: 'Customer Address & GSTIN' },
    { key: 'bankUpi', label: 'Bank & UPI Details' },
    { key: 'notesTerms', label: 'Notes & Declarations' }
  ]
  const toggleMixerSection = (sectionKey, shouldHide) => {
    setHiddenSections(prev => ({ ...prev, [sectionKey]: shouldHide }))
    setCustomPreviewHtml(null)
  }
  const [customPreviewHtml, setCustomPreviewHtml] = useState(null)
  const [zoomMode, setZoomMode] = useState('fit')
  const [cuNotes, setCuNotes] = useState(initialDetails.notes)
  const [cuTerms, setCuTerms] = useState(invoiceToEdit?.terms || '')

  const applyStarterFields = (next, previous, force = false, keepCustomer = false) => {
    keepCustomer ||= !force && (
      cuClient !== previous.client || cuCcity !== previous.ccity || cuCg !== previous.cg ||
      cuPos !== previous.pos || cuInter !== previous.inter ||
      JSON.stringify(cuClientAddress) !== JSON.stringify(previous.customerAddress) || Boolean(cuClientPhone || cuClientEmail || cuClientPincode || cuCreditApplied)
    )
    const setters = {
      biz: setCuBiz, city: setCuCity, sellerAddress: setCuSellerAddress, sellerContact: setCuSellerContact,
      branch: setCuBranch, gstin: setCuGstin, sign: setCuSign,
      bank: setCuBank, account: setCuAc, ifsc: setCuIfsc, upi: setCuUpi,
      advance: setCuAdv, discount: setCuDiscount, items: setCuItems, notes: setCuNotes
    }
    if (!keepCustomer) Object.assign(setters, {
      client: setCuClient, ccity: setCuCcity, customerAddress: setCuClientAddress, cg: setCuCg, pos: setCuPos, inter: setCuInter
    })
    Object.entries(setters).forEach(([key, setter]) => updateStarterValue(setter, previous[key], next[key], force))
    setCuExtras(current => Object.fromEntries(Object.keys(next.extras).map(key => [
      key, force || current[key] === previous.extras[key] ? next.extras[key] : current[key]
    ])))
    if (force) {
      setCuIndustryType(next.industryType)
      setCuCreditApplied(0)
      setCuCustomerId('')
      setCuClientPhone('')
      setCuClientEmail('')
      setCuClientPincode('')
      setCuPaymentAmount('')
      setCuTerms('')
    }
  }
  const [pdfGenerating, setPdfGenerating] = useState(false)
  const [saveSuccessToast, setSaveSuccessToast] = useState(null)
  const [isSaving, setIsSaving] = useState(false)
  const invoiceToEditId = invoiceToEdit?.id || invoiceToEdit?._id || invoiceToEdit?.invoiceNumber || (invoiceToEdit ? 'unsaved' : null)
  const invoiceSourceRef = useRef(invoiceToEditId)
  const loadedInvoiceRef = useRef(null)
  const [savedInvoiceOverride, setSavedInvoiceOverride] = useState(null)
  const [examplesEnabled, setExamplesEnabled] = useState(showPreviewExamples)

  const requestWatermarkUpgrade = () => onUpgrade?.('pro')
  const handleMixerDocumentTypeChange = (nextType) => {
    setCuDocType(nextType)
    if (nextType === 'quote' && !['Draft', 'Sent', 'Accepted', 'Rejected', 'Converted'].includes(cuQuoteStatus)) setCuQuoteStatus('Draft')
    setCuNo(currentNumber => {
      const prefix = { invoice: 'INV', quote: 'QT' }[nextType]
      return /^(INV|QT|EST)(-\d{4}-.*)$/i.test(currentNumber)
        ? currentNumber.replace(/^(INV|QT|EST)/i, prefix)
        : currentNumber
    })
    setCustomPreviewHtml(null)
  }

  const handleMixerSelectCustomer = customerId => {
    const customer = customers.find(item => String(item.id) === String(customerId))
    setCuCustomerId(customer?.id || '')
    setCuCreditApplied(0)
    if (!customer) {
      setCustomPreviewHtml(null)
      return
    }
    setCuClient(customer.name || customer.companyName || '')
    setCuCcity([customer.address, customer.city, customer.state].filter(Boolean).join(', '))
    setCuClientAddress({ address: customer.address || '', city: customer.city || '', state: customer.state || '' })
    setCuCg(customer.gstin || '')
    setCuPos(customer.state || '')
    setCuClientPhone(customer.phone || '')
    setCuClientEmail(customer.email || '')
    setCuClientPincode(customer.pincode || '')
    if (cuDocType === 'invoice') setCuDue(customerDueDate(cuDate, customer.creditPeriod))
    const businessState = String(cuSellerAddress.state || '').trim().toLowerCase()
    const customerState = String(customer.state || '').trim().toLowerCase()
    if (businessState && customerState) setCuInter(businessState !== customerState)
    setCustomPreviewHtml(null)
  }

  const handleMixerSelectProduct = (index, productId) => {
    const product = products.find(item => String(item.id) === String(productId))
    setCuItems(previous => previous.map((item, itemIndex) => {
      if (itemIndex !== index) return item
      if (!product) return { ...item, productId: '', itemType: 'service', qty: 1 }
      const itemType = product.itemType || (product.trackInventory ? 'product' : 'service')
      return {
        ...item,
        productId: product.id,
        itemType,
        desc: product.name || product.description || '',
        hsn: product.hsnSac || product.hsn || '',
        sub: product.sub || '',
        industry: product.industry || 'standard',
        batchNo: product.batchNo || '',
        expiryDate: product.expiryDate || '',
        mrp: product.mrp || '',
        purity: product.purity || '',
        grossWeight: product.grossWeight || '',
        makingCharges: product.makingCharges || '',
        itemSpec: product.itemSpec || '',
        unit: product.unit || item.unit || 'nos',
        rate: Number(product.rate ?? product.price ?? 0),
        gst: Number(product.taxRate ?? 18),
        qty: itemType === 'product' ? Number(item.qty) || 1 : 1
      }
    }))
    setCustomPreviewHtml(null)
  }

  const updateMixerItem = (index, field, value) => {
    setCuItems(previous => previous.map((item, itemIndex) => itemIndex === index ? { ...item, [field]: value } : item))
    setCustomPreviewHtml(null)
  }

  const isMixerProductLine = item => {
    if (item.itemType) return item.itemType === 'product'
    const product = products.find(candidate => String(candidate.id) === String(item.productId))
    return Boolean(product && (product.itemType === 'product' || product.trackInventory))
  }

  // Direct refs for fluid, non-blocking inline editing that never loses mobile keypad focus
  const isTypingInlineRef = useRef(false)
  const splitPreviewRef = useRef(null)
  const historyDebounceRef = useRef(null)

  // Synchronize customizer state when invoiceToEdit is provided
  useEffect(() => {
    const invoiceSourceId = invoiceToEditId
    const sourceChanged = invoiceSourceRef.current !== invoiceSourceId
    if (invoiceSourceRef.current !== invoiceSourceId) {
      invoiceSourceRef.current = invoiceSourceId
      setIndustryStarterHasBeenApplied(Boolean(invoiceToEdit?.templateStyle?.preserveTemplateMeta))
      setSavedInvoiceOverride(null)
      setCuPaymentAmount('')
      setCuPaymentDate(localDateValue())
      setCuPaymentMethod('Bank Transfer')
    }

    if (invoiceToEdit) {
      if (loadedInvoiceRef.current === invoiceSourceId) return
      loadedInvoiceRef.current = invoiceSourceId
      const inv = invoiceToEdit
      const s = inv.templateStyle || {}
      const savedIndustry = INDUSTRIES.find(industry => industry.id === s.industryId)
        || INDUSTRIES.find(industry => industry.s === s.id)
      if (savedIndustry) setCurrentIndustryId(savedIndustry.id)
      setCuIndustryType(inv.industryType || s.industryType || templateIndustryProfile(savedIndustry?.id || currentIndustryId))
      setCuCreditApplied(Number(inv.customerCreditApplied) || 0)
      setCuIndustryMeta(Array.isArray(s.industryMeta) ? s.industryMeta : [])
      setCuIndustryParty(s.industryParty || emptyIndustryParty())
      setCuDiscount(Number(inv.discountRate ?? s.disc) || 0)
      setCuExtras({
        ...emptyTemplateExtras(),
        po: inv.poNumber || s.po || '',
        ship: inv.industryDetails?.shipTo || s.ship || '',
        eway: inv.industryDetails?.ewayBillNo || s.eway || '',
        veh: inv.industryDetails?.vehicleNo || s.veh || '',
        ...Object.fromEntries(['siteName', 'workOrderNo', 'licenseNo', 'checkInDate', 'checkOutDate', 'guestCount', 'hallmarkNote']
          .map(key => [key, inv.industryDetails?.[key] || s[key] || '']))
      })

      if (s.id) {
        setCurrentStyleId(s.id)
      } else if (inv.layout) {
        const matchingInd = INDUSTRIES.find(x => x.l === inv.layout)
        if (matchingInd?.s) setCurrentStyleId(matchingInd.s)
      }

      if (inv.layout) setLayout(inv.layout)
      if (inv.artStyle) setBrandArt(inv.artStyle)
      if (inv.paperTexture) setPaperFinish(inv.paperTexture)
      if (inv.stampActive) setStampStyle(inv.stampActive)
      if (inv.themeColor) {
        setActivePalette({ name: 'Custom Palette', acc: inv.themeColor, ink: '#151A2D' })
      }
      setCuDocType(['quotation', 'estimate'].includes(inv.docType) ? 'quote' : (inv.docType || 'invoice'))
      setCuQuoteStatus(inv.status || 'Draft')

      const bizName = inv.seller?.name ?? s.biz ?? ''
      const bizCity = inv.seller ? [inv.seller.address, inv.seller.city, inv.seller.state].filter(Boolean).join(', ') : (s.city || '')
      const bizGstin = inv.seller?.gstin ?? s.gstin ?? ''
      const bizSign = inv.seller?.authorizedSignatory ?? s.sign ?? ''
      const clientName = inv.client?.name ?? s.client ?? ''
      const clientCity = inv.client ? [inv.client.address, inv.client.city, inv.client.state].filter(Boolean).join(', ') : (s.ccity || '')
      const clientGstin = inv.client?.gstin ?? s.cg ?? ''

      setCuBiz(bizName)
      setCuCity(bizCity)
      setCuSellerAddress(inv.seller?.city || inv.seller?.state
        ? { address: inv.seller.address || '', city: inv.seller.city || '', state: inv.seller.state || '' }
        : splitTemplateAddress(bizCity))
      setCuSellerContact({
        phone: inv.seller?.phone ?? businessProfile.phone ?? '', email: inv.seller?.email ?? businessProfile.email ?? '',
        pan: inv.seller?.pan ?? businessProfile.pan ?? '', pincode: inv.seller?.pincode ?? businessProfile.pincode ?? '',
        registrationDetails: inv.seller?.registrationDetails ?? s.ids ?? '',
        designation: inv.seller?.designation ?? s.desig ?? ''
      })
      setCuBranch(inv.paymentDetails?.branch ?? businessProfile.branch ?? s.bank?.[3] ?? '')
      setCuGstin(bizGstin)
      setCuSign(bizSign)
      setCuClient(clientName)
      setCuCustomerId(inv.customerId || '')
      setCuCcity(clientCity)
      setCuClientAddress(inv.client?.city || inv.client?.state
        ? { address: inv.client.address || '', city: inv.client.city || '', state: inv.client.state || '' }
        : splitTemplateAddress(clientCity))
      setCuCg(clientGstin)
      setCuClientPhone(inv.client?.phone || '')
      setCuClientEmail(inv.client?.email || '')
      setCuClientPincode(inv.client?.pincode || '')
      setCuNo(inv.invoiceNumber || inv.quoteNumber || s.invoiceNumber || '')
      if (inv.invoiceDate) setCuDate(inv.invoiceDate)
      if (inv.dueDate || inv.validUntil) setCuDue(inv.dueDate || inv.validUntil)

      const bankName = inv.paymentDetails?.bankName ?? businessProfile.bankName ?? s.bank?.[0] ?? ''
      const acNum = inv.paymentDetails?.accountNumber ?? businessProfile.accountNumber ?? s.bank?.[1] ?? ''
      const ifscCode = inv.paymentDetails?.ifsc ?? businessProfile.ifsc ?? s.bank?.[2] ?? ''
      const upi = inv.paymentDetails?.upiId ?? businessProfile.upiId ?? s.upi ?? ''

      setCuBank(bankName)
      setCuAc(acNum)
      setCuIfsc(ifscCode)
      setCuUpi(upi)
      setUpiQrUrl(inv.paymentDetails?.upiQrUrl || inv.upiQrUrl || (businessProfile.upiQrUrl !== undefined ? businessProfile.upiQrUrl || null : s.qrImg || null))
      setReviewQrUrl(inv.reviewQrUrl || s.reviewQrImg || null)
      setSigType(inv.sigType || s.sig || 'script')
      setSigImgData(inv.sigImgData || s.sigImg || null)
      setLogoImgUrl(inv.logoImgUrl || inv.logoImg || s.logoImg || null)
      setVerifiedSeal(inv.verifiedSeal !== undefined ? inv.verifiedSeal : (s.seal !== undefined ? s.seal : true))

      if (inv.items && inv.items.length > 0) {
        setCuItems(inv.items.map((it, index) => ({
          productId: it.productId || '',
          itemType: it.itemType === '' ? '' : it.itemType || (products.find(product => String(product.id) === String(it.productId))?.itemType || (products.find(product => String(product.id) === String(it.productId))?.trackInventory ? 'product' : 'service')),
          desc: it.description ?? it.name ?? '',
          sub: s.itemNotes?.[index] ?? it.sub ?? buildItemSubtitle(it),
          industry: it.industry || s.itemExtras?.[index]?.industry || 'standard',
          ...Object.fromEntries(itemExtraKeys.map(key => [key, it[key] || s.itemExtras?.[index]?.[key] || ''])),
          hsn: it.hsnSac ?? it.hsn ?? '',
          qty: it.quantity ?? it.qty ?? 1,
          rate: it.rate ?? 0,
          unit: it.unit || 'nos',
          gst: it.taxRate ?? 18
        })))
      } else if (s.items && s.items.length > 0) {
        setCuItems(getCustomizerItems(s))
      } else if (s.id) {
        setCuItems(getCustomizerItems(s))
      }

      setCuInter(Boolean(inv.isInterState))
      setCuRcm(Boolean(inv.rcm))
      const resolvedState = inv.client?.state || inv.seller?.state || ''
      if (resolvedState) {
        const code = getGstStateCode(resolvedState, inv.client?.gstin)
        setCuPos(code ? `${resolvedState} (${code})` : resolvedState)
      }

      if (inv.advancePaid !== undefined) {
        setCuAdv(inv.advancePaid)
      } else if (s.adv !== undefined) {
        setCuAdv(s.adv)
      } else {
        setCuAdv(0)
      }

      const isQuote = ['quote', 'quotation', 'estimate'].includes(inv.docType)
      if (inv.renderedHtml && inv.renderedHtmlVersion >= INVOICE_RENDER_VERSION && (!isQuote || /\bquotation\b/i.test(inv.renderedHtml))) {
        setCustomPreviewHtml(inv.renderedHtml)
      }

      setCuNotes(Array.isArray(inv.notes) ? inv.notes.join('\n') : (inv.notes || ''))
      setCuTerms(inv.terms || '')
      setHiddenSections(inv.hiddenSections || {})

      if (bizName) {
        setBaseStarterName(`Editing: ${bizName}`)
      }
    } else {
      loadedInvoiceRef.current = null
      const selectedStyle = STYLES.find(style => style.id === currentStyleId) || initialStyleObj
      const next = getTemplateStarterDetails(selectedStyle, currentIndustryId, businessProfile)
      applyStarterFields(next, starterDetailsRef.current, sourceChanged, Boolean(cuCustomerId))
      starterDetailsRef.current = next
      if (sourceChanged) {
        setCuIndustryType(next.industryType)
        setCuQuoteStatus('Draft')
        setCuCreditApplied(0)
        setCuIndustryMeta(next.meta)
        setCuIndustryParty(next.party)
        industryMetaDrafts.current.clear()
        industryPartyDrafts.current.clear()
        industryContentDrafts.current.clear()
      }
      if (sourceChanged) {
        setUpiQrUrl(businessProfile.upiQrUrl || null)
        setSigType(initialStyleObj.sig || 'script')
        setSigImgData(null)
        setLogoImgUrl(null)
        setVerifiedSeal(true)
      }
    }
  }, [invoiceToEditId, businessProfile])

  const styleSyncMountedRef = useRef(false)
  useEffect(() => {
    if (!styleSyncMountedRef.current) {
      styleSyncMountedRef.current = true
      return
    }
    if (!onStyleChange) return
    const fp = fontPairIdx !== '' && FONTPAIRS[Number(fontPairIdx)] ? FONTPAIRS[Number(fontPairIdx)] : null
    onStyleChange({
      layout,
      artStyle: brandArt,
      paperTexture: paperFinish,
      stampActive: stampStyle,
      stampStyle,
      sigType,
      verifiedSeal,
      hiddenSections,
      themeColor: activePalette?.acc || undefined,
      templateStyle: {
        id: currentStyleId,
        ...(activePalette ? { acc: activePalette.acc, acc2: activePalette.acc2, soft: activePalette.soft, ink: activePalette.ink } : {}),
        ...(fp ? { fd: fp.fd, fb: fp.fb, fn: fp.fn } : {}),
        art: brandArt,
        stamp: stampStyle,
        sig: sigType,
        seal: verifiedSeal
      }
    })
  }, [layout, activePalette, paperFinish, brandArt, stampStyle, sigType, verifiedSeal, fontPairIdx, currentStyleId, hiddenSections])

  const paymentInvoice = savedInvoiceOverride?.id === invoiceToEdit?.id ? savedInvoiceOverride : invoiceToEdit

  // Snapshot generation for Undo / Redo / Revert to Draft
  const getSnapshot = () => ({
    currentStyleId,
    currentIndustryId,
    industryStarterHasBeenApplied,
    starterDetails: starterDetailsRef.current,
    layout,
    output,
    detailLevel,
    invoiceCopy,
    textSize,
    activePalette,
    paletteName,
    paperFinish,
    paperColor,
    fontPairIdx,
    selectedLang,
    tableStyle,
    colRenames: { ...colRenames },
    stampStyle,
    sigType,
    sigImgData,
    logoImgUrl,
    upiQrUrl,
    reviewQrUrl,
    qrStyle,
    footerMsgType,
    footerCustomMsg,
    brandArt,
    festiveOcc,
    verifiedSeal,
    cuDocType,
    cuQuoteStatus,
    cuBiz,
    cuCity,
    cuSellerAddress,
    cuSellerContact,
    cuBranch,
    cuClientAddress,
    cuIndustryType,
    cuCreditApplied,
    cuGstin,
    cuSign,
    cuClient,
    cuCustomerId,
    cuCcity,
    cuCg,
    cuClientPhone,
    cuClientEmail,
    cuClientPincode,
    cuPos,
    cuInter,
    cuRcm,
    cuNo,
    cuDate,
    cuDue,
    cuPaymentAmount,
    cuPaymentDate,
    cuPaymentMethod,
    cuBank,
    cuAc,
    cuIfsc,
    cuUpi,
    cuAdv,
    cuDiscount,
    cuIndustryMeta,
    cuIndustryParty,
    cuExtras,
    cuItems: JSON.parse(JSON.stringify(cuItems)),
    cuNotes,
    cuTerms
  })

  const historyRef = useRef([getSnapshot()])
  const historyIndexRef = useRef(0)
  const initialDraftSnapshotRef = useRef(getSnapshot())
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)
  const isApplyingSnapshot = useRef(false)
  const isInitialMount = useRef(true)

  const pushHistory = (newSnap) => {
    const updated = historyRef.current.slice(0, historyIndexRef.current + 1)
    updated.push(newSnap)
    if (updated.length > 50) updated.shift()
    historyRef.current = updated
    historyIndexRef.current = updated.length - 1
    setCanUndo(historyIndexRef.current > 0)
    setCanRedo(false)
  }

  const applySnapshot = (snap) => {
    isApplyingSnapshot.current = true
    if (snap.currentStyleId) setCurrentStyleId(snap.currentStyleId)
    if (snap.currentIndustryId) setCurrentIndustryId(snap.currentIndustryId)
    setIndustryStarterHasBeenApplied(Boolean(snap.industryStarterHasBeenApplied))
    if (snap.starterDetails) starterDetailsRef.current = snap.starterDetails
    setCustomPreviewHtml(null)
    setLayout(snap.layout)
    setOutput(snap.output)
    setDetailLevel(snap.detailLevel)
    setInvoiceCopy(snap.invoiceCopy)
    setTextSize(snap.textSize)
    setActivePalette(snap.activePalette)
    setPaletteName(snap.paletteName)
    setPaperFinish(snap.paperFinish)
    setPaperColor(snap.paperColor || '#ffffff')
    setFontPairIdx(snap.fontPairIdx)
    setSelectedLang(snap.selectedLang)
    setTableStyle(snap.tableStyle)
    setColRenames(snap.colRenames || {})
    setStampStyle(snap.stampStyle)
    setSigType(snap.sigType)
    setSigImgData(snap.sigImgData || null)
    setLogoImgUrl(snap.logoImgUrl || null)
    setUpiQrUrl(snap.upiQrUrl || null)
    setReviewQrUrl(snap.reviewQrUrl || null)
    setQrStyle(snap.qrStyle)
    setFooterMsgType(snap.footerMsgType)
    setFooterCustomMsg(snap.footerCustomMsg)
    setBrandArt(snap.brandArt)
    setFestiveOcc(snap.festiveOcc)
    setVerifiedSeal(snap.verifiedSeal)
    setCuDocType(snap.cuDocType)
    setCuQuoteStatus(snap.cuQuoteStatus || 'Draft')
    setCuBiz(snap.cuBiz)
    setCuCity(snap.cuCity)
    setCuSellerAddress(snap.cuSellerAddress || splitTemplateAddress(snap.cuCity))
    setCuSellerContact(snap.cuSellerContact || { phone: '', email: '', pan: '', pincode: '' })
    setCuBranch(snap.cuBranch || '')
    setCuClientAddress(snap.cuClientAddress || splitTemplateAddress(snap.cuCcity))
    setCuIndustryType(snap.cuIndustryType || 'standard')
    setCuCreditApplied(snap.cuCreditApplied || 0)
    setCuGstin(snap.cuGstin)
    setCuSign(snap.cuSign)
    setCuClient(snap.cuClient)
    setCuCustomerId(snap.cuCustomerId || '')
    setCuCcity(snap.cuCcity)
    setCuCg(snap.cuCg)
    setCuClientPhone(snap.cuClientPhone || '')
    setCuClientEmail(snap.cuClientEmail || '')
    setCuClientPincode(snap.cuClientPincode || '')
    setCuPos(snap.cuPos)
    setCuInter(snap.cuInter)
    setCuRcm(Boolean(snap.cuRcm))
    setCuNo(snap.cuNo)
    setCuDate(snap.cuDate)
    setCuDue(snap.cuDue)
    setCuPaymentAmount(snap.cuPaymentAmount || '')
    setCuPaymentDate(snap.cuPaymentDate || localDateValue())
    setCuPaymentMethod(snap.cuPaymentMethod || 'Bank Transfer')
    setCuBank(snap.cuBank)
    setCuAc(snap.cuAc)
    setCuIfsc(snap.cuIfsc)
    setCuUpi(snap.cuUpi)
    if (snap.cuAdv !== undefined) setCuAdv(snap.cuAdv)
    setCuDiscount(snap.cuDiscount || 0)
    setCuIndustryMeta(snap.cuIndustryMeta || [])
    setCuIndustryParty(snap.cuIndustryParty || emptyIndustryParty())
    setCuExtras(snap.cuExtras || emptyTemplateExtras())
    setCuItems(JSON.parse(JSON.stringify(snap.cuItems)))
    setCuNotes(snap.cuNotes)
    setCuTerms(snap.cuTerms || '')
  }

  // Auto-record snapshot to history stack with debouncing so typing never lags or loses focus
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false
      return
    }
    if (isApplyingSnapshot.current) {
      isApplyingSnapshot.current = false
      return
    }

    if (historyDebounceRef.current) clearTimeout(historyDebounceRef.current)
    historyDebounceRef.current = setTimeout(() => {
      const currentSnap = getSnapshot()
      const lastSnap = historyRef.current[historyIndexRef.current]
      if (JSON.stringify(lastSnap) !== JSON.stringify(currentSnap)) {
        pushHistory(currentSnap)
      }
    }, 450)

    return () => {
      if (historyDebounceRef.current) clearTimeout(historyDebounceRef.current)
    }
  }, [
    currentStyleId, currentIndustryId, industryStarterHasBeenApplied, layout, output, detailLevel, invoiceCopy, textSize, activePalette, paletteName,
    paperFinish, paperColor, fontPairIdx, selectedLang, tableStyle, colRenames, stampStyle,
    sigType, sigImgData, logoImgUrl, upiQrUrl, reviewQrUrl, qrStyle, footerMsgType, footerCustomMsg, brandArt,
    festiveOcc, verifiedSeal, cuDocType, cuQuoteStatus, cuBiz, cuCity, cuGstin, cuSign,
    cuClient, cuCustomerId, cuCcity, cuCg, cuClientPhone, cuClientEmail, cuClientPincode, cuPos, cuInter, cuRcm, cuNo, cuDate, cuDue, cuPaymentAmount, cuPaymentDate, cuPaymentMethod, cuBank,
    cuAc, cuIfsc, cuUpi, cuAdv, cuDiscount, cuIndustryMeta, cuIndustryParty, cuExtras, cuItems, cuNotes, cuTerms,
    cuSellerAddress, cuSellerContact, cuBranch, cuClientAddress, cuIndustryType, cuCreditApplied
  ])

  const handleUndo = () => {
    if (historyIndexRef.current > 0) {
      historyIndexRef.current -= 1
      const snap = historyRef.current[historyIndexRef.current]
      setCanUndo(historyIndexRef.current > 0)
      setCanRedo(historyIndexRef.current < historyRef.current.length - 1)
      applySnapshot(snap)
    }
  }

  const handleRedo = () => {
    if (historyIndexRef.current < historyRef.current.length - 1) {
      historyIndexRef.current += 1
      const snap = historyRef.current[historyIndexRef.current]
      setCanUndo(true)
      setCanRedo(historyIndexRef.current < historyRef.current.length - 1)
      applySnapshot(snap)
    }
  }

  const handleRevertToDraft = (event) => {
    event?.preventDefault()
    event?.stopPropagation()
    const draft = initialDraftSnapshotRef.current
    if (draft) {
      applySnapshot(draft)
      pushHistory(draft)
      setSaveSuccessToast({ tone: 'info', kind: 'notice', title: 'Draft restored', message: 'Changes were reverted in the editor. No invoice was saved.' })
    }
  }

  const handleResetToStarter = () => {
    const p = INDUSTRIES.find(x => x.id === currentIndustryId) || INDUSTRIES[0]
    if (p) {
      handleApplyIndustry(p.id, true)
    } else if (initialDraftSnapshotRef.current) {
      applySnapshot(initialDraftSnapshotRef.current)
      pushHistory(initialDraftSnapshotRef.current)
    }
    setSaveSuccessToast({ tone: 'info', kind: 'notice', title: 'Starter restored', message: 'The design was reset in the editor. No invoice was saved.' })
  }
  
  const stageRef = useRef(null)
  const canvasRef = useRef(null)
  const modalCanvasRef = useRef(null)
  const isDrawing = useRef(false)

  // Dynamic live style object
  const baseStyle = STYLES.find(x => x.id === currentStyleId) || STYLES[0]

  // Check if user has entered their own business name (not the template placeholder)
  const userHasCustomBiz = !!(cuBiz && cuBiz.trim() &&
    cuBiz.trim() !== baseStyle.biz &&
    cuBiz.trim() !== 'Sharma Interiors' &&
    cuBiz.trim() !== 'Iyer & Associates') ||
    !!(invoiceToEdit?.seller?.name &&
      invoiceToEdit.seller.name !== 'Sharma Interiors' &&
      invoiceToEdit.seller.name !== 'Iyer & Associates')

  // Strip CA/domain fields from stored templateStyle when user has their own biz
  const safeTplStyle = userHasCustomBiz ? {
    ...(invoiceToEdit?.templateStyle || {}),
    ids: undefined,
    desig: undefined,
    stampLbl: undefined,
    social: undefined,
    web: undefined,
    refs: undefined,
    meta: undefined,
    rows: undefined,
    parties: undefined,
    doc: undefined,
    ack: undefined
  } : (invoiceToEdit?.templateStyle || {})

  const visibleIndustryMeta = industryStarterHasBeenApplied
    ? cuIndustryMeta
    : filterIndustryMeta(cuIndustryMeta, cuIndustryType)
  const visibleIndustryParty = (industryStarterHasBeenApplied || isIndustryMetaVisible(cuIndustryParty.label, cuIndustryType))
    ? cuIndustryParty
    : emptyIndustryParty()
  const getIndustryDetail = key => {
    if (!isIndustryDetailFieldActive(key, cuIndustryType)) return ''
    if (cuExtras[key]) return cuExtras[key]
    const match = cuIndustryMeta.find(([label]) => industryMetaMatchesField(label, key))
    return match?.[1] || ''
  }

  const currentStyle = {
    ...baseStyle,
    ...(industryStarterHasBeenApplied ? {} : safeTplStyle),
    isCustomInvoice: true,
    industryId: currentIndustryId,
    industryType: cuIndustryType,
    industryDetails: {
      shipTo: getIndustryDetail('ship'), ewayBillNo: getIndustryDetail('eway'), vehicleNo: getIndustryDetail('veh'),
      siteName: getIndustryDetail('siteName'), workOrderNo: getIndustryDetail('workOrderNo'), licenseNo: getIndustryDetail('licenseNo'),
      checkInDate: getIndustryDetail('checkInDate'), checkOutDate: getIndustryDetail('checkOutDate'),
      guestCount: getIndustryDetail('guestCount'), hallmarkNote: getIndustryDetail('hallmarkNote')
    },
    industryMeta: visibleIndustryMeta,
    industryParty: visibleIndustryParty,
    docType: cuDocType,
    rcm: cuDocType === 'invoice' && cuRcm,
    biz: cuBiz.trim(),
    logo: cuBiz === baseStyle.biz ? baseStyle.logo : cuBiz.trim().split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word)).slice(0, 2).map(word => word[0]).join('').toUpperCase(),
    city: cuCity.trim(),
    gstin: cuGstin.trim(),
    sign: cuSign.trim(),
    phone: cuSellerContact.phone,
    email: cuSellerContact.email,
    ids: cuSellerContact.registrationDetails || (cuSellerContact.pan ? `PAN ${cuSellerContact.pan}` : ''),
    desig: cuSellerContact.designation || 'Authorised Signatory',
    client: cuClient.trim(),
    ccity: hiddenSections.customerDetails ? '' : cuCcity.trim(),
    clientPincode: hiddenSections.customerDetails ? '' : cuClientPincode.trim(),
    cstate: hiddenSections.customerDetails ? '' : String(cuPos || '').replace(/\s*\(\d+\)\s*$/, ''),
    clientPhone: hiddenSections.customerDetails ? '' : cuClientPhone.trim(),
    clientEmail: hiddenSections.customerDetails ? '' : cuClientEmail.trim(),
    cg: hiddenSections.customerDetails ? '' : cuCg.trim(),
    pos: cuPos.trim(),
    intra: !cuInter,
    invoiceNumber: cuNo.trim(),
    invoiceDate: cuDate,
    dueDate: cuDue,
    disc: Math.min(100, Math.max(0, Number(cuDiscount) || 0)),
    ...cuExtras,
    itemSubtitles: (cuItems || []).map(it => [
      it.sub || '',
      buildItemSubtitle({ ...it, sub: '', ...Object.fromEntries(itemExtraKeys.filter(key => {
        const allowed = cuIndustryType === 'pharmacy' ? ['batchNo', 'expiryDate', 'mrp']
          : cuIndustryType === 'jewellery' ? ['purity', 'grossWeight', 'makingCharges']
            : ['wholesale', 'construction', 'hospitality'].includes(cuIndustryType) ? ['itemSpec'] : []
        return !allowed.includes(key)
      }).map(key => [key, ''])) }),
      it.itemType === 'service' && Number.isFinite(Number(it.qty)) && Number(it.qty) !== 1 ? `${it.qty} ${it.unit || 'units'}` : ''
    ].filter(Boolean).join(' · ')),
    itemNotes: (cuItems || []).map(it => it.sub || ''),
    itemExtras: (cuItems || []).map(it => ({ industry: it.industry || cuIndustryType, ...Object.fromEntries(itemExtraKeys.map(key => [key, it[key] || ''])) })),
    itemTypes: (cuItems || []).map(it => it.itemType || (isMixerProductLine(it) ? 'product' : undefined)),
    adv: cuAdv !== undefined ? parseFloat(cuAdv) : (invoiceToEdit?.templateStyle?.adv !== undefined ? invoiceToEdit.templateStyle.adv : (invoiceToEdit?.advancePaid !== undefined ? invoiceToEdit.advancePaid : baseStyle.adv)),
    board: industryStarterHasBeenApplied ? baseStyle.board : (invoiceToEdit?.templateStyle?.board || baseStyle.board),
    notes: cuNotes.split('\n').filter(Boolean),
    terms: cuTerms,
    logoImg: hiddenSections.branding ? null : logoImgUrl,
    sig: hiddenSections.branding ? 'none' : sigType,
    sigImg: hiddenSections.branding ? null : sigImgData,
    seal: hiddenSections.branding ? false : verifiedSeal,
    hideSignature: Boolean(hiddenSections.branding),
    hideNotes: Boolean(hiddenSections.notesTerms),
    upi: cuUpi,
    showUpiDetails: !hiddenSections.bankUpi && Boolean(cuUpi || upiQrUrl),
    showBankDetails: !hiddenSections.bankUpi && Boolean(cuBank || cuAc || cuIfsc || cuBranch),
    bank: [
      cuBank,
      cuAc,
      cuIfsc,
      cuBranch
    ],
    qrImg: upiQrUrl,
    reviewQrImg: reviewQrUrl,
    items: cuItems.map(it => [
          it.desc,
          it.hsn || '',
          parseFloat(it.qty ?? 1) || 0,
          parseFloat(it.rate) || 0,
          it.unit || 'nos',
          it.gst !== undefined ? parseFloat(it.gst) : (baseStyle.gst || 18)
        ]),
    gst: cuItems[0]?.gst ?? baseStyle.gst ?? 18
  }
  const selectedMixerCustomerId = cuCustomerId

  const mixerInvoiceItems = fmtOf(currentStyle).rows.map((item, index) => ({
    id: `mixer_preview_${index}`,
    description: item.desc || 'Item',
    quantity: parseFloat(item.qty ?? 1) || 0,
    rate: parseFloat(item.rate) || 0,
    taxRate: Number.isFinite(Number(item.gst !== undefined ? item.gst : currentStyle.gst)) ? Number(item.gst !== undefined ? item.gst : currentStyle.gst) : 18
  }))
  const mixerInvoiceTotal = calculateInvoiceTotals({ items: mixerInvoiceItems, discountRate: currentStyle.disc || 0, rcm: cuDocType === 'invoice' && cuRcm }).grandTotal
  const availableMixerCredits = getAvailableCustomerCredits(creditNotes, invoices, { name: cuClient, email: cuClientEmail, phone: cuClientPhone }, invoiceToEdit?.id)
  const availableMixerCredit = sumAvailableCustomerCredits(availableMixerCredits)
  const mixerCreditApplied = cuDocType === 'invoice' ? Math.min(mixerInvoiceTotal, Math.max(0, Number(cuCreditApplied) || 0)) : 0
  const mixerAmountDue = Math.max(0, mixerInvoiceTotal - mixerCreditApplied)
  const mixerExistingPayments = paymentInvoice?.payments || []
  const mixerLegacyPaid = paymentInvoice?.legacyPaidAmount !== undefined
    ? Number(paymentInvoice.legacyPaidAmount) || 0
    : String(paymentInvoice?.status || '').toLowerCase() === 'paid' && !mixerExistingPayments.length ? mixerAmountDue : 0
  const mixerPaidAmount = Math.min(mixerAmountDue, Math.max(0,
    mixerLegacyPaid + mixerExistingPayments.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0) + (Number(cuPaymentAmount) || 0)
  ))
  const mixerBalanceDue = Math.max(0, mixerAmountDue - mixerPaidAmount)
  const mixerToday = localDateValue()
  const mixerPaymentStatus = mixerInvoiceTotal <= 0.009
    ? 'Unpaid'
    : mixerBalanceDue <= 0.009
    ? 'Paid'
    : currentStyle.dueDate && currentStyle.dueDate < mixerToday
      ? 'Overdue'
      : mixerPaidAmount > 0 ? 'Partially paid' : 'Unpaid'
  const mixerStatusRibbon = mixerPaymentStatus === 'Paid' ? 'paid' : mixerPaymentStatus === 'Partially paid' ? 'part' : mixerPaymentStatus === 'Overdue' ? 'overdue' : mixerPaymentStatus === 'Unpaid' ? 'unpaid' : 'sent'

  // Options for renderer
  const renderOptions = {
    l: layout,
    out: output,
    lvl: detailLevel,
    copy: invoiceCopy,
    size: textSize,
    pal: activePalette,
    paper: paperFinish,
    paperColor: paperColor,
    fp: fontPairIdx,
    lang: selectedLang,
    tb: tableStyle,
    cols: colRenames,
    stamp: stampStyle,
    sig: sigType,
    sigImg: sigImgData,
    qr: qrStyle,
    qrImg: upiQrUrl,
    reviewQrImg: reviewQrUrl,
    msg: footerMsgType,
    msgText: footerCustomMsg,
    art: brandArt,
    v: artVariation,
    status: cuDocType === 'invoice' ? mixerStatusRibbon : 'draft',
    paidAmount: cuDocType === 'invoice' ? mixerPaidAmount : undefined,
    balanceDue: cuDocType === 'invoice' ? mixerBalanceDue : undefined,
    occ: festiveOcc,
    seal: verifiedSeal,
    logoImg: logoImgUrl,
    highlightItemIndex: activePreviewHighlight.section === 'items' ? activePreviewHighlight.itemIndex : null
  }

  // Apply Industry Starter & Sync All Fields to Match
  const handleApplyIndustry = (indId, resetDetails = false) => {
    const p = INDUSTRIES.find(x => x.id === indId)
    if (!p) return
    const s = STYLES.find(x => x.id === p.s) || STYLES[0]
    const namedPalette = p.pal
      ? Object.entries(PAL_FAM).flatMap(([family, palettes]) => palettes.map(palette => ({ family, palette }))).find(({ palette }) => palette[0] === p.pal)
      : null
    const fontPairIndex = p.fp
      ? FONTPAIRS.findIndex(fontPair => fontPair.fd === p.fp[0] && fontPair.fb === p.fp[1])
      : -1

    setIndustryStarterHasBeenApplied(true)
    setCurrentIndustryId(indId)
    setCurrentStyleId(p.s)
    setLayout(p.l)
    setBrandArt(p.art || s.art || 'none')
    setArtVariation(0)
    setTableStyle(p.tb || 'clean')
    setColRenames({ ...(p.cols || {}) })
    setFooterMsgType(p.msg || 'none')
    setFooterCustomMsg('')
    setQrStyle(p.qr || 'classic')
    if (resetDetails) {
      setStampStyle(p.stamp || 'brand')
      setSigType(s.sig || 'script')
      setSigImgData(null)
    }
    setDetailLevel(p.lvl || '1')
    setInvoiceCopy('0')
    setTextSize('1')
    if (resetDetails) setVerifiedSeal(true)
    setFestiveOcc(p.occ || s.occ || 'none')
    setSelectedLang(p.lang || s.lang || 'en')
    setFontPairIdx(fontPairIndex >= 0 ? String(fontPairIndex) : '')
    setPaperFinish('white')
    setPaperColor(null)
    setActivePalette(namedPalette ? palFrom(namedPalette.palette[1], namedPalette.palette[2]) : null)
    setPaletteName(namedPalette?.palette[0] || null)
    setPalFamily(namedPalette?.family || 'Indian heritage')
    setCustomPreviewHtml(null)
    setBaseStarterName(p.name + ' starter')

    if (s) {
      const next = getTemplateStarterDetails(s, indId, businessProfile)
      if (resetDetails) {
        industryMetaDrafts.current.delete(indId)
        industryPartyDrafts.current.delete(indId)
        industryContentDrafts.current.delete(indId)
        setCuIndustryMeta(next.meta)
        setCuIndustryParty(next.party)
      } else if (indId !== currentIndustryId) {
        industryMetaDrafts.current.set(currentIndustryId, cuIndustryMeta)
        industryPartyDrafts.current.set(currentIndustryId, cuIndustryParty)
        setCuIndustryMeta(industryMetaDrafts.current.get(indId) || next.meta)
        setCuIndustryParty(industryPartyDrafts.current.get(indId) || next.party)
      }
      if (resetDetails || !invoiceToEdit) {
        applyStarterFields(next, starterDetailsRef.current, resetDetails, Boolean(cuCustomerId) && !resetDetails)
        setCuIndustryType(next.industryType)
        if (!resetDetails && indId !== currentIndustryId) {
          industryContentDrafts.current.set(currentIndustryId, { items: cuItems, notes: cuNotes })
          const draft = industryContentDrafts.current.get(indId)
          setCuItems(draft?.items || next.items)
          setCuNotes(draft?.notes ?? next.notes)
        }
        starterDetailsRef.current = next
      }
      if (resetDetails) {
        const generatedNo = `${cuDocType === 'quote' ? 'QT' : 'INV'}-${new Date().getFullYear()}-${String(100 + s.id.length * 17 + (p.l?.length || 4) * 7).padStart(4, '0')}`
        setCuNo(generatedNo)
      }
    }
  }

  const loadSelectedTemplateDetails = (indId) => {
    const industry = INDUSTRIES.find(item => item.id === indId)
    const style = STYLES.find(item => item.id === industry?.s)
    if (!industry || !style) return

    const format = FORMATS[style.id] || {}
    const industryType = templateIndustryProfile(industry.id)
    const sampleRows = style.items?.length
      ? style.items
      : (format.rows || []).map(row => [row.desc, row.hsn, row.qty, row.rate, row.unit, row.gst, row.sub])
    const rawMeta = format.meta || []
    const activeDetailKeys = industryFieldKeys[industryType] || []
    const mappedExtras = emptyTemplateExtras()
    let poReference = ''
    const meta = rawMeta.filter(([label, value]) => {
      const text = String(label || '').trim()
      if (/^(place of supply|reverse charge)$/i.test(text)) return false
      if (/\bpo\b|purchase order|reference/i.test(text)) {
        poReference ||= value || ''
        return false
      }
      const matchingKey = Object.keys(templateExtraLabels).find(key =>
        activeDetailKeys.includes(key) && industryMetaMatchesField(text, key)
      )
      if (matchingKey) {
        mappedExtras[matchingKey] ||= value || ''
        return false
      }
      return true
    })
    const firstParty = format.parties?.[0]
    const secondParty = format.parties?.[1]
    const hasShipToParty = /ship\s*to/i.test(secondParty?.h || '')
    const sellerAddress = splitTemplateAddress(style.city)
    const clientAddress = splitTemplateAddress(firstParty?.a || style.ccity)
    if (!clientAddress.state && firstParty?.s) clientAddress.state = firstParty.s
    const placeOfSupply = rawMeta.find(([label]) => /^place of supply$/i.test(String(label || '').trim()))?.[1] || style.pos || ''
    const today = localDateValue()
    const normalizedState = value => String(value || '').replace(/\s*\(\d+\)\s*$/, '').trim().toLowerCase()
    const sellerState = normalizedState(sellerAddress.state)
    const buyerState = normalizedState(clientAddress.state || placeOfSupply)
    const isInterState = sellerState && buyerState ? sellerState !== buyerState : style.intra === false
    const duplicateReference = rawMeta.some(([label]) => /purchase order|\bpo\b|reference|work order|ra bill|booking|matter ref|job card|client id/i.test(String(label || '')))
    const reverseCharge = rawMeta.find(([label]) => /^reverse charge$/i.test(String(label || '').trim()))?.[1]
    const pan = String(format.ids || '').match(/\bPAN\s*[:\-]?\s*([A-Z0-9]{10})\b/i)?.[1] || ''

    // Keep the selected template's sample invoice consistent in the form and live preview.
    // Users are told to replace sample details before saving.
    setCuBiz(style.biz || '')
    setCuCity(joinTemplateAddress(sellerAddress))
    setCuSellerAddress(sellerAddress)
    setCuSellerContact({
      phone: style.phone || '',
      email: style.email || '',
      pan,
      pincode: '',
      registrationDetails: format.ids || '',
      designation: format.desig || ''
    })
    setCuGstin(style.gstin || '')
    setCuSign(style.sign || '')
    setCuClient(firstParty?.n || style.client || '')
    setCuCustomerId('')
    setCuCcity(firstParty?.a || style.ccity || '')
    setCuClientAddress(clientAddress)
    setCuCg(firstParty?.g || style.cg || '')
    setCuClientPhone(firstParty?.phone || '')
    setCuClientEmail(firstParty?.email || '')
    setCuClientPincode(firstParty?.pincode || '')
    setCuPos(placeOfSupply || firstParty?.s || '')
    setCuInter(isInterState)
    setCuRcm(Boolean(style.rcm || format.rcm || /^yes$/i.test(String(reverseCharge || '').trim())))
    setCuDate(today)
    setCuDue(customerDueDate(today, '15 days'))
    setCuExtras({
      ...emptyTemplateExtras(),
      ...mappedExtras,
      po: poReference || (duplicateReference ? '' : (style.po || '')),
      ship: hasShipToParty ? '' : (mappedExtras.ship || style.ship || ''),
      eway: mappedExtras.eway || style.eway || '',
      veh: mappedExtras.veh || style.veh || '',
      siteName: mappedExtras.siteName || style.siteName || '',
      workOrderNo: mappedExtras.workOrderNo || style.workOrderNo || '',
      licenseNo: mappedExtras.licenseNo || style.licenseNo || '',
      checkInDate: mappedExtras.checkInDate || style.checkInDate || '',
      checkOutDate: mappedExtras.checkOutDate || style.checkOutDate || '',
      guestCount: mappedExtras.guestCount || style.guestCount || '',
      hallmarkNote: mappedExtras.hallmarkNote || style.hallmarkNote || ''
    })
    setCuIndustryType(industryType)
    setCuIndustryMeta(meta)
    setCuIndustryParty(secondParty ? {
      label: secondParty.h || '',
      name: secondParty.n || '',
      address: secondParty.a || '',
      gstin: secondParty.g || '',
      state: secondParty.s || ''
    } : emptyIndustryParty())
    setCuItems(sampleRows.map((row, index) => {
      const hsn = String(row[1] || '')
      const formatRow = format.rows?.[index]
      return {
        productId: '',
        itemType: /^99/.test(hsn) ? 'service' : 'product',
        desc: row[0] || '',
        sub: row[6] || formatRow?.sub || '',
        industry: industryType,
        hsn,
        qty: row[2] ?? 1,
        rate: row[3] ?? 0,
        unit: row[4] || 'nos',
        gst: row[5] ?? formatRow?.gst ?? style.gst ?? 18,
        ...(style.itemExtras?.[index] || {})
      }
    }))
    setCuBank(style.bank?.[0] || '')
    setCuAc(style.bank?.[1] || '')
    setCuIfsc(style.bank?.[2] || '')
    setCuBranch(style.bank?.[3] || '')
    setCuUpi(style.upi || '')
    setUpiQrUrl(style.qrImg || null)
    setReviewQrUrl(style.reviewQrImg || null)
    setLogoImgUrl(style.logoImg || null)
    setSigImgData(style.sigImg || null)
    setCuAdv(style.adv ?? format.adv ?? 0)
    setCuDiscount(style.disc ?? 0)
    setCuNotes((format.notes || style.notes || []).join('\n'))
    setCuTerms(style.terms || '')
    setCuCreditApplied(0)
    setCuPaymentAmount('')
    setCuPaymentDate(localDateValue())
    setCuPaymentMethod('Bank Transfer')
    setHiddenSections({})
    setCustomPreviewHtml(null)
  }

  // Upload Logo & Auto Extract 6 Palettes
  const handleLogoUpload = (e) => {
    const file = e.target.files && e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      const url = reader.result
      setLogoImgUrl(url)
      setCustomPreviewHtml(null)
      // Generates 6 intelligent palettes from uploaded logo
      const p1 = '#4F46E5'
      const p2 = '#f2a93b'
      const pals = [
        ['Matching', p1, p2],
        ['Contrast', p1, '#6A1BFF'],
        ['Pastel', '#7CCBB0', '#FFE1D3'],
        ['Bold', '#E5261F', '#FFB020'],
        ['Dark luxe', '#141414', '#C9A54B'],
        ['Mono', '#1E3A8A', '#93C5FD']
      ]
      setLogoPalettes(pals)
      setActivePalette(palFrom(p1, p2))
      setPaletteName('Matching')
    }
    reader.readAsDataURL(file)
  }

  const handleQrUpload = (e, setQrUrl, isReviewQr = false) => {
    const file = e.target.files && e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      setQrUrl(reader.result)
      if (isReviewQr) setFooterMsgType('review')
      setCustomPreviewHtml(null)
    }
    reader.readAsDataURL(file)
    e.target.value = ''
  }

  // Draw Signature Pad
  useEffect(() => {
    if (sigType !== 'drawn') return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    ctx.lineWidth = 3
    ctx.lineCap = 'round'
    ctx.strokeStyle = '#1E3A8A'

    const getPos = (ev) => {
      const rect = canvas.getBoundingClientRect()
      return [
        (ev.clientX - rect.left) * canvas.width / rect.width,
        (ev.clientY - rect.top) * canvas.height / rect.height
      ]
    }

    const startDraw = (ev) => {
      isDrawing.current = true
      const [x, y] = getPos(ev)
      ctx.beginPath()
      ctx.moveTo(x, y)
    }

    const drawMove = (ev) => {
      if (!isDrawing.current) return
      const [x, y] = getPos(ev)
      ctx.lineTo(x, y)
      ctx.stroke()
    }

    const endDraw = () => {
      if (!isDrawing.current) return
      isDrawing.current = false
      setSigImgData(canvas.toDataURL('image/png'))
      setCustomPreviewHtml(null)
    }

    canvas.addEventListener('pointerdown', startDraw)
    canvas.addEventListener('pointermove', drawMove)
    canvas.addEventListener('pointerup', endDraw)
    canvas.addEventListener('pointerleave', endDraw)

    return () => {
      canvas.removeEventListener('pointerdown', startDraw)
      canvas.removeEventListener('pointermove', drawMove)
      canvas.removeEventListener('pointerup', endDraw)
      canvas.removeEventListener('pointerleave', endDraw)
    }
  }, [sigType])

  // Upload Signature Image File (PNG / JPG)
  const handleSignatureUpload = (e) => {
    const file = e.target.files && e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      setSigType('drawn')
      setSigImgData(reader.result)
      setCustomPreviewHtml(null)
    }
    reader.readAsDataURL(file)
  }

  // Draw Signature Pad in Modal
  useEffect(() => {
    if (sigType !== 'drawn') return
    const canvas = modalCanvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    ctx.lineWidth = 3
    ctx.lineCap = 'round'
    ctx.strokeStyle = '#1E3A8A'

    let isDrawingModal = false
    const getPos = (ev) => {
      const rect = canvas.getBoundingClientRect()
      return [
        (ev.clientX - rect.left) * canvas.width / rect.width,
        (ev.clientY - rect.top) * canvas.height / rect.height
      ]
    }

    const startDraw = (ev) => {
      isDrawingModal = true
      const [x, y] = getPos(ev)
      ctx.beginPath()
      ctx.moveTo(x, y)
    }

    const drawMove = (ev) => {
      if (!isDrawingModal) return
      const [x, y] = getPos(ev)
      ctx.lineTo(x, y)
      ctx.stroke()
    }

    const endDraw = () => {
      if (!isDrawingModal) return
      isDrawingModal = false
      setSigImgData(canvas.toDataURL('image/png'))
      setCustomPreviewHtml(null)
    }

    canvas.addEventListener('pointerdown', startDraw)
    canvas.addEventListener('pointermove', drawMove)
    canvas.addEventListener('pointerup', endDraw)
    canvas.addEventListener('pointerleave', endDraw)

    return () => {
      canvas.removeEventListener('pointerdown', startDraw)
      canvas.removeEventListener('pointermove', drawMove)
      canvas.removeEventListener('pointerup', endDraw)
      canvas.removeEventListener('pointerleave', endDraw)
    }
  }, [sigType, modalOpen])

  // Get latest rendered HTML, incorporating any live inline contentEditable changes from preview or stage
  const getLatestRenderedHtml = () => {
    const splitPreviewHtml = splitPreviewRef.current?.innerHTML
    if (splitPreviewHtml && splitPreviewHtml.trim().length > 50) {
      return sanitizeInvoiceHtml(splitPreviewHtml)
    }
    if (customPreviewHtml && customPreviewHtml.trim().length > 50) {
      return sanitizeInvoiceHtml(customPreviewHtml)
    }
    // The stage can contain display-only examples and QR placement guides.
    return render(currentStyle, renderOptions)
  }

  // PDF Download using html2pdf
  const handleDownloadPdf = async () => {
    setPdfGenerating(true)
    const element = document.createElement('div')
    element.className = 'inv'
    element.style.width = output === 'a4' ? '794px' : output === 'phone' ? '390px' : '300px'
    element.innerHTML = sanitizeInvoiceHtml(getLatestRenderedHtml())
    if (!isPro) addFreeInvoiceWatermark(element)
    document.body.appendChild(element)

    try {
      const html2pdf = await loadHtml2Pdf()
      await html2pdf().set({
        margin: 0,
        filename: `${currentStyle.biz.replace(/\s+/g, '_')}_${layout}_${cuDocType === 'quote' ? 'Quotation' : 'Tax_Invoice'}.pdf`,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
        jsPDF: output === 'a4' ? { unit: 'mm', format: 'a4' } : { unit: 'px', format: [output === 'phone' ? 390 : 300, 1100] }
      }).from(element).save()
    } catch (error) {
      console.warn('Invoice PDF download failed; opening the print dialog instead.', error)
      window.print()
    } finally {
      element.remove()
      setPdfGenerating(false)
    }
  }

  // Build Full Invoxa Invoice Object matching EXACTLY what is displayed on the screen
  const buildInvoiceFromCurrentMixer = () => {
    const s = currentStyle

    const sellerGeo = cuSellerAddress
    const clientGeo = hiddenSections.customerDetails ? { address: '', city: '', state: '' } : cuClientAddress

    const items = fmtOf(s).rows.map((it, idx) => ({
      id: `item_mix_${Date.now()}_${idx}`,
      productId: cuItems[idx]?.productId || undefined,
      itemType: cuItems[idx]?.itemType || 'service',
      description: it.desc || '',
      hsnSac: it.hsn || '',
      quantity: parseFloat(it.qty ?? 1) || 0,
      rate: parseFloat(it.rate) || 0,
      taxRate: Number.isFinite(Number(it.gst !== undefined ? it.gst : s.gst))
        ? Number(it.gst !== undefined ? it.gst : s.gst)
        : 18,
      unit: it.unit || 'nos',
      sub: cuItems[idx]?.sub ?? it.sub ?? '',
      industry: cuItems[idx]?.industry || 'standard',
      batchNo: cuItems[idx]?.batchNo || '',
      expiryDate: cuItems[idx]?.expiryDate || '',
      mrp: cuItems[idx]?.mrp || '',
      purity: cuItems[idx]?.purity || '',
      grossWeight: cuItems[idx]?.grossWeight || '',
      makingCharges: cuItems[idx]?.makingCharges || '',
      itemSpec: cuItems[idx]?.itemSpec || ''
    }))

    const invGstin = s.gstin || ''
    const invNumber = s.invoiceNumber || ''
    if (!invNumber) throw new Error('Enter a document number before saving.')
    if (!items.length) throw new Error('Add at least one item before saving.')
    const actualItems = items
    const payments = [...(paymentInvoice?.payments || [])]
    const paymentTotals = calculateInvoiceTotals({ items: actualItems, discountRate: s.disc || 0, rcm: cuDocType === 'invoice' && cuRcm })
    const paymentDue = Math.max(0, paymentTotals.grandTotal - mixerCreditApplied)
    const legacyPaid = paymentInvoice?.legacyPaidAmount !== undefined
      ? Number(paymentInvoice.legacyPaidAmount) || 0
      : String(paymentInvoice?.status || '').toLowerCase() === 'paid' && !payments.length ? paymentDue : 0
    const previousPaid = Math.min(paymentDue, legacyPaid + payments.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0))
    const paymentAmount = cuDocType === 'invoice' ? Math.round((Number(cuPaymentAmount) + Number.EPSILON) * 100) / 100 : 0
    if (paymentAmount > paymentDue - previousPaid + 0.01) {
      throw new Error(`Payment received cannot exceed the remaining balance of ₹${Math.max(0, paymentDue - previousPaid).toFixed(2)}.`)
    }
    if (paymentAmount > 0) payments.push({
      id: makeMixerPaymentId(),
      amount: paymentAmount,
      date: cuPaymentDate || localDateValue(),
      method: cuPaymentMethod || 'Other',
      notes: 'Payment received while creating or editing invoice',
      createdAt: new Date().toISOString()
    })
    const totalPaid = Math.min(paymentDue, previousPaid + paymentAmount)
    const remainingBalance = Math.max(0, paymentDue - totalPaid)
    const paymentStatus = mixerInvoiceTotal <= 0.009
      ? 'Unpaid'
      : remainingBalance <= 0.009
      ? 'Paid'
      : s.dueDate && s.dueDate < localDateValue()
        ? 'Overdue'
        : totalPaid > 0 ? 'Partially paid' : 'Unpaid'

    return {
      id: invoiceToEdit?.id || `inv_${Date.now()}`,
      creationSource: 'template-mixer',
      customerId: cuCustomerId || undefined,
      poNumber: cuExtras.po || undefined,
      invoiceNumber: invNumber,
      docType: cuDocType,
      rcm: cuDocType === 'invoice' && cuRcm,
      industryType: cuIndustryType,
      industryDetails: s.industryDetails,
      isInterState: cuInter,
      ...(cuDocType === 'invoice' ? {
        customerCreditApplied: mixerCreditApplied,
        customerCreditApplications: allocateCustomerCredits(availableMixerCredits, mixerCreditApplied)
      } : {}),
      ...(cuDocType !== 'invoice' ? {
        quoteNumber: invNumber,
        quoteDate: cuDate || new Date().toISOString().split('T')[0],
        validUntil: cuDue || new Date(Date.now() + 15 * 86400000).toISOString().split('T')[0]
      } : {}),
      invoiceDate: s.invoiceDate || new Date().toISOString().split('T')[0],
      dueDate: s.dueDate || new Date(Date.now() + 15 * 86400000).toISOString().split('T')[0],
      status: cuDocType === 'invoice' ? paymentStatus : cuQuoteStatus,
      ...(cuDocType === 'invoice' ? { payments } : {}),
      theme: 'emerald',
      themeColor: activePalette ? activePalette.acc : (s.acc || '#0E5E5A'),
      layout: layout || 'band',
      artStyle: brandArt || 'none',
      paperTexture: paperFinish || 'white',
      stampActive: stampStyle || 'brand',
      seller: {
        name: s.biz || '',
        gstin: invGstin,
        pan: cuSellerContact.pan || (invGstin.length >= 12 ? invGstin.substring(2, 12) : ''),
        registrationDetails: cuSellerContact.registrationDetails || '',
        designation: cuSellerContact.designation || '',
        address: sellerGeo.address,
        city: sellerGeo.city,
        state: sellerGeo.state,
        pincode: cuSellerContact.pincode || '',
        phone: s.phone || '',
        email: s.email || '',
        authorizedSignatory: s.sign || ''
      },
      client: {
        name: s.client || '',
        gstin: s.cg || '',
        address: clientGeo.address,
        city: clientGeo.city,
        state: hiddenSections.customerDetails ? '' : String(clientGeo.state || cuPos).replace(/\s*\(\d+\)\s*$/, ''),
        pincode: hiddenSections.customerDetails ? '' : cuClientPincode || '',
        phone: hiddenSections.customerDetails ? '' : cuClientPhone || '',
        email: hiddenSections.customerDetails ? '' : cuClientEmail || ''
      },
      items: actualItems,
      discountRate: s.disc || 0,
      notes: Array.isArray(s.notes) ? s.notes.join('\n') : (s.notes || ''),
      terms: cuTerms,
      paymentDetails: {
        bankName: s.bank?.[0] || '',
        accountNumber: s.bank?.[1] || '',
        ifsc: s.bank?.[2] || '',
        branch: cuBranch,
        upiId: s.upi || '',
        upiQrUrl
      },
      upiQrUrl,
      reviewQrUrl,
      logoImgUrl,
      sigType,
      sigImgData,
      verifiedSeal,
      renderedHtml: getLatestRenderedHtml(),
      renderedHtmlVersion: INVOICE_RENDER_VERSION,
      templateId: currentStyle.id || currentStyleId || 'studio',
      advancePaid: currentStyle.adv !== undefined ? parseFloat(currentStyle.adv) : 0,
      templateStyle: currentStyle,
      templateRenderOptions: renderOptions
    }
  }

  // Handle Save Invoice directly from Mixer
  const handleSaveInvoice = async () => {
    const itemError = getMixerItemError()
    if (itemError) {
      setFillStepError(itemError)
      setExamplesEnabled(false)
      setShowTemplatePreview(false)
      setModalOpen(true)
      goToMixerStep('items')
      return
    }
    setIsSaving(true)
    setSaveSuccessToast(null)
    let newInvoice

    try {
      newInvoice = buildInvoiceFromCurrentMixer()
      const saveResult = onSaveInvoice ? await onSaveInvoice(newInvoice) : null
      setExamplesEnabled(false)
      const documentTypeLabel = cuDocType === 'quote' ? 'Quotation' : 'Invoice'
      setSaveSuccessToast({
        tone: saveResult?.tone || (saveResult?.savedToAccount === false && cuDocType === 'invoice' ? 'warning' : 'success'),
        message: saveResult?.message || (saveResult?.savedToAccount === false && cuDocType === 'invoice'
          ? `Invoice ${newInvoice.invoiceNumber} is saved in this browser only. Sign in to sync it to your account.`
          : `${documentTypeLabel} ${newInvoice.invoiceNumber} (${newInvoice.seller.name}) saved successfully!`),
        invoiceNumber: newInvoice.invoiceNumber,
        docType: cuDocType
      })
      if (cuDocType === 'invoice') {
        if (saveResult?.invoice) setSavedInvoiceOverride(saveResult.invoice)
        setCuPaymentAmount('')
      }
    } catch (err) {
      setSaveSuccessToast({
        tone: 'error',
        message: err.message || 'Invoice could not be saved. Please try again.',
        invoiceNumber: newInvoice?.invoiceNumber
      })
    } finally {
      setIsSaving(false)
    }

  }

  // Invalidate customPreviewHtml when design/content controls change so live template engine re-renders immediately
  const isInitialControlsRender = useRef(true)
  useEffect(() => {
    if (isInitialControlsRender.current) {
      isInitialControlsRender.current = false
      return
    }
    if (isTypingInlineRef.current) return
    setCustomPreviewHtml(null)
  }, [
    layout, output, detailLevel, invoiceCopy, textSize, activePalette, paletteName,
    paperFinish, paperColor, fontPairIdx, selectedLang, tableStyle, colRenames, stampStyle,
    sigType, sigImgData, logoImgUrl, upiQrUrl, reviewQrUrl, qrStyle, footerMsgType, footerCustomMsg, brandArt,
    festiveOcc, verifiedSeal, cuDocType, cuQuoteStatus, cuBiz, cuCity, cuGstin, cuSign,
    cuClient, cuCcity, cuCg, cuClientPhone, cuClientEmail, cuClientPincode, cuPos, cuInter, cuRcm, cuNo, cuDate, cuDue, cuPaymentAmount, cuPaymentDate, cuPaymentMethod, cuBank,
    cuAc, cuIfsc, cuUpi, cuAdv, cuDiscount, cuIndustryMeta, cuIndustryParty, cuExtras, cuItems, cuNotes, cuTerms,
    cuSellerAddress, cuSellerContact, cuBranch, cuClientAddress, cuIndustryType, cuCreditApplied
  ])

  // Generate Current Rendered HTML
  const examplePreviewStyle = {
    ...baseStyle,
    industryId: currentIndustryId,
    industryType: cuIndustryType,
    showUpiDetails: !hiddenSections.bankUpi,
    showBankDetails: !hiddenSections.bankUpi,
    bank: hiddenSections.bankUpi ? [] : baseStyle.bank,
    upi: hiddenSections.bankUpi ? '' : baseStyle.upi,
    hideNotes: Boolean(hiddenSections.notesTerms),
    hideSignature: Boolean(hiddenSections.branding)
  }
  const livePreviewHtml = sanitizeInvoiceHtml(render(
    examplesEnabled ? examplePreviewStyle : currentStyle,
    {
      ...renderOptions,
      showUpiQrPlaceholder: !hiddenSections.bankUpi,
      showReviewQrPlaceholder: !hiddenSections.bankUpi
    }
  ))

  if (showTemplateGallery && !invoiceToEdit) {
    return (
      <div className="template-mixer-view template-gallery-view">
        <header className="tm-gallery-header">
          <div>
            <span className="label">INVOICE DESIGNS</span>
            <h1>Choose a template</h1>
            <p className="muted">Open a design to see its invoice preview, then fill in your details.</p>
          </div>
          <span className="tm-gallery-count">{INDUSTRIES.length} templates</span>
        </header>

        <div className="tm-template-gallery-grid">
          {INDUSTRIES.map((industry) => {
            const style = STYLES.find(item => item.id === industry.s) || STYLES[0]
            const layoutName = LAYOUTS.find(([id]) => id === industry.l)?.[1] || 'Classic'
            const templateHtml = renderIndustryTemplateExample(industry, style)
            return (
              <button
                key={industry.id}
                type="button"
                className="tm-template-gallery-card"
                onClick={() => {
                  handleApplyIndustry(industry.id, true)
                  loadSelectedTemplateDetails(industry.id)
                  setExamplesEnabled(false)
                  setShowTemplateGallery(false)
                  setShowTemplatePreview(true)
                }}
                style={{
                  '--template-accent-soft': style.soft || '#e8f5ef'
                }}
              >
                <div className="tm-template-thumbnail" aria-hidden="true">
                  <div className="inv tm-template-rendered-invoice" dangerouslySetInnerHTML={{ __html: templateHtml }} />
                </div>
                <span className="tm-template-gallery-card-info">
                  <span><b>{industry.name.split('/')[0].trim()}</b><small>{style.name} · {layoutName}</small></span>
                  <span className="tm-template-gallery-open">Open <Icon name="arrowUpRight" size={16} /></span>
                </span>
              </button>
            )
          })}
        </div>
      </div>
    )
  }

  return (
    <div className={`template-mixer-view${showTemplatePreview ? ' template-preview-mode' : ''}`} onFocusCapture={handleTemplatePreviewFocus}>
      {/* Toast Notification Banner */}
      {saveSuccessToast && (
        <div style={{
          position: 'sticky',
          top: 10,
          zIndex: 9999,
          background: saveSuccessToast.tone === 'error'
            ? 'linear-gradient(135deg, #b91c1c, #dc2626)'
            : saveSuccessToast.tone === 'warning'
            ? 'linear-gradient(135deg, #b45309, #d97706)'
            : saveSuccessToast.tone === 'info'
              ? 'linear-gradient(135deg, #334155, #475569)'
              : 'linear-gradient(135deg, #090B1A, #4F46E5)',
          color: '#ffffff',
          padding: '12px 18px',
          borderRadius: 10,
          marginBottom: 16,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          boxShadow: saveSuccessToast.tone === 'error'
            ? '0 6px 20px rgba(185,28,28,0.25)'
            : saveSuccessToast.tone === 'info'
              ? '0 6px 20px rgba(51,65,85,0.25)'
              : '0 6px 20px rgba(21,134,90,0.3)',
          animation: 'slideDown 0.3s ease-out'
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Icon name={saveSuccessToast.kind === 'notice' ? 'refresh' : saveSuccessToast.tone === 'error' ? 'info' : 'checkCircle'} size={20} />
            <div>
              <strong style={{ display: 'block', fontSize: '0.95rem' }}>
                {saveSuccessToast.kind === 'notice' ? saveSuccessToast.title : saveSuccessToast.tone === 'error' ? 'Save failed' : saveSuccessToast.tone === 'warning' ? 'Saved in this browser' : `${saveSuccessToast.docType === 'quote' ? 'Quotation' : 'Invoice'} saved`}
              </strong>
              <span style={{ fontSize: '0.85rem', opacity: 0.95 }}>{saveSuccessToast.message || ''}</span>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {onNavigateToInvoices && saveSuccessToast.kind !== 'notice' && saveSuccessToast.tone !== 'error' && (
              <button
                type="button"
                onClick={() => onNavigateToInvoices(saveSuccessToast.docType)}
                style={{
                  background: '#ffffff',
                  color: '#4F46E5',
                  border: 'none',
                  padding: '6px 14px',
                  borderRadius: 6,
                  fontWeight: 700,
                  fontSize: '0.82rem',
                  cursor: 'pointer',
                  boxShadow: '0 2px 6px rgba(0,0,0,0.1)'
                }}
              >
                View in {saveSuccessToast.docType === 'quote' ? 'Quotations' : 'Invoices'} <Icon name="arrowUpRight" size={14} />
              </button>
            )}
            <button
              type="button"
              onClick={() => setSaveSuccessToast(null)}
              style={{
                background: 'none',
                border: 'none',
                color: '#ffffff',
                fontSize: '1.1rem',
                cursor: 'pointer',
                padding: '0 4px',
                opacity: 0.8
              }}
            >
              <Icon name="x" size={16} />
            </button>
          </div>
        </div>
      )}

      {/* Compact Mixer Header */}
      <div className="tm-head tm-head-compact">
        <div className="tm-head-row">
          {onNavigateToInvoices && (
            <button
              type="button"
              className="back-link-btn"
              onClick={() => onNavigateToInvoices(cuDocType)}
              title="Back"
              aria-label="Back"
            >
              <Icon name="arrowLeft" size={16} />
            </button>
          )}
          <div>
            <h1>{showTemplatePreview ? 'Template Preview' : 'Templates'}</h1>
            <p className="muted">{showTemplatePreview ? 'Review this invoice design before entering your details.' : 'Preview the selected design, then fill in your invoice details.'}</p>
          </div>
          {!invoiceToEdit && (
            <button
              type="button"
              className="chip tm-back-to-gallery"
              onClick={() => { setShowTemplatePreview(false); setShowTemplateGallery(true) }}
            >
              <Icon name="layout" size={15} /> All templates
            </button>
          )}
        </div>
      </div>

      {/* Main Mixer Layout: Left Controls + Right Live Stage */}
      <div className="mixer">
        {/* Left Side: Tabbed Controls Panel */}
        <div className="ctrl">
          <div className="tabs">
            {['start', 'basics', 'colour', 'type', 'arrange', 'brand', 'smart'].map((tabKey) => (
              <button
                key={tabKey}
                className="tab"
                aria-selected={activeTab === tabKey}
                onClick={() => setActiveTab(tabKey)}
              >
                {tabKey.charAt(0).toUpperCase() + tabKey.slice(1)}
              </button>
            ))}
          </div>

          {/* TAB 1: Start (19 Starters) */}
          {activeTab === 'start' && (
            <div className="panel">
              <div className="grp">
                <span className="label">Pick your industry · 19 starters</span>
                <div className="inds">
                  {INDUSTRIES.map((p) => {
                    const s = STYLES.find((x) => x.id === p.s)
                    const isSelected = currentIndustryId === p.id
                    return (
                      <button
                        key={p.id}
                        className="indb"
                        aria-pressed={isSelected}
                        onClick={() => handleApplyIndustry(p.id)}
                      >
                        <i>
                          <b style={{ background: s ? s.acc : '#0E5E5A' }}></b>
                          <b style={{ background: s ? s.acc2 : '#3FA79B' }}></b>
                        </i>
                        <span>
                          {p.name.split('/')[0]}
                          <small>{LAYOUTS.find((x) => x[0] === p.l)?.[1]} · {s?.name}</small>
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: Basics (Layout, Output, Detail, Text size) */}
          {activeTab === 'basics' && (
            <div className="panel">
              <div className="grp">
                <span className="label">Output Format</span>
                <div className="chips">
                  {OUTS.map(([id, n]) => (
                    <button
                      key={id}
                      className="chip"
                      aria-pressed={output === id}
                      onClick={() => {
                        setOutput(id)
                        setCustomPreviewHtml(null)
                      }}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grp">
                <span className="label">Layout Style (10 Designs)</span>
                <div className="chips">
                  {LAYOUTS.map(([id, n]) => (
                    <button
                      key={id}
                      className="chip"
                      aria-pressed={layout === id}
                      onClick={() => {
                        setLayout(id)
                        setCustomPreviewHtml(null)
                      }}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grp">
                <span className="label">Detail Level</span>
                <div className="chips">
                  {LVLS.map(([id, n]) => (
                    <button
                      key={id}
                      className="chip"
                      aria-pressed={detailLevel === id}
                      onClick={() => setDetailLevel(id)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grp">
                <div className="glabel">
                  <span className="label">GST Invoice Copy</span>
                  <span className="tag">Rule 48</span>
                </div>
                <div className="chips">
                  {['Original for recipient', 'Duplicate for transporter', 'Triplicate for supplier'].map((label, idx) => (
                    <button
                      key={idx}
                      className="chip"
                      aria-pressed={invoiceCopy === String(idx)}
                      onClick={() => setInvoiceCopy(String(idx))}
                    >
                      {label.split(' ')[0]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grp">
                <span className="label">Text Scale</span>
                <div className="chips">
                  {SIZES.map(([id, n]) => (
                    <button
                      key={id}
                      className="chip"
                      aria-pressed={textSize === id}
                      onClick={() => setTextSize(id)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: Colour (Logo palettes, 64 Palettes, Paper finishes) */}
          {activeTab === 'colour' && (
            <div className="panel">
              <div className="grp">
                <div className="glabel">
                  <span className="label">Palettes from your logo</span>
                  <span className="tag">AI Extract</span>
                </div>
                <div className="upload">
                  <label className="btn-upload" htmlFor="logoUploader">
                     Upload logo
                  </label>
                  <input
                    type="file"
                    id="logoUploader"
                    accept="image/*"
                    onChange={handleLogoUpload}
                  />
                  {logoImgUrl && (
                    <>
                      <img src={logoImgUrl} alt="Logo preview" />
                      <button
                        className="chip"
                        onClick={() => {
                          setLogoImgUrl(null)
                          setLogoPalettes([])
                        }}
                      >
                        Remove
                      </button>
                    </>
                  )}
                </div>
                {logoPalettes.length > 0 && (
                  <div className="pals" style={{ marginTop: 8 }}>
                    {logoPalettes.map(([pname, c1, c2], i) => (
                      <button
                        key={i}
                        className="pal"
                        aria-pressed={paletteName === pname}
                        onClick={() => {
                          setActivePalette(palFrom(c1, c2))
                          setPaletteName(pname)
                        }}
                      >
                        <i>
                          <b style={{ background: c1 }}></b>
                          <b style={{ background: c2 }}></b>
                        </i>
                        <span>{pname}</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="grp">
                <span className="label">Palette Library · 64 Colors</span>
                <div className="chips">
                  {Object.keys(PAL_FAM).map((fam) => (
                    <button
                      key={fam}
                      className="chip"
                      aria-pressed={palFamily === fam}
                      onClick={() => setPalFamily(fam)}
                    >
                      {fam}
                    </button>
                  ))}
                </div>
                <div className="pals" style={{ marginTop: 8 }}>
                  {PAL_FAM[palFamily]?.map(([pname, c1, c2], i) => (
                    <button
                      key={i}
                      className="pal"
                      aria-pressed={paletteName === pname}
                      onClick={() => {
                        setActivePalette(palFrom(c1, c2))
                        setPaletteName(pname)
                      }}
                    >
                      <i>
                        <b style={{ background: c1 }}></b>
                        <b style={{ background: c2 }}></b>
                      </i>
                      <span>{pname}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grp">
                <span className="label">Paper Finish Texture</span>
                <div className="chips">
                  {Object.entries(PAPERS).map(([key, [lbl]]) => (
                    <button
                      key={key}
                      className="chip"
                      aria-pressed={paperFinish === key}
                      onClick={() => {
                        setPaperFinish(key)
                        setPaperColor(null)
                      }}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: Type (42 font pairs and 10 invoice languages) */}
          {activeTab === 'type' && (
            <div className="panel">
              <div className="grp">
                <label className="label">Font Pair · 36 Curated Combinations</label>
                <select
                  className="form-input"
                  value={fontPairIdx}
                  onChange={(e) => setFontPairIdx(e.target.value)}
                >
                  <option value="">Match starter default</option>
                  {FONTPAIRS.map((fp, idx) => (
                    <option key={idx} value={String(idx)}>
                      {fp.fd} + {fp.fb}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grp">
                <div className="glabel">
                  <span className="label">Bilingual Indian Language Labels · 10</span>
                  <span className="tag">Native Scripts</span>
                </div>
                <div className="chips">
                  {LANGS.map(([code, name]) => (
                    <button
                      key={code}
                      className="chip"
                      aria-pressed={selectedLang === code}
                      onClick={() => setSelectedLang(code)}
                    >
                      {name}
                    </button>
                  ))}
                </div>
                <p className="note">Labels turn bilingual (Local + English) with matched Indian typography.</p>
              </div>
            </div>
          )}

          {/* TAB 5: Arrange (Table styles & Column renames) */}
          {activeTab === 'arrange' && (
            <div className="panel">
              <div className="grp">
                <span className="label">Table Style</span>
                <div className="chips">
                  {TABLES.map(([id, n]) => (
                    <button
                      key={id}
                      className="chip"
                      aria-pressed={tableStyle === id}
                      onClick={() => setTableStyle(id)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grp">
                <span className="label">Rename Line Item Columns</span>
                <div className="cols">
                  <input
                    type="text"
                    placeholder="Item"
                    value={colRenames.item}
                    onChange={(e) => setColRenames(p => ({ ...p, item: e.target.value }))}
                  />
                  <input
                    type="text"
                    placeholder="Qty"
                    value={colRenames.qty}
                    onChange={(e) => setColRenames(p => ({ ...p, qty: e.target.value }))}
                  />
                  <input
                    type="text"
                    placeholder="Rate"
                    value={colRenames.rate}
                    onChange={(e) => setColRenames(p => ({ ...p, rate: e.target.value }))}
                  />
                  <input
                    type="text"
                    placeholder="Amount"
                    value={colRenames.amt}
                    onChange={(e) => setColRenames(p => ({ ...p, amt: e.target.value }))}
                  />
                </div>
                <p className="note">For example: Item → Treatment, Qty → Hours, Rate → Per plate.</p>
              </div>
            </div>
          )}

          {/* TAB 6: Brand (Stamp, Signature, UPI QR, Footer note) */}
          {activeTab === 'brand' && (
            <div className="panel">
              <div className="grp">
                <div className="glabel">
                  <span className="label">Company Stamp / Seal</span>
                  <span className="tag">Circular SVG</span>
                </div>
                <div className="chips">
                  {STAMPS.map(([id, n]) => (
                    <button
                      key={id}
                      className="chip"
                      aria-pressed={stampStyle === id}
                      onClick={() => setStampStyle(id)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grp">
                <span className="label">Signature Style</span>
                <div className="chips">
                  {SIGS.map(([id, n]) => (
                    <button
                      key={id}
                      className="chip"
                      aria-pressed={sigType === id}
                      onClick={() => setSigType(id)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                {sigType === 'drawn' && (
                  <div style={{ marginTop: 8 }}>
                    <canvas ref={canvasRef} className="pad" width={520} height={180} />
                    <div style={{ marginTop: 4 }}>
                      <button
                        className="chip"
                        onClick={() => {
                          const canvas = canvasRef.current
                          if (canvas) {
                            const ctx = canvas.getContext('2d')
                            ctx.clearRect(0, 0, canvas.width, canvas.height)
                            setSigImgData(null)
                          }
                        }}
                      >
                        Clear Signature
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="grp">
                <div className="glabel">
                  <span className="label">UPI QR Style</span>
                  <span className="tag">Auto Pay</span>
                </div>
                <div className="chips">
                  {QRS.map(([id, n]) => (
                    <button
                      key={id}
                      className="chip"
                      aria-pressed={qrStyle === id}
                      onClick={() => setQrStyle(id)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grp">
                <div className="glabel">
                  <span className="label">Footer Banner Message</span>
                  <span className="tag">Repeat Sales</span>
                </div>
                <div className="chips">
                  {MSGS.map(([id, n]) => (
                    <button
                      key={id}
                      className="chip"
                      aria-pressed={footerMsgType === id}
                      onClick={() => {
                        setFooterMsgType(id)
                        setFooterCustomMsg(msgDefault(id, currentStyle))
                      }}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                {footerMsgType !== 'none' && (
                  <input
                    type="text"
                    className="form-input"
                    style={{ marginTop: 6 }}
                    value={footerCustomMsg}
                    onChange={(e) => setFooterCustomMsg(e.target.value)}
                  />
                )}
              </div>
            </div>
          )}

          {/* TAB 7: Smart (Generative Art, Status, Festive banner, Seal) */}
          {activeTab === 'smart' && (
            <div className="panel">
              <div className="grp">
                <div className="glabel">
                  <span className="label">Generative Brand Art</span>
                  <span className="tag">Algorithmic</span>
                </div>
                <div className="chips">
                  {ARTS.map(([id, n]) => (
                    <button
                      key={id}
                      className="chip"
                      aria-pressed={brandArt === id}
                      onClick={() => setBrandArt(id)}
                    >
                      {n}
                    </button>
                  ))}
                  <button
                    className="chip new"
                    onClick={() => setArtVariation(v => v + 1)}
                  >
                    <Icon name="sparkles" size={15} /> New variation
                  </button>
                </div>
              </div>

              <div className="grp">
                <div className="glabel">
                  <span className="label">Invoice Payment Status</span>
                  <span className="tag">Calculated</span>
                </div>
                <div className={`invoice-payment-status status-${mixerPaymentStatus.toLowerCase().replace(/\s+/g, '-')}`} aria-live="polite">
                  {mixerPaymentStatus}
                </div>
                <small className="invoice-payment-status-help">Based on payments received and the due date entered in Fill Details.</small>
              </div>

              <div className="grp">
                <div className="glabel">
                  <span className="label">Festive Auto-Theme</span>
                  <span className="tag">Season Auto</span>
                </div>
                <div className="chips">
                  {OCCS.map(([id, n]) => (
                    <button
                      key={id}
                      className="chip"
                      aria-pressed={festiveOcc === id}
                      onClick={() => setFestiveOcc(id)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grp">
                <div className="glabel">
                  <span className="label">Tamper-Proof Verification Seal</span>
                </div>
                <div className="chips">
                  <button
                    className="chip"
                    aria-pressed={verifiedSeal}
                    onClick={() => setVerifiedSeal(true)}
                  >
                    On
                  </button>
                  <button
                    className="chip"
                    aria-pressed={!verifiedSeal}
                    onClick={() => setVerifiedSeal(false)}
                  >
                    Off
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right Side: Live Stage & Interactive Preview */}
        <div className="stage">
          {/* Editing Mode Banner */}
          {invoiceToEdit && (
            <div style={{
              width: '100%',
              background: '#eff6ff',
              border: '1.5px solid #93c5fd',
              color: '#1e40af',
              padding: '10px 16px',
              borderRadius: 10,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              boxShadow: '0 2px 6px rgba(37,99,235,0.08)'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <Icon name="edit" size={16} />
                <div>
                  <strong style={{ display: 'block', fontSize: '0.92rem' }}>Editing Saved Invoice:</strong>
                  <span style={{ fontSize: '0.84rem', color: '#3b82f6' }}>
                    {cuNo || invoiceToEdit.invoiceNumber} — {cuBiz || invoiceToEdit.seller?.name}
                  </span>
                </div>
              </div>
              {onClearEditInvoice && (
                <button
                  type="button"
                  onClick={onClearEditInvoice}
                  style={{
                    background: '#ffffff',
                    border: '1px solid #bfdbfe',
                    color: '#2563eb',
                    padding: '6px 12px',
                    borderRadius: 6,
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: '0.8rem',
                    boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
                  }}
                >
                  <Icon name="x" size={14} /> Exit Edit
                </button>
              )}
            </div>
          )}

          {/* Active Starter Bar with Undo / Redo / Revert Controls */}
          <div className="basebar" style={{ width: '100%', maxWidth: '100%', boxSizing: 'border-box', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', padding: '10px 14px' }}>
            <div className="bn" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="label" style={{ fontWeight: 600, color: '#64748b' }}>Active Starter:</span>
              <span style={{ fontWeight: 700, fontSize: '0.95rem', color: '#0f172a' }}>{baseStarterName}</span>
            </div>
            <div className="bb" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <div style={{ display: 'inline-flex', gap: 6, background: '#f8fafc', border: '1px solid #e2e8f0', padding: '4px 6px', borderRadius: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="chip tm-icon-chip"
                  onClick={handleUndo}
                  disabled={!canUndo}
                  title="Undo last change"
                  aria-label="Undo last change"
                  style={{ padding: '4px 9px', fontSize: '12px', fontWeight: 600 }}
                >
                  <Icon name="undo" size={14} />
                  <span className="tm-chip-label">Undo</span>
                </button>
                <button
                  type="button"
                  className="chip tm-icon-chip"
                  onClick={handleRedo}
                  disabled={!canRedo}
                  title="Redo change"
                  aria-label="Redo change"
                  style={{ padding: '4px 9px', fontSize: '12px', fontWeight: 600 }}
                >
                  <Icon name="redo" size={14} />
                  <span className="tm-chip-label">Redo</span>
                </button>
                <button
                  type="button"
                  className="chip tm-icon-chip"
                  onClick={handleRevertToDraft}
                  title="Revert back to initial draft"
                  aria-label="Revert back to initial draft"
                  style={{ color: '#dc2626', fontWeight: 600, padding: '4px 9px', fontSize: '12px' }}
                >
                  <Icon name="clock" size={14} />
                  <span className="tm-chip-label">Revert</span>
                </button>
                <button
                  type="button"
                  className="chip tm-icon-chip"
                  onClick={handleResetToStarter}
                  title="Reset layout and design back to starter defaults"
                  aria-label="Reset to starter defaults"
                  style={{ color: '#0284c7', fontWeight: 600, padding: '4px 9px', fontSize: '12px' }}
                >
                  <Icon name="refresh" size={14} />
                  <span className="tm-chip-label">Reset</span>
                </button>
              </div>
            </div>
          </div>

          {/* Action Steps Bar */}
          <div id="actBar" style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" className="chip" onClick={() => { setExamplesEnabled(false); setShowTemplatePreview(false); setModalOpen(true) }} title="Fill invoice details">
              <Icon name="edit" size={15} /> Fill Details
            </button>
            {showTemplatePreview ? (
              <button type="button" className="chip cuPri" onClick={() => setShowTemplatePreview(false)} title="Customize this template">
                <Icon name="settings" size={15} /> Customize Design
              </button>
            ) : (
              <>
                <button
                  type="button"
                  className="chip cuPri"
                  onClick={handleDownloadPdf}
                  disabled={pdfGenerating}
                  title="Download PDF"
                >
                  <Icon name={pdfGenerating ? 'clock' : 'download'} size={15} />
                  {pdfGenerating ? 'PDF…' : 'PDF'}
                </button>
                <button
                  type="button"
                  className="chip mixer-inline-save"
                  onClick={handleSaveInvoice}
                  disabled={isSaving}
                  style={{
                    background: '#4F46E5',
                    color: '#ffffff',
                    fontWeight: 700,
                    padding: '6px 14px',
                    borderRadius: 8,
                    border: 'none',
                    cursor: isSaving ? 'not-allowed' : 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    boxShadow: '0 2px 8px rgba(79,70,229,0.28)'
                  }}
                  title="Save this invoice to your list of invoices"
                >
                  <Icon name={isSaving ? 'clock' : 'checkCircle'} size={15} />
                  {isSaving ? 'Saving…' : 'Save'}
                </button>
              </>
            )}
          </div>

          {/* Live Rendered Invoice */}
          {examplesEnabled && <div className="invoice-preview-example-caption">Examples appear in the preview only. Enter your own details in Fill Details.</div>}
          <div className="template-mixer-invoice-frame">
            <div
              ref={stageRef}
              className="inv"
              data-preview-highlight={activePreviewHighlight.section || undefined}
              data-preview-item-index={activePreviewHighlight.section === 'items' && activePreviewHighlight.itemIndex !== null ? activePreviewHighlight.itemIndex : undefined}
              dangerouslySetInnerHTML={{ __html: livePreviewHtml }}
            />
          </div>

        </div>
      </div>

      {/* Interactive Customizer Modal (cuModal) */}
      {modalOpen && createPortal((
        <div id="cuModal" className="cu-modal-has-split" role="dialog" aria-modal="true">
          <div className="cuBox">
            <div className="cuHd">
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="chip cu-back-btn"
                  onClick={() => setModalOpen(false)}
                  style={{
                    background: '#f1f5f9',
                    color: '#0f172a',
                    fontWeight: 700,
                    border: '1px solid #cbd5e1',
                    padding: '5px 12px',
                    fontSize: '13px'
                  }}
                  title="Back to Templates"
                >
                  <Icon name="arrowLeft" size={15} />
                  Back to Templates
                </button>
                <b style={{ fontSize: '0.95rem' }}>Fill Details</b>
              </div>

              <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="chip"
                  onClick={() => setModalOpen(false)}
                  title="Close modal"
                  style={{ fontWeight: 700, padding: '4px 8px', fontSize: '13px' }}
                >
                  <Icon name="x" size={16} />
                </button>
              </div>
            </div>

            {/* STEP 1: Form Fields */}
            <div className="cuBd cuBd-form" key="cu-modal-step-1">
                <div className="cuBd-form-layout">
                <div className="cuBd-form-fields">
                  {!invoiceToEdit && <p className="invoice-payment-status-help">This template starts with editable example details and items. Replace the sample customer, business, tax and payment details with your own before saving.</p>}
                    {MIXER_OPTIONAL_SECTIONS.some(sec => hiddenSections[sec.key]) && (
                      <div className="removed-sections-bar" style={{ marginBottom: 14 }}>
                        <span className="removed-sections-label">Removed from invoice:</span>
                        <div className="removed-sections-chips">
                          {MIXER_OPTIONAL_SECTIONS.filter(sec => hiddenSections[sec.key]).map(sec => (
                            <button
                              key={sec.key}
                              type="button"
                              className="restore-section-chip"
                              onClick={() => toggleMixerSection(sec.key, false)}
                            >
                              + {sec.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                {renderMixerStep('items', (<>
                  <p className="invoice-line-help">Choose Product or Service for each line, then select a saved item or enter the details.</p>
                  {cuItems.map((item, idx) => (
                  <div key={idx} className="cuR cu-item-card" data-preview-section="items" data-preview-item-index={idx}>
                    <div className="cu-item-fields">
                      {products.length > 0 && (
                        <label className="cu-item-wide">Saved product or service
                          <select value={item.productId || ''} onChange={event => handleMixerSelectProduct(idx, event.target.value)}>
                            <option value="">Enter manually</option>
                            {products.map(product => <option key={product.id} value={product.id}>{product.name || product.description || 'Catalog item'}{product.itemType ? ' · ' + product.itemType : ''}</option>)}
                          </select>
                        </label>
                      )}
                      <label>Item type
                        <select value={item.itemType || (isMixerProductLine(item) ? 'product' : '')} onChange={event => {
                          const itemType = event.target.value
                          setCuItems(prev => prev.map((entry, i) => i === idx ? { ...entry, itemType, productId: '', qty: itemType === 'service' ? 1 : entry.qty, unit: itemType === 'service' ? 'job' : 'nos' } : entry))
                        }}>
                          <option value="">Choose type</option><option value="product">Product</option><option value="service">Service</option>
                        </select>
                      </label>
                      <label className="cu-item-wide">Item description
                        <input value={item.desc || ''} onChange={e => updateMixerItem(idx, 'desc', e.target.value)} />
                      </label>
                      <label className="cu-item-wide">Additional description
                        <input value={item.sub || ''} onChange={e => updateMixerItem(idx, 'sub', e.target.value)} />
                      </label>
                      <label>HSN / SAC
                        <input value={item.hsn || ''} onChange={e => updateMixerItem(idx, 'hsn', e.target.value)} />
                      </label>
                      <label>Unit
                        <BillingUnitSelect value={item.unit || ''} onChange={unit => updateMixerItem(idx, 'unit', unit)} />
                      </label>
                      {(isMixerProductLine(item) || Number(item.qty) !== 1 || /^(hrs?|hours?|months?|nights?|days?|sessions?|plates?|trips?|tests?)$/i.test(item.unit || '')) && (
                        <label>{isMixerProductLine(item) ? 'Quantity' : 'Billed units'}
                          <input type="number" min="0" step="any" value={item.qty ?? 1} onChange={e => updateMixerItem(idx, 'qty', e.target.value)} />
                        </label>
                      )}
                      <label>Rate (₹)
                        <input type="number" min="0" step="0.01" value={item.rate ?? 0} onChange={e => updateMixerItem(idx, 'rate', e.target.value)} />
                      </label>
                      <label>GST (%)
                        <input type="number" min="0" max="100" step="0.01" value={item.gst ?? 18} onChange={e => updateMixerItem(idx, 'gst', e.target.value)} />
                      </label>
                    </div>
                    {(['pharmacy', 'jewellery', 'wholesale', 'construction', 'hospitality'].includes(cuIndustryType)) && (
                      <details className="invoice-item-extra-details">
                        <summary>Optional item details</summary>
                        <div className="cu-item-fields">
                          {Object.entries({
                            ...(cuIndustryType === 'pharmacy' ? { batchNo: 'Batch No.', expiryDate: 'Expiry (MM/YY)', mrp: 'MRP (₹)' } : {}),
                            ...(cuIndustryType === 'jewellery' ? { purity: 'Purity', grossWeight: 'Weight (g)', makingCharges: 'Making charges (₹)' } : {}),
                            ...(['wholesale', 'construction', 'hospitality'].includes(cuIndustryType) ? { itemSpec: 'Item specification / pack / room / stage' } : {})
                          }).map(([key, label]) => (
                              <label key={key}>{label}<input type={['mrp', 'grossWeight', 'makingCharges'].includes(key) ? 'number' : 'text'} min="0" step="any" value={item[key] || ''} onChange={e => updateMixerItem(idx, key, e.target.value)} /></label>
                          ))}
                        </div>
                      </details>
                    )}
                    <button
                      type="button"
                      className="chip"
                      title="Remove item"
                      aria-label="Remove item"
                      onClick={() => setCuItems(prev => prev.filter((_, i) => i !== idx))}
                    >
                      <Icon name="x" size={14} /> Remove item
                    </button>
                  </div>
                ))}

                <button
                  type="button"
                  className="chip"
                  onClick={() => setCuItems(prev => [...prev, { itemType: '', desc: '', sub: '', hsn: '', qty: 1, rate: 0, gst: 18, unit: 'nos' }])}
                >
                  + Add Item
                </button>
                {fillStepError && getMixerItemError() && <p className="invoice-line-error" role="alert">{fillStepError}</p>}

                </>))}
                {renderMixerStep('customer', (<div className="cuG">
                  <div data-preview-section="customer">
                    <label>Select saved customer</label>
                    <select value={selectedMixerCustomerId} onChange={event => handleMixerSelectCustomer(event.target.value)}>
                      <option value="">Choose a customer or enter details manually</option>
                      {customers.map(customer => <option key={customer.id} value={customer.id}>{customer.name || customer.companyName || 'Customer'}{customer.phone ? ` · ${customer.phone}` : ''}</option>)}
                    </select>
                    <small className="invoice-payment-status-help">Selecting a customer fills their saved details below.</small>
                  </div>
                  <div data-preview-section="customer">
                    <label>Customer Name</label>
                    <input value={cuClient} onChange={e => { setCuCustomerId(''); setCuCreditApplied(0); setCuClient(e.target.value); }} />
                  </div>
                  {!hiddenSections.customerDetails && (
                  <>
                  <div data-preview-section="customer" style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 4 }}>
                    <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#64748b' }}>Customer Address, GSTIN &amp; Contact</span>
                    <button type="button" className="section-remove-btn" onClick={() => toggleMixerSection('customerDetails', true)}>
                      <Icon name="x" size={13} /> Remove
                    </button>
                  </div>
                  {Object.entries({ address: 'Billing Address', city: 'Customer City', state: 'Customer State / Place of Supply' }).map(([key, label]) => (
                    <div key={key} data-preview-section="customer">
                      <label>{label}</label>
                      <input value={key === 'state' ? (cuClientAddress.state || cuPos || '') : (cuClientAddress[key] || '')} onChange={e => changeClientAddress(key, e.target.value)} />
                    </div>
                  ))}
                  <div data-preview-section="customer">
                    <label>Customer GSTIN</label>
                    <input value={cuCg} onChange={e => { setCuCustomerId(''); setCuCg(e.target.value); }} />
                  </div>
                  <div data-preview-section="customer">
                    <label>Customer Phone</label>
                    <input type="tel" value={cuClientPhone} onChange={e => { setCuCustomerId(''); setCuCreditApplied(0); setCuClientPhone(e.target.value); }} />
                  </div>
                  <div data-preview-section="customer">
                    <label>Customer Email</label>
                    <input type="email" value={cuClientEmail} onChange={e => { setCuCustomerId(''); setCuCreditApplied(0); setCuClientEmail(e.target.value); }} />
                  </div>
                  <div data-preview-section="customer">
                    <label>Customer Pincode</label>
                    <input value={cuClientPincode} onChange={e => { setCuCustomerId(''); setCuClientPincode(e.target.value); }} />
                  </div>
                  </>
                  )}
                  {cuDocType === 'invoice' && (availableMixerCredit > 0 || cuCreditApplied > 0) && (
                    <div data-preview-section="customer" style={{ gridColumn: '1 / -1' }}>
                      <label>Available customer credit</label>
                      <input type="number" min="0" max={Math.min(availableMixerCredit, mixerInvoiceTotal)} step="0.01"
                        value={cuCreditApplied} onChange={e => setCuCreditApplied(Math.max(0, Math.min(Number(e.target.value) || 0, availableMixerCredit, mixerInvoiceTotal)))} />
                      <button type="button" className="secondary-btn" onClick={() => setCuCreditApplied(Math.min(availableMixerCredit, mixerInvoiceTotal))}>Apply available credit</button>
                      <small>{formatINR(availableMixerCredit)} available for this customer.</small>
                    </div>
                  )}

                </div>))}
                {renderMixerStep('document', (<div className="cuG">
                  <div style={{ marginBottom: 12 }} data-preview-section="document">
                  <label>Document Type</label>
                  <select
                    value={cuDocType}
                    onChange={(e) => handleMixerDocumentTypeChange(e.target.value)}
                  >
                    <option value="invoice">Tax Invoice</option>
                    <option value="quote">Quotation</option>
                  </select>
                </div>

                  <div data-preview-section="document">
                    <label>Industry Format</label>
                    <select value={cuIndustryType} onChange={e => handleMixerIndustryTypeChange(e.target.value)}>
                      {INDUSTRY_PROFILES.map(profile => <option key={profile.id} value={profile.id}>{profile.label}</option>)}
                    </select>
                  </div>
                  <div data-preview-section="document">
                    <label>Invoice / Quote Number</label>
                    <input value={cuNo} onChange={e => setCuNo(e.target.value)} />
                  </div>
                  <div data-preview-section="document">
                    <label>{cuDocType === 'quote' ? 'Quotation Date' : 'Invoice Date'}</label>
                    <input type="date" value={cuDate} onChange={e => setCuDate(e.target.value)} />
                  </div>
                  <div data-preview-section="document">
                    <label>{cuDocType === 'invoice' ? 'Payment Due Date' : 'Valid Until'}</label>
                    <input type="date" value={cuDue} onChange={e => { setCuDue(e.target.value); setCustomPreviewHtml(null); }} />
                  </div>
                  <div data-preview-section="document">
                    <label>PO / Reference</label>
                    <input value={cuExtras.po} onChange={e => setCuExtras(prev => ({ ...prev, po: e.target.value }))} />
                  </div>
                  {visibleIndustryMeta.length > 0 && <>
                    <div style={{ gridColumn: '1 / -1' }}><strong>Industry details</strong></div>
                    {visibleIndustryMeta.map(([label, value], index) => (
                      <label key={`${label}-${index}`} data-preview-section="document">
                        {label}
                        <input value={value} onChange={e => setCuIndustryMeta(prev => prev.map(entry => entry[0] === label ? [entry[0], e.target.value] : entry))} />
                      </label>
                    ))}
                  </>}
                  {visibleIndustryParty.label && <>
                    <div style={{ gridColumn: '1 / -1' }}><strong>{visibleIndustryParty.label}</strong></div>
                    {Object.entries({ name: 'Name', address: 'Address', gstin: 'GSTIN', state: 'State' }).map(([key, label]) => (
                      <label key={key} data-preview-section="customer">
                        {visibleIndustryParty.label} {label}
                        <input value={cuIndustryParty[key] || ''} onChange={e => setCuIndustryParty(prev => ({ ...prev, [key]: e.target.value }))} />
                      </label>
                    ))}
                  </>}
                  {Object.entries(templateExtraLabels).filter(([key]) => (
                    (industryFieldKeys[cuIndustryType] || []).includes(key)
                  ) && !visibleIndustryMeta.some(([label]) => industryMetaMatchesField(label, key)) && !((key === 'ship' && /ship to/i.test(visibleIndustryParty.label)) || (key === 'siteName' && /site|project/i.test(visibleIndustryParty.label)))).map(([key, label]) => (
                    <label key={key} data-preview-section="document">
                      {label}
                      <input value={cuExtras[key] || ''} onChange={e => setCuExtras(prev => ({ ...prev, [key]: e.target.value }))} />
                    </label>
                  ))}
                  {cuDocType === 'invoice' && <>
                    <div data-preview-section="payment">
                      <label>Payment Status</label>
                      <div className={`invoice-payment-status status-${mixerPaymentStatus.toLowerCase().replace(/\s+/g, '-')}`} aria-live="polite">{mixerPaymentStatus}</div>
                      <small className="invoice-payment-status-help">Unpaid, Partially paid, Paid, or Overdue is calculated automatically.</small>
                    </div>
                    <div data-preview-section="payment">
                      <label>Payment received now (₹)</label>
                      <input type="number" min="0" max={mixerBalanceDue + (Number(cuPaymentAmount) || 0)} step="0.01" value={cuPaymentAmount} placeholder="Leave blank if unpaid" onChange={event => { setCuPaymentAmount(event.target.value); setCustomPreviewHtml(null); }} />
                      <small className="invoice-payment-status-help">Balance due after this payment: <strong>{formatINR(mixerBalanceDue)}</strong>. This payment is added to the invoice history when saved.</small>
                    </div>
                    <div data-preview-section="payment">
                      <label>Payment date</label>
                      <input type="date" value={cuPaymentDate} onChange={event => setCuPaymentDate(event.target.value)} />
                    </div>
                    <div data-preview-section="payment">
                      <label>Payment method</label>
                      <select value={cuPaymentMethod} onChange={event => setCuPaymentMethod(event.target.value)}>
                        <option>Bank Transfer</option><option>UPI</option><option>Cash</option><option>Cheque</option><option>Card</option><option>Other</option>
                      </select>
                    </div>
                  </>}
                  {cuDocType === 'quote' && <div data-preview-section="document">
                    <label>Document Status</label>
                    <select value={cuQuoteStatus} onChange={e => setCuQuoteStatus(e.target.value)}>
                      {['Draft', 'Sent', 'Accepted', 'Rejected', 'Converted'].map(status => <option key={status}>{status}</option>)}
                    </select>
                  </div>}
                <label data-preview-section="totals" style={{ margin: '14px 0 8px', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={cuInter}
                    onChange={e => setCuInter(e.target.checked)}
                  />
                  Customer is in another state (charge IGST instead of CGST + SGST)
                </label>
                {cuDocType === 'invoice' && (
                  <label data-preview-section="totals" style={{ margin: '8px 0', display: 'flex', alignItems: 'center', gap: 8 }}>
                    <input type="checkbox" checked={cuRcm} onChange={event => setCuRcm(event.target.checked)} />
                    Reverse charge applies (GST is payable by the recipient)
                  </label>
                )}


                </div>))}
                {renderMixerStep('seller', (<div className="cuG">
                  <div data-preview-section="seller"><label>Business / Company Name</label><input value={cuBiz} onChange={e => setCuBiz(e.target.value)} /></div>
                  <div data-preview-section="seller"><label>Your GSTIN</label><input value={cuGstin} onChange={e => setCuGstin(e.target.value)} /></div>
                  {Object.entries({ address: 'Business Address', city: 'Business City', state: 'Business State' }).map(([key, label]) => (
                    <div key={key} data-preview-section="seller"><label>{label}</label>
                      <input value={cuSellerAddress[key] || ''} onChange={e => changeSellerAddress(key, e.target.value)} /></div>
                  ))}
                  {Object.entries({ phone: 'Business Phone', email: 'Business Email', pan: 'Business PAN', pincode: 'Business Pincode', registrationDetails: 'Business registration / licence details', designation: 'Signatory title / role' }).map(([key, label]) => (
                    <div key={key} data-preview-section="seller"><label>{label}</label>
                      <input type={key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text'} value={cuSellerContact[key] || ''}
                        onChange={e => setCuSellerContact(prev => ({ ...prev, [key]: e.target.value }))} /></div>
                  ))}
                  <div data-preview-section="seller"><label>Authorized Signatory</label><input value={cuSign} onChange={e => setCuSign(e.target.value)} /></div>

                </div>))}
                {renderMixerStep('payment', (<div className="cuG">
                  <div data-preview-section="totals">
                    <label>Discount (%)</label>
                    <input type="number" min="0" max="100" step="0.01" value={cuDiscount} onChange={e => setCuDiscount(e.target.value)} />
                  </div>
                  <div data-preview-section="totals">
                    <label>Advance line on template (₹)</label>
                    <input
                      type="number"
                      placeholder="0"
                      value={cuAdv}
                      onChange={e => { setCuAdv(parseFloat(e.target.value) || 0); setCustomPreviewHtml(null); }}
                    />
                    <small className="invoice-payment-status-help">Design line only; record actual payments above.</small>
                  </div>
                  {!hiddenSections.bankUpi && (
                  <>
                  <div data-preview-section="payment" style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 4 }}>
                    <span style={{ fontSize: '0.78rem', fontWeight: 700, color: '#64748b' }}>Bank &amp; UPI Payment Details</span>
                    <button type="button" className="section-remove-btn" onClick={() => toggleMixerSection('bankUpi', true)}>
                      <Icon name="x" size={13} /> Remove
                    </button>
                  </div>
                  <div data-preview-section="payment">
                    <label>UPI ID</label>
                    <input value={cuUpi} onChange={e => setCuUpi(e.target.value)} />
                  </div>
                  <div data-preview-section="payment" style={{ gridColumn: '1 / -1', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                    {[
                      { id: 'cuModalUpiQrUpload', label: 'UPI Payment QR', value: upiQrUrl, setValue: setUpiQrUrl, isReview: false },
                      { id: 'cuModalReviewQrUpload', label: 'Rate Us QR', value: reviewQrUrl, setValue: setReviewQrUrl, isReview: true }
                    ].map(qrField => (
                      <div key={qrField.id} style={{ background: '#fff', border: '1px solid #e2e8f0', borderRadius: 8, padding: 10 }}>
                        <label style={{ display: 'block', marginBottom: 7, fontSize: '0.78rem', fontWeight: 700, color: '#334155' }}>{qrField.label}</label>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                          {qrField.value ? (
                            <img src={qrField.value} alt={`${qrField.label} preview`} style={{ width: 52, height: 52, objectFit: 'contain', background: '#fff', border: '1px solid #cbd5e1', borderRadius: 6 }} />
                          ) : (
                            <small style={{ flex: 1, color: '#64748b', fontSize: '0.72rem' }}>No custom QR uploaded</small>
                          )}
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                            <label htmlFor={qrField.id} style={{ cursor: 'pointer', color: '#0284c7', fontSize: '0.75rem', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <Icon name={qrField.value ? 'image' : 'upload'} size={14} />
                              {qrField.value ? 'Replace image' : 'Upload image'}
                            </label>
                            <input id={qrField.id} type="file" accept="image/*" style={{ display: 'none' }} onChange={e => handleQrUpload(e, qrField.setValue, qrField.isReview)} />
                            {qrField.value && (
                              <button type="button" className="chip" onClick={() => { qrField.setValue(null); setCustomPreviewHtml(null) }} style={{ padding: '2px 7px', fontSize: '0.7rem', color: '#b91c1c', borderColor: '#fca5a5' }}>
                                Remove
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div data-preview-section="payment">
                    <label>Bank Name</label>
                    <input value={cuBank} onChange={e => setCuBank(e.target.value)} />
                  </div>
                  <div data-preview-section="payment">
                    <label>Bank Account Number</label>
                    <input value={cuAc} onChange={e => setCuAc(e.target.value)} />
                  </div>
                  <div data-preview-section="payment">
                    <label>Bank IFSC Code</label>
                    <input value={cuIfsc} onChange={e => setCuIfsc(e.target.value)} />
                  </div>
                  </>
                  )}
                </div>))}
                {renderMixerStep('branding', (<>
                {/* Branding: Logo, Company Seal, and Signature */}
                {!hiddenSections.branding && (
                <div className="cu-brand-section" data-preview-section="seller" style={{
                  background: '#ffffff',
                  border: '1px solid #dde1ea',
                  borderRadius: 12,
                  padding: '14px 16px',
                  marginBottom: 16
                }}>
                  <div className="card-title-row" style={{ marginBottom: 12 }}>
                    <span style={{ fontWeight: 700, fontSize: '0.95rem', color: '#0f172a' }}>
                      Logo, Company Seal &amp; Signature
                    </span>
                    <button type="button" className="section-remove-btn" onClick={() => toggleMixerSection('branding', true)}>
                      <Icon name="x" size={13} /> Remove
                    </button>
                  </div>

                  <div style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))',
                    gap: 14
                  }}>
                    {/* 1. Upload Logo */}
                    <div style={{ background: '#f8fafc', padding: 12, borderRadius: 10, border: '1px solid #e2e8f0' }}>
                      <label style={{ fontWeight: 600, fontSize: '0.82rem', color: '#334155', display: 'block', marginBottom: 6 }}>
                         Company Logo
                      </label>
                      {logoImgUrl ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <img
                            src={logoImgUrl}
                            alt="Logo preview"
                            style={{ width: 48, height: 48, objectFit: 'contain', background: '#fff', borderRadius: 8, border: '1px solid #cbd5e1', padding: 4 }}
                          />
                          <div>
                            <span style={{ fontSize: '0.78rem', color: '#4F46E5', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}><Icon name="checkCircle" size={14} /> Logo uploaded</span>
                            <button
                              type="button"
                              className="chip"
                              onClick={() => {
                                setLogoImgUrl(null)
                                setLogoPalettes([])
                                setCustomPreviewHtml(null)
                              }}
                              style={{ padding: '3px 8px', fontSize: '11px', marginTop: 4, background: '#fee2e2', color: '#b91c1c', border: '1px solid #fca5a5' }}
                            >
                              <Icon name="x" size={12} /> Remove
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div>
                          <label
                            htmlFor="cuModalLogoUpload"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              padding: '7px 12px',
                              background: '#ffffff',
                              border: '1px dashed #0284c7',
                              borderRadius: 8,
                              color: '#0284c7',
                              fontWeight: 600,
                              fontSize: '0.82rem',
                              cursor: 'pointer'
                            }}
                          >
                            Upload Logo Image
                          </label>
                          <input
                            id="cuModalLogoUpload"
                            type="file"
                            accept="image/*"
                            style={{ display: 'none' }}
                            onChange={handleLogoUpload}
                          />
                          <small style={{ display: 'block', fontSize: '0.72rem', color: '#64748b', marginTop: 4 }}>
                            PNG, JPG or SVG (Transparent logo looks best)
                          </small>
                        </div>
                      )}
                    </div>

                    {/* 2. Company Seal / Stamp */}
                    <div style={{ background: '#f8fafc', padding: 12, borderRadius: 10, border: '1px solid #e2e8f0' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                        <label style={{ fontWeight: 600, fontSize: '0.82rem', color: '#334155', margin: 0 }}>
                           Company Seal / Stamp
                        </label>
                        <span style={{ fontSize: '0.72rem', color: '#64748b' }}>Circular Seal</span>
                      </div>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                        {STAMPS.map(([id, n]) => (
                          <button
                            key={id}
                            type="button"
                            className="chip"
                            aria-pressed={stampStyle === id}
                            onClick={() => {
                              setStampStyle(id)
                              setCustomPreviewHtml(null)
                            }}
                            style={{
                              padding: '4px 8px',
                              fontSize: '11.5px',
                              fontWeight: stampStyle === id ? 700 : 500,
                              background: stampStyle === id
                                ? (id === '#B91C1C' ? '#b91c1c' : id === '#5B21B6' ? '#5b21b6' : id === '#1E3A8A' ? '#1e3a8a' : '#4F46E5')
                                : '#ffffff',
                              color: stampStyle === id ? '#ffffff' : '#334155',
                              border: stampStyle === id ? '1px solid currentColor' : '1px solid #cbd5e1'
                            }}
                          >
                            {n}
                          </button>
                        ))}
                      </div>

                      <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', color: '#475569', cursor: 'pointer', margin: 0 }}>
                        <input
                          type="checkbox"
                          checked={verifiedSeal}
                          onChange={(e) => {
                            setVerifiedSeal(e.target.checked)
                            setCustomPreviewHtml(null)
                          }}
                          style={{ width: 'auto', margin: 0 }}
                        />
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Icon name="shieldCheck" size={15} /> Tamper-Proof Verification Seal</span>
                      </label>
                    </div>

                    {/* 3. Signature */}
                    <div style={{ background: '#f8fafc', padding: 12, borderRadius: 10, border: '1px solid #e2e8f0' }}>
                      <label style={{ fontWeight: 600, fontSize: '0.82rem', color: '#334155', display: 'block', marginBottom: 6 }}>
                         Signature Style &amp; Sign
                      </label>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                        {SIGS.map(([id, n]) => (
                          <button
                            key={id}
                            type="button"
                            className="chip"
                            aria-pressed={sigType === id}
                            onClick={() => {
                              setSigType(id)
                              setCustomPreviewHtml(null)
                            }}
                            style={{
                              padding: '4px 8px',
                              fontSize: '11.5px',
                              fontWeight: sigType === id ? 700 : 500,
                              background: sigType === id ? '#4F46E5' : '#ffffff',
                              color: sigType === id ? '#ffffff' : '#334155',
                              border: sigType === id ? '1px solid #4F46E5' : '1px solid #cbd5e1'
                            }}
                          >
                            {n}
                          </button>
                        ))}
                      </div>

                      {sigType === 'drawn' ? (
                        <div style={{ marginTop: 6 }}>
                          {sigImgData ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#ffffff', padding: 6, borderRadius: 6, border: '1px solid #cbd5e1' }}>
                              <img src={sigImgData} alt="Signature preview" style={{ height: 36, objectFit: 'contain' }} />
                              <button
                                type="button"
                                className="chip"
                                onClick={() => {
                                  setSigImgData(null)
                                  setCustomPreviewHtml(null)
                                }}
                                style={{ padding: '2px 8px', fontSize: '11px', background: '#fee2e2', color: '#b91c1c', border: '1px solid #fca5a5' }}
                              >
                                Clear
                              </button>
                            </div>
                          ) : (
                            <div>
                              <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
                                <label
                                  htmlFor="cuModalSigUpload"
                                  style={{
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 4,
                                    padding: '5px 10px',
                                    background: '#ffffff',
                                    border: '1px solid #cbd5e1',
                                    borderRadius: 6,
                                    fontSize: '11.5px',
                                    fontWeight: 600,
                                    cursor: 'pointer'
                                  }}
                                >
                                   Upload Sign Image
                                </label>
                                <input
                                  id="cuModalSigUpload"
                                  type="file"
                                  accept="image/*"
                                  style={{ display: 'none' }}
                                  onChange={handleSignatureUpload}
                                />
                                <span style={{ fontSize: '0.72rem', color: '#64748b' }}>or draw below:</span>
                              </div>
                              <canvas
                                ref={modalCanvasRef}
                                style={{
                                  width: '100%',
                                  height: 80,
                                  background: '#ffffff',
                                  border: '1px dashed #94a3b8',
                                  borderRadius: 6,
                                  touchAction: 'none'
                                }}
                                width={400}
                                height={100}
                              />
                            </div>
                          )}
                        </div>
                      ) : sigType === 'script' ? (
                        <div style={{ fontSize: '0.74rem', color: '#64748b' }}>
                          Signs as stylish handwritten <em>{cuSign || 'Authorized Signatory'}</em>
                        </div>
                      ) : (
                        <div style={{ fontSize: '0.74rem', color: '#94a3b8' }}>
                          No signature block on invoice
                        </div>
                      )}
                    </div>
                  </div>
                </div>
                )}

                </>))}
                {renderMixerStep('notes', (<>
                {!hiddenSections.notesTerms && (
                <div data-preview-section="payment" style={{ marginTop: 16 }}>
                  <div className="card-title-row" style={{ marginBottom: 6 }}>
                    <label style={{ margin: 0 }}>Notes &amp; Terms</label>
                    <button type="button" className="section-remove-btn" onClick={() => toggleMixerSection('notesTerms', true)}>
                      <Icon name="x" size={13} /> Remove
                    </button>
                  </div>
                  <textarea
                    rows={3}
                    value={cuNotes}
                    onChange={e => setCuNotes(e.target.value)}
                  />
                  <label>Terms</label>
                  <textarea rows={3} value={cuTerms} onChange={e => setCuTerms(e.target.value)} />
                </div>
                )}
                </>))}
                  </div>
                  <aside className="cuBd-live-preview" aria-label="Live invoice preview">
                    <div className="cuBd-live-preview-heading">Live invoice preview · click text to edit</div>
                    {examplesEnabled && <div className="invoice-preview-example-caption">Examples appear in this preview only.</div>}
                    <div className="template-mixer-invoice-frame template-mixer-modal-preview-frame">
                      <div
                        ref={splitPreviewRef}
                        className="inv"
                        data-preview-highlight={activePreviewHighlight.section || undefined}
                        data-preview-item-index={activePreviewHighlight.section === 'items' && activePreviewHighlight.itemIndex !== null ? activePreviewHighlight.itemIndex : undefined}
                        contentEditable={!examplesEnabled}
                        suppressContentEditableWarning={true}
                        onFocus={() => { isTypingInlineRef.current = true }}
                        onBlur={event => {
                          isTypingInlineRef.current = false
                          const editedHtml = sanitizeInvoiceHtml(event.currentTarget.innerHTML)
                          setCustomPreviewHtml(editedHtml)
                        }}
                        onInput={() => {
                          isTypingInlineRef.current = true
                        }}
                        dangerouslySetInnerHTML={{ __html: livePreviewHtml }}
                      />
                    </div>
                  </aside>
                </div>
              </div>

            {/* Modal Footer Controls */}
            <div className="cuFt" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <div className="cuFt-actions" style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                <button
                  type="button"
                  className="chip"
                  onClick={handleDownloadPdf}
                  disabled={pdfGenerating}
                  title={pdfGenerating ? 'Generating PDF' : 'Download PDF'}
                  aria-label="Download PDF"
                  style={{ width: 38, height: 38, padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
                >
                  <Icon name={pdfGenerating ? 'clock' : 'download'} size={16} />
                </button>
                <button
                    type="button"
                    className="chip"
                    onClick={handleSaveInvoice}
                    disabled={isSaving}
                    style={{
                      background: '#4F46E5',
                      color: '#ffffff',
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      padding: '7px 14px'
                    }}
                  >
                    <Icon name={isSaving ? 'clock' : 'checkCircle'} size={15} />
                    {isSaving ? 'Saving…' : 'Save Invoice'}
                </button>
              </div>
            </div>
          </div>
        </div>
      ), document.body)}
    </div>
  )
}
