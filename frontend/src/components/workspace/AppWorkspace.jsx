import React, { useEffect, useRef, useState } from 'react'
import { api } from '../../utils/apiClient'
import WorkspaceSidebar from './WorkspaceSidebar'
import Icon from '../ui/Icon'
import WorkspaceHeader from './WorkspaceHeader'
import InvoicesView from './InvoicesView'
import QuotationsView from './QuotationsView'
import CustomersView from './CustomersView'
import PaymentsView from './PaymentsView'
import IndustryTemplatesView from './IndustryTemplatesView'
import DeveloperApiWorkspaceView from './DeveloperApiWorkspaceView'
import SettingsView from './SettingsView'
import PosBillingView from './PosBillingView'
import CreditNotesView from './CreditNotesView'
import EInvoicesView from './EInvoicesView'
import EWayBillsView from './EWayBillsView'
import SubscriptionsView from './SubscriptionsView'
import PurchasesView from './PurchasesView'
import ExpensesView from './ExpensesView'
import InventoryView from './InventoryView'
import ProductsView from './ProductsView'
import InviteUsersView from './InviteUsersView'
import ReferView from './ReferView'
import { getEffectivePlan, hasActiveProTrial, hasPlanAccess, TAB_PLAN_REQUIREMENTS } from '../../utils/plans'
import { calculateInvoiceTotals, formatINR } from '../../utils/calculations'
import { allocateCustomerCredits, getAvailableCustomerCredits, sumAvailableCustomerCredits } from '../../utils/customerCredits'
import { rememberInvoiceCreationSource } from '../../utils/invoiceSource'
import { prepareLocalInvoiceInventory, restoreLocalInvoiceInventory } from '../../utils/invoiceInventory'

const invoxaWhatsAppNumber = String(import.meta.env.VITE_INVOXA_WHATSAPP_NUMBER || '').replace(/\D/g, '')
const invoxaWhatsAppMessage = encodeURIComponent('Hello Krinvoice, I need help with the platform.')
const invoxaWhatsAppUrl = invoxaWhatsAppNumber
  ? `https://wa.me/${invoxaWhatsAppNumber}?text=${invoxaWhatsAppMessage}`
  : `https://wa.me/?text=${invoxaWhatsAppMessage}`

const normalizeProduct = product => ({
  ...product,
  rate: Number(product?.rate ?? product?.price ?? 0),
  price: Number(product?.price ?? product?.rate ?? 0),
  taxRate: Number(product?.taxRate ?? 18),
  stock: Number(product?.stock ?? 0),
  minStock: Number(product?.minStock ?? 0),
  buyPrice: Number(product?.buyPrice ?? 0),
  itemType: product?.itemType || (product?.trackInventory ? 'product' : 'service'),
  trackInventory: Boolean(product?.trackInventory)
})

export default function AppWorkspace({
  activeTab: propActiveTab,
  setActiveTab: propSetActiveTab,
  invoices,
  setInvoices,
  quotations,
  setQuotations,
  customers,
  setCustomers,
  creditNotes,
  setCreditNotes,
  products,
  setProducts,
  businessProfile,
  setBusinessProfile,
  onNewInvoice,
  onNewQuotation,
  onEditInvoice,
  onEditQuotation,
  onPrintDocument,
  onBackToPublicSite,
  onSubscribe,
  onProTrialChange,
  currentUser,
  editingInvoiceInTemplate: propEditingInvoice,
  setEditingInvoiceInTemplate: propSetEditingInvoice
}) {
  const previewDescriptions = {
    templates: 'Choose an invoice design, customize its layout, then fill in your business and customer details.',
    payments: 'Preview the UPI and bank payment information customers can use to pay your invoices.',
    pos: 'Add and manage products and services here for free. Saving or printing a POS bill requires Pro.',
    'credit-notes': 'Review how credit notes record customer returns, refunds, and invoice adjustments.',
    einvoices: 'Check invoice details and preview the JSON data prepared for GST e-invoice registration.',
    ewaybills: 'Review sales invoices and record E-Way Bill numbers and transport details issued through the GST portal.',
    purchases: 'Review supplier bills, received stock, supplier payments, and GST amounts.',
    expenses: 'Explore how business expenses can be categorized and tracked.',
    inventory: 'Review stock quantities and the inventory controls available to your business.'
  }
  const [internalActiveTab, setInternalActiveTab] = useState('invoices')
  const activeTab = propActiveTab || internalActiveTab
  const setActiveTab = propSetActiveTab || setInternalActiveTab
  const [internalEditingInvoice, setInternalEditingInvoice] = useState(null)
  const editingInvoice = propEditingInvoice !== undefined ? propEditingInvoice : internalEditingInvoice
  const setEditingInvoice = propSetEditingInvoice || setInternalEditingInvoice
  const [proTrial, setProTrial] = useState(null)
  const [proTrialLoading, setProTrialLoading] = useState(true)
  const [proTrialStarting, setProTrialStarting] = useState(false)
  const [proTrialError, setProTrialError] = useState('')
  const [showFeatureUpgrade, setShowFeatureUpgrade] = useState(false)
  const proTrialStartAttempted = useRef(false)

  useEffect(() => {
    if (activeTab === 'ai-generator') setActiveTab('invoices')
  }, [activeTab, setActiveTab])

  const handleEditInvoice = (inv) => {
    onEditInvoice?.(inv, activeTab)
  }

  const [searchQuery, setSearchQuery] = useState('')
  const [toastMessage, setToastMessage] = useState('')
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const planUser = currentUser ? { ...currentUser, proTrial } : currentUser
  const requiredPlanForTab = null
  const featurePreviewMode = false
  const expiredEnterpriseKeyManagement = false
  const planLocked = false

  const interceptFeaturePreviewAction = (event) => {
    if (!featurePreviewMode) return
    const control = event.target?.closest?.('button, a[href], input[type="submit"], [role="button"]')
    if (!control || control.closest('.feature-upgrade-modal, .pro-feature-preview-banner, [data-plan-preview-allowed="true"]')) return
    const label = [
      control.textContent,
      control.getAttribute('aria-label'),
      control.getAttribute('title'),
      control.getAttribute('href'),
      control.value
    ].filter(Boolean).join(' ').toLowerCase()
    if (!/\b(save|download|pdf|print|share|whatsapp|send|delete|add|create|generate|convert|issue|record|export|copy|approve|complete|submit|remove|upload|import|duplicate|payment|pay|collect|stock|purchase|expense|credit|draft|adjust)\b/i.test(label)) return
    event.preventDefault()
    event.stopPropagation()
    setShowFeatureUpgrade(true)
  }

  const interceptFeaturePreviewSubmit = (event) => {
    if (!featurePreviewMode) return
    if (event.target?.closest?.('[data-plan-preview-allowed="true"]')) return
    const submitter = event.nativeEvent?.submitter
    if (!submitter) return
    const label = [submitter.textContent, submitter.getAttribute('aria-label'), submitter.getAttribute('title')].filter(Boolean).join(' ')
    if (!/\b(save|submit|create|generate|add|upload|send|issue|record|export|delete)\b/i.test(label)) return
    event.preventDefault()
    event.stopPropagation()
    setShowFeatureUpgrade(true)
  }

  useEffect(() => {
    let isCurrent = true
    proTrialStartAttempted.current = false
    setProTrial(null)
    if (!currentUser?.id || !localStorage.getItem('invoxa_token')) {
      setProTrialLoading(false)
      return () => { isCurrent = false }
    }
    setProTrialLoading(true)
    api.getProTrial()
      .then(({ trial }) => { if (isCurrent) setProTrial(trial) })
      .catch(() => { if (isCurrent) setProTrial(null) })
      .finally(() => { if (isCurrent) setProTrialLoading(false) })
    return () => { isCurrent = false }
  }, [currentUser?.id])

  useEffect(() => {
    onProTrialChange?.(proTrial)
  }, [proTrial, onProTrialChange])

  useEffect(() => {
    if (requiredPlanForTab !== 'pro' || proTrialLoading || !currentUser?.id || hasPlanAccess(currentUser, 'pro')) return
    if (!proTrial?.canStart || proTrialStartAttempted.current) return
    proTrialStartAttempted.current = true
    setProTrialStarting(true)
    setProTrialError('')
    api.startProTrial()
      .then(({ trial }) => setProTrial(trial))
      .catch(error => setProTrialError(error.message || 'The free Pro trial could not be started.'))
      .finally(() => setProTrialStarting(false))
  }, [requiredPlanForTab, currentUser?.id, currentUser?.plan, currentUser?.subscriptionExpiry, proTrial, proTrialLoading])

  const refreshProTrial = async () => {
    try {
      const { trial } = await api.getProTrial()
      setProTrial(trial)
      return trial
    } catch {
      return null
    }
  }

  useEffect(() => {
    if (!proTrial?.active || !proTrial.endsAt) return undefined
    const endsAt = new Date(proTrial.endsAt).getTime()
    if (!Number.isFinite(endsAt)) return undefined
    const timer = window.setTimeout(() => { refreshProTrial() }, Math.max(0, endsAt - Date.now() + 25))
    return () => window.clearTimeout(timer)
  }, [proTrial?.active, proTrial?.endsAt])

  const consumeTrialCreation = async (feature, usageId) => {
    if (!hasActiveProTrial(planUser)) return hasPlanAccess(currentUser, 'pro')
    try {
      const result = await api.consumeProTrialCreation({
        feature,
        usageId: usageId || globalThis.crypto?.randomUUID?.() || `trial_${Date.now()}_${Math.random().toString(36).slice(2)}`
      })
      if (result.trial) setProTrial(result.trial)
      return true
    } catch (error) {
      if (error.trial) setProTrial(error.trial)
      showToast(error.message || 'Your free Pro trial has ended. Choose a plan to continue.')
      return false
    }
  }

  const showToast = (msg) => {
    setToastMessage(msg)
    setTimeout(() => setToastMessage(''), 3500)
  }

  const handleSaveEWayBill = async (invoiceId, eWayBill) => {
    const invoice = invoices.find(item => item.id === invoiceId)
    if (!invoice) throw new Error('The linked invoice could not be found.')
    const updatedInvoice = { ...invoice, eWayBill }
    if (localStorage.getItem('invoxa_token')) {
      const response = await api.updateInvoice(invoiceId, { eWayBill })
      if (response.invoice) Object.assign(updatedInvoice, response.invoice)
    }
    setInvoices(previous => previous.map(item => item.id === invoiceId ? updatedInvoice : item))
    showToast(`E-Way Bill ${eWayBill.number} saved with invoice ${invoice.invoiceNumber}.`)
  }

  // 1-Click "Convert Quote to Invoice"
  const handleConvertQuoteToInvoice = async (quote) => {
    const nextInvoiceNum = `INV-2026-${String(invoices.length + 1).padStart(3, '0')}`

    let convertedInvoice = {
      ...quote,
      id: `inv_conv_${Date.now()}`,
      invoiceNumber: nextInvoiceNum,
      invoiceDate: new Date().toISOString().split('T')[0],
      dueDate: new Date(Date.now() + 15 * 86400000).toISOString().split('T')[0],
      status: 'Unpaid',
      docType: 'invoice'
    }
    const credits = getAvailableCustomerCredits(creditNotes, invoices, convertedInvoice.client)
    const availableCredit = sumAvailableCustomerCredits(credits)
    const maxCredit = Math.min(availableCredit, calculateInvoiceTotals(convertedInvoice).grandTotal)
    const applyCredit = maxCredit > 0 && window.confirm(
      `${quote.client?.name || 'This customer'} has ${formatINR(availableCredit)} in available customer credit. Apply up to ${formatINR(maxCredit)} to this invoice?`
    )
    const applications = allocateCustomerCredits(credits, applyCredit ? maxCredit : 0)
    convertedInvoice.customerCreditApplications = applications
    convertedInvoice.customerCreditApplied = applications.reduce((sum, application) => sum + application.amount, 0)

    try {
      if (localStorage.getItem('invoxa_token')) {
        const response = await api.createInvoice(convertedInvoice)
        convertedInvoice = response.invoice || convertedInvoice
        if (Array.isArray(response.products) && response.products.length) {
          const updatesById = new Map(response.products.map(product => [product.id, normalizeProduct(product)]))
          setProducts(previous => previous.map(product => updatesById.get(product.id) || product))
        }
      } else {
        const inventory = prepareLocalInvoiceInventory(convertedInvoice, null, products)
        if (inventory.error) throw new Error(inventory.error)
        convertedInvoice = inventory.invoice
        if (inventory.updates.length) {
          const updatesById = new Map(inventory.updates.map(product => [product.id, normalizeProduct(product)]))
          setProducts(previous => previous.map(product => updatesById.get(product.id) || product))
        }
      }
      setInvoices((prev) => [convertedInvoice, ...prev.filter(invoice => invoice.id !== convertedInvoice.id)])
    } catch (e) {
      showToast(`Invoice could not be saved: ${e.message}`)
      return
    }

    // Mark quote as converted
    setQuotations((prev) =>
      prev.map((q) => (q.id === quote.id ? { ...q, status: 'Converted' } : q))
    )

    showToast(` Quotation ${quote.quoteNumber} converted to Tax Invoice ${nextInvoiceNum}!`)
    setActiveTab('invoices')
  }

  const handleDeleteInvoice = async (id) => {
    try {
      const invoice = invoices.find(item => item.id === id)
      if (localStorage.getItem('invoxa_token')) {
        const response = await api.deleteInvoice(id)
        if (Array.isArray(response.products) && response.products.length) {
          const updatesById = new Map(response.products.map(product => [product.id, normalizeProduct(product)]))
          setProducts(previous => previous.map(product => updatesById.get(product.id) || product))
        }
      } else if (invoice) {
        const inventory = restoreLocalInvoiceInventory(invoice, products)
        if (inventory.error) throw new Error(inventory.error)
        if (inventory.updates.length) {
          const updatesById = new Map(inventory.updates.map(product => [product.id, normalizeProduct(product)]))
          setProducts(previous => previous.map(product => updatesById.get(product.id) || product))
        }
      }
      setInvoices((prev) => prev.filter((inv) => inv.id !== id))
      showToast('Invoice deleted')
    } catch (e) { showToast(`Invoice could not be deleted: ${e.message}`) }
  }

  const handleRecordInvoicePayment = async (id, paymentDetails) => {
    const invoice = invoices.find(item => item.id === id)
    if (!invoice) throw new Error('Invoice could not be found. Refresh the page and try again.')
    const { grandTotal } = calculateInvoiceTotals(invoice)
    const credit = Math.min(grandTotal, Math.max(0, Number(invoice.customerCreditApplied) || 0))
    const amountDue = Math.max(0, grandTotal - credit)
    const existingPayments = invoice.payments || []
    const legacyPaid = invoice.legacyPaidAmount !== undefined
      ? Number(invoice.legacyPaidAmount) || 0
      : String(invoice.status || '').toLowerCase() === 'paid' && !existingPayments.length ? amountDue : 0
    const alreadyPaid = Math.min(amountDue, legacyPaid + existingPayments.reduce((sum, item) => sum + (Number(item.amount) || 0), 0))
    const amount = Math.round((Number(paymentDetails.amount) + Number.EPSILON) * 100) / 100
    if (!Number.isFinite(amount) || amount <= 0 || amount > amountDue - alreadyPaid + 0.01) {
      throw new Error('Payment must be greater than zero and cannot exceed the invoice balance.')
    }
    const payments = [...existingPayments, { ...paymentDetails, amount, createdAt: new Date().toISOString() }]
    const paid = Math.min(amountDue, legacyPaid + payments.reduce((sum, item) => sum + (Number(item.amount) || 0), 0))
    const balance = Math.max(0, amountDue - paid)
    const today = new Date()
    today.setMinutes(today.getMinutes() - today.getTimezoneOffset())
    const todayString = today.toISOString().slice(0, 10)
    const status = balance <= 0.009
      ? 'Paid'
      : invoice.dueDate && invoice.dueDate < todayString
        ? 'Overdue'
        : paid > 0 ? 'Partially paid' : 'Unpaid'
    let savedInvoice = { ...invoice, payments, status }
    if (localStorage.getItem('invoxa_token')) {
      const response = await api.updateInvoice(id, { payments, status })
      if (response?.invoice) savedInvoice = response.invoice
    }
    setInvoices(previous => previous.map(item => item.id === id ? savedInvoice : item))
    return savedInvoice
  }

  const handleDeleteQuotation = (id) => {
    setQuotations((prev) => prev.filter((q) => q.id !== id))
    showToast('Quotation deleted')
  }

  const handleAddCustomer = async (cust) => {
    let savedCustomer = cust
    if (localStorage.getItem('invoxa_token')) {
      const response = await api.createCustomer(cust)
      if (!response.customer) throw new Error('The server did not return the saved customer.')
      savedCustomer = response.customer
    }
    setCustomers(previous => [savedCustomer, ...previous.filter(customer => customer.id !== savedCustomer.id)])
    showToast(`Customer ${savedCustomer.name} added!`)
    return savedCustomer
  }

  const handleDeleteCustomer = async (id) => {
    if (localStorage.getItem('invoxa_token')) await api.deleteCustomer(id)
    setCustomers(previous => previous.filter(customer => customer.id !== id))
    showToast('Customer deleted')
  }

  const handleUpdateCustomer = async (id, changes) => {
    let savedCustomer = { ...changes, id }
    if (localStorage.getItem('invoxa_token')) {
      const response = await api.updateCustomer(id, changes)
      if (!response.customer) throw new Error('The server did not return the updated customer.')
      savedCustomer = response.customer
    }
    setCustomers(previous => previous.map(customer => customer.id === id ? savedCustomer : customer))
    showToast('Customer details updated')
    return savedCustomer
  }

  const handleAddProduct = async (prod) => {
    const product = normalizeProduct(prod)
    let savedProduct = product
    if (localStorage.getItem('invoxa_token')) {
      const response = await api.createProduct({ ...product, price: product.rate })
      if (!response.product) throw new Error('The server did not return the saved item.')
      savedProduct = normalizeProduct(response.product)
    }
    setProducts(previous => [savedProduct, ...previous.filter(item => item.id !== savedProduct.id)])
    showToast(`Item ${prod.name} added to catalog!`)
    return savedProduct
  }

  const handleBulkDirectoryAdd = async (kind, records, onProgress) => {
    let processed = 0
    let created = 0
    let skipped = 0
    try {
      while (processed < records.length) {
        const batch = records.slice(processed, processed + 250)
        let saved
        let batchSkipped = 0
        if (localStorage.getItem('invoxa_token')) {
          const response = kind === 'customers'
            ? await api.bulkCreateCustomers(batch)
            : await api.bulkCreateProducts(batch)
          if (!Array.isArray(response.records)) throw new Error('The server did not return the saved records.')
          saved = response.records
          batchSkipped = (response.skipped || []).length
        } else {
          saved = batch.map(record => ({
            ...record,
            id: (kind === 'customers' ? 'cust_' : 'prod_') + (globalThis.crypto?.randomUUID?.() || Date.now() + '_' + Math.random().toString(36).slice(2)),
            createdAt: new Date().toISOString()
          }))
        }
        if (kind === 'customers') {
          setCustomers(previous => [...saved, ...previous])
        } else {
          const normalized = saved.map(normalizeProduct)
          setProducts(previous => [...normalized, ...previous])
        }
        processed += batch.length
        created += saved.length
        skipped += batchSkipped
        onProgress?.({ processed, created, skipped })
      }
      return { created, skipped }
    } catch (error) {
      error.processed = processed
      error.created = created
      throw error
    }
  }

  const handleUpdateProduct = async (id, changes) => {
    const current = products.find(product => product.id === id)
    const updated = normalizeProduct({ ...current, ...changes })
    let savedProduct = updated
    if (localStorage.getItem('invoxa_token')) {
      const apiChanges = { ...changes }
      if (apiChanges.rate !== undefined) {
        apiChanges.price = apiChanges.rate
        delete apiChanges.rate
      }
      const response = await api.updateProduct(id, apiChanges)
      if (!response.product) throw new Error('The server did not return the updated item.')
      savedProduct = normalizeProduct(response.product)
    }
    setProducts(previous => previous.map(product => product.id === id ? savedProduct : product))
    showToast('Product details saved')
    return savedProduct
  }

  const handleDeleteProduct = async (id) => {
    const product = products.find(item => item.id === id)
    if (product?.trackInventory && Number(product.stock) > 0) {
      throw new Error('This item still has stock. Adjust its quantity to zero before deleting it.')
    }
    if (product && ((product.stockMovements || []).some(movement => ['invoice', 'invoice-void'].includes(movement.sourceType))
      || invoices.some(invoice => Number(invoice.inventoryProductQuantities?.[id]) > 0))) {
      throw new Error('This item has invoice stock history and cannot be deleted. Keep it in the catalog so the inventory audit trail remains available.')
    }
    const token = localStorage.getItem('invoxa_token')
    if (token) {
      await api.deleteProduct(id)
    } else {
      const purchaseKey = `invoxa_purchases_${currentUser?.companyId || currentUser?.id || currentUser?.email || 'workspace'}`
      try {
        const localPurchases = JSON.parse(localStorage.getItem(purchaseKey) || '[]')
        if (localPurchases.some(purchase => (purchase.items || []).some(item => item.productId === id))) {
          throw new Error('This item is linked to purchase history and cannot be deleted. Keep it in the catalog so its stock records remain available.')
        }
      } catch (error) {
        if (error instanceof SyntaxError) throw new Error('Purchase history could not be checked. Refresh the page and try again.')
        throw error
      }
    }
    setProducts(previous => previous.filter(product => product.id !== id))
    showToast('Item deleted')
  }

  const handleBillCustomer = (cust) => {
    onNewInvoice({
      customerId: cust.id,
      creditPeriod: cust.creditPeriod || 'Due on receipt',
      client: {
        name: cust.name,
        phone: cust.phone,
        email: cust.email,
        gstin: cust.gstin,
        city: cust.city,
        state: cust.state,
        address: cust.address
      }
    })
  }

  const handleSaveInvoiceFromTemplate = async (newInvoice) => {
    const documentType = ['quotation', 'estimate'].includes(newInvoice.docType) ? 'quote' : (newInvoice.docType || 'invoice')
    if (documentType === 'quote') {
      const prefix = 'QT'
      let quoteNumber = newInvoice.quoteNumber || newInvoice.invoiceNumber || `${prefix}-2026-${String(quotations.length + 1).padStart(3, '0')}`
      if (quotations.some(quotation => quotation.id !== newInvoice.id && quotation.quoteNumber === quoteNumber)) {
        let serial = quotations.length + 1
        do {
          quoteNumber = `${prefix}-2026-${String(serial++).padStart(3, '0')}`
        } while (quotations.some(quotation => quotation.id !== newInvoice.id && quotation.quoteNumber === quoteNumber))
      }
      const quotation = {
        ...newInvoice,
        docType: documentType,
        invoiceNumber: quoteNumber,
        quoteNumber,
        quoteDate: newInvoice.invoiceDate || newInvoice.quoteDate,
        validUntil: newInvoice.validUntil || newInvoice.dueDate
      }
      setQuotations(previous => [quotation, ...previous.filter(item => item.id !== quotation.id)])
      if (newInvoice.templateId && hasActiveProTrial(planUser)) await refreshProTrial()
      const label = 'Quotation'
      showToast(`${label} ${quoteNumber} saved to your Quotations list.`)
      return {
        savedToAccount: false,
        tone: 'success',
        message: `${label} saved to your Quotations list.`,
        invoice: quotation
      }
    }

    const token = localStorage.getItem('invoxa_token')
    const isExisting = invoices.some(invoice => invoice.id === newInvoice.id)
    const invoiceDocument = {
      ...newInvoice,
      docType: 'invoice',
      creationSource: newInvoice.creationSource || 'template-mixer'
    }
    if (!isExisting && !Number(invoiceDocument.customerCreditApplied)) {
      const credits = getAvailableCustomerCredits(creditNotes, invoices, invoiceDocument.client)
      const availableCredit = sumAvailableCustomerCredits(credits)
      const maxCredit = Math.min(availableCredit, calculateInvoiceTotals(invoiceDocument).grandTotal)
      if (maxCredit > 0 && window.confirm(
        `${invoiceDocument.client?.name || 'This customer'} has ${formatINR(availableCredit)} in available customer credit. Apply up to ${formatINR(maxCredit)} to this invoice?`
      )) {
        const applications = allocateCustomerCredits(credits, maxCredit)
        invoiceDocument.customerCreditApplications = applications
        invoiceDocument.customerCreditApplied = applications.reduce((sum, application) => sum + application.amount, 0)
      }
    }
    let invoiceToStore = invoiceDocument
    if (token) {
      try {
        const response = isExisting
          ? await api.updateInvoice(invoiceDocument.id, invoiceDocument)
          : await api.createInvoice(invoiceDocument)
        invoiceToStore = response.invoice || invoiceDocument
        if (Array.isArray(response.products) && response.products.length) {
          const updatesById = new Map(response.products.map(product => [product.id, normalizeProduct(product)]))
          setProducts(previous => previous.map(product => updatesById.get(product.id) || product))
        }
      } catch (error) {
        if (!isExisting && newInvoice.templateId && hasActiveProTrial(planUser)) await refreshProTrial()
        throw error
      }
    } else {
      const previousInvoice = invoices.find(invoice => invoice.id === invoiceDocument.id)
      const inventory = prepareLocalInvoiceInventory(invoiceDocument, previousInvoice, products)
      if (inventory.error) throw new Error(inventory.error)
      invoiceToStore = inventory.invoice
      if (inventory.updates.length) {
        const updatesById = new Map(inventory.updates.map(product => [product.id, normalizeProduct(product)]))
        setProducts(previous => previous.map(product => updatesById.get(product.id) || product))
      }
    }

    invoiceToStore = { ...invoiceToStore, creationSource: 'template-mixer' }
    rememberInvoiceCreationSource(invoiceToStore, 'template-mixer')

    if (!isExisting && newInvoice.templateId && hasActiveProTrial(planUser)) await refreshProTrial()

    setInvoices(previous => [invoiceToStore, ...previous.filter(invoice => invoice.id !== invoiceToStore.id)])
    setQuotations(previous => previous.filter(quotation => quotation.id !== invoiceToStore.id))
    showToast(token
      ? `Invoice ${invoiceToStore.invoiceNumber} saved to your account.`
      : `Invoice ${invoiceToStore.invoiceNumber} saved in this browser only. Sign in to sync it to your account.`)
    return { savedToAccount: Boolean(token), invoice: invoiceToStore }
  }

  const handleApiInvoiceCreated = (invoice) => {
    setInvoices((prev) => [invoice, ...prev.filter(item => item.id !== invoice.id)])
    showToast(`Invoice ${invoice.invoiceNumber} created through the Developer API.`)
  }

  const handleCompletePosBill = async (posBill) => {
    try {
      if (localStorage.getItem('invoxa_token')) {
        const response = await api.createInvoice(posBill)
        posBill = response.invoice || posBill
        if (Array.isArray(response.products) && response.products.length) {
          const updatesById = new Map(response.products.map(product => [product.id, normalizeProduct(product)]))
          setProducts(previous => previous.map(product => updatesById.get(product.id) || product))
        }
        if (hasActiveProTrial(planUser)) await refreshProTrial()
      } else {
        const inventory = prepareLocalInvoiceInventory(posBill, null, products)
        if (inventory.error) throw new Error(inventory.error)
        posBill = inventory.invoice
        if (inventory.updates.length) {
          const updatesById = new Map(inventory.updates.map(product => [product.id, normalizeProduct(product)]))
          setProducts(previous => previous.map(product => updatesById.get(product.id) || product))
        }
      }
      setInvoices((prev) => [posBill, ...prev.filter(invoice => invoice.id !== posBill.id)])
      showToast(`POS Bill ${posBill.invoiceNumber} recorded!`)
      return true
    } catch (e) {
      if (hasActiveProTrial(planUser)) await refreshProTrial()
      showToast(`POS bill could not be saved: ${e.message}`)
      return false
    }
  }

  return (
    <div className="swipe-workspace-layout">
      {/* Toast Notification */}
      {toastMessage && (
        <div className="workspace-toast-pill">
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Mobile Drawer Backdrop */}
      {mobileMenuOpen && (
        <div
          className="mobile-sidebar-backdrop"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar */}
      <WorkspaceSidebar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onBackToPublicSite={onBackToPublicSite}
        currentUser={planUser}
        businessProfile={businessProfile}
        invoicesCount={invoices.length}
        quotesCount={quotations.length}
        customersCount={customers.length}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      {/* Main Workspace Body */}
      <div className="swipe-workspace-main">
        {/* Top Header */}
        <WorkspaceHeader
          activeTab={activeTab}
          onNewInvoice={() => onNewInvoice()}
          onNewQuotation={() => onNewQuotation()}
          onSearchSubmit={() => {
            const searchableTabs = ['invoices', 'quotations', 'customers', 'products', 'payments', 'purchases', 'expenses', 'inventory', 'credit-notes', 'einvoices', 'ewaybills', 'invite-users']
            if (!searchableTabs.includes(activeTab) && searchQuery.trim()) {
              setActiveTab('invoices')
            }
          }}
          searchQuery={searchQuery}
          setSearchQuery={setSearchQuery}
          onToggleMobileMenu={() => setMobileMenuOpen(prev => !prev)}
        />

        {/* Dynamic Content Views */}
        <main
          className={`swipe-content-body ${planLocked ? 'plan-preview-active' : ''}`}
          data-feature={activeTab}
          onClickCapture={interceptFeaturePreviewAction}
          onSubmitCapture={interceptFeaturePreviewSubmit}
        >
          {requiredPlanForTab === 'pro' && hasActiveProTrial(planUser) && (
            <div className="pro-trial-banner">
              <div>
                <strong>Free Pro trial active</strong>
                <span>{proTrial.creationsRemaining} Pro document {proTrial.creationsRemaining === 1 ? 'creation' : 'creations'} left · {proTrial.daysRemaining} {proTrial.daysRemaining === 1 ? 'day' : 'days'} remaining</span>
              </div>
              <button type="button" onClick={() => onSubscribe?.('pro')}>Subscribe to Pro</button>
            </div>
          )}
          {featurePreviewMode && (
            <div className="pro-feature-preview-banner">
              <div>
                <strong>Pro feature preview</strong>
                <span>{previewDescriptions[activeTab] || 'Explore this feature and its available tools.'} Saving, exporting, sharing, and other Pro actions require an upgrade.</span>
              </div>
              <button type="button" onClick={() => setShowFeatureUpgrade(true)}>Upgrade now</button>
            </div>
          )}
          <div
            className={`plan-preview-content ${planLocked ? 'plan-preview-content-locked' : ''}`}
            aria-hidden={planLocked}
            inert={planLocked}
          >
          {activeTab === 'invoices' && (
            <InvoicesView
              invoices={invoices}
              isPro={true}
              onNewInvoice={() => onNewInvoice()}
              onEditInvoice={handleEditInvoice}
              onDeleteInvoice={handleDeleteInvoice}
              onRecordPayment={handleRecordInvoicePayment}
              onPrintInvoice={onPrintDocument}
              searchQuery={searchQuery}
            />
          )}

          {activeTab === 'pos' && (
            <PosBillingView
              products={products}
              businessProfile={businessProfile}
              onAddProduct={handleAddProduct}
              onUpdateProduct={handleUpdateProduct}
              onDeleteProduct={handleDeleteProduct}
              onCompletePosBill={handleCompletePosBill}
            />
          )}

          {activeTab === 'products' && (
            <ProductsView
              products={products}
              onAddProduct={handleAddProduct}
              onBulkAdd={(records, progress) => handleBulkDirectoryAdd('products', records, progress)}
              onUpdateProduct={handleUpdateProduct}
              onDeleteProduct={handleDeleteProduct}
              searchQuery={searchQuery}
              businessProfile={businessProfile}
            />
          )}

          {activeTab === 'credit-notes' && (
            <CreditNotesView
              invoices={invoices}
              customers={customers}
              products={products}
              businessProfile={businessProfile}
              onCreditNotesChange={setCreditNotes}
              searchQuery={searchQuery}
              onTrialUsageUpdated={refreshProTrial}
            />
          )}

          {activeTab === 'einvoices' && (
            <EInvoicesView
              invoices={invoices}
              customers={customers}
              businessProfile={businessProfile}
              searchQuery={searchQuery}
              onNewInvoice={() => onNewInvoice()}
              onEditInvoice={handleEditInvoice}
              onConsumeTrialCreation={consumeTrialCreation}
            />
          )}

          {activeTab === 'ewaybills' && (
            <EWayBillsView
              invoices={invoices}
              searchQuery={searchQuery}
              onNewInvoice={() => onNewInvoice()}
              onSaveEWayBill={handleSaveEWayBill}
              onConsumeTrialCreation={consumeTrialCreation}
            />
          )}

          {activeTab === 'subscriptions' && (
            <SubscriptionsView currentUser={planUser} proTrial={proTrial} onChoosePlan={onSubscribe} />
          )}

          {activeTab === 'purchases' && (
            <PurchasesView
              key={currentUser.companyId || currentUser.id || currentUser.email}
              currentUser={currentUser}
              products={products}
              onProductsUpdated={updatedProducts => {
                if (!Array.isArray(updatedProducts) || !updatedProducts.length) return
                const updatesById = new Map(updatedProducts.map(product => [product.id, normalizeProduct(product)]))
                setProducts(previous => previous.map(product => updatesById.get(product.id) || product))
              }}
              searchQuery={searchQuery}
            />
          )}

          {activeTab === 'quotations' && (
            <QuotationsView
              quotations={quotations}
              onNewQuotation={() => onNewQuotation()}
              onEditQuotation={onEditQuotation}
              onDeleteQuotation={handleDeleteQuotation}
              onConvertQuoteToInvoice={handleConvertQuoteToInvoice}
              onPrintQuotation={onPrintDocument}
              searchQuery={searchQuery}
            />
          )}

          {activeTab === 'expenses' && (
            <ExpensesView key={currentUser.companyId || currentUser.id || currentUser.email} currentUser={currentUser} searchQuery={searchQuery} />
          )}

          {activeTab === 'inventory' && (
            <InventoryView products={products} onUpdateProduct={handleUpdateProduct} onOpenProducts={() => setActiveTab('products')} searchQuery={searchQuery} />
          )}

          {activeTab === 'customers' && (
            <CustomersView
              customers={customers}
              invoices={invoices}
              onAddCustomer={handleAddCustomer}
              onBulkAdd={(records, progress) => handleBulkDirectoryAdd('customers', records, progress)}
              onUpdateCustomer={handleUpdateCustomer}
              onDeleteCustomer={handleDeleteCustomer}
              onBillCustomer={handleBillCustomer}
              searchQuery={searchQuery}
            />
          )}

          {activeTab === 'payments' && (
            <PaymentsView
              profile={businessProfile}
              currentUser={planUser}
              invoices={invoices}
              customers={customers}
              searchQuery={searchQuery}
              onRecordInvoicePayment={handleRecordInvoicePayment}
              onOpenSettings={() => setActiveTab('settings')}
              onOpenInvoice={handleEditInvoice}
              onNavigateTab={setActiveTab}
              onShowToast={showToast}
            />
          )}

          {activeTab === 'templates' && (
            <IndustryTemplatesView
                isPro={getEffectivePlan(planUser) !== 'free'}
                onUpgrade={() => setShowFeatureUpgrade(true)}
                invoiceToEdit={editingInvoice}
                customers={customers}
                products={products}
                onClearEditInvoice={() => setEditingInvoice(null)}
                onSaveInvoice={async (savedInv) => {
                  // Saving updates the invoice/quotation lists in the handler above.
                  // Keep the editor's source record unchanged here: replacing
                  // invoiceToEdit immediately after save rehydrates the mixer while
                  // it is still mounted and can reset its preview/editor state.
                  return handleSaveInvoiceFromTemplate(savedInv)
                }}
                onNavigateToInvoices={(documentType) => {
                  setEditingInvoice(null)
                  setActiveTab(documentType === 'quote' || documentType === 'estimate' ? 'quotations' : 'invoices')
                }}
                businessProfile={businessProfile}
            />
          )}

          {activeTab === 'api' && (
            <DeveloperApiWorkspaceView
              currentUser={currentUser}
              onInvoiceCreated={handleApiInvoiceCreated}
              onSubscribe={onSubscribe}
            />
          )}

          {activeTab === 'invite-users' && (
            <InviteUsersView key={currentUser.companyId || currentUser.id || currentUser.email} currentUser={currentUser} searchQuery={searchQuery} />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              profile={businessProfile}
              onSaveProfile={async (updated) => {
                let savedProfile = updated
                if (localStorage.getItem('invoxa_token')) {
                  const response = await api.updateCompanyProfile(updated)
                  savedProfile = response.company || updated
                }
                setBusinessProfile(savedProfile)
                showToast('Settings saved successfully!')
                return savedProfile
              }}
            />
          )}

          {activeTab === 'refer' && (
            <ReferView currentUser={currentUser} />
          )}

          </div>
          {planLocked && (
            <div className="plan-preview-upgrade" role="dialog" aria-modal="true" aria-labelledby="plan-preview-title">
              <section className="plan-preview-upgrade-card">
                <span className="plans-eyebrow">{requiredPlanForTab.toUpperCase()} FEATURE PREVIEW</span>
                <h2 id="plan-preview-title">Preview {activeTab.replaceAll('-', ' ')}</h2>
                <p>You can see what this area offers. Upgrade to {requiredPlanForTab === 'enterprise' ? 'Enterprise' : 'Pro'} to use its tools.</p>
                {requiredPlanForTab === 'pro' && (proTrialLoading || proTrialStarting) ? (
                  <p className="pro-trial-starting-message">{proTrialStarting ? 'Starting your 7-day trial with 3 Pro document creations…' : 'Checking your free Pro trial…'}</p>
                ) : (
                  <>
                    {proTrialError && <p className="pro-trial-error-message">{proTrialError}</p>}
                    <div className="plan-preview-upgrade-actions">
                      <button type="button" className="plan-choose-button plan-choose-primary" onClick={() => onSubscribe?.(requiredPlanForTab)}>Upgrade now</button>
                      <button type="button" className="plan-preview-compare-button" onClick={() => setActiveTab('subscriptions')}>Compare plans</button>
                    </div>
                  </>
                )}
              </section>
            </div>
          )}
        </main>
        {showFeatureUpgrade && (
          <div className="plan-preview-upgrade feature-upgrade-modal" role="dialog" aria-modal="true" aria-labelledby="feature-upgrade-title" onMouseDown={event => { if (event.target === event.currentTarget) setShowFeatureUpgrade(false) }}>
            <section className="plan-preview-upgrade-card">
              <span className="plans-eyebrow">PRO FEATURE</span>
              <h2 id="feature-upgrade-title">Upgrade to use this action</h2>
              <p>You can preview and learn how this feature works. Saving, downloading, sharing, and other Pro actions require an active Pro plan.</p>
              <div className="plan-preview-upgrade-actions">
                <button type="button" className="plan-choose-button plan-choose-primary" data-plan-preview-allowed="true" onClick={() => { setShowFeatureUpgrade(false); onSubscribe?.('pro') }}>Upgrade now</button>
                <button type="button" className="plan-preview-compare-button" data-plan-preview-allowed="true" onClick={() => { setShowFeatureUpgrade(false); setActiveTab('subscriptions') }}>Compare plans</button>
                <button type="button" className="plan-preview-compare-button" data-plan-preview-allowed="true" onClick={() => setShowFeatureUpgrade(false)}>Continue preview</button>
              </div>
            </section>
          </div>
        )}
      </div>

      {/* Floating WhatsApp Action Button */}
      <a
        href={invoxaWhatsAppUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="swipe-floating-wa"
        title="Chat on WhatsApp"
        aria-label="Chat with Krinvoice on WhatsApp"
      >
        <span className="wa-icon"><Icon name="whatsapp" size={25} strokeWidth={1.7} /></span>
      </a>

      {/* Mobile Bottom Navigation Bar */}
      <nav className="mobile-bottom-nav">
        <button
          type="button"
          className={activeTab === 'invoices' ? 'active' : ''}
          onClick={() => setActiveTab('invoices')}
        >
          <Icon name="fileText" size={20} />
          <span>Invoices</span>
        </button>
        <button
          type="button"
          className={activeTab === 'customers' ? 'active' : ''}
          onClick={() => setActiveTab('customers')}
        >
          <Icon name="users" size={20} />
          <span>Customers</span>
        </button>
        <button
          type="button"
          className="mobile-create-fab"
          onClick={() => onNewInvoice()}
          title="Create New Invoice"
        >
          <Icon name="plus" size={23} />
        </button>
        <button
          type="button"
          className={activeTab === 'payments' ? 'active' : ''}
          onClick={() => setActiveTab('payments')}
        >
          <Icon name="creditCard" size={20} />
          <span>Payments</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(true)}
          title="All Menus & Sign Out"
        >
          <Icon name="menu" size={20} />
          <span>Menu</span>
        </button>
      </nav>

    </div>
  )
}
