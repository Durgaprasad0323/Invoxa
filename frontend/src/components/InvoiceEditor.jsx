import React, { useState, useEffect, useRef, useLayoutEffect } from 'react'
import InvoicePreview from './InvoicePreview'
import { calculateInvoiceTotals, formatINR } from '../utils/calculations'
import { getAvailableCustomerCredits, sumAvailableCustomerCredits } from '../utils/customerCredits'
import { STAMPS, SIGS, INVOICE_THEME_PALETTES, INVOICE_RENDER_VERSION } from '../utils/engineRenderer'
import { INDUSTRY_PROFILES, isIndustryDetailFieldActive, resolveProductIndustry } from '../utils/industryProfiles'
import { buildExampleInvoicePreview } from '../utils/invoicePreviewExamples'
import { sanitizeInvoiceHtml } from '../utils/sanitizeInvoiceHtml'
import Icon from './ui/Icon'
import BillingUnitSelect from './BillingUnitSelect'

const localDateValue = () => {
  const date = new Date()
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset())
  return date.toISOString().slice(0, 10)
}
const addDaysToDate = (dateValue, days) => {
  const date = new Date(`${dateValue || localDateValue()}T12:00:00`)
  if (Number.isNaN(date.getTime())) return localDateValue()
  date.setDate(date.getDate() + days)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
const getCustomerDueDate = (customer, invoiceDate) => {
  const terms = String(customer?.creditPeriod || 'Due on receipt')
  const days = Number(terms.match(/^(\d+)/)?.[1] || 0)
  return addDaysToDate(invoiceDate, days)
}
const getInvoicePaymentSummary = (invoice, additionalPayment = 0) => {
  const { grandTotal } = calculateInvoiceTotals(invoice)
  const credit = Math.min(grandTotal, Math.max(0, Number(invoice.customerCreditApplied) || 0))
  const amountDue = Math.max(0, grandTotal - credit)
  const payments = invoice.payments || []
  const recorded = payments.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0)
  const legacyPaid = invoice.legacyPaidAmount !== undefined
    ? Number(invoice.legacyPaidAmount) || 0
    : String(invoice.status || '').toLowerCase() === 'paid' && !payments.length ? amountDue : 0
  const paid = Math.min(amountDue, Math.max(0, recorded + legacyPaid + additionalPayment))
  const balance = Math.max(0, amountDue - paid)
  const today = localDateValue()
  const status = grandTotal <= 0.009 ? 'Unpaid' : balance <= 0.009 ? 'Paid' : invoice.dueDate && invoice.dueDate < today ? 'Overdue' : paid > 0 ? 'Partially paid' : 'Unpaid'
  return { grandTotal, credit, amountDue, paid, balance, status }
}

// Scale the preview to the available space without changing the printable document.
const previewSectionSelectors = {
  items: '.ii .tb, .doc-items-table',
  customer: '.ii .bt, .ii .th-buyer, .doc-bill-box',
  document: '.ii .dt, .ii .tt, .doc-meta',
  seller: '.ii .hd, .ii .artp, .ii .topnm, .doc-seller',
  payment: '.ii .py, .ii .receipt-payment, .ii .ft, .ii .msg, .doc-payment-summary-box, .doc-footer-row'
}

const previewStepSelectors = {
  bankUpi: '.ii .py, .ii .receipt-payment, .ii .ft, .doc-payment-summary-box',
  branding: '.ii .sgrow, .ii .seal, .doc-signatory',
  notesTerms: '.ii .ft, .ii .msg, .doc-notes-box, .ii .sgrow',
  design: '.ii, .invoice-document'
}

function scrollEditorToElement(element, preferredContainer) {
  if (!element) return
  let container = preferredContainer
  while (container && container !== document.documentElement) {
    const overflow = getComputedStyle(container).overflowY
    if (/(auto|scroll)/.test(overflow) && container.scrollHeight > container.clientHeight + 1) {
      const top = element.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop
      container.scrollTo({ top: Math.max(0, top), behavior: 'smooth' })
      return
    }
    container = container.parentElement
  }
  window.scrollTo({ top: Math.max(0, element.getBoundingClientRect().top + window.scrollY), behavior: 'smooth' })
}

function FittedInvoicePreview({ children, fitPage, activeSection, activeStep, itemIndex, navigationId }) {
  const viewportRef = useRef(null)
  const contentRef = useRef(null)
  const [size, setSize] = useState({ width: 0, height: 0, contentHeight: 0 })
  const paperWidth = Math.min(size.width || 750, 750)

  useEffect(() => {
    const viewport = viewportRef.current
    const content = contentRef.current
    if (!viewport || !content) return
    let frame = 0
    const measure = () => {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        const next = {
          width: viewport.clientWidth,
          height: fitPage ? viewport.clientHeight : 0,
          contentHeight: content.offsetHeight
        }
        setSize(previous => previous.width === next.width && previous.height === next.height &&
          previous.contentHeight === next.contentHeight ? previous : next)
      })
    }
    measure()
    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null
    observer?.observe(viewport)
    observer?.observe(content)
    window.addEventListener('resize', measure)
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      observer?.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [fitPage])

  // Scroll only the preview pane when a form section is selected.
  useLayoutEffect(() => {
    if (fitPage || !activeSection || !viewportRef.current || !contentRef.current) return
    const previewViewport = viewportRef.current
    const panel = previewViewport.closest('.preview-panel')
    const viewport = panel && /(auto|scroll)/.test(getComputedStyle(panel).overflowY) ? panel : previewViewport
    const content = contentRef.current
    const selector = previewStepSelectors[activeStep] || previewSectionSelectors[activeSection]
    if (!selector) return
    let target = content.querySelector(selector)
    if (activeSection === 'items' && itemIndex !== null && itemIndex >= 0) {
      target = content.querySelectorAll('.ii .tb tbody tr, .doc-items-table tbody tr')[itemIndex] || target
    }
    if (!target) return
    const targetTop = target.getBoundingClientRect().top - viewport.getBoundingClientRect().top + viewport.scrollTop
    const targetBottom = targetTop + target.getBoundingClientRect().height
    if (targetTop < viewport.scrollTop || targetBottom > viewport.scrollTop + viewport.clientHeight) {
      const headingHeight = viewport === panel ? (panel.querySelector('.standard-preview-heading')?.offsetHeight || 0) : 0
      viewport.scrollTo({ top: Math.max(0, targetTop - headingHeight - 12), behavior: 'smooth' })
    }
  }, [fitPage, activeSection, activeStep, itemIndex, navigationId])

  const scale = fitPage && size.height && size.contentHeight
    ? Math.min(1, size.height / size.contentHeight)
    : 1

  return (
    <div className="fitted-preview-viewport" data-fit-page={fitPage} ref={viewportRef}>
      <div className="fitted-preview-space" style={{ width: paperWidth * scale, height: size.contentHeight ? size.contentHeight * scale : undefined }}>
        <div ref={contentRef} className="fitted-preview-content" style={{ width: paperWidth, transform: `scale(${scale})` }}>
          {children}
        </div>
      </div>
    </div>
  )
}

export default function InvoiceEditor({
  initialInvoice,
  showPreviewExamples = false,
  isPro = false,
  onSave,
  onBack,
  onViewInvoices,
  onPrint,
  onUpgrade,
  invoices = [],
  creditNotes = [],
  customers = [],
  products = []
}) {
  // Direct responsive invoice state for instant, lag-free typing
  const safeClone = (inv) => {
    if (!inv) return {}
    const normalizeDocument = (document) => {
      if (document.templateStyle) {
        document.industryType ||= document.templateStyle.industryType
        document.industryDetails ||= document.templateStyle.industryDetails
        if (Array.isArray(document.items)) {
          document.items = document.items.map((item, index) => ({ ...document.templateStyle.itemExtras?.[index], ...item }))
        }
      }
      if (['quotation', 'estimate'].includes(document.docType)) document.docType = 'quote'
      if (document.docType === 'quote') {
        for (const key of ['invoiceNumber', 'quoteNumber']) {
          if (/^EST(?=-\d{4}-)/i.test(document[key] || '')) document[key] = document[key].replace(/^EST/i, 'QT')
        }
      }
      return document
    }
    try {
      return normalizeDocument(JSON.parse(JSON.stringify(inv)))
    } catch {
      return normalizeDocument({ ...inv })
    }
  }

  const [currentInvoice, setCurrentInvoice] = useState(() => safeClone(initialInvoice))
  const [showExamples, setShowExamples] = useState(showPreviewExamples)
  const [fitPreviewPage, setFitPreviewPage] = useState(false)
  const [paymentEntry, setPaymentEntry] = useState({ amount: '', date: localDateValue(), method: 'Bank Transfer' })
  const [activePreviewHighlight, setActivePreviewHighlight] = useState({ section: '', itemIndex: null })
  const [sectionNavigation, setSectionNavigation] = useState(null)
  const editorPanelRef = useRef(null)

  useLayoutEffect(() => {
    if (!sectionNavigation || !editorPanelRef.current) return
    const panel = editorPanelRef.current
    const section = panel.querySelector(`#invoice-section-${sectionNavigation.section}`)
    scrollEditorToElement(section, panel)
  }, [sectionNavigation])

  const handleEditorFieldFocus = event => {
    const field = event.target.closest('[data-preview-section]')
    if (!field) return
    setActivePreviewHighlight({
      section: field.dataset.previewSection,
      step: field.closest('[id^="invoice-section-"]')?.id.replace('invoice-section-', '') || '',
      itemIndex: field.dataset.previewItemIndex === undefined ? null : Number(field.dataset.previewItemIndex)
    })
  }

  // Keep a short edit history for Undo and Redo.
  const historyRef = useRef([safeClone(initialInvoice)])
  const historyIndexRef = useRef(0)
  const initialSnapshotRef = useRef(safeClone(initialInvoice))
  const [canUndo, setCanUndo] = useState(false)
  const [canRedo, setCanRedo] = useState(false)
  const historyTimeoutRef = useRef(null)
  const editorCanvasRef = useRef(null)

  // Sync state if initialInvoice changes
  useEffect(() => {
    if (initialInvoice) {
      if (historyTimeoutRef.current) clearTimeout(historyTimeoutRef.current)
      const cloned = safeClone(initialInvoice)
      setCurrentInvoice(cloned)
      setPaymentEntry({ amount: '', date: localDateValue(), method: 'Bank Transfer' })
      historyRef.current = [cloned]
      historyIndexRef.current = 0
      initialSnapshotRef.current = cloned
      setCanUndo(false)
      setCanRedo(false)
    }
  }, [initialInvoice?.id])

  // Always keep Split View as default
  const viewMode = 'split'
  const [openSections, setOpenSections] = useState({ items: true, customer: false, document: false, seller: false, bankUpi: false, branding: false, notesTerms: false, design: false })
  const [lineStepError, setLineStepError] = useState('')
  const toggleSectionOpen = (key) => {
    if (openSections[key]) {
      setOpenSections(prev => ({ ...prev, [key]: false }))
    } else {
      openInvoiceSection(key)
    }
  }
  const [saveToast, setSaveToast] = useState('')
  const [saveToastTone, setSaveToastTone] = useState('success')
  const [isSavingInvoice, setIsSavingInvoice] = useState(false)
  const [savedInvoiceForView, setSavedInvoiceForView] = useState(null)

  const OPTIONAL_INVOICE_SECTIONS = [
    { key: 'branding', label: 'Branding & Signature' },
    { key: 'customerDetails', label: 'Customer Address & GSTIN' },
    { key: 'bankUpi', label: 'Bank & UPI Details' },
    { key: 'notesTerms', label: 'Notes & Terms' }
  ]
  const hiddenSections = currentInvoice.hiddenSections || {}
  const removedSectionsList = OPTIONAL_INVOICE_SECTIONS.filter(sec => hiddenSections[sec.key])
  const toggleHiddenSection = (sectionKey, shouldHide) => {
    setCurrentInvoice(prev => ({
      ...prev,
      hiddenSections: {
        ...(prev.hiddenSections || {}),
        [sectionKey]: shouldHide
      }
    }))
  }

  const documentType = currentInvoice.docType === 'quote' || currentInvoice.docType === 'quotation' ? 'quote' : 'invoice'
  const documentTypeLabel = documentType === 'quote' ? 'Quotation' : 'Tax Invoice'
  const documentNumberLabel = documentType === 'quote' ? 'Quotation Number' : 'Invoice Number'
  const documentDateLabel = documentType === 'quote' ? 'Quotation Date' : 'Invoice Date'
  const dueDateLabel = documentType === 'invoice' ? 'Payment Due Date' : 'Valid Until'
  const getCatalogItemType = product => product?.itemType || (product?.trackInventory ? 'product' : 'service')
  const getInvoiceLineType = item => {
    if (item.itemType === '' || item.itemType === 'product' || item.itemType === 'service') return item.itemType
    const product = products.find(candidate => String(candidate.id) === String(item.productId))
    return product ? getCatalogItemType(product) : 'service'
  }
  const getLineStepError = () => {
    const items = currentInvoice.items || []
    if (!items.length || items.some(item => !getInvoiceLineType(item))) return 'Choose Product or Service for each item.'
    if (items.some(item => !String(item.description || '').trim())) return 'Enter a name or description for each item.'
    return ''
  }
  const invoiceFormSteps = [
    { key: 'items', title: 'Products & Services' },
    { key: 'customer', title: 'Customer' },
    { key: 'document', title: documentType === 'quote' ? 'Quotation Details' : 'Invoice Details' },
    { key: 'seller', title: 'Business Details' },
    ...(!hiddenSections.bankUpi ? [{ key: 'bankUpi', title: 'Bank & UPI Payment' }] : []),
    ...(!hiddenSections.branding ? [{ key: 'branding', title: 'Branding & Signature' }] : []),
    ...(!hiddenSections.notesTerms ? [{ key: 'notesTerms', title: 'Notes & Terms' }] : []),
    { key: 'design', title: 'Design & Layout' }
  ]
  const invoiceStepContinueLabel = key => {
    const index = invoiceFormSteps.findIndex(step => step.key === key)
    return `Continue to ${invoiceFormSteps[index + 1]?.title || 'invoice preview'}`
  }
  const continueInvoiceSection = key => {
    if (key === 'items') {
      const error = getLineStepError()
      setLineStepError(error)
      if (error) return
    }
    const currentStepIndex = invoiceFormSteps.findIndex(step => step.key === key)
    const nextStep = invoiceFormSteps[currentStepIndex + 1]
    if (nextStep) return openInvoiceSection(nextStep.key)
    setFitPreviewPage(false)
    const preview = document.querySelector('.editor-wrapper .preview-panel')
    if (preview) scrollEditorToElement(preview, preview.parentElement)
  }
  const openInvoiceSection = section => {
    const closedSections = Object.fromEntries(['items', 'customer', 'document', 'seller', 'bankUpi', 'branding', 'notesTerms', 'design'].map(key => [key, key === section]))
    setOpenSections(previous => ({ ...previous, ...closedSections }))
    const previewSection = {
      items: 'items', customer: 'customer', document: 'document', seller: 'seller',
      bankUpi: 'payment', branding: 'seller', notesTerms: 'payment', design: 'document'
    }[section]
    setActivePreviewHighlight({ section: previewSection || '', step: section, itemIndex: null })
    setFitPreviewPage(false)
    setSectionNavigation({ section })
  }

  // Debounced history record to ensure typing NEVER loses focus or lags
  const recordHistory = (newInvoice) => {
    if (historyTimeoutRef.current) clearTimeout(historyTimeoutRef.current)
    historyTimeoutRef.current = setTimeout(() => {
      const sliced = historyRef.current.slice(0, historyIndexRef.current + 1)
      sliced.push(JSON.parse(JSON.stringify(newInvoice)))
      if (sliced.length > 50) sliced.shift()
      historyRef.current = sliced
      historyIndexRef.current = sliced.length - 1
      setCanUndo(historyIndexRef.current > 0)
      setCanRedo(false)
    }, 450)
  }

  const handleUndo = () => {
    if (historyIndexRef.current <= 0) return
    historyIndexRef.current -= 1
    setCurrentInvoice(safeClone(historyRef.current[historyIndexRef.current]))
    setCanUndo(historyIndexRef.current > 0)
    setCanRedo(true)
  }

  const handleRedo = () => {
    if (historyIndexRef.current >= historyRef.current.length - 1) return
    historyIndexRef.current += 1
    setCurrentInvoice(safeClone(historyRef.current[historyIndexRef.current]))
    setCanUndo(true)
    setCanRedo(historyIndexRef.current < historyRef.current.length - 1)
  }

  const handleRevertToDraft = () => {
    if (historyTimeoutRef.current) clearTimeout(historyTimeoutRef.current)
    const restoredInvoice = safeClone(initialSnapshotRef.current)
    setCurrentInvoice(restoredInvoice)
    historyRef.current = [restoredInvoice]
    historyIndexRef.current = 0
    setCanUndo(false)
    setCanRedo(false)
    setSaveToast('Changes reverted to the saved draft.')
    setTimeout(() => setSaveToast(''), 3000)
  }

  // Handlers for fields
  const handleFieldChange = (section, field, value) => {
    setCurrentInvoice((prev) => {
      const updated = { ...prev, renderedHtml: null, manualPreviewHtml: null }
      if (section) {
        updated[section] = {
          ...updated[section],
          [field]: value
        }
        if (section === 'client' && ['name', 'email', 'phone'].includes(field)) {
          updated.customerCreditApplied = 0
          updated.customerCreditApplications = []
        }
        if (section === 'client') updated.customerId = null
        if (section === 'client' && field === 'state') {
          updated.isInterState = undefined
        }
      } else {
        updated[field] = value
        if (documentType !== 'invoice' && field === 'invoiceNumber') updated.quoteNumber = value
        if (documentType !== 'invoice' && field === 'invoiceDate') updated.quoteDate = value
      }
      recordHistory(updated)
      return updated
    })
  }

  const handleIndustryTypeChange = industryType => {
    setCurrentInvoice(previous => {
      const itemFieldsByIndustry = {
        pharmacy: ['batchNo', 'expiryDate', 'mrp'],
        jewellery: ['purity', 'grossWeight', 'makingCharges'],
        wholesale: ['itemSpec'],
        construction: ['itemSpec'],
        hospitality: ['itemSpec']
      }
      const allowedItemFields = itemFieldsByIndustry[industryType] || []
      const detailFieldNames = {
        shipTo: 'ship', ewayBillNo: 'eway', vehicleNo: 'veh', siteName: 'siteName',
        workOrderNo: 'workOrderNo', licenseNo: 'licenseNo', checkInDate: 'checkInDate',
        checkOutDate: 'checkOutDate', guestCount: 'guestCount', hallmarkNote: 'hallmarkNote'
      }
      const industryDetails = { ...(previous.industryDetails || {}) }
      Object.entries(detailFieldNames).forEach(([detailKey, fieldKey]) => {
        if (!isIndustryDetailFieldActive(fieldKey, industryType)) delete industryDetails[detailKey]
      })
      const items = (previous.items || []).map(item => {
        const nextItem = { ...item, industry: industryType }
        ;['batchNo', 'expiryDate', 'mrp', 'purity', 'grossWeight', 'makingCharges', 'itemSpec'].forEach(key => {
          if (!allowedItemFields.includes(key)) nextItem[key] = ''
        })
        return nextItem
      })
      const updated = { ...previous, industryType, industryDetails, items, renderedHtml: null, manualPreviewHtml: null }
      recordHistory(updated)
      return updated
    })
  }

  const handleThemeChange = (theme) => {
    setCurrentInvoice((prev) => {
      const updated = {
        ...prev,
        theme,
        themeColor: INVOICE_THEME_PALETTES[theme]?.acc || prev.themeColor,
        renderedHtml: null,
        manualPreviewHtml: null,
      }
      recordHistory(updated)
      return updated
    })
  }

  const handlePreviewLayoutChange = (layout) => {
    setCurrentInvoice((prev) => {
      const updated = { ...prev, layout, renderedHtml: null, manualPreviewHtml: null }
      recordHistory(updated)
      return updated
    })
  }

  const handleDocumentTypeChange = (nextType) => {
    if (nextType !== 'invoice') setPaymentEntry(current => ({ ...current, amount: '' }))
    setCurrentInvoice((prev) => {
      const previousType = ['quotation', 'estimate'].includes(prev.docType) ? 'quote' : prev.docType || 'invoice'
      const numberPrefix = { invoice: 'INV', quote: 'QT' }[nextType]
      const currentNumber = prev.invoiceNumber || prev.quoteNumber || 'INV-2026-001'
      const updatedNumber = /^(INV|QT|EST)(-\d{4}-.*)$/i.test(currentNumber)
        ? currentNumber.replace(/^(INV|QT|EST)/i, numberPrefix)
        : currentNumber
      const updated = {
        ...prev,
        renderedHtml: null,
        manualPreviewHtml: null,
        docType: nextType,
        invoiceNumber: updatedNumber
      }
      if (nextType !== 'invoice') {
        if (previousType === 'invoice') updated.status = 'Draft'
        updated.quoteNumber = updatedNumber
        updated.quoteDate = prev.quoteDate || prev.invoiceDate
        updated.validUntil = prev.validUntil || prev.dueDate
      } else if (previousType !== 'invoice') {
        updated.status = 'Unpaid'
      }
      recordHistory(updated)
      return updated
    })
  }

  const handleDueDateChange = (value) => {
    if (documentType === 'invoice') {
      handleFieldChange(null, 'dueDate', value)
      return
    }
    setCurrentInvoice((prev) => {
      const updated = { ...prev, dueDate: value, validUntil: value, renderedHtml: null, manualPreviewHtml: null }
      recordHistory(updated)
      return updated
    })
  }

  // Line item handlers
  const handleItemChange = (index, field, value) => {
    setLineStepError('')
    setCurrentInvoice((prev) => {
      const updated = { ...prev, renderedHtml: null, manualPreviewHtml: null }
      const items = [...(updated.items || [])]
      items[index] = {
        ...items[index],
        [field]: field === 'quantity' || field === 'rate' || field === 'taxRate'
          ? (value === '' ? '' : parseFloat(value) || 0)
          : value
      }
      updated.items = items
      recordHistory(updated)
      return updated
    })
  }

  const handleSelectCustomer = customerId => {
    const customer = customers.find(item => String(item.id) === String(customerId))
    if (!customer) {
      setCurrentInvoice(previous => {
        const updated = { ...previous, customerId: null, renderedHtml: null, manualPreviewHtml: null }
        recordHistory(updated)
        return updated
      })
      return
    }
    setCurrentInvoice(previous => {
      const updated = {
        ...previous,
        customerId: customer.id,
        client: {
          ...previous.client,
          name: customer.name || customer.companyName || '',
          gstin: customer.gstin || '',
          address: customer.address || '',
          city: customer.city || '',
          state: customer.state || '',
          pincode: customer.pincode || '',
          phone: customer.phone || '',
          email: customer.email || ''
        },
        isInterState: undefined,
        dueDate: previous.docType === 'quote'
          ? previous.dueDate
          : getCustomerDueDate(customer, previous.invoiceDate),
        customerCreditApplied: 0,
        customerCreditApplications: [],
        renderedHtml: null,
        manualPreviewHtml: null
      }
      recordHistory(updated)
      return updated
    })
  }

  const handleChangeItemType = (index, itemType) => {
    setLineStepError('')
    setCurrentInvoice(previous => {
      const items = [...(previous.items || [])]
      const item = items[index]
      if (!item || getInvoiceLineType(item) === itemType) return previous
      items[index] = item.productId
        ? { id: item.id, itemType, description: '', hsnSac: '', unit: itemType === 'product' ? 'Pcs' : '', quantity: 1, rate: 0, taxRate: 18 }
        : { ...item, itemType, productId: null, industry: 'standard', batchNo: '', expiryDate: '', mrp: '', purity: '', grossWeight: '', makingCharges: '', itemSpec: '', quantity: itemType === 'product' ? Number(item.quantity) || 1 : 1 }
      const updated = { ...previous, items, renderedHtml: null, manualPreviewHtml: null }
      recordHistory(updated)
      return updated
    })
  }

  const handleSelectCatalogItem = (index, productId) => {
    setLineStepError('')
    const product = products.find(item => String(item.id) === String(productId))
    if (!product) {
      setCurrentInvoice(previous => {
        const updated = { ...previous, renderedHtml: null, manualPreviewHtml: null, items: [...(previous.items || [])] }
        updated.items[index] = { ...updated.items[index], productId: null }
        recordHistory(updated)
        return updated
      })
      return
    }
    setCurrentInvoice(previous => {
      const updated = { ...previous, renderedHtml: null, manualPreviewHtml: null }
      const itemIndustry = resolveProductIndustry(product)
      if ((!previous.industryType || previous.industryType === 'standard') && itemIndustry !== 'standard') {
        updated.industryType = itemIndustry
      }
      updated.items = [...(updated.items || [])]
      updated.items[index] = {
        ...updated.items[index],
        productId: product.id,
        industry: itemIndustry,
        batchNo: product.batchNo || '',
        expiryDate: product.expiryDate || '',
        mrp: product.mrp || '',
        purity: product.purity || '',
        grossWeight: product.grossWeight || '',
        makingCharges: product.makingCharges || '',
        itemSpec: product.itemSpec || '',
        itemType: getCatalogItemType(product),
        description: product.name || product.description || '',
        hsnSac: product.hsnSac || product.hsn || '',
        unit: product.unit || updated.items[index].unit || 'Pcs',
        rate: Number(product.rate ?? product.price ?? 0),
        taxRate: Number(product.taxRate ?? 18),
        quantity: getCatalogItemType(product) === 'product'
          ? Number(updated.items[index].quantity) || 1
          : 1
      }
      recordHistory(updated)
      return updated
    })
  }

  const handleAddItem = () => {
    setLineStepError('')
    setCurrentInvoice((prev) => {
      const updated = { ...prev, renderedHtml: null, manualPreviewHtml: null }
      updated.items = [
        ...(updated.items || []),
        {
          id: 'item_' + Date.now(),
          description: '',
          itemType: '',
          hsnSac: '',
          unit: 'Pcs',
          quantity: 1,
          rate: 0,
          taxRate: 18
        }
      ]
      recordHistory(updated)
      return updated
    })
  }

  const handleDeleteItem = (index) => {
    if ((currentInvoice.items || []).length <= 1) {
      alert('Invoice must have at least one line item.')
      return
    }
    setCurrentInvoice((prev) => {
      const updated = { ...prev, renderedHtml: null, manualPreviewHtml: null }
      const items = [...(updated.items || [])]
      items.splice(index, 1)
      updated.items = items
      recordHistory(updated)
      return updated
    })
  }

  // Logo upload & remove
  const handleLogoUpload = (e) => {
    const file = e.target.files && e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      handleFieldChange(null, 'logoImgUrl', reader.result)
    }
    reader.readAsDataURL(file)
  }

  const handleRemoveLogo = () => {
    handleFieldChange(null, 'logoImgUrl', null)
  }

  // Stamp & Seal
  const handleStampChange = (stamp) => {
    handleFieldChange(null, 'stampStyle', stamp)
  }

  const handleVerifiedSealChange = (checked) => {
    handleFieldChange(null, 'verifiedSeal', checked)
  }

  // Signature
  const handleSigTypeChange = (sigType) => {
    handleFieldChange(null, 'sigType', sigType)
  }

  const handleSignatureUpload = (e) => {
    const file = e.target.files && e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      setCurrentInvoice((prev) => {
        const updated = { ...prev, sigType: 'drawn', sigImgData: reader.result, renderedHtml: null, manualPreviewHtml: null }
        recordHistory(updated)
        return updated
      })
    }
    reader.readAsDataURL(file)
  }

  // Canvas drawing handler for signature
  useEffect(() => {
    if ((currentInvoice.sigType || 'script') !== 'drawn') return
    const canvas = editorCanvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    ctx.lineWidth = 3
    ctx.lineCap = 'round'
    ctx.strokeStyle = '#1E3A8A'

    let isDrawing = false
    const getPos = (ev) => {
      const rect = canvas.getBoundingClientRect()
      return [
        (ev.clientX - rect.left) * canvas.width / rect.width,
        (ev.clientY - rect.top) * canvas.height / rect.height
      ]
    }

    const startDraw = (ev) => {
      isDrawing = true
      const [x, y] = getPos(ev)
      ctx.beginPath()
      ctx.moveTo(x, y)
    }

    const drawMove = (ev) => {
      if (!isDrawing) return
      const [x, y] = getPos(ev)
      ctx.lineTo(x, y)
      ctx.stroke()
    }

    const endDraw = () => {
      if (!isDrawing) return
      isDrawing = false
      const data = canvas.toDataURL('image/png')
      handleFieldChange(null, 'sigImgData', data)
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
  }, [currentInvoice.sigType])

  // Custom UPI QR Code upload & remove
  const handleUpiQrUpload = (e) => {
    const file = e.target.files && e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      setCurrentInvoice((prev) => {
        const updated = {
          ...prev,
          renderedHtml: null,
          manualPreviewHtml: null,
          upiQrUrl: reader.result,
          paymentDetails: {
            ...(prev.paymentDetails || {}),
            upiQrUrl: reader.result
          }
        }
        recordHistory(updated)
        return updated
      })
    }
    reader.readAsDataURL(file)
  }

  const handleRemoveUpiQr = () => {
    setCurrentInvoice((prev) => {
      const updated = {
        ...prev,
        renderedHtml: null,
        manualPreviewHtml: null,
        upiQrUrl: null,
        paymentDetails: {
          ...(prev.paymentDetails || {}),
          upiQrUrl: null
        }
      }
      recordHistory(updated)
      return updated
    })
  }

  const handleReviewQrUpload = (e) => {
    const file = e.target.files && e.target.files[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => handleFieldChange(null, 'reviewQrUrl', reader.result)
    reader.readAsDataURL(file)
    e.target.value = ''
  }

  const handleRemoveReviewQr = () => {
    handleFieldChange(null, 'reviewQrUrl', null)
  }

  const handlePrintDraft = () => {
    onPrint?.(currentInvoice)
  }

  const handleSaveInvoice = async () => {
    setSavedInvoiceForView(null)
    const itemError = getLineStepError()
    if (itemError) {
      setLineStepError(itemError)
      openInvoiceSection('items')
      setSaveToastTone('error')
      setSaveToast(itemError)
      return
    }
    if (!String(currentInvoice.client?.name || '').trim()) {
      openInvoiceSection('customer')
      setSaveToastTone('error')
      setSaveToast('Enter or select a customer before saving.')
      return
    }
    const paymentAmount = Math.round((Number(paymentEntry.amount) + Number.EPSILON) * 100) / 100
    const currentPaymentSummary = getInvoicePaymentSummary(currentInvoice)
    if (documentType === 'invoice' && paymentAmount > currentPaymentSummary.balance + 0.01) {
      setSaveToastTone('error')
      setSaveToast(`Payment received cannot exceed the remaining balance of ${formatINR(currentPaymentSummary.balance)}.`)
      return
    }
    setIsSavingInvoice(true)
    setSaveToast('')
    try {
      const payments = [...(currentInvoice.payments || [])]
      if (documentType === 'invoice' && paymentAmount > 0) {
        payments.push({
          id: `invpay_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          amount: paymentAmount,
          date: paymentEntry.date || localDateValue(),
          method: paymentEntry.method || 'Other',
          notes: 'Payment received while creating or editing invoice',
          createdAt: new Date().toISOString()
        })
      }
      const paymentSummary = getInvoicePaymentSummary({ ...currentInvoice, payments }, 0)
      const isClassicEditablePreview = currentInvoice.layout === 'classic-invoxa'
      const invoicePreviewElement = document.getElementById('printable-invoice')
      const editablePreviewContent = isClassicEditablePreview
        ? invoicePreviewElement?.querySelector('[data-manual-preview-content]') || invoicePreviewElement
        : currentInvoice.layout === 'photo-clone'
          ? invoicePreviewElement?.querySelector('.invoice-preview-document-with-upgrade > .inv')
          : invoicePreviewElement?.querySelector(':scope > div')
      const editedPreviewHtml = !showExamples && editablePreviewContent
        ? sanitizeInvoiceHtml(editablePreviewContent.innerHTML)
        : null
      const invoiceToSave = {
        ...currentInvoice,
        ...(editedPreviewHtml
          ? isClassicEditablePreview
            ? { manualPreviewHtml: editedPreviewHtml }
            : { renderedHtml: editedPreviewHtml, renderedHtmlVersion: INVOICE_RENDER_VERSION }
          : {}),
        docType: documentType,
        rcm: documentType === 'invoice' && Boolean(currentInvoice.rcm),
        ...(documentType === 'invoice' ? { payments, status: paymentSummary.status } : {})
      }
      const result = await onSave(invoiceToSave)
      setShowExamples(false)
      setSaveToastTone(result?.tone || (result?.savedToAccount === false ? 'warning' : 'success'))
      setSaveToast(result?.message || (result?.savedToAccount === false
        ? `${documentTypeLabel} saved in this browser only.`
        : `${documentTypeLabel} saved to your account.`))
      const savedInvoice = result?.invoice || invoiceToSave
      setSavedInvoiceForView(savedInvoice)
      if (result?.invoice) {
        setCurrentInvoice(result.invoice)
        recordHistory(result.invoice)
      } else {
        setCurrentInvoice(invoiceToSave)
        recordHistory(invoiceToSave)
      }
      setPaymentEntry({ amount: '', date: localDateValue(), method: 'Bank Transfer' })
    } catch (error) {
      setSaveToastTone('error')
      setSaveToast(error.message || 'Invoice could not be saved. Please try again.')
    } finally {
      setIsSavingInvoice(false)
      setTimeout(() => setSaveToast(''), 5000)
    }
  }

  const handleWhatsAppShare = () => {
    const { grandTotal } = calculateInvoiceTotals(currentInvoice)
    const amountDue = Math.max(0, grandTotal - (Number(currentInvoice.customerCreditApplied) || 0))
    const clientName = currentInvoice.client?.name || 'Valued Customer'
    const sellerName = currentInvoice.seller?.name || 'Invoxa'
    const documentNumber = currentInvoice.invoiceNumber || currentInvoice.quoteNumber || 'DOC-001'
    const upiId = currentInvoice.paymentDetails?.upiId || currentInvoice.seller?.upiId || ''
    const paymentMessage = documentType === 'invoice' && upiId
      ? `Pay via UPI: upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(sellerName)}&am=${amountDue.toFixed(2)}&cu=INR\nUPI ID: ${upiId}\n\n`
      : ''

    const message = `Hello ${clientName},\n\n` +
      `Here are the ${documentTypeLabel.toLowerCase()} details from ${sellerName}:\n` +
      `${documentTypeLabel} No: ${documentNumber}\n` +
      `Total Amount: ${formatINR(grandTotal)}\n` +
      (documentType === 'invoice' && amountDue < grandTotal ? `Customer credit applied: ${formatINR(grandTotal - amountDue)}\nBalance due: ${formatINR(amountDue)}\n` : '') +
      `${documentType === 'invoice' ? 'Due Date' : 'Valid Until'}: ${documentType === 'invoice' ? currentInvoice.dueDate || 'Immediate' : currentInvoice.validUntil || currentInvoice.dueDate || 'Not set'}\n\n` +
      paymentMessage +
      `Thank you for your business!`

    const phone = (currentInvoice.client?.phone || '').replace(/[^0-9]/g, '')
    const targetUrl = phone.length >= 10
      ? `https://wa.me/${phone.startsWith('91') ? phone : '91' + phone}?text=${encodeURIComponent(message)}`
      : `https://wa.me/?text=${encodeURIComponent(message)}`

    window.open(targetUrl, '_blank')
  }

  const totals = calculateInvoiceTotals(currentInvoice)
  const availableCredits = documentType === 'invoice'
    ? getAvailableCustomerCredits(creditNotes, invoices, currentInvoice.client, currentInvoice.id)
    : []
  const availableCreditAmount = sumAvailableCustomerCredits(availableCredits)
  const creditApplied = Math.min(
    Math.max(0, Number(currentInvoice.customerCreditApplied) || 0),
    availableCreditAmount,
    totals.grandTotal
  )
  const balanceDue = Math.max(0, totals.grandTotal - creditApplied)
  const paymentSummary = getInvoicePaymentSummary(currentInvoice, Number(paymentEntry.amount) || 0)
  const previewPayments = [
    ...(currentInvoice.payments || []),
    ...(Number(paymentEntry.amount) > 0 ? [{ amount: Number(paymentEntry.amount) }] : [])
  ]
  const previewRecordedAmount = previewPayments.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0)
  const previewItemIndexes = (currentInvoice.items || []).flatMap((item, index) => item.itemType === '' ? [] : [index])
  const previewHighlightItemIndex = activePreviewHighlight.itemIndex === null ? null : previewItemIndexes.indexOf(activePreviewHighlight.itemIndex)
  const invoicePreviewData = {
    ...currentInvoice,
    items: previewItemIndexes.map(index => currentInvoice.items[index]),
    ...(documentType === 'invoice' ? {
      payments: previewPayments,
      legacyPaidAmount: Math.max(0, paymentSummary.paid - previewRecordedAmount),
      status: paymentSummary.status
    } : {})
  }
  const displayPreview = showExamples
    ? buildExampleInvoicePreview({ ...invoicePreviewData, items: invoicePreviewData.items.length ? invoicePreviewData.items : currentInvoice.items })
    : invoicePreviewData

  const applyCustomerCredit = value => {
    const amount = Math.max(0, Math.min(Number(value) || 0, availableCreditAmount, totals.grandTotal))
    setCurrentInvoice(previous => {
      const updated = { ...previous, customerCreditApplied: amount, customerCreditApplications: [], renderedHtml: null, manualPreviewHtml: null }
      recordHistory(updated)
      return updated
    })
  }

  return (
    <div className="editor-wrapper">
      {/* Top Action Toolbar */}
      <div className="editor-toolbar">
        <div className="toolbar-left">
          <button type="button" className="back-link-btn" onClick={() => onBack?.(currentInvoice)} title="Back" aria-label="Back">
            <Icon name="arrowLeft" size={16} />
          </button>
          <div className="invoice-title-pill">
            <strong>{currentInvoice.invoiceNumber}</strong>
          </div>
        </div>

        <div className="toolbar-history" aria-label="Invoice editing actions">
          <button type="button" className="history-btn" onClick={handleUndo} disabled={!canUndo} title="Undo" aria-label="Undo">
            <Icon name="undo" size={15} /> Undo
          </button>
          <button type="button" className="history-btn" onClick={handleRedo} disabled={!canRedo} title="Redo" aria-label="Redo">
            <Icon name="redo" size={15} /> Redo
          </button>
          <button type="button" className="history-btn revert" onClick={handleRevertToDraft} title="Revert unsaved changes to the draft" aria-label="Revert to Draft">
            <Icon name="clock" size={15} /> Revert to Draft
          </button>
        </div>

        <div className="toolbar-right">
          <button
            type="button"
            className="row-action-btn"
            onClick={handlePrintDraft}
            title={`Download ${documentTypeLabel} PDF / Print`}
            aria-label="Download PDF"
          >
            <Icon name="printer" size={15} />
          </button>

          <button type="button" className="btn-primary-action" onClick={handleSaveInvoice} disabled={isSavingInvoice}>
            {isSavingInvoice ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>

      {saveToast && (
        <div className={`save-toast-banner ${saveToastTone}`} role="status">
          {saveToast}
        </div>
      )}

      {/* Main Content Area */}
      <div className={`editor-layout mode-${viewMode}`}>
        {/* LEFT: EDITABLE FORM */}
        {(viewMode === 'split' || viewMode === 'edit') && (
          <div className="editor-panel" ref={editorPanelRef} onFocusCapture={handleEditorFieldFocus}>
            {removedSectionsList.length > 0 && (
              <div className="removed-sections-bar" role="region" aria-label="Removed invoice sections">
                <span className="removed-sections-label">Removed from invoice:</span>
                <div className="removed-sections-chips">
                  {removedSectionsList.map(sec => (
                    <button
                      key={sec.key}
                      type="button"
                      className="restore-section-chip"
                      onClick={() => toggleHiddenSection(sec.key, false)}
                      title={`Restore ${sec.label}`}
                    >
                      + {sec.label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {/* Products and services */}
            <div id="invoice-section-items" className="form-card accordion-card" data-preview-section="items">
              <div className="card-header-flex">
                <button
                  type="button"
                  className="accordion-card-header"
                  aria-expanded={Boolean(openSections.items)}
                  onClick={() => toggleSectionOpen('items')}
                >
                  <h4 className="card-title"><span className="accordion-step">01</span><Icon name="receipt" size={16} /> Products &amp; Services</h4>
                  <span className={'accordion-chevron ' + (openSections.items ? 'is-open' : '')} aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg></span>
                </button>
              </div>
              {openSections.items && (
                <div className="accordion-card-body">
                  <p className="invoice-line-help">Choose Product or Service for each line, then select a saved item or enter the details.</p>
                  {(currentInvoice.items || []).map((item, index) => {
                    const lineType = getInvoiceLineType(item)
                    const catalog = products.filter(product => getCatalogItemType(product) === lineType)
                    const pharmacyItemDetails = currentInvoice.industryType === 'pharmacy'
                    const jewelleryItemDetails = currentInvoice.industryType === 'jewellery'
                    const itemSpecDetails = ['wholesale', 'construction', 'hospitality'].includes(currentInvoice.industryType)
                    return (
                      <div key={item.id || index} className="invoice-line-card" data-preview-section="items" data-preview-item-index={index}>
                        <div className="invoice-line-heading">
                          <strong>Item {index + 1}</strong>
                          <button type="button" className="delete-row-btn" onClick={() => handleDeleteItem(index)} title="Remove item" aria-label={'Remove item ' + (index + 1)}>
                            <Icon name="x" size={14} />
                          </button>
                        </div>
                        <div className="invoice-line-type" role="group" aria-label={'Item type for line ' + (index + 1)}>
                          <button type="button" aria-pressed={lineType === 'product'} onClick={() => handleChangeItemType(index, 'product')}>Product</button>
                          <button type="button" aria-pressed={lineType === 'service'} onClick={() => handleChangeItemType(index, 'service')}>Service</button>
                        </div>
                        {!lineType && <small className="invoice-line-help">Select a type to enter this item.</small>}
                        {lineType && <>
                          {catalog.length > 0 && (
                            <label className="form-field invoice-line-catalog">
                              Saved {lineType === 'product' ? 'product' : 'service'}
                              <select value={item.productId || ''} onChange={event => handleSelectCatalogItem(index, event.target.value)}>
                                <option value="">Enter manually</option>
                                {catalog.map(product => <option key={product.id} value={product.id}>{product.name || product.description || 'Catalog item'}</option>)}
                              </select>
                            </label>
                          )}
                          <div className="invoice-line-fields">
                            <label className="form-field invoice-line-description">
                              {lineType === 'product' ? 'Product name' : 'Service description'}
                              <input type="text" value={item.description || ''} onChange={event => handleItemChange(index, 'description', event.target.value)} placeholder={lineType === 'product' ? 'Product name' : 'Describe the service'} />
                            </label>
                            <label className="form-field">
                              {lineType === 'product' ? 'HSN code' : 'SAC code'}
                              <input type="text" value={item.hsnSac || ''} onChange={event => handleItemChange(index, 'hsnSac', event.target.value)} placeholder="Optional" />
                            </label>
                            {lineType === 'product' && <>
                              <label className="form-field">
                                Qty
                                <input type="number" min="0.001" step="any" value={item.quantity ?? 1} onChange={event => handleItemChange(index, 'quantity', event.target.value)} />
                              </label>
                              <label className="form-field">
                                Unit
                                <BillingUnitSelect value={item.unit || ''} onChange={unit => handleItemChange(index, 'unit', unit)} />
                              </label>
                            </>}
                            <label className="form-field">
                              {lineType === 'product' ? 'Rate per unit (₹)' : 'Service amount (₹)'}
                              <input type="number" min="0" step="0.01" value={item.rate ?? 0} onChange={event => handleItemChange(index, 'rate', event.target.value)} />
                            </label>
                            <label className="form-field">
                              GST %
                              <select value={item.taxRate ?? 18} onChange={event => handleItemChange(index, 'taxRate', event.target.value)}>
                                <option value="0">0%</option><option value="5">5%</option><option value="12">12%</option><option value="18">18%</option><option value="28">28%</option>
                              </select>
                            </label>
                          </div>
                          {(pharmacyItemDetails || jewelleryItemDetails || itemSpecDetails) && (
                            <details className="invoice-item-extra-details">
                              <summary>Optional item details</summary>
                              {pharmacyItemDetails && (
                                <div className="item-industry-subgrid">
                                  <input type="text" placeholder="Batch No." value={item.batchNo || ''} onChange={event => handleItemChange(index, 'batchNo', event.target.value)} />
                                  <input type="text" placeholder="Exp (MM/YY)" value={item.expiryDate || ''} onChange={event => handleItemChange(index, 'expiryDate', event.target.value)} />
                                  <input type="number" min="0" step="0.01" placeholder="MRP ₹" value={item.mrp || ''} onChange={event => handleItemChange(index, 'mrp', event.target.value)} />
                                </div>
                              )}
                              {jewelleryItemDetails && (
                                <div className="item-industry-subgrid">
                                  <input type="text" placeholder="Purity (22K)" value={item.purity || ''} onChange={event => handleItemChange(index, 'purity', event.target.value)} />
                                  <input type="number" min="0" step="0.001" placeholder="Wt (g)" value={item.grossWeight || ''} onChange={event => handleItemChange(index, 'grossWeight', event.target.value)} />
                                  <input type="number" min="0" step="0.01" placeholder="Making ₹" value={item.makingCharges || ''} onChange={event => handleItemChange(index, 'makingCharges', event.target.value)} />
                                </div>
                              )}
                              {itemSpecDetails && (
                                <div className="item-industry-subgrid single">
                                  <input type="text" placeholder="Item spec / pack / room / stage" value={item.itemSpec || ''} onChange={event => handleItemChange(index, 'itemSpec', event.target.value)} />
                                </div>
                              )}
                            </details>
                          )}
                        </>}
                      </div>
                    )
                  })}
                  <div className="accordion-body-actions">
                    <button type="button" className="add-item-btn" onClick={handleAddItem}>+ Add item</button>
                  </div>
                  <div className="editor-live-totals">
                    <div className="live-totals-row"><span>Subtotal:</span><strong>{formatINR(totals.subtotal)}</strong></div>
                    <div className="live-totals-row"><span>GST ({totals.isInterState ? 'IGST' : 'CGST + SGST'}):</span><strong>{formatINR(totals.totalTax)}</strong></div>
                    <div className="live-totals-row grand"><span>Grand Total:</span><strong>{formatINR(totals.grandTotal)}</strong></div>
                    {creditApplied > 0 && <div className="live-totals-row customer-credit-total"><span>Customer credit applied:</span><strong>- {formatINR(creditApplied)}</strong></div>}
                    {creditApplied > 0 && <div className="live-totals-row grand"><span>Balance due:</span><strong>{formatINR(balanceDue)}</strong></div>}
                  </div>
                  {lineStepError && <p className="invoice-line-error" role="alert">{lineStepError}</p>}
                  <div className="invoice-step-actions">
                    <button type="button" className="btn-primary-action" onClick={() => continueInvoiceSection('items')}>{invoiceStepContinueLabel('items')}</button>
                  </div>
                </div>
              )}
            </div>

            {/* Bill To (Customer Details) */}
            <div id="invoice-section-customer" className="form-card accordion-card" data-preview-section="customer">
              <button
                type="button"
                className="accordion-card-header"
                aria-expanded={Boolean(openSections.customer)}
                onClick={() => toggleSectionOpen('customer')}
              >
                <h4 className="card-title"><span className="accordion-step">02</span><Icon name="users" size={16} /> Billed To (Customer)</h4>
                <span className={`accordion-chevron ${openSections.customer ? 'is-open' : ''}`} aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg></span>
              </button>
              {openSections.customer && (
                <div className="accordion-card-body">
              <div className="form-row">
                <div className="form-field">
                  <label>Select a saved customer</label>
                  <select
                    value={currentInvoice.customerId || ''}
                    onChange={event => handleSelectCustomer(event.target.value)}
                  >
                    <option value="">Choose a customer or enter details manually</option>
                    {customers.map(customer => (
                      <option key={customer.id} value={customer.id}>{customer.name || customer.companyName || 'Customer'}{customer.phone ? ` · ${customer.phone}` : ''}</option>
                    ))}
                  </select>
                  <small>Selecting a customer fills in their saved billing details.</small>
                </div>
              </div>
              <div className="form-row two-col">
                <div className="form-field">
                  <label>Client / Company Name</label>
                  <input
                    type="text"
                    value={currentInvoice.client?.name || ''}
                    onChange={(e) => handleFieldChange('client', 'name', e.target.value)}
                  />
                </div>
                {!hiddenSections.customerDetails && (
                <div className="form-field">
                  <label>Client GSTIN</label>
                  <input
                    type="text"
                    placeholder="e.g. 27AACCM9876E1Z2"
                    value={currentInvoice.client?.gstin || ''}
                    onChange={(e) => handleFieldChange('client', 'gstin', e.target.value)}
                  />
                </div>
                )}
              </div>

              {!hiddenSections.customerDetails && (
              <>
              <div className="card-title-row" style={{ marginTop: 8, marginBottom: 4 }}>
                <span style={{ fontSize: '12px', fontWeight: 600, color: '#64748b' }}>Customer Address &amp; Contact</span>
                <button
                  type="button"
                  className="section-remove-btn"
                  onClick={() => toggleHiddenSection('customerDetails', true)}
                  title="Remove customer address & GSTIN from invoice"
                >
                  <Icon name="x" size={13} /> Remove
                </button>
              </div>
              <div className="form-row two-col">
                <div className="form-field">
                  <label>Billing Address</label>
                  <input
                    type="text"
                    value={currentInvoice.client?.address || ''}
                    onChange={(e) => handleFieldChange('client', 'address', e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label>Place of supply / customer state</label>
                  <input
                    type="text"
                    value={currentInvoice.client?.state || ''}
                    onChange={(e) => handleFieldChange('client', 'state', e.target.value)}
                  />
                  <label className="interstate-tax-toggle">
                    <input
                      type="checkbox"
                      checked={totals.isInterState}
                      onChange={event => handleFieldChange(null, 'isInterState', event.target.checked)}
                    />
                    <span>Customer is in another state (charge IGST instead of CGST + SGST)</span>
                  </label>
                </div>
              </div>

              <div className="form-row two-col">
                <div className="form-field">
                  <label>Customer City</label>
                  <input
                    type="text"
                    value={currentInvoice.client?.city || ''}
                    onChange={(e) => handleFieldChange('client', 'city', e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label>Customer Pincode</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={currentInvoice.client?.pincode || ''}
                    onChange={(e) => handleFieldChange('client', 'pincode', e.target.value)}
                  />
                </div>
              </div>

              <div className="form-row two-col">
                <div className="form-field">
                  <label>Client Email</label>
                  <input
                    type="email"
                    value={currentInvoice.client?.email || ''}
                    onChange={(e) => handleFieldChange('client', 'email', e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label>Client Phone</label>
                  <input
                    type="tel"
                    value={currentInvoice.client?.phone || ''}
                    onChange={(e) => handleFieldChange('client', 'phone', e.target.value)}
                  />
                </div>
              </div>
              </>
              )}
              {documentType === 'invoice' && (availableCreditAmount > 0 || Number(currentInvoice.customerCreditApplied) > 0) && (
                <div className="form-row customer-credit-row">
                  <div className="form-field">
                    <label>Available customer credit</label>
                    <div className="customer-credit-control">
                      <input
                        type="number"
                        min="0"
                        max={Math.min(availableCreditAmount, totals.grandTotal)}
                        step="0.01"
                        value={Number(currentInvoice.customerCreditApplied) || 0}
                        onChange={event => applyCustomerCredit(event.target.value)}
                        aria-label="Customer credit to apply"
                      />
                      <button type="button" className="secondary-btn" onClick={() => applyCustomerCredit(Math.min(availableCreditAmount, totals.grandTotal))}>
                        Apply available credit
                      </button>
                    </div>
                    <small>{formatINR(availableCreditAmount)} is available for {currentInvoice.client?.name || 'this customer'}.</small>
                  </div>
                </div>
              )}
              <div className="invoice-step-actions">
                <button type="button" className="btn-primary-action" onClick={() => continueInvoiceSection('customer')}>
                  {invoiceStepContinueLabel('customer')}
                </button>
              </div>
                </div>
              )}
            </div>

            {/* Template & Status bar */}
            <div id="invoice-section-document" className="form-card accordion-card" data-preview-section="document">
              <button
                type="button"
                className="accordion-card-header"
                aria-expanded={Boolean(openSections.document)}
                onClick={() => toggleSectionOpen('document')}
              >
                <h4 className="card-title"><span className="accordion-step">03</span><Icon name="fileText" size={16} /> {documentTypeLabel} Details</h4>
                <span className={`accordion-chevron ${openSections.document ? 'is-open' : ''}`} aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg></span>
              </button>
              {openSections.document && (
                <div className="accordion-card-body">
              <div className="form-row three-col">
                <div className="form-field">
                  <label>Document Type</label>
                  <select value={documentType} onChange={(e) => handleDocumentTypeChange(e.target.value)}>
                    <option value="invoice">Tax Invoice</option>
                    <option value="quote">Quotation</option>
                  </select>
                </div>
                <div className="form-field">
                  <label>{documentNumberLabel}</label>
                  <input
                    type="text"
                    value={currentInvoice.invoiceNumber || currentInvoice.quoteNumber || ''}
                    onChange={(e) => handleFieldChange(null, 'invoiceNumber', e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label>{documentDateLabel}</label>
                  <input
                    type="date"
                    value={currentInvoice.invoiceDate || currentInvoice.quoteDate || ''}
                    onChange={(e) => handleFieldChange(null, 'invoiceDate', e.target.value)}
                  />
                </div>
              </div>

              <div className="form-row two-col" style={{ marginTop: '12px' }}>
                <div className="form-field">
                  <label>{documentType === 'invoice' ? 'Payment Status' : 'Document Status'}</label>
                  {documentType === 'invoice' ? (
                    <div className={`invoice-payment-status status-${paymentSummary.status.toLowerCase().replace(/\s+/g, '-')}`} aria-live="polite">
                      {paymentSummary.status}
                    </div>
                  ) : (
                    <select
                      value={currentInvoice.status || 'Draft'}
                      onChange={(e) => handleFieldChange(null, 'status', e.target.value)}
                    >
                      <>
                        <option value="Draft">Draft</option>
                        <option value="Sent">Sent</option>
                        <option value="Accepted">Accepted</option>
                        <option value="Rejected">Rejected</option>
                        <option value="Converted">Converted</option>
                      </>
                    </select>
                  )}
                </div>
                <div className="form-field">
                  <label>{dueDateLabel}</label>
                  <input
                    type="date"
                    value={documentType === 'invoice' ? currentInvoice.dueDate || '' : currentInvoice.validUntil || currentInvoice.dueDate || ''}
                    onChange={(e) => handleDueDateChange(e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label>PO / Reference No.</label>
                  <input
                    type="text"
                    placeholder="Optional"
                    value={currentInvoice.poNumber || ''}
                    onChange={(e) => handleFieldChange(null, 'poNumber', e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label>Industry Format</label>
                  <select
                    value={currentInvoice.industryType || 'standard'}
                    onChange={(e) => handleIndustryTypeChange(e.target.value)}
                  >
                    {INDUSTRY_PROFILES.map(profile => (
                      <option key={profile.id} value={profile.id}>{profile.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              {documentType === 'invoice' && (
                <div className="form-row" style={{ marginTop: '10px' }} data-preview-section="totals">
                  <label className="interstate-tax-toggle">
                    <input
                      type="checkbox"
                      checked={Boolean(currentInvoice.rcm)}
                      onChange={event => handleFieldChange(null, 'rcm', event.target.checked)}
                    />
                    <span>Reverse charge applies (GST is payable by the recipient)</span>
                  </label>
                </div>
              )}

              {currentInvoice.industryType === 'wholesale' && (
                <div className="form-row three-col" style={{ marginTop: '12px' }}>
                  <div className="form-field">
                    <label>Ship To Address</label>
                    <input
                      type="text"
                      placeholder="Delivery address (if different)"
                      value={currentInvoice.industryDetails?.shipTo || ''}
                      onChange={(e) => handleFieldChange('industryDetails', 'shipTo', e.target.value)}
                    />
                  </div>
                  <div className="form-field">
                    <label>E-Way Bill No.</label>
                    <input
                      type="text"
                      placeholder="e.g. 3410 2291 8875"
                      value={currentInvoice.industryDetails?.ewayBillNo || ''}
                      onChange={(e) => handleFieldChange('industryDetails', 'ewayBillNo', e.target.value)}
                    />
                  </div>
                  <div className="form-field">
                    <label>Vehicle / LR No.</label>
                    <input
                      type="text"
                      placeholder="e.g. MH-12-AB-1234"
                      value={currentInvoice.industryDetails?.vehicleNo || ''}
                      onChange={(e) => handleFieldChange('industryDetails', 'vehicleNo', e.target.value)}
                    />
                  </div>
                </div>
              )}

              {currentInvoice.industryType === 'pharmacy' && (
                <div className="form-row two-col" style={{ marginTop: '12px' }}>
                  <div className="form-field">
                    <label>Drug License / FSSAI No.</label>
                    <input
                      type="text"
                      placeholder="e.g. DL 20B-INR-4411"
                      value={currentInvoice.industryDetails?.licenseNo || ''}
                      onChange={(e) => handleFieldChange('industryDetails', 'licenseNo', e.target.value)}
                    />
                  </div>
                </div>
              )}

              {currentInvoice.industryType === 'jewellery' && (
                <div className="form-row two-col" style={{ marginTop: '12px' }}>
                  <div className="form-field">
                    <label>Hallmark / HUID Note</label>
                    <input
                      type="text"
                      placeholder="e.g. BIS Hallmarked · HUID verified"
                      value={currentInvoice.industryDetails?.hallmarkNote || ''}
                      onChange={(e) => handleFieldChange('industryDetails', 'hallmarkNote', e.target.value)}
                    />
                  </div>
                </div>
              )}

              {currentInvoice.industryType === 'construction' && (
                <div className="form-row two-col" style={{ marginTop: '12px' }}>
                  <div className="form-field">
                    <label>Site / Project Name</label>
                    <input
                      type="text"
                      placeholder="e.g. Sai Residency, Plot 22"
                      value={currentInvoice.industryDetails?.siteName || ''}
                      onChange={(e) => handleFieldChange('industryDetails', 'siteName', e.target.value)}
                    />
                  </div>
                  <div className="form-field">
                    <label>Work Order / RA Bill No.</label>
                    <input
                      type="text"
                      placeholder="e.g. WO/2026/14 · RA Bill 3"
                      value={currentInvoice.industryDetails?.workOrderNo || ''}
                      onChange={(e) => handleFieldChange('industryDetails', 'workOrderNo', e.target.value)}
                    />
                  </div>
                </div>
              )}

              {currentInvoice.industryType === 'hospitality' && (
                <div className="form-row three-col" style={{ marginTop: '12px' }}>
                  <div className="form-field">
                    <label>Check-in / Event Date</label>
                    <input
                      type="date"
                      value={currentInvoice.industryDetails?.checkInDate || ''}
                      onChange={(e) => handleFieldChange('industryDetails', 'checkInDate', e.target.value)}
                    />
                  </div>
                  <div className="form-field">
                    <label>Check-out Date</label>
                    <input
                      type="date"
                      value={currentInvoice.industryDetails?.checkOutDate || ''}
                      onChange={(e) => handleFieldChange('industryDetails', 'checkOutDate', e.target.value)}
                    />
                  </div>
                  <div className="form-field">
                    <label>Guests / Rooms</label>
                    <input
                      type="text"
                      placeholder="e.g. 2 Guests · 1 Room"
                      value={currentInvoice.industryDetails?.guestCount || ''}
                      onChange={(e) => handleFieldChange('industryDetails', 'guestCount', e.target.value)}
                    />
                  </div>
                  <div className="form-field">
                    <label>FSSAI / License No.</label>
                    <input
                      type="text"
                      value={currentInvoice.industryDetails?.licenseNo || ''}
                      onChange={(e) => handleFieldChange('industryDetails', 'licenseNo', e.target.value)}
                    />
                  </div>
                </div>
              )}

              {documentType === 'invoice' && (
                <div className="form-row three-col" style={{ marginTop: '12px' }}>
                  <div className="form-field">
                    <label>Paid Now (₹)</label>
                    <input
                      type="number"
                      min="0"
                      max={paymentSummary.balance + (Number(paymentEntry.amount) || 0)}
                      step="0.01"
                      value={paymentEntry.amount}
                      placeholder="0.00"
                      onChange={event => setPaymentEntry(current => ({ ...current, amount: event.target.value }))}
                    />
                    <small>Due: <strong>{formatINR(paymentSummary.balance)}</strong></small>
                  </div>
                  <div className="form-field">
                    <label>Payment date</label>
                    <input type="date" value={paymentEntry.date} onChange={event => setPaymentEntry(current => ({ ...current, date: event.target.value }))} />
                  </div>
                  <div className="form-field">
                    <label>Payment method</label>
                    <select value={paymentEntry.method} onChange={event => setPaymentEntry(current => ({ ...current, method: event.target.value }))}>
                      <option>Bank Transfer</option><option>UPI</option><option>Cash</option><option>Cheque</option><option>Card</option><option>Other</option>
                    </select>
                  </div>
                </div>
              )}
              <div className="invoice-step-actions">
                <button type="button" className="btn-primary-action" onClick={() => continueInvoiceSection('document')}>
                  {invoiceStepContinueLabel('document')}
                </button>
              </div>
                </div>
              )}
            </div>

            {/* Bill From (Seller / Your Business Details) */}
            <div id="invoice-section-seller" className="form-card accordion-card" data-preview-section="seller">
              <button
                type="button"
                className="accordion-card-header"
                aria-expanded={Boolean(openSections.seller)}
                onClick={() => toggleSectionOpen('seller')}
              >
                <h4 className="card-title"><span className="accordion-step">04</span><Icon name="building" size={16} /> Billed By (Your Business)</h4>
                <span className={`accordion-chevron ${openSections.seller ? 'is-open' : ''}`} aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg></span>
              </button>
              {openSections.seller && (
                <div className="accordion-card-body">
              <div className="form-row two-col">
                <div className="form-field">
                  <label>Business / Company Name</label>
                  <input
                    type="text"
                    value={currentInvoice.seller?.name || ''}
                    onChange={(e) => handleFieldChange('seller', 'name', e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label>Your GSTIN</label>
                  <input
                    type="text"
                    placeholder="e.g. 27AABCS1429R1Z5"
                    value={currentInvoice.seller?.gstin || ''}
                    onChange={(e) => handleFieldChange('seller', 'gstin', e.target.value)}
                  />
                </div>
              </div>

              <div className="form-row two-col">
                <div className="form-field">
                  <label>Business Address</label>
                  <input
                    type="text"
                    value={currentInvoice.seller?.address || ''}
                    onChange={(e) => handleFieldChange('seller', 'address', e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label>City &amp; State</label>
                  <input
                    type="text"
                    value={currentInvoice.seller?.city || ''}
                    onChange={(e) => handleFieldChange('seller', 'city', e.target.value)}
                    placeholder="City, State"
                  />
                </div>
              </div>

              <div className="form-row three-col" style={{ marginTop: '10px' }}>
                <div className="form-field">
                  <label>Business Phone</label>
                  <input
                    type="tel"
                    placeholder="e.g. +91 98765 43210"
                    value={currentInvoice.seller?.phone || ''}
                    onChange={(e) => handleFieldChange('seller', 'phone', e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label>Business Email</label>
                  <input
                    type="email"
                    placeholder="billing@company.com"
                    value={currentInvoice.seller?.email || ''}
                    onChange={(e) => handleFieldChange('seller', 'email', e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label>Business PAN</label>
                  <input
                    type="text"
                    placeholder="e.g. AABCS1429R"
                    value={currentInvoice.seller?.pan || ''}
                    onChange={(e) => handleFieldChange('seller', 'pan', e.target.value)}
                  />
                </div>
              </div>
              <div className="invoice-step-actions">
                <button type="button" className="btn-primary-action" onClick={() => continueInvoiceSection('seller')}>
                  {invoiceStepContinueLabel('seller')}
                </button>
              </div>
                </div>
              )}
            </div>

            {/* Discount, Terms & Payment Details */}
            {!hiddenSections.bankUpi && (
            <div id="invoice-section-bankUpi" className="form-card accordion-card" data-preview-section="payment">
              <div className="card-title-row">
                <button
                  type="button"
                  className="accordion-card-header"
                  aria-expanded={Boolean(openSections.bankUpi)}
                  onClick={() => toggleSectionOpen('bankUpi')}
                >
                  <h4 className="card-title"><span className="accordion-step">05</span><Icon name="settings" size={16} /> Bank &amp; UPI Payment</h4>
                  <span className={`accordion-chevron ${openSections.bankUpi ? 'is-open' : ''}`} aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg></span>
                </button>
              </div>
              {openSections.bankUpi && (
                <div className="accordion-card-body">
              <div className="accordion-body-actions">
                <button type="button" className="section-remove-btn" onClick={() => toggleHiddenSection('bankUpi', true)} title="Remove bank & UPI details from invoice">
                  <Icon name="x" size={13} /> Remove
                </button>
              </div>
              <div className="form-row two-col">
                <div className="form-field" data-preview-section="totals">
                  <label>Overall Discount (%)</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={currentInvoice.discountRate || 0}
                    onChange={(e) => handleFieldChange(null, 'discountRate', parseFloat(e.target.value) || 0)}
                  />
                </div>
                <div className="form-field">
                  <label>UPI ID for Payment</label>
                  <input
                    type="text"
                    value={currentInvoice.paymentDetails?.upiId || ''}
                    onChange={(e) => handleFieldChange('paymentDetails', 'upiId', e.target.value)}
                  />
                </div>
              </div>

              {/* UPI Payment QR Code Section */}
              <div style={{
                marginTop: '14px',
                padding: '12px 14px',
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '10px'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <label style={{ fontWeight: 700, fontSize: '0.85rem', color: '#1e293b', margin: 0 }}>
                    <Icon name="qrCode" size={16} /> UPI Payment QR Code on Invoice
                  </label>
                  <span style={{ fontSize: '0.75rem', color: '#64748b' }}>Scan-to-Pay</span>
                </div>
                
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginBottom: '10px' }}>
                  <button
                    type="button"
                    onClick={handleRemoveUpiQr}
                    style={{
                      padding: '5px 12px',
                      fontSize: '12px',
                      fontWeight: !(currentInvoice.paymentDetails?.upiQrUrl || currentInvoice.upiQrUrl) ? 700 : 500,
                      background: !(currentInvoice.paymentDetails?.upiQrUrl || currentInvoice.upiQrUrl) ? '#4F46E5' : '#ffffff',
                      color: !(currentInvoice.paymentDetails?.upiQrUrl || currentInvoice.upiQrUrl) ? '#ffffff' : '#334155',
                      border: !(currentInvoice.paymentDetails?.upiQrUrl || currentInvoice.upiQrUrl) ? '1px solid #4F46E5' : '1px solid #cbd5e1',
                      borderRadius: '6px',
                      cursor: 'pointer'
                    }}
                  >
                    <Icon name="qrCode" size={15} /> Auto-Generate QR (from UPI ID)
                  </button>
                  <label
                    htmlFor="editorUpiQrUpload"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '4px',
                      padding: '5px 12px',
                      fontSize: '12px',
                      fontWeight: (currentInvoice.paymentDetails?.upiQrUrl || currentInvoice.upiQrUrl) ? 700 : 500,
                      background: (currentInvoice.paymentDetails?.upiQrUrl || currentInvoice.upiQrUrl) ? '#4F46E5' : '#ffffff',
                      color: (currentInvoice.paymentDetails?.upiQrUrl || currentInvoice.upiQrUrl) ? '#ffffff' : '#334155',
                      border: (currentInvoice.paymentDetails?.upiQrUrl || currentInvoice.upiQrUrl) ? '1px solid #4F46E5' : '1px solid #cbd5e1',
                      borderRadius: '6px',
                      cursor: 'pointer'
                    }}
                  >
                    <Icon name="upload" size={15} /> Upload Custom UPI QR Code Image
                  </label>
                  <input
                    id="editorUpiQrUpload"
                    type="file"
                    accept="image/*"
                    style={{ display: 'none' }}
                    onChange={handleUpiQrUpload}
                  />
                </div>

                {(currentInvoice.paymentDetails?.upiQrUrl || currentInvoice.upiQrUrl) ? (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px', background: '#ffffff', padding: '8px 12px', borderRadius: '8px', border: '1px solid #cbd5e1' }}>
                    <img
                      src={currentInvoice.paymentDetails?.upiQrUrl || currentInvoice.upiQrUrl}
                      alt="Uploaded QR Preview"
                      style={{ width: '48px', height: '48px', objectFit: 'contain', borderRadius: '4px', border: '1px solid #e2e8f0' }}
                    />
                    <div style={{ flex: 1 }}>
                      <span style={{ fontSize: '0.8rem', fontWeight: 600, color: '#4F46E5', display: 'flex', alignItems: 'center', gap: 4 }}><Icon name="checkCircle" size={14} /> Custom QR uploaded</span>
                      <small style={{ fontSize: '0.72rem', color: '#64748b' }}>This custom QR code will be printed on the invoice for payments</small>
                    </div>
                    <button
                      type="button"
                      onClick={handleRemoveUpiQr}
                      style={{
                        padding: '3px 8px',
                        fontSize: '11px',
                        background: '#fee2e2',
                        color: '#b91c1c',
                        border: '1px solid #fca5a5',
                        borderRadius: '4px',
                        cursor: 'pointer'
                      }}
                    >
                      ✕ Remove QR
                    </button>
                  </div>
                ) : (
                  <small style={{ display: 'block', fontSize: '0.75rem', color: '#64748b' }}>Enter a UPI ID to show its payment QR code, or upload a QR image above.</small>
                )}
              </div>

              <div style={{
                marginTop: '12px',
                padding: '12px 14px',
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                borderRadius: '10px'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                  <label style={{ fontWeight: 700, fontSize: '0.85rem', color: '#1e293b', margin: 0 }}>
                    Rate Us QR Code on Invoice
                  </label>
                  <span style={{ fontSize: '0.75rem', color: '#64748b' }}>Customer Reviews</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  {currentInvoice.reviewQrUrl && (
                    <img
                      src={currentInvoice.reviewQrUrl}
                      alt="Rate us QR preview"
                      style={{ width: 52, height: 52, objectFit: 'contain', background: '#fff', borderRadius: 6, border: '1px solid #cbd5e1' }}
                    />
                  )}
                  <label
                    htmlFor="editorReviewQrUpload"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 5, padding: '6px 11px', fontSize: '12px', fontWeight: 600, background: '#fff', color: '#334155', border: '1px solid #cbd5e1', borderRadius: 6, cursor: 'pointer' }}
                  >
                    {currentInvoice.reviewQrUrl ? 'Replace Rate Us QR Image' : 'Upload Rate Us QR Image'}
                  </label>
                  <input id="editorReviewQrUpload" type="file" accept="image/*" style={{ display: 'none' }} onChange={handleReviewQrUpload} />
                  {currentInvoice.reviewQrUrl && (
                    <button type="button" onClick={handleRemoveReviewQr} style={{ padding: '5px 9px', fontSize: '11px', background: '#fee2e2', color: '#b91c1c', border: '1px solid #fca5a5', borderRadius: 5, cursor: 'pointer' }}>
                      Remove QR
                    </button>
                  )}
                  {!currentInvoice.reviewQrUrl && <small style={{ color: '#64748b', fontSize: '0.75rem' }}>Upload an image that opens your Google review page when scanned.</small>}
                </div>
              </div>

              <div className="form-row three-col" style={{ marginTop: '10px' }}>
                <div className="form-field">
                  <label>Bank Name</label>
                  <input
                    type="text"
                    value={currentInvoice.paymentDetails?.bankName || ''}
                    placeholder="e.g. HDFC Bank Ltd"
                    onChange={(e) => handleFieldChange('paymentDetails', 'bankName', e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label>Account Number</label>
                  <input
                    type="text"
                    value={currentInvoice.paymentDetails?.accountNumber || ''}
                    placeholder="e.g. 50200012345678"
                    onChange={(e) => handleFieldChange('paymentDetails', 'accountNumber', e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label>IFSC Code</label>
                  <input
                    type="text"
                    value={currentInvoice.paymentDetails?.ifsc || ''}
                    placeholder="e.g. HDFC0000240"
                    onChange={(e) => handleFieldChange('paymentDetails', 'ifsc', e.target.value)}
                  />
                </div>
              </div>
              <div className="invoice-step-actions">
                <button type="button" className="btn-primary-action" onClick={() => continueInvoiceSection('bankUpi')}>
                  {invoiceStepContinueLabel('bankUpi')}
                </button>
              </div>
                </div>
              )}
            </div>
            )}

            {/* Branding, Logo, Company Seal & Signature Card */}
            {!hiddenSections.branding && (
            <div id="invoice-section-branding" className="form-card accordion-card" data-preview-section="seller">
              <div className="card-title-row">
                <button
                  type="button"
                  className="accordion-card-header"
                  aria-expanded={Boolean(openSections.branding)}
                  onClick={() => toggleSectionOpen('branding')}
                >
                  <h4 className="card-title"><span className="accordion-step">06</span><Icon name="image" size={16} /> Branding, Seal &amp; Sign</h4>
                  <span className={`accordion-chevron ${openSections.branding ? 'is-open' : ''}`} aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg></span>
                </button>
              </div>
              {openSections.branding && (
                <div className="accordion-card-body">
              <div className="accordion-body-actions">
                <button type="button" className="section-remove-btn" onClick={() => toggleHiddenSection('branding', true)} title="Remove branding & signature from invoice">
                  <Icon name="x" size={13} /> Remove
                </button>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '14px' }}>
                {/* 1. Company Logo */}
                <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                  <label style={{ fontWeight: 600, fontSize: '0.82rem', color: '#334155', display: 'block', marginBottom: '6px' }}>
                    <Icon name="image" size={15} /> Company Logo
                  </label>
                  {currentInvoice.logoImgUrl ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                      <img
                        src={currentInvoice.logoImgUrl}
                        alt="Logo"
                        style={{ width: 48, height: 48, objectFit: 'contain', background: '#fff', borderRadius: 8, border: '1px solid #cbd5e1', padding: 4 }}
                      />
                      <div>
                        <span style={{ fontSize: '0.78rem', color: '#4F46E5', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 4 }}><Icon name="checkCircle" size={14} /> Logo uploaded</span>
                        <button
                          type="button"
                          onClick={handleRemoveLogo}
                          style={{ padding: '3px 8px', fontSize: '11px', marginTop: 4, background: '#fee2e2', color: '#b91c1c', border: '1px solid #fca5a5', borderRadius: 4, cursor: 'pointer' }}
                        >
                          <Icon name="x" size={12} /> Remove
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div>
                      <label
                        htmlFor="editorLogoUpload"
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
                        Upload Company Logo
                      </label>
                      <input
                        id="editorLogoUpload"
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
                <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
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
                        onClick={() => handleStampChange(id)}
                        style={{
                          padding: '4px 8px',
                          fontSize: '11.5px',
                          fontWeight: (currentInvoice.stampStyle || 'brand') === id ? 700 : 500,
                          background: (currentInvoice.stampStyle || 'brand') === id
                            ? (id === '#B91C1C' ? '#b91c1c' : id === '#5B21B6' ? '#5b21b6' : id === '#1E3A8A' ? '#1e3a8a' : '#4F46E5')
                            : '#ffffff',
                          color: (currentInvoice.stampStyle || 'brand') === id ? '#ffffff' : '#334155',
                          border: (currentInvoice.stampStyle || 'brand') === id ? '1px solid currentColor' : '1px solid #cbd5e1',
                          borderRadius: 6,
                          cursor: 'pointer'
                        }}
                      >
                        {n}
                      </button>
                    ))}
                  </div>

                  <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.78rem', color: '#475569', cursor: 'pointer', margin: 0 }}>
                    <input
                      type="checkbox"
                      checked={currentInvoice.verifiedSeal !== false}
                      onChange={(e) => handleVerifiedSealChange(e.target.checked)}
                      style={{ width: 'auto', margin: 0 }}
                    />
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}><Icon name="shieldCheck" size={15} /> Tamper-Proof Verification Seal</span>
                  </label>
                </div>

                {/* 3. Signature Style */}
                <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '10px', border: '1px solid #e2e8f0' }}>
                  <label style={{ fontWeight: 600, fontSize: '0.82rem', color: '#334155', display: 'block', marginBottom: 6 }}>
                     Signature Style &amp; Sign
                  </label>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 8 }}>
                    {SIGS.map(([id, n]) => (
                      <button
                        key={id}
                        type="button"
                        onClick={() => handleSigTypeChange(id)}
                        style={{
                          padding: '4px 8px',
                          fontSize: '11.5px',
                          fontWeight: (currentInvoice.sigType || 'script') === id ? 700 : 500,
                          background: (currentInvoice.sigType || 'script') === id ? '#4F46E5' : '#ffffff',
                          color: (currentInvoice.sigType || 'script') === id ? '#ffffff' : '#334155',
                          border: (currentInvoice.sigType || 'script') === id ? '1px solid #4F46E5' : '1px solid #cbd5e1',
                          borderRadius: 6,
                          cursor: 'pointer'
                        }}
                      >
                        {n}
                      </button>
                    ))}
                  </div>

                  {(currentInvoice.sigType || 'script') === 'drawn' ? (
                    <div style={{ marginTop: 6 }}>
                      {currentInvoice.sigImgData ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, background: '#ffffff', padding: 6, borderRadius: 6, border: '1px solid #cbd5e1' }}>
                          <img src={currentInvoice.sigImgData} alt="Signature preview" style={{ height: 36, objectFit: 'contain' }} />
                          <button
                            type="button"
                            onClick={() => handleFieldChange(null, 'sigImgData', null)}
                            style={{ padding: '2px 8px', fontSize: '11px', background: '#fee2e2', color: '#b91c1c', border: '1px solid #fca5a5', borderRadius: 4, cursor: 'pointer' }}
                          >
                            Clear
                          </button>
                        </div>
                      ) : (
                        <div>
                          <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 6 }}>
                            <label
                              htmlFor="editorSigUpload"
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
                              id="editorSigUpload"
                              type="file"
                              accept="image/*"
                              style={{ display: 'none' }}
                              onChange={handleSignatureUpload}
                            />
                            <span style={{ fontSize: '0.72rem', color: '#64748b' }}>or draw below:</span>
                          </div>
                          <canvas
                            ref={editorCanvasRef}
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
                  ) : (currentInvoice.sigType || 'script') === 'script' ? (
                    <div>
                      <input
                        type="text"
                        placeholder="Authorized Signatory Name"
                        value={currentInvoice.seller?.authorizedSignatory || currentInvoice.seller?.name || ''}
                        onChange={(e) => handleFieldChange('seller', 'authorizedSignatory', e.target.value)}
                        style={{ fontSize: '12px', padding: '5px 8px' }}
                      />
                      <small style={{ fontSize: '0.72rem', color: '#64748b', display: 'block', marginTop: 4 }}>
                        Signs as stylish handwritten <em>{currentInvoice.seller?.authorizedSignatory || currentInvoice.seller?.name || 'Authorized Signatory'}</em>
                      </small>
                    </div>
                  ) : (
                    <div style={{ fontSize: '0.74rem', color: '#94a3b8' }}>
                      No signature block on invoice
                    </div>
                  )}
                </div>
              </div>
              <div className="invoice-step-actions">
                <button type="button" className="btn-primary-action" onClick={() => continueInvoiceSection('branding')}>
                  {invoiceStepContinueLabel('branding')}
                </button>
              </div>
                </div>
              )}
            </div>
            )}

            {!hiddenSections.notesTerms && (
            <div id="invoice-section-notesTerms" className="form-card accordion-card" data-preview-section="payment">
              <div className="card-title-row">
                <button
                  type="button"
                  className="accordion-card-header"
                  aria-expanded={Boolean(openSections.notesTerms)}
                  onClick={() => toggleSectionOpen('notesTerms')}
                >
                  <h4 className="card-title"><span className="accordion-step">07</span><Icon name="fileText" size={16} /> Notes &amp; Terms</h4>
                  <span className={`accordion-chevron ${openSections.notesTerms ? 'is-open' : ''}`} aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg></span>
                </button>
              </div>
              {openSections.notesTerms && (
                <div className="accordion-card-body">
              <div className="accordion-body-actions">
                <button type="button" className="section-remove-btn" onClick={() => toggleHiddenSection('notesTerms', true)} title="Remove notes & terms from invoice">
                  <Icon name="x" size={13} /> Remove
                </button>
              </div>
              <div className="form-field">
                <label>Terms &amp; Conditions</label>
                <textarea
                  rows={2}
                  value={currentInvoice.terms || ''}
                  onChange={(e) => handleFieldChange(null, 'terms', e.target.value)}
                />
              </div>

              <div className="form-field" style={{ marginTop: '10px' }}>
                <label>Customer Notes</label>
                <input
                  type="text"
                  value={currentInvoice.notes || ''}
                  onChange={(e) => handleFieldChange(null, 'notes', e.target.value)}
                />
              </div>
              <div className="invoice-step-actions">
                <button type="button" className="btn-primary-action" onClick={() => continueInvoiceSection('notesTerms')}>
                  {invoiceStepContinueLabel('notesTerms')}
                </button>
              </div>
                </div>
              )}
            </div>
            )}
            {/* Design & Layout Accordion */}
            <div id="invoice-section-design" className="form-card accordion-card" data-preview-section="document">
              <button
                type="button"
                className="accordion-card-header"
                aria-expanded={Boolean(openSections.design)}
                onClick={() => toggleSectionOpen('design')}
              >
                <h4 className="card-title"><span className="accordion-step">08</span><Icon name="sparkles" size={16} /> Design &amp; Layout</h4>
                <span className={`accordion-chevron ${openSections.design ? 'is-open' : ''}`} aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg></span>
              </button>
              {openSections.design && (
                <div className="accordion-card-body">
                  <div className="form-row two-col">
                    <div className="form-field">
                      <label>Design Layout</label>
                      <select
                        value={currentInvoice.layout || 'classic'}
                        onChange={(e) => handlePreviewLayoutChange(e.target.value)}
                      >
                        <option value="classic">Traditional Indian GST Bill (Boxed Grid)</option>
                        <option value="receipt">Retail Store Cash Memo / Receipt</option>
                        <option value="thermal">80mm Thermal Slip</option>
                        <option value="band">Band Layout</option>
                        <option value="sidebar">Sidebar Layout</option>
                        <option value="minimal">Minimal Layout</option>
                        <option value="editorial">Editorial Layout</option>
                        <option value="frame">Frame Layout</option>
                        <option value="phone">Mobile Phone View</option>
                        <option value="classic-invoxa">Krinvoice Classic</option>
                      </select>
                    </div>
                    <div className="form-field">
                      <label>Theme Color</label>
                      <select
                        value={currentInvoice.theme || 'emerald'}
                        onChange={(e) => handleThemeChange(e.target.value)}
                      >
                        <option value="emerald">Emerald</option>
                        <option value="navy">Navy</option>
                        <option value="charcoal">Mono</option>
                      </select>
                    </div>
                  </div>
                  <div className="form-row two-col" style={{ marginTop: '10px' }}>
                    <div className="form-field">
                      <label>Paper Finish</label>
                      <select
                        value={currentInvoice.paperTexture || 'white'}
                        onChange={(e) => handleFieldChange(null, 'paperTexture', e.target.value)}
                      >
                        <option value="white">White</option>
                        <option value="cream">Cream</option>
                        <option value="kraft">Kraft Texture</option>
                        <option value="linen">Linen Texture</option>
                        <option value="dotted">Dotted Grid</option>
                      </select>
                    </div>
                    <div className="form-field">
                      <label>Seal Ink</label>
                      <select
                        value={currentInvoice.stampStyle || 'brand'}
                        onChange={(e) => handleFieldChange(null, 'stampStyle', e.target.value)}
                      >
                        <option value="brand">Brand Color</option>
                        <option value="#1E3A8A">Blue Ink</option>
                        <option value="#B91C1C">Red Ink</option>
                        <option value="off">None</option>
                      </select>
                    </div>
                  </div>
                  <div className="invoice-step-actions">
                    <button type="button" className="btn-primary-action" onClick={() => continueInvoiceSection('design')}>
                      {invoiceStepContinueLabel('design')}
                    </button>
                  </div>
                </div>
              )}
            </div>

          </div>
        )}

        {/* RIGHT: LIVE PREVIEW OF THE INVOICE */}
        {(viewMode === 'split' || viewMode === 'preview') && (
          <div className={`preview-panel ${fitPreviewPage ? 'is-fit-page' : 'is-fit-width'}`}>
            <div className="preview-sticky-wrap">
              <div className="standard-preview-heading">
                <span>{showExamples ? 'Example invoice preview' : 'Live invoice preview'}</span>
                <div className="standard-preview-actions">
                  <button type="button" className="standard-preview-toggle" aria-pressed={fitPreviewPage} onClick={() => setFitPreviewPage(value => !value)}>
                    {fitPreviewPage ? 'Fit width' : 'Fit page'}
                  </button>
                  {!initialInvoice?.id && (
                    <button type="button" className="standard-preview-toggle" onClick={() => setShowExamples(value => !value)}>
                      {showExamples ? 'My details' : 'Show example'}
                    </button>
                  )}
                </div>
              </div>
              {showExamples && <div className="invoice-preview-example-caption">Sample values appear in the preview only. Enter your own details in the form.</div>}
              <FittedInvoicePreview fitPage={fitPreviewPage} activeSection={activePreviewHighlight.section}
                activeStep={activePreviewHighlight.step} itemIndex={previewHighlightItemIndex} navigationId={sectionNavigation}>
              <InvoicePreview
                invoice={displayPreview}
                highlightSection={activePreviewHighlight.section}
                highlightItemIndex={previewHighlightItemIndex}
                isLiveEditing={true}
                isReadOnly={showExamples}
                hideToolbar={true}
                isPro={isPro}
                onUpgrade={onUpgrade}
                onLayoutChange={handlePreviewLayoutChange}
                onThemeChange={handleThemeChange}
              />
              </FittedInvoicePreview>
            </div>
          </div>
        )}
      </div>

      {/* Mobile Sticky Bottom Action Bar — only shows on mobile */}
      <div className="mobile-editor-action-bar">
        <button
          type="button"
          className="meab-btn meab-wa"
          onClick={handleWhatsAppShare}
          title="Share on WhatsApp"
          style={{ background: '#25D366', color: '#fff', borderColor: '#25D366' }}
        >
          <Icon name="message" size={15} /> WA
        </button>
        <button
          type="button"
          className="meab-btn meab-pdf"
          onClick={handlePrintDraft}
          title="Download PDF"
        >
          <Icon name="download" size={15} /> PDF
        </button>
        <button
          type="button"
          className="meab-btn meab-save"
          onClick={handleSaveInvoice}
          disabled={isSavingInvoice}
          title={`Save ${documentTypeLabel}`}
        >
          <Icon name="fileCheck" size={15} /> Save
        </button>
      </div>
      {savedInvoiceForView && (
        <div
          className="saved-invoice-modal-backdrop"
          role="presentation"
          onClick={() => setSavedInvoiceForView(null)}
        >
          <section
            className="saved-invoice-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="saved-invoice-modal-title"
            onClick={event => event.stopPropagation()}
          >
            <header className="saved-invoice-modal-header">
              <div>
                <strong id="saved-invoice-modal-title">{documentTypeLabel} saved</strong>
                <span>
                  Saved in {['quote', 'quotation', 'estimate'].includes(savedInvoiceForView.docType) ? 'Quotations' : 'Invoices'} as{' '}
                  {savedInvoiceForView.invoiceNumber || savedInvoiceForView.quoteNumber || 'Document'}.
                </span>
                {saveToast && <small>{saveToast}</small>}
              </div>
              <div className="saved-invoice-modal-actions">
                <button type="button" className="secondary-btn" onClick={() => onPrint?.(savedInvoiceForView)}>
                  <Icon name="download" size={15} /> Download PDF
                </button>
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => onViewInvoices?.(savedInvoiceForView)}
                >
                  <Icon name="arrowUpRight" size={15} />
                  View in {['quote', 'quotation', 'estimate'].includes(savedInvoiceForView.docType) ? 'Quotations' : 'Invoices'}
                </button>
                <button type="button" className="secondary-btn" onClick={() => setSavedInvoiceForView(null)}>
                  Close
                </button>
              </div>
            </header>
            <div className="saved-invoice-modal-preview">
              <InvoicePreview invoice={savedInvoiceForView} printableId="saved-invoice-preview" isReadOnly isPro={isPro} onUpgrade={onUpgrade} />
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
