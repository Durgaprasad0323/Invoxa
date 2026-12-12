import React, { useEffect, useMemo, useState } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { calculateInvoiceTotals, formatINR } from '../../utils/calculations'
import { api } from '../../utils/apiClient'
import Icon from '../ui/Icon'
import ActionMenu from '../ui/ActionMenu'

const PAYMENT_MODES = ['UPI', 'Bank Transfer', 'Cash', 'Cheque', 'Card', 'Other']
const roundMoney = amount => Math.round((Number(amount || 0) + Number.EPSILON) * 100) / 100
const makePaymentId = (prefix = 'pay') => `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`

const todayValue = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date())
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}

const formatDate = value => {
  if (!value) return '—'
  const dateStr = String(value).slice(0, 10)
  const date = new Date(`${dateStr}T12:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(date)
}

const readLocalList = (prefix, user, legacyKey) => {
  const key = `${prefix}_${user?.companyId || user?.id || user?.email || 'workspace'}`
  try {
    const saved = localStorage.getItem(key)
    const raw = saved ?? localStorage.getItem(legacyKey) ?? '[]'
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

const saveLocalList = (prefix, user, items) => {
  const key = `${prefix}_${user?.companyId || user?.id || user?.email || 'workspace'}`
  try { localStorage.setItem(key, JSON.stringify(items)) } catch {}
}

const getInvoicePaymentState = invoice => {
  const { grandTotal } = calculateInvoiceTotals(invoice)
  const credit = Math.min(grandTotal, Math.max(0, Number(invoice.customerCreditApplied) || 0))
  const amountDue = Math.max(0, roundMoney(grandTotal - credit))
  const payments = Array.isArray(invoice.payments) ? invoice.payments : []
  const recorded = payments.reduce((sum, item) => sum + (Number(item.amount) || 0), 0)
  const legacyPaid = invoice.legacyPaidAmount !== undefined
    ? Number(invoice.legacyPaidAmount) || 0
    : String(invoice.status || '').toLowerCase() === 'paid' && !payments.length ? amountDue : 0
  const paid = Math.min(amountDue, Math.max(0, roundMoney(recorded + legacyPaid)))
  const balance = Math.max(0, roundMoney(amountDue - paid))
  const today = todayValue()
  const status = balance <= 0.009
    ? 'Paid'
    : invoice.dueDate && invoice.dueDate < today
      ? 'Overdue'
      : paid > 0 ? 'Partially paid' : 'Unpaid'
  return { grandTotal, credit, amountDue, paid, balance, legacyPaid, status }
}

const getPayablePaymentState = (record, total) => {
  const safeTotal = Math.max(0, roundMoney(total))
  const payments = Array.isArray(record.payments) ? record.payments : []
  const recorded = payments.reduce((sum, item) => sum + (Number(item.amount) || 0), 0)
  const legacyPaid = record.legacyPaidAmount !== undefined
    ? Number(record.legacyPaidAmount) || 0
    : record.status === 'Paid' && !payments.length ? safeTotal : 0
  const paid = Math.min(safeTotal, Math.max(0, roundMoney(recorded + legacyPaid)))
  const balance = Math.max(0, roundMoney(safeTotal - paid))
  const today = todayValue()
  const status = balance <= 0.009
    ? 'Paid'
    : record.dueDate && record.dueDate < today
      ? 'Overdue'
      : paid > 0 ? 'Partially paid' : 'Unpaid'
  return { total: safeTotal, paid, balance, legacyPaid, status }
}

const getExpenseTotal = expense => roundMoney((Number(expense.amount) || 0) * (1 + (Number(expense.taxRate) || 0) / 100))

const buildUpiUri = ({ upiId, businessName, amount, note }) => {
  if (!upiId?.trim()) return ''
  const params = new URLSearchParams({
    pa: upiId.trim(),
    pn: businessName || 'Invoxa Business',
    cu: 'INR'
  })
  const numAmount = Number(amount)
  if (Number.isFinite(numAmount) && numAmount > 0) {
    params.set('am', numAmount.toFixed(2))
  }
  if (note?.trim()) {
    params.set('tn', note.trim().slice(0, 60))
  }
  return `upi://pay?${params.toString()}`
}

const buildWhatsAppShareUrl = ({ phone, businessName, partyName, docNumber, amount, dueDate, upiId, bankDetails, note }) => {
  const digits = String(phone || '').replace(/\D/g, '')
  const targetPhone = digits.length === 10 ? `91${digits}` : digits.length >= 11 ? digits : ''
  const lines = [
    `Hello ${partyName || 'Customer'},`,
    '',
    docNumber
      ? `Payment request from *${businessName}* for *${docNumber}*:`
      : `Payment request from *${businessName}*:`,
    amount > 0 ? `*Amount Due:* ${formatINR(amount)}` : null,
    dueDate ? `*Due Date:* ${formatDate(dueDate)}` : null,
    note ? `*Note:* ${note}` : null,
    upiId ? `\n*Pay via UPI ID:* ${upiId}` : null,
    upiId && amount > 0 ? `*Quick UPI Link:* ${buildUpiUri({ upiId, businessName, amount, note: docNumber || note })}` : null,
    bankDetails?.length
      ? `\n*Bank Transfer:*\n${bankDetails.map(([label, val]) => `${label}: ${val}`).join('\n')}`
      : null,
    '',
    'Thank you for your business!'
  ].filter(Boolean).join('\n')
  return targetPhone
    ? `https://wa.me/${targetPhone}?text=${encodeURIComponent(lines)}`
    : `https://wa.me/?text=${encodeURIComponent(lines)}`
}

const escapeCsvCell = value => {
  const raw = String(value ?? '')
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw
  return `"${safe.replace(/"/g, '""')}"`
}

const downloadCsv = (filename, headers, rows) => {
  const content = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map(row => row.map(escapeCsvCell).join(','))
  ].join('\n')
  const blob = new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}

const customerKeyFor = (client = {}) => {
  const email = String(client.email || '').trim().toLowerCase()
  const phone = String(client.phone || '').replace(/\D/g, '')
  const name = String(client.name || '').trim().toLowerCase()
  return email || phone || name || 'walk-in-customer'
}

export default function PaymentsView({
  profile = {},
  currentUser = {},
  invoices = [],
  customers = [],
  searchQuery = '',
  onRecordInvoicePayment,
  onOpenSettings,
  onOpenInvoice,
  onNavigateTab,
  onShowToast
}) {
  const [subTab, setSubTab] = useState('transactions')
  const [txDirectionFilter, setTxDirectionFilter] = useState('all')
  const [txModeFilter, setTxModeFilter] = useState('all')
  const [settlementView, setSettlementView] = useState('collect')

  // Purchases & Expenses for Pay-Out tracking
  const [purchases, setPurchases] = useState(() => readLocalList('invoxa_purchases', currentUser, 'invoxa_purchases'))
  const [expenses, setExpenses] = useState(() => readLocalList('invoxa_expenses', currentUser, 'invoxa_expenses'))
  const [loadingPayables, setLoadingPayables] = useState(Boolean(localStorage.getItem('invoxa_token')))

  // Pay-In Modal (Single invoice OR Multi-invoice customer settlement)
  const [showPayInModal, setShowPayInModal] = useState(false)
  const [payInScope, setPayInScope] = useState('invoice') // 'invoice' | 'customer'
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('')
  const [selectedCustomerKey, setSelectedCustomerKey] = useState('')
  const [payInForm, setPayInForm] = useState({ amount: '', date: todayValue(), method: 'UPI', reference: '', notes: '' })
  const [payInError, setPayInError] = useState('')
  const [savingPayIn, setSavingPayIn] = useState(false)

  // Pay-Out Modal (Purchases & Expenses)
  const [showPayOutModal, setShowPayOutModal] = useState(false)
  const [selectedPayableKey, setSelectedPayableKey] = useState('')
  const [payOutForm, setPayOutForm] = useState({ amount: '', date: todayValue(), method: 'Bank Transfer', reference: '', notes: '' })
  const [payOutError, setPayOutError] = useState('')
  const [savingPayOut, setSavingPayOut] = useState(false)

  // Payment Link & QR Modal
  const [showLinkModal, setShowLinkModal] = useState(false)
  const [linkDraft, setLinkDraft] = useState({ invoiceId: '', partyName: '', phone: '', amount: '', note: '' })
  const [copiedKey, setCopiedKey] = useState('')

  // Accounts tab state
  const [accountQrInvoiceId, setAccountQrInvoiceId] = useState('')
  const [customQrAmount, setCustomQrAmount] = useState('5000')

  // Party Ledger Drawer / Modal
  const [selectedPartyKey, setSelectedPartyKey] = useState('')

  const upiId = profile.upiId?.trim() || ''
  const businessName = profile.companyName || profile.name || 'Your Business'
  const bankDetails = useMemo(() => [
    ['Bank Name', profile.bankName],
    ['Account Number', profile.accountNumber],
    ['IFSC Code', profile.ifsc],
    ['Branch', profile.branch]
  ].filter(([, value]) => Boolean(value)), [profile])

  // Load Purchases and Expenses when signed in
  useEffect(() => {
    let active = true
    const token = localStorage.getItem('invoxa_token')
    if (!token) {
      setPurchases(readLocalList('invoxa_purchases', currentUser, 'invoxa_purchases'))
      setExpenses(readLocalList('invoxa_expenses', currentUser, 'invoxa_expenses'))
      setLoadingPayables(false)
      return () => { active = false }
    }
    setLoadingPayables(true)
    Promise.allSettled([api.getPurchases(), api.getExpenses()])
      .then(([purResult, expResult]) => {
        if (!active) return
        if (purResult.status === 'fulfilled' && Array.isArray(purResult.value?.purchases)) {
          setPurchases(purResult.value.purchases)
          saveLocalList('invoxa_purchases', currentUser, purResult.value.purchases)
        }
        if (expResult.status === 'fulfilled' && Array.isArray(expResult.value?.expenses)) {
          setExpenses(expResult.value.expenses)
          saveLocalList('invoxa_expenses', currentUser, expResult.value.expenses)
        }
      })
      .finally(() => {
        if (active) setLoadingPayables(false)
      })
    return () => { active = false }
  }, [currentUser?.id, currentUser?.companyId])

  const copyText = async (value, key) => {
    if (!value || !navigator.clipboard?.writeText) return
    try {
      await navigator.clipboard.writeText(value)
      setCopiedKey(key)
      onShowToast?.('Copied to clipboard!')
      setTimeout(() => setCopiedKey(current => current === key ? '' : current), 2000)
    } catch {}
  }

  // Enriched Invoices, Purchases, Expenses
  const enrichedInvoices = useMemo(() => (invoices || []).map(inv => ({
    ...inv,
    _state: getInvoicePaymentState(inv)
  })), [invoices])

  const pendingInvoices = useMemo(() =>
    enrichedInvoices
      .filter(inv => inv._state.balance > 0.009)
      .sort((a, b) => String(a.dueDate || a.invoiceDate || '').localeCompare(String(b.dueDate || b.invoiceDate || ''))),
  [enrichedInvoices])

  const enrichedPayables = useMemo(() => {
    const purchaseRows = (purchases || []).map(purchase => {
      const state = getPayablePaymentState(purchase, purchase.total)
      return {
        payableKey: `purchase:${purchase.id}`,
        kind: 'purchase',
        id: purchase.id,
        docNumber: purchase.purchaseNo || purchase.vendorBillNo || 'Purchase',
        partyName: purchase.vendor || 'Supplier',
        date: purchase.date,
        dueDate: purchase.dueDate,
        payments: purchase.payments || [],
        record: purchase,
        _state: state
      }
    })
    const expenseRows = (expenses || []).map(expense => {
      const state = getPayablePaymentState(expense, getExpenseTotal(expense))
      return {
        payableKey: `expense:${expense.id}`,
        kind: 'expense',
        id: expense.id,
        docNumber: expense.expenseNo || expense.billNumber || 'Expense',
        partyName: expense.payee || expense.category || 'Expense',
        date: expense.date,
        dueDate: expense.dueDate,
        payments: expense.payments || [],
        record: expense,
        _state: state
      }
    })
    return [...purchaseRows, ...expenseRows]
  }, [purchases, expenses])

  const pendingPayables = useMemo(() =>
    enrichedPayables
      .filter(item => item._state.balance > 0.009)
      .sort((a, b) => String(a.dueDate || a.date || '').localeCompare(String(b.dueDate || b.date || ''))),
  [enrichedPayables])

  // Unified Transactions Ledger (Pay-In + Pay-Out)
  const allTransactions = useMemo(() => {
    const entries = []

    for (const inv of enrichedInvoices) {
      const partyName = inv.client?.name || 'Customer'
      const phone = inv.client?.phone || ''
      const payments = Array.isArray(inv.payments) ? inv.payments : []
      if (inv._state.legacyPaid > 0) {
        entries.push({
          id: `${inv.id}_legacy`,
          direction: 'in',
          sourceType: 'invoice',
          sourceId: inv.id,
          sourceRef: inv.invoiceNumber || 'Invoice',
          category: 'Invoice Receipt',
          partyName,
          phone,
          date: inv.invoiceDate || inv.updatedAt?.slice(0, 10) || todayValue(),
          method: inv.paymentDetails?.mode || 'Recorded',
          reference: 'Marked as paid',
          notes: 'Earlier invoice payment record',
          amount: inv._state.legacyPaid,
          invoice: inv
        })
      }
      for (const payment of payments) {
        entries.push({
          id: payment.id || `${inv.id}_${payment.date}_${payment.amount}`,
          direction: 'in',
          sourceType: 'invoice',
          sourceId: inv.id,
          sourceRef: inv.invoiceNumber || 'Invoice',
          category: 'Invoice Receipt',
          partyName,
          phone,
          date: payment.date || payment.createdAt?.slice(0, 10) || inv.invoiceDate || todayValue(),
          method: payment.method || 'Bank Transfer',
          reference: payment.reference || '',
          notes: payment.notes || '',
          amount: Number(payment.amount) || 0,
          invoice: inv
        })
      }
    }

    for (const item of enrichedPayables) {
      const category = item.kind === 'purchase' ? 'Supplier Payout' : 'Expense Payout'
      if (item._state.legacyPaid > 0) {
        entries.push({
          id: `${item.payableKey}_legacy`,
          direction: 'out',
          sourceType: item.kind,
          sourceId: item.id,
          sourceRef: item.docNumber,
          category,
          partyName: item.partyName,
          phone: '',
          date: item.date || todayValue(),
          method: item.record.paymentMode || 'Recorded',
          reference: 'Marked as paid',
          notes: 'Earlier payment record',
          amount: item._state.legacyPaid
        })
      }
      for (const payment of item.payments) {
        entries.push({
          id: payment.id || `${item.payableKey}_${payment.date}_${payment.amount}`,
          direction: 'out',
          sourceType: item.kind,
          sourceId: item.id,
          sourceRef: item.docNumber,
          category,
          partyName: item.partyName,
          phone: '',
          date: payment.date || payment.createdAt?.slice(0, 10) || item.date || todayValue(),
          method: payment.method || item.record.paymentMode || 'Bank Transfer',
          reference: payment.reference || '',
          notes: payment.notes || '',
          amount: Number(payment.amount) || 0
        })
      }
    }

    return entries.sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
  }, [enrichedInvoices, enrichedPayables])

  // KPI Metrics
  const metrics = useMemo(() => {
    const collectedIn = roundMoney(enrichedInvoices.reduce((sum, inv) => sum + inv._state.paid, 0))
    const pendingIn = roundMoney(enrichedInvoices.reduce((sum, inv) => sum + inv._state.balance, 0))
    const overdueCount = enrichedInvoices.filter(inv => inv._state.status === 'Overdue').length
    const paidOut = roundMoney(enrichedPayables.reduce((sum, item) => sum + item._state.paid, 0))
    const pendingOut = roundMoney(enrichedPayables.reduce((sum, item) => sum + item._state.balance, 0))
    const inCount = allTransactions.filter(tx => tx.direction === 'in').length
    const outCount = allTransactions.filter(tx => tx.direction === 'out').length
    return { collectedIn, pendingIn, overdueCount, paidOut, pendingOut, inCount, outCount }
  }, [enrichedInvoices, enrichedPayables, allTransactions])

  // Party Ledger aggregation (customers)
  const partyLedgers = useMemo(() => {
    const byKey = new Map()

    for (const customer of customers || []) {
      const key = customerKeyFor(customer)
      byKey.set(key, {
        key,
        name: customer.name || 'Customer',
        phone: customer.phone || '',
        email: customer.email || '',
        gstin: customer.gstin || '',
        invoices: [],
        totalBilled: 0,
        totalCredits: 0,
        totalPaid: 0,
        balanceDue: 0,
        overdueCount: 0
      })
    }

    for (const inv of enrichedInvoices) {
      const client = inv.client || {}
      const key = customerKeyFor(client)
      const entry = byKey.get(key) || {
        key,
        name: client.name || 'Walk-in Customer',
        phone: client.phone || '',
        email: client.email || '',
        gstin: client.gstin || '',
        invoices: [],
        totalBilled: 0,
        totalCredits: 0,
        totalPaid: 0,
        balanceDue: 0,
        overdueCount: 0
      }
      if (!entry.phone && client.phone) entry.phone = client.phone
      if (!entry.email && client.email) entry.email = client.email
      entry.invoices.push(inv)
      entry.totalBilled = roundMoney(entry.totalBilled + inv._state.grandTotal)
      entry.totalCredits = roundMoney(entry.totalCredits + inv._state.credit)
      entry.totalPaid = roundMoney(entry.totalPaid + inv._state.paid)
      entry.balanceDue = roundMoney(entry.balanceDue + inv._state.balance)
      if (inv._state.status === 'Overdue') entry.overdueCount += 1
      byKey.set(key, entry)
    }

    return [...byKey.values()].sort((a, b) => b.balanceDue - a.balanceDue || b.totalBilled - a.totalBilled)
  }, [customers, enrichedInvoices])

  const selectedParty = useMemo(
    () => partyLedgers.find(party => party.key === selectedPartyKey) || null,
    [partyLedgers, selectedPartyKey]
  )

  const query = searchQuery.trim().toLowerCase()

  const filteredTransactions = useMemo(() => allTransactions.filter(tx => {
    if (txDirectionFilter !== 'all' && tx.direction !== txDirectionFilter) return false
    if (txModeFilter !== 'all' && tx.method.toLowerCase() !== txModeFilter.toLowerCase()) return false
    if (!query) return true
    return [tx.partyName, tx.sourceRef, tx.category, tx.method, tx.reference, tx.notes]
      .some(value => String(value || '').toLowerCase().includes(query))
  }), [allTransactions, txDirectionFilter, txModeFilter, query])

  const filteredPendingInvoices = useMemo(() => pendingInvoices.filter(inv => {
    if (!query) return true
    return [inv.invoiceNumber, inv.client?.name, inv.client?.phone, inv.client?.email]
      .some(value => String(value || '').toLowerCase().includes(query))
  }), [pendingInvoices, query])

  const filteredPendingPayables = useMemo(() => pendingPayables.filter(item => {
    if (!query) return true
    return [item.docNumber, item.partyName, item.kind]
      .some(value => String(value || '').toLowerCase().includes(query))
  }), [pendingPayables, query])

  const filteredLedgers = useMemo(() => partyLedgers.filter(party => {
    if (!query) return true
    return [party.name, party.phone, party.email, party.gstin]
      .some(value => String(value || '').toLowerCase().includes(query))
  }), [partyLedgers, query])

  // Active Invoice or Customer for Pay-In modal
  const activePayInInvoice = useMemo(
    () => pendingInvoices.find(inv => inv.id === selectedInvoiceId) || pendingInvoices[0] || null,
    [pendingInvoices, selectedInvoiceId]
  )

  const customersWithPending = useMemo(
    () => partyLedgers.filter(party => party.balanceDue > 0.009),
    [partyLedgers]
  )

  const activePayInCustomer = useMemo(
    () => customersWithPending.find(party => party.key === selectedCustomerKey) || customersWithPending[0] || null,
    [customersWithPending, selectedCustomerKey]
  )

  // Compute live FIFO allocation preview when settling a customer balance
  const customerAllocationPreview = useMemo(() => {
    if (payInScope !== 'customer' || !activePayInCustomer) return []
    let remaining = roundMoney(Number(payInForm.amount) || 0)
    const pendingList = activePayInCustomer.invoices
      .filter(inv => inv._state.balance > 0.009)
      .sort((a, b) => String(a.dueDate || a.invoiceDate || '').localeCompare(String(b.dueDate || b.invoiceDate || '')))
    const allocations = []
    for (const inv of pendingList) {
      if (remaining <= 0.009) break
      const alloc = Math.min(inv._state.balance, remaining)
      if (alloc > 0.009) {
        allocations.push({
          invoice: inv,
          invoiceBalance: inv._state.balance,
          allocated: roundMoney(alloc)
        })
        remaining = roundMoney(remaining - alloc)
      }
    }
    return allocations
  }, [payInScope, activePayInCustomer, payInForm.amount])

  const activePayable = useMemo(
    () => pendingPayables.find(item => item.payableKey === selectedPayableKey) || pendingPayables[0] || null,
    [pendingPayables, selectedPayableKey]
  )

  // Open modals with pre-filled context
  const openPayInForInvoice = invoice => {
    const target = invoice || pendingInvoices[0] || null
    setPayInScope('invoice')
    setSelectedInvoiceId(target?.id || '')
    setPayInForm({
      amount: target ? target._state.balance.toFixed(2) : '',
      date: todayValue(),
      method: 'UPI',
      reference: '',
      notes: ''
    })
    setPayInError('')
    setShowPayInModal(true)
  }

  const openPayInForCustomer = party => {
    const target = party || customersWithPending[0] || null
    setPayInScope('customer')
    setSelectedCustomerKey(target?.key || '')
    setPayInForm({
      amount: target ? target.balanceDue.toFixed(2) : '',
      date: todayValue(),
      method: 'Bank Transfer',
      reference: '',
      notes: ''
    })
    setPayInError('')
    setShowPayInModal(true)
  }

  const openPayOutModal = payable => {
    const target = payable || pendingPayables[0] || null
    setSelectedPayableKey(target?.payableKey || '')
    setPayOutForm({
      amount: target ? target._state.balance.toFixed(2) : '',
      date: todayValue(),
      method: 'Bank Transfer',
      reference: '',
      notes: ''
    })
    setPayOutError('')
    setShowPayOutModal(true)
  }

  const openPaymentLinkModal = invoice => {
    if (invoice) {
      setLinkDraft({
        invoiceId: invoice.id,
        partyName: invoice.client?.name || 'Customer',
        phone: invoice.client?.phone || '',
        amount: invoice._state.balance.toFixed(2),
        note: `Payment for ${invoice.invoiceNumber}`
      })
    } else {
      const firstPending = pendingInvoices[0]
      setLinkDraft({
        invoiceId: firstPending?.id || '',
        partyName: firstPending?.client?.name || '',
        phone: firstPending?.client?.phone || '',
        amount: firstPending ? firstPending._state.balance.toFixed(2) : '5000',
        note: firstPending ? `Payment for ${firstPending.invoiceNumber}` : 'Invoice Payment'
      })
    }
    setShowLinkModal(true)
  }

  const handleSelectLinkInvoice = invoiceId => {
    if (!invoiceId) {
      setLinkDraft(current => ({ ...current, invoiceId: '' }))
      return
    }
    const found = pendingInvoices.find(inv => inv.id === invoiceId)
    if (!found) return
    setLinkDraft({
      invoiceId: found.id,
      partyName: found.client?.name || '',
      phone: found.client?.phone || '',
      amount: found._state.balance.toFixed(2),
      note: `Payment for ${found.invoiceNumber}`
    })
  }

  const handleSubmitPayIn = async event => {
    event.preventDefault()
    if (!onRecordInvoicePayment) return
    const amount = roundMoney(Number(payInForm.amount))
    if (!Number.isFinite(amount) || amount <= 0) {
      setPayInError('Enter an amount greater than zero.')
      return
    }

    if (payInScope === 'invoice') {
      if (!activePayInInvoice) {
        setPayInError('Select an invoice with a pending balance.')
        return
      }
      if (amount > activePayInInvoice._state.balance + 0.01) {
        setPayInError(`Payment cannot exceed ${formatINR(activePayInInvoice._state.balance)}.`)
        return
      }
      setSavingPayIn(true)
      setPayInError('')
      try {
        await onRecordInvoicePayment(activePayInInvoice.id, {
          id: makePaymentId('invpay'),
          amount,
          date: payInForm.date,
          method: payInForm.method,
          reference: payInForm.reference.trim(),
          notes: payInForm.notes.trim()
        })
        onShowToast?.(`Recorded ${formatINR(amount)} receipt for ${activePayInInvoice.invoiceNumber}`)
        setShowPayInModal(false)
      } catch (err) {
        setPayInError(err.message || 'Could not save this payment.')
      } finally {
        setSavingPayIn(false)
      }
      return
    }

    // Customer Multi-Invoice Settlement (FIFO)
    if (!activePayInCustomer) {
      setPayInError('Select a customer with an open balance.')
      return
    }
    if (amount > activePayInCustomer.balanceDue + 0.01) {
      setPayInError(`Settlement cannot exceed ${activePayInCustomer.name}'s total balance of ${formatINR(activePayInCustomer.balanceDue)}.`)
      return
    }
    if (!customerAllocationPreview.length) {
      setPayInError('No pending invoices available to allocate this payment.')
      return
    }
    setSavingPayIn(true)
    setPayInError('')
    try {
      for (const step of customerAllocationPreview) {
        await onRecordInvoicePayment(step.invoice.id, {
          id: makePaymentId('settle'),
          amount: step.allocated,
          date: payInForm.date,
          method: payInForm.method,
          reference: payInForm.reference.trim(),
          notes: payInForm.notes.trim() || `Party settlement (${activePayInCustomer.name})`
        })
      }
      onShowToast?.(`Settled ${formatINR(amount)} across ${customerAllocationPreview.length} invoice(s) for ${activePayInCustomer.name}`)
      setShowPayInModal(false)
    } catch (err) {
      setPayInError(err.message || 'Settlement could not be completed. Please review the invoices.')
    } finally {
      setSavingPayIn(false)
    }
  }

  const handleSubmitPayOut = async event => {
    event.preventDefault()
    if (!activePayable) {
      setPayOutError('Select a supplier bill or expense to record payment.')
      return
    }
    const amount = roundMoney(Number(payOutForm.amount))
    if (!Number.isFinite(amount) || amount <= 0) {
      setPayOutError('Enter an amount greater than zero.')
      return
    }
    if (amount > activePayable._state.balance + 0.01) {
      setPayOutError(`Payment cannot exceed remaining balance of ${formatINR(activePayable._state.balance)}.`)
      return
    }

    setSavingPayOut(true)
    setPayOutError('')
    const entry = {
      id: makePaymentId(activePayable.kind === 'purchase' ? 'ppay' : 'expay'),
      amount,
      date: payOutForm.date,
      method: payOutForm.method,
      reference: payOutForm.reference.trim(),
      notes: payOutForm.notes.trim(),
      createdAt: new Date().toISOString()
    }

    try {
      const hasToken = Boolean(localStorage.getItem('invoxa_token'))
      if (activePayable.kind === 'purchase') {
        if (hasToken) {
          const response = await api.recordPurchasePayment(activePayable.id, entry)
          const saved = response?.purchase
          if (saved) {
            setPurchases(prev => {
              const next = prev.map(item => item.id === saved.id ? saved : item)
              saveLocalList('invoxa_purchases', currentUser, next)
              return next
            })
          }
        } else {
          setPurchases(prev => {
            const next = prev.map(item => {
              if (item.id !== activePayable.id) return item
              const payments = [...(item.payments || []), entry]
              const nextState = getPayablePaymentState({ ...item, payments }, item.total)
              return { ...item, payments, status: nextState.status }
            })
            saveLocalList('invoxa_purchases', currentUser, next)
            return next
          })
        }
      } else {
        if (hasToken) {
          const response = await api.recordExpensePayment(activePayable.id, entry)
          const saved = response?.expense
          if (saved) {
            setExpenses(prev => {
              const next = prev.map(item => item.id === saved.id ? saved : item)
              saveLocalList('invoxa_expenses', currentUser, next)
              return next
            })
          }
        } else {
          setExpenses(prev => {
            const next = prev.map(item => {
              if (item.id !== activePayable.id) return item
              const payments = [...(item.payments || []), entry]
              const nextState = getPayablePaymentState({ ...item, payments }, getExpenseTotal(item))
              return { ...item, payments, status: nextState.status }
            })
            saveLocalList('invoxa_expenses', currentUser, next)
            return next
          })
        }
      }
      onShowToast?.(`Recorded ${formatINR(amount)} payout for ${activePayable.docNumber}`)
      setShowPayOutModal(false)
    } catch (err) {
      setPayOutError(err.message || 'Could not record payout.')
    } finally {
      setSavingPayOut(false)
    }
  }

  const handleExportLedgerCsv = () => {
    downloadCsv(
      `invoxa-payments-ledger-${todayValue()}.csv`,
      ['Date', 'Direction', 'Category', 'Document Ref', 'Party', 'Mode', 'Reference', 'Notes', 'Amount (INR)'],
      filteredTransactions.map(tx => [
        tx.date,
        tx.direction === 'in' ? 'Pay-In' : 'Pay-Out',
        tx.category,
        tx.sourceRef,
        tx.partyName,
        tx.method,
        tx.reference,
        tx.notes,
        tx.direction === 'in' ? tx.amount.toFixed(2) : (-tx.amount).toFixed(2)
      ])
    )
    onShowToast?.('Exported payments ledger CSV!')
  }

  const handleExportPartyCsv = party => {
    if (!party) return
    const rows = party.invoices.flatMap(inv => {
      const base = [[
        inv.invoiceDate || '',
        'Invoice Billed',
        inv.invoiceNumber || '',
        'Billed',
        '—',
        inv._state.grandTotal.toFixed(2),
        inv._state.paid.toFixed(2),
        inv._state.balance.toFixed(2)
      ]]
      const payRows = (inv.payments || []).map(p => [
        p.date || '',
        'Payment Received',
        inv.invoiceNumber || '',
        p.method || 'Payment',
        p.reference || p.notes || '',
        '0.00',
        Number(p.amount || 0).toFixed(2),
        ''
      ])
      return [...base, ...payRows]
    })
    downloadCsv(
      `${party.name.replace(/\s+/g, '_')}-ledger-${todayValue()}.csv`,
      ['Date', 'Entry Type', 'Invoice No', 'Mode', 'Reference', 'Billed (INR)', 'Paid (INR)', 'Invoice Balance (INR)'],
      rows
    )
    onShowToast?.(`Exported ${party.name} statement!`)
  }

  // Dynamic UPI QR data for Accounts tab & Link modal
  const selectedAccountQrInvoice = pendingInvoices.find(inv => inv.id === accountQrInvoiceId) || null
  const accountQrAmount = selectedAccountQrInvoice
    ? selectedAccountQrInvoice._state.balance.toFixed(2)
    : customQrAmount
  const accountQrNote = selectedAccountQrInvoice ? `Payment for ${selectedAccountQrInvoice.invoiceNumber}` : 'Invoice Payment'
  const accountUpiUri = buildUpiUri({ upiId, businessName, amount: accountQrAmount, note: accountQrNote })

  const modalUpiUri = buildUpiUri({
    upiId,
    businessName,
    amount: linkDraft.amount,
    note: linkDraft.note || 'Invoice Payment'
  })

  return (
    <div className="workspace-view-container payments-page">
      {/* Header + Quick Swipe-Style Action Buttons */}
      <div className="table-controls-bar payments-header-bar">
        <div>
          <h3>Payments</h3>
          <p className="section-subtext">Receipts, payouts, settlements, and party balances.</p>
        </div>
        <div className="payments-header-actions">
          <button
            type="button"
            className="btn-secondary-action"
            onClick={() => openPaymentLinkModal(null)}
            title="Create UPI payment link or QR"
          >
            <Icon name="qrCode" size={15} /> QR Link
          </button>
          <button
            type="button"
            className="btn-secondary-action"
            onClick={() => openPayOutModal(null)}
            disabled={!pendingPayables.length}
            title={pendingPayables.length ? 'Record a vendor or expense payment' : 'No pending purchases or expenses'}
          >
            + Pay-Out
          </button>
          <button
            type="button"
            className="btn-primary-action"
            onClick={() => openPayInForInvoice(null)}
          >
            + Pay-In
          </button>
        </div>
      </div>

      {/* Swipe-style Cash Flow Summary Cards */}
      <div className="metrics-row payments-metrics-row">
        <div className="metric-card">
          <span className="metric-label">Collected</span>
          <span className="metric-value payments-metric-in">{formatINR(metrics.collectedIn)}</span>
          <span className="metric-sub">{metrics.inCount} receipts</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Receivables</span>
          <span className="metric-value payments-metric-due">{formatINR(metrics.pendingIn)}</span>
          <span className="metric-sub">
            {pendingInvoices.length} unpaid
            {metrics.overdueCount > 0 ? ` · ${metrics.overdueCount} overdue` : ''}
          </span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Paid Out</span>
          <span className="metric-value">{formatINR(metrics.paidOut)}</span>
          <span className="metric-sub">{metrics.outCount} payouts</span>
        </div>
        <div className="metric-card">
          <span className="metric-label">Payables</span>
          <span className="metric-value payments-metric-out">{formatINR(metrics.pendingOut)}</span>
          <span className="metric-sub">
            {loadingPayables ? 'Checking…' : `${pendingPayables.length} unpaid`}
          </span>
        </div>
      </div>

      {/* Main Navigation Tabs */}
      <div className="payments-tabs-bar">
        <div className="tab-filters" role="tablist" aria-label="Payments views">
          {[
            ['transactions', 'Transactions', allTransactions.length],
            ['settlements', 'Settlements', pendingInvoices.length + pendingPayables.length],
            ['ledger', 'Party Ledger', partyLedgers.length],
            ['accounts', 'UPI & Bank', null]
          ].map(([key, label, count]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={subTab === key}
              className={`filter-btn ${subTab === key ? 'active' : ''}`}
              onClick={() => setSubTab(key)}
            >
              {label}{count !== null ? ` (${count})` : ''}
            </button>
          ))}
        </div>

        {subTab === 'transactions' && (
          <div className="payments-toolbar-right">
            <select
              className="payments-mode-select"
              aria-label="Filter by payment mode"
              value={txModeFilter}
              onChange={event => setTxModeFilter(event.target.value)}
            >
              <option value="all">All Modes</option>
              {PAYMENT_MODES.map(mode => (
                <option key={mode} value={mode}>{mode}</option>
              ))}
            </select>
            <button type="button" className="row-action-btn" title="Export CSV" aria-label="Export CSV" onClick={handleExportLedgerCsv} disabled={!filteredTransactions.length}>
              <Icon name="download" size={15} />
            </button>
          </div>
        )}
      </div>

      {/* TAB 1: ALL TRANSACTIONS (PAY-IN & PAY-OUT TIMELINE) */}
      {subTab === 'transactions' && (
        <div className="payments-section-card">
          <div className="payments-subfilter-row">
            <div className="tab-filters" role="group" aria-label="Filter transactions by direction">
              {[
                ['all', 'All Entries'],
                ['in', 'Pay-In (Receipts)'],
                ['out', 'Pay-Out (Bills & Expenses)']
              ].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`filter-btn ${txDirectionFilter === key ? 'active' : ''}`}
                  onClick={() => setTxDirectionFilter(key)}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="purchases-count">{filteredTransactions.length} {filteredTransactions.length === 1 ? 'entry' : 'entries'}</span>
          </div>

          <div className="swipe-table-wrap">
            <table className="swipe-table payments-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Type</th>
                  <th>Party</th>
                  <th>Document</th>
                  <th>Mode</th>
                  <th>Reference / Notes</th>
                  <th>Amount</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredTransactions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="empty-row">
                      {allTransactions.length
                        ? 'No payment entries match the selected filter.'
                        : 'No payments recorded yet. Click "+ Record Pay-In" to log your first customer receipt.'}
                    </td>
                  </tr>
                ) : filteredTransactions.map(tx => (
                  <tr key={tx.id}>
                    <td>{formatDate(tx.date)}</td>
                    <td>
                      <span className={`payments-type-badge ${tx.direction === 'in' ? 'type-in' : 'type-out'}`}>
                        {tx.direction === 'in' ? 'Pay-In' : 'Pay-Out'}
                      </span>
                    </td>
                    <td>
                      <div className="purchase-vendor-cell">
                        <strong>{tx.partyName}</strong>
                        <small>{tx.category}</small>
                      </div>
                    </td>
                    <td><strong>{tx.sourceRef}</strong></td>
                    <td><span className="payments-mode-pill">{tx.method}</span></td>
                    <td><span className="payments-ref-text">{tx.reference || tx.notes || '—'}</span></td>
                    <td>
                      <strong className={tx.direction === 'in' ? 'payments-amount-in' : 'payments-amount-out'}>
                        {tx.direction === 'in' ? '+' : '-'}{formatINR(tx.amount)}
                      </strong>
                    </td>
                    <td>
                      <div className="row-actions">
                        {tx.sourceType === 'invoice' && tx.invoice && (
                          <button
                            type="button"
                            className="row-action-btn"
                            title="Open invoice"
                            onClick={() => onOpenInvoice?.(tx.invoice)}
                          >
                            <Icon name="fileText" size={14} />
                          </button>
                        )}
                        {tx.sourceType !== 'invoice' && (
                          <button
                            type="button"
                            className="row-action-btn"
                            title={`Open ${tx.sourceType === 'purchase' ? 'Purchases' : 'Expenses'}`}
                            onClick={() => onNavigateTab?.(tx.sourceType === 'purchase' ? 'purchases' : 'expenses')}
                          >
                            <Icon name="external" size={14} />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: PENDING SETTLEMENTS (RECEIVABLES & PAYABLES QUEUE) */}
      {subTab === 'settlements' && (
        <div className="payments-section-card">
          <div className="payments-subfilter-row">
            <div className="tab-filters" role="group" aria-label="Pending settlement type">
              <button
                type="button"
                className={`filter-btn ${settlementView === 'collect' ? 'active' : ''}`}
                onClick={() => setSettlementView('collect')}
              >
                To Collect — Invoices ({filteredPendingInvoices.length})
              </button>
              <button
                type="button"
                className={`filter-btn ${settlementView === 'pay' ? 'active' : ''}`}
                onClick={() => setSettlementView('pay')}
              >
                To Pay — Purchases &amp; Expenses ({filteredPendingPayables.length})
              </button>
            </div>
          </div>

          {settlementView === 'collect' ? (
            <div className="swipe-table-wrap">
              <table className="swipe-table payments-table">
                <thead>
                  <tr>
                    <th>Invoice #</th>
                    <th>Customer</th>
                    <th>Due Date</th>
                    <th>Invoice Total</th>
                    <th>Paid</th>
                    <th>Balance Due</th>
                    <th>Status</th>
                    <th>Quick Settle / Remind</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPendingInvoices.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="empty-row">All customer invoices are settled! No pending receivables.</td>
                    </tr>
                  ) : filteredPendingInvoices.map(inv => (
                    <tr key={inv.id}>
                      <td><strong>{inv.invoiceNumber || 'Invoice'}</strong></td>
                      <td>
                        <div className="purchase-vendor-cell">
                          <strong>{inv.client?.name || 'Customer'}</strong>
                          <small>{inv.client?.phone || inv.client?.email || 'No contact info'}</small>
                        </div>
                      </td>
                      <td>{formatDate(inv.dueDate)}</td>
                      <td>{formatINR(inv._state.grandTotal)}</td>
                      <td>{formatINR(inv._state.paid)}</td>
                      <td><strong className="purchases-due-value">{formatINR(inv._state.balance)}</strong></td>
                      <td>
                        <span className={`status-pill ${inv._state.status.toLowerCase().replace(/\s+/g, '-')}`}>
                          {inv._state.status}
                        </span>
                      </td>
                      <td>
                        <div className="payments-inline-actions">
                          <button
                            type="button"
                            className="payments-mini-btn primary"
                            onClick={() => openPayInForInvoice(inv)}
                          >
                            Collect
                          </button>
                          <ActionMenu
                            label={`Actions for ${inv.invoiceNumber}`}
                            items={[
                              { label: 'UPI QR Link', icon: 'qrCode', onClick: () => openPaymentLinkModal(inv) },
                              {
                                label: 'WhatsApp Reminder',
                                icon: 'whatsapp',
                                href: buildWhatsAppShareUrl({
                                  phone: inv.client?.phone,
                                  businessName,
                                  partyName: inv.client?.name,
                                  docNumber: inv.invoiceNumber,
                                  amount: inv._state.balance,
                                  dueDate: inv.dueDate,
                                  upiId,
                                  bankDetails
                                })
                              },
                              onOpenInvoice ? { label: 'Open Invoice', icon: 'fileText', onClick: () => onOpenInvoice(inv) } : null
                            ]}
                          />
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="swipe-table-wrap">
              <table className="swipe-table payments-table">
                <thead>
                  <tr>
                    <th>Doc #</th>
                    <th>Type</th>
                    <th>Supplier / Payee</th>
                    <th>Due Date</th>
                    <th>Bill Total</th>
                    <th>Paid</th>
                    <th>Balance Due</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPendingPayables.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="empty-row">
                        {loadingPayables ? 'Loading payables…' : 'No unpaid purchase bills or expenses found.'}
                      </td>
                    </tr>
                  ) : filteredPendingPayables.map(item => (
                    <tr key={item.payableKey}>
                      <td><strong>{item.docNumber}</strong></td>
                      <td>
                        <span className="payments-mode-pill">
                          {item.kind === 'purchase' ? 'Purchase' : 'Expense'}
                        </span>
                      </td>
                      <td><strong>{item.partyName}</strong></td>
                      <td>{formatDate(item.dueDate || item.date)}</td>
                      <td>{formatINR(item._state.total)}</td>
                      <td>{formatINR(item._state.paid)}</td>
                      <td><strong className="purchases-due-value">{formatINR(item._state.balance)}</strong></td>
                      <td>
                        <span className={`status-pill ${item._state.status.toLowerCase().replace(/\s+/g, '-')}`}>
                          {item._state.status}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className="payments-mini-btn primary"
                          onClick={() => openPayOutModal(item)}
                        >
                          Pay Now
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* TAB 3: PARTY LEDGER (CUSTOMER BALANCES & MULTI-INVOICE SETTLEMENT) */}
      {subTab === 'ledger' && (
        <div className="payments-section-card">
          <div className="swipe-table-wrap">
            <table className="swipe-table payments-table">
              <thead>
                <tr>
                  <th>Party / Customer</th>
                  <th>Invoices</th>
                  <th>Total Billed</th>
                  <th>Credits</th>
                  <th>Collected</th>
                  <th>Pending Balance</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredLedgers.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="empty-row">No customer billing records found yet.</td>
                  </tr>
                ) : filteredLedgers.map(party => (
                  <tr key={party.key}>
                    <td>
                      <div className="purchase-vendor-cell">
                        <strong>{party.name}</strong>
                        <small>{party.phone || party.email || party.gstin || 'Customer'}</small>
                      </div>
                    </td>
                    <td>{party.invoices.length}</td>
                    <td>{formatINR(party.totalBilled)}</td>
                    <td>{formatINR(party.totalCredits)}</td>
                    <td className="payments-amount-in">{formatINR(party.totalPaid)}</td>
                    <td>
                      <strong className={party.balanceDue > 0.009 ? 'purchases-due-value' : 'payments-amount-in'}>
                        {formatINR(party.balanceDue)}
                      </strong>
                    </td>
                    <td>
                      <span className={`status-pill ${party.balanceDue <= 0.009 ? 'paid' : party.overdueCount > 0 ? 'overdue' : 'unpaid'}`}>
                        {party.balanceDue <= 0.009 ? 'Settled' : party.overdueCount > 0 ? `${party.overdueCount} Overdue` : 'Pending'}
                      </span>
                    </td>
                    <td>
                      <div className="payments-inline-actions">
                        {party.balanceDue > 0.009 ? (
                          <button
                            type="button"
                            className="payments-mini-btn primary"
                            onClick={() => openPayInForCustomer(party)}
                          >
                            Settle
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="payments-mini-btn"
                            onClick={() => setSelectedPartyKey(party.key)}
                          >
                            Ledger
                          </button>
                        )}
                        <ActionMenu
                          label={`Actions for ${party.name}`}
                          items={[
                            { label: 'View Statement', icon: 'fileText', onClick: () => setSelectedPartyKey(party.key) },
                            party.invoices.length ? { label: 'Export CSV', icon: 'download', onClick: () => handleExportPartyCsv(party) } : null,
                            party.balanceDue > 0.009 ? {
                              label: 'WhatsApp Reminder',
                              icon: 'whatsapp',
                              href: buildWhatsAppShareUrl({
                                phone: party.phone,
                                businessName,
                                partyName: party.name,
                                amount: party.balanceDue,
                                upiId,
                                bankDetails,
                                note: `Outstanding balance across ${party.invoices.filter(i => i._state.balance > 0.009).length} invoice(s)`
                              })
                            } : null
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 4: UPI QR & BANK ACCOUNTS */}
      {subTab === 'accounts' && (
        <div className="payments-grid">
          <div className="upi-qr-card">
            <div className="qr-badge">UPI COLLECTION QR</div>
            <h4 className="qr-business-title">{businessName}</h4>
            {upiId
              ? <p className="qr-upi-id">UPI ID: <strong>{upiId}</strong></p>
              : <p className="qr-upi-id">Add your UPI ID or upload a QR in Settings.</p>}

            <div className="qr-box-wrapper">
              {profile.upiQrUrl ? (
                <img className="payments-uploaded-qr" src={profile.upiQrUrl} alt={`${businessName} UPI payment QR`} />
              ) : accountUpiUri ? (
                <QRCodeSVG value={accountUpiUri} size={180} level="M" includeMargin />
              ) : (
                <div className="payments-no-qr">No UPI QR configured</div>
              )}
              <div className="upi-app-logos"><span>GPay</span><span>·</span><span>PhonePe</span><span>·</span><span>Paytm</span><span>·</span><span>BHIM</span></div>
            </div>

            {!profile.upiQrUrl && upiId && (
              <div className="payments-qr-controls">
                {pendingInvoices.length > 0 && (
                  <label className="purchase-field payments-qr-select">
                    Link to pending invoice
                    <select value={accountQrInvoiceId} onChange={event => setAccountQrInvoiceId(event.target.value)}>
                      <option value="">Custom amount</option>
                      {pendingInvoices.map(inv => (
                        <option key={inv.id} value={inv.id}>
                          {inv.invoiceNumber} · {inv.client?.name || 'Customer'} ({formatINR(inv._state.balance)})
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {!accountQrInvoiceId && (
                  <div className="test-amount-row">
                    <label htmlFor="payments-test-amount">QR amount (₹):</label>
                    <input
                      id="payments-test-amount"
                      type="number"
                      min="1"
                      value={customQrAmount}
                      onChange={event => setCustomQrAmount(event.target.value)}
                      className="amount-input-small"
                    />
                  </div>
                )}
              </div>
            )}

            <div className="payments-qr-actions">
              <button className="copy-upi-btn" type="button" onClick={() => copyText(upiId, 'upi')} disabled={!upiId}>
                <Icon name={copiedKey === 'upi' ? 'checkCircle' : 'copy'} size={14} /> {copiedKey === 'upi' ? 'Copied UPI ID' : 'Copy UPI ID'}
              </button>
              {accountUpiUri && (
                <button className="btn-secondary-action" type="button" onClick={() => copyText(accountUpiUri, 'upilink')}>
                  <Icon name={copiedKey === 'upilink' ? 'checkCircle' : 'link'} size={14} /> {copiedKey === 'upilink' ? 'Copied Link' : 'Copy UPI Link'}
                </button>
              )}
            </div>
          </div>

          <div className="bank-info-card">
            <div className="payments-bank-header">
              <div>
                <h4>Direct Bank Transfer (NEFT / RTGS / IMPS)</h4>
                <p className="card-subtext">Shared automatically on invoices and payment reminders.</p>
              </div>
              {onOpenSettings && (
                <button type="button" className="btn-secondary-action" onClick={onOpenSettings}>
                  <Icon name="settings" size={14} /> Edit in Settings
                </button>
              )}
            </div>

            {bankDetails.length > 0 ? (
              <div className="bank-details-list">
                {bankDetails.map(([label, value]) => (
                  <div className="bank-item" key={label}>
                    <span className="bank-label">{label}</span>
                    <div className="payments-bank-val-row">
                      <strong className="bank-val">{value}</strong>
                      {(label === 'Account Number' || label === 'IFSC Code') && (
                        <button
                          type="button"
                          className="payments-copy-inline"
                          onClick={() => copyText(value, label)}
                          title={`Copy ${label}`}
                        >
                          <Icon name={copiedKey === label ? 'checkCircle' : 'copy'} size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                ))}
                {businessName && (
                  <div className="bank-item">
                    <span className="bank-label">Account Holder</span>
                    <strong className="bank-val">{businessName}</strong>
                  </div>
                )}
              </div>
            ) : (
              <p className="payments-empty-details">No bank details saved yet. Click "Edit in Settings" to add your bank account.</p>
            )}

            <div className="payment-tip-box">
              <span><Icon name="info" size={18} /></span>
              <p>UPI &amp; bank transfers settle directly into your linked account with zero platform fee. Record receipts in Pay-In to keep your party ledgers reconciled.</p>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 1: RECORD PAY-IN (SINGLE INVOICE OR CUSTOMER SETTLEMENT) */}
      {showPayInModal && (
        <div className="purchase-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !savingPayIn) setShowPayInModal(false) }}>
          <form className="purchase-modal purchase-payment-modal" onSubmit={handleSubmitPayIn} role="dialog" aria-modal="true" aria-labelledby="payin-modal-title">
            <header className="purchase-modal-header">
              <div>
                <span className="purchases-eyebrow">PAY-IN RECEIPT</span>
                <h2 id="payin-modal-title">Record Customer Payment</h2>
                <p>Settle a single invoice or auto-allocate a lump-sum receipt across a customer&apos;s unpaid bills.</p>
              </div>
              <button type="button" className="purchase-modal-close" aria-label="Close Pay-In modal" disabled={savingPayIn} onClick={() => setShowPayInModal(false)}>×</button>
            </header>

            <div className="purchase-modal-content">
              <div className="tab-filters" role="group" aria-label="Pay-In mode">
                <button
                  type="button"
                  className={`filter-btn ${payInScope === 'invoice' ? 'active' : ''}`}
                  onClick={() => {
                    setPayInScope('invoice')
                    setPayInForm(f => ({ ...f, amount: activePayInInvoice ? activePayInInvoice._state.balance.toFixed(2) : '' }))
                    setPayInError('')
                  }}
                >
                  Single Invoice
                </button>
                <button
                  type="button"
                  className={`filter-btn ${payInScope === 'customer' ? 'active' : ''}`}
                  onClick={() => {
                    setPayInScope('customer')
                    setPayInForm(f => ({ ...f, amount: activePayInCustomer ? activePayInCustomer.balanceDue.toFixed(2) : '' }))
                    setPayInError('')
                  }}
                >
                  Settle Customer Balance (Multi-Invoice)
                </button>
              </div>

              {payInScope === 'invoice' ? (
                pendingInvoices.length === 0 ? (
                  <p className="empty-row">All invoices are fully paid! There are no pending invoices to collect against.</p>
                ) : (
                  <>
                    <label className="purchase-field">
                      Select Pending Invoice *
                      <select
                        value={activePayInInvoice?.id || ''}
                        onChange={event => {
                          const found = pendingInvoices.find(inv => inv.id === event.target.value)
                          setSelectedInvoiceId(event.target.value)
                          setPayInForm(f => ({ ...f, amount: found ? found._state.balance.toFixed(2) : '' }))
                          setPayInError('')
                        }}
                      >
                        {pendingInvoices.map(inv => (
                          <option key={inv.id} value={inv.id}>
                            {inv.invoiceNumber} · {inv.client?.name || 'Customer'} (Due: {formatINR(inv._state.balance)})
                          </option>
                        ))}
                      </select>
                    </label>
                    {activePayInInvoice && (
                      <div className="purchase-payment-summary">
                        <div><span>Invoice Total</span><strong>{formatINR(activePayInInvoice._state.grandTotal)}</strong></div>
                        <div><span>Already Paid</span><strong>{formatINR(activePayInInvoice._state.paid)}</strong></div>
                        <div><span>Balance Due</span><strong className="purchases-due-value">{formatINR(activePayInInvoice._state.balance)}</strong></div>
                      </div>
                    )}
                  </>
                )
              ) : (
                customersWithPending.length === 0 ? (
                  <p className="empty-row">No customers have a pending balance right now.</p>
                ) : (
                  <>
                    <label className="purchase-field">
                      Select Customer *
                      <select
                        value={activePayInCustomer?.key || ''}
                        onChange={event => {
                          const found = customersWithPending.find(c => c.key === event.target.value)
                          setSelectedCustomerKey(event.target.value)
                          setPayInForm(f => ({ ...f, amount: found ? found.balanceDue.toFixed(2) : '' }))
                          setPayInError('')
                        }}
                      >
                        {customersWithPending.map(party => (
                          <option key={party.key} value={party.key}>
                            {party.name} — Total Pending: {formatINR(party.balanceDue)} ({party.invoices.filter(i => i._state.balance > 0.009).length} invoices)
                          </option>
                        ))}
                      </select>
                    </label>
                    {customerAllocationPreview.length > 0 && (
                      <div className="payments-allocation-preview">
                        <strong>Auto-Allocation (Oldest Due First)</strong>
                        <div>
                          {customerAllocationPreview.map(step => (
                            <div key={step.invoice.id} className="payments-allocation-row">
                              <span>{step.invoice.invoiceNumber} <small>(Due {formatINR(step.invoiceBalance)})</small></span>
                              <strong className="payments-amount-in">+{formatINR(step.allocated)}</strong>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )
              )}

              {((payInScope === 'invoice' && activePayInInvoice) || (payInScope === 'customer' && activePayInCustomer)) && (
                <div className="purchase-form-grid">
                  <label className="purchase-field">
                    Amount received (₹) *
                    <input
                      type="number"
                      min="0.01"
                      max={payInScope === 'invoice' ? activePayInInvoice?._state.balance : activePayInCustomer?.balanceDue}
                      step="0.01"
                      required
                      value={payInForm.amount}
                      onChange={event => setPayInForm(f => ({ ...f, amount: event.target.value }))}
                    />
                  </label>
                  <label className="purchase-field">
                    Payment date *
                    <input
                      type="date"
                      required
                      value={payInForm.date}
                      onChange={event => setPayInForm(f => ({ ...f, date: event.target.value }))}
                    />
                  </label>
                  <label className="purchase-field">
                    Payment mode
                    <select value={payInForm.method} onChange={event => setPayInForm(f => ({ ...f, method: event.target.value }))}>
                      {PAYMENT_MODES.map(mode => <option key={mode}>{mode}</option>)}
                    </select>
                  </label>
                  <label className="purchase-field">
                    UTR / Reference #
                    <input
                      value={payInForm.reference}
                      onChange={event => setPayInForm(f => ({ ...f, reference: event.target.value }))}
                      placeholder="Optional UTR / Cheque no."
                    />
                  </label>
                  <label className="purchase-field purchase-field-wide">
                    Notes
                    <input
                      value={payInForm.notes}
                      onChange={event => setPayInForm(f => ({ ...f, notes: event.target.value }))}
                      placeholder="Optional receipt notes"
                    />
                  </label>
                </div>
              )}

              {payInError && <p className="purchase-form-error" role="alert">{payInError}</p>}
            </div>

            <footer className="purchase-modal-footer">
              <button type="button" className="btn-secondary-action" disabled={savingPayIn} onClick={() => setShowPayInModal(false)}>Cancel</button>
              {((payInScope === 'invoice' && activePayInInvoice) || (payInScope === 'customer' && activePayInCustomer)) && (
                <button type="submit" className="btn-primary-action" disabled={savingPayIn}>
                  {savingPayIn ? 'Saving…' : 'Save Receipt'}
                </button>
              )}
            </footer>
          </form>
        </div>
      )}

      {/* MODAL 2: RECORD PAY-OUT (PURCHASES & EXPENSES) */}
      {showPayOutModal && (
        <div className="purchase-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !savingPayOut) setShowPayOutModal(false) }}>
          <form className="purchase-modal purchase-payment-modal" onSubmit={handleSubmitPayOut} role="dialog" aria-modal="true" aria-labelledby="payout-modal-title">
            <header className="purchase-modal-header">
              <div>
                <span className="purchases-eyebrow">PAY-OUT</span>
                <h2 id="payout-modal-title">Record Vendor / Expense Payment</h2>
                <p>Log a payment made against an unpaid purchase bill or business expense.</p>
              </div>
              <button type="button" className="purchase-modal-close" aria-label="Close Pay-Out modal" disabled={savingPayOut} onClick={() => setShowPayOutModal(false)}>×</button>
            </header>

            <div className="purchase-modal-content">
              {pendingPayables.length === 0 ? (
                <p className="empty-row">No unpaid purchase bills or expenses found.</p>
              ) : (
                <>
                  <label className="purchase-field">
                    Select Bill or Expense *
                    <select
                      value={activePayable?.payableKey || ''}
                      onChange={event => {
                        const found = pendingPayables.find(item => item.payableKey === event.target.value)
                        setSelectedPayableKey(event.target.value)
                        setPayOutForm(f => ({ ...f, amount: found ? found._state.balance.toFixed(2) : '' }))
                        setPayOutError('')
                      }}
                    >
                      {pendingPayables.map(item => (
                        <option key={item.payableKey} value={item.payableKey}>
                          [{item.kind === 'purchase' ? 'Purchase' : 'Expense'}] {item.docNumber} · {item.partyName} (Due: {formatINR(item._state.balance)})
                        </option>
                      ))}
                    </select>
                  </label>

                  {activePayable && (
                    <div className="purchase-payment-summary">
                      <div><span>Total</span><strong>{formatINR(activePayable._state.total)}</strong></div>
                      <div><span>Paid</span><strong>{formatINR(activePayable._state.paid)}</strong></div>
                      <div><span>Balance Due</span><strong className="purchases-due-value">{formatINR(activePayable._state.balance)}</strong></div>
                    </div>
                  )}

                  <div className="purchase-form-grid">
                    <label className="purchase-field">
                      Amount paid (₹) *
                      <input
                        type="number"
                        min="0.01"
                        max={activePayable?._state.balance}
                        step="0.01"
                        required
                        value={payOutForm.amount}
                        onChange={event => setPayOutForm(f => ({ ...f, amount: event.target.value }))}
                      />
                    </label>
                    <label className="purchase-field">
                      Payment date *
                      <input
                        type="date"
                        required
                        value={payOutForm.date}
                        onChange={event => setPayOutForm(f => ({ ...f, date: event.target.value }))}
                      />
                    </label>
                    <label className="purchase-field">
                      Payment mode
                      <select value={payOutForm.method} onChange={event => setPayOutForm(f => ({ ...f, method: event.target.value }))}>
                        {PAYMENT_MODES.map(mode => <option key={mode}>{mode}</option>)}
                      </select>
                    </label>
                    <label className="purchase-field">
                      Reference #
                      <input
                        value={payOutForm.reference}
                        onChange={event => setPayOutForm(f => ({ ...f, reference: event.target.value }))}
                        placeholder="Optional transaction ID"
                      />
                    </label>
                    <label className="purchase-field purchase-field-wide">
                      Notes
                      <input
                        value={payOutForm.notes}
                        onChange={event => setPayOutForm(f => ({ ...f, notes: event.target.value }))}
                        placeholder="Optional payment note"
                      />
                    </label>
                  </div>
                </>
              )}

              {payOutError && (
                <div className="purchase-form-error" role="alert">
                  {payOutError}
                  {onNavigateTab && /pro|upgrade|plan/i.test(payOutError) && (
                    <button type="button" className="payments-mini-btn primary" style={{ marginLeft: 8 }} onClick={() => { setShowPayOutModal(false); onNavigateTab('subscriptions') }}>
                      View Plans
                    </button>
                  )}
                </div>
              )}
            </div>

            <footer className="purchase-modal-footer">
              <button type="button" className="btn-secondary-action" disabled={savingPayOut} onClick={() => setShowPayOutModal(false)}>Cancel</button>
              {activePayable && (
                <button type="submit" className="btn-primary-action" disabled={savingPayOut}>
                  {savingPayOut ? 'Saving…' : 'Save Payout'}
                </button>
              )}
            </footer>
          </form>
        </div>
      )}

      {/* MODAL 3: PAYMENT LINK & WHATSAPP QR GENERATOR */}
      {showLinkModal && (
        <div className="purchase-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setShowLinkModal(false) }}>
          <div className="purchase-modal purchase-payment-modal" role="dialog" aria-modal="true" aria-labelledby="payment-link-modal-title">
            <header className="purchase-modal-header">
              <div>
                <span className="purchases-eyebrow">UPI PAYMENT LINK &amp; QR</span>
                <h2 id="payment-link-modal-title">Collect Payment Faster</h2>
                <p>Generate an invoice-specific UPI QR &amp; WhatsApp reminder with your saved bank &amp; UPI details.</p>
              </div>
              <button type="button" className="purchase-modal-close" aria-label="Close payment link modal" onClick={() => setShowLinkModal(false)}>×</button>
            </header>

            <div className="purchase-modal-content">
              <div className="purchase-form-grid">
                <label className="purchase-field purchase-field-wide">
                  Link to Pending Invoice (optional)
                  <select value={linkDraft.invoiceId} onChange={event => handleSelectLinkInvoice(event.target.value)}>
                    <option value="">Custom Payment Request</option>
                    {pendingInvoices.map(inv => (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoiceNumber} · {inv.client?.name || 'Customer'} ({formatINR(inv._state.balance)})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="purchase-field">
                  Customer Name
                  <input value={linkDraft.partyName} onChange={event => setLinkDraft(d => ({ ...d, partyName: event.target.value }))} placeholder="Customer name" />
                </label>
                <label className="purchase-field">
                  WhatsApp / Phone
                  <input value={linkDraft.phone} onChange={event => setLinkDraft(d => ({ ...d, phone: event.target.value }))} placeholder="10-digit mobile" />
                </label>
                <label className="purchase-field">
                  Amount (₹)
                  <input type="number" min="1" step="0.01" value={linkDraft.amount} onChange={event => setLinkDraft(d => ({ ...d, amount: event.target.value }))} placeholder="0.00" />
                </label>
                <label className="purchase-field">
                  Note / Reference
                  <input value={linkDraft.note} onChange={event => setLinkDraft(d => ({ ...d, note: event.target.value }))} placeholder="e.g. Payment for INV-001" />
                </label>
              </div>

              <div className="payments-link-qr-preview">
                {profile.upiQrUrl ? (
                  <img className="payments-uploaded-qr" src={profile.upiQrUrl} alt="Business UPI QR" />
                ) : modalUpiUri ? (
                  <QRCodeSVG value={modalUpiUri} size={156} level="M" includeMargin />
                ) : (
                  <div className="payments-no-qr">
                    <span>Add your UPI ID in Settings to generate dynamic UPI links</span>
                  </div>
                )}

                <div className="payments-link-actions-col">
                  <strong>{businessName}</strong>
                  <p>{upiId ? `UPI: ${upiId}` : 'No UPI ID saved yet.'}</p>
                  <div className="payments-link-btns">
                    {modalUpiUri && (
                      <button type="button" className="btn-secondary-action" onClick={() => copyText(modalUpiUri, 'modal-upi')}>
                        <Icon name={copiedKey === 'modal-upi' ? 'checkCircle' : 'copy'} size={14} /> {copiedKey === 'modal-upi' ? 'Copied UPI Link' : 'Copy UPI Link'}
                      </button>
                    )}
                    <a
                      className="btn-primary-action payments-wa-cta"
                      href={buildWhatsAppShareUrl({
                        phone: linkDraft.phone,
                        businessName,
                        partyName: linkDraft.partyName,
                        docNumber: pendingInvoices.find(i => i.id === linkDraft.invoiceId)?.invoiceNumber,
                        amount: Number(linkDraft.amount) || 0,
                        upiId,
                        bankDetails,
                        note: linkDraft.note
                      })}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Icon name="whatsapp" size={15} /> Share Request on WhatsApp
                    </a>
                  </div>
                </div>
              </div>
            </div>

            <footer className="purchase-modal-footer">
              {!upiId && onOpenSettings && (
                <button type="button" className="btn-secondary-action" onClick={() => { setShowLinkModal(false); onOpenSettings() }}>
                  Configure UPI in Settings
                </button>
              )}
              <button type="button" className="btn-secondary-action" onClick={() => setShowLinkModal(false)}>Close</button>
            </footer>
          </div>
        </div>
      )}

      {/* MODAL 4: CUSTOMER PARTY LEDGER STATEMENT */}
      {selectedParty && (
        <div className="purchase-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setSelectedPartyKey('') }}>
          <div className="purchase-modal" role="dialog" aria-modal="true" aria-labelledby="party-ledger-title">
            <header className="purchase-modal-header">
              <div>
                <span className="purchases-eyebrow">PARTY STATEMENT</span>
                <h2 id="party-ledger-title">{selectedParty.name}</h2>
                <p>{[selectedParty.phone, selectedParty.email, selectedParty.gstin ? `GSTIN: ${selectedParty.gstin}` : ''].filter(Boolean).join(' · ') || 'Customer Ledger'}</p>
              </div>
              <button type="button" className="purchase-modal-close" aria-label="Close party ledger" onClick={() => setSelectedPartyKey('')}>×</button>
            </header>

            <div className="purchase-modal-content">
              <div className="purchase-payment-summary">
                <div><span>Total Billed</span><strong>{formatINR(selectedParty.totalBilled)}</strong></div>
                <div><span>Total Paid (+ Credits)</span><strong className="payments-amount-in">{formatINR(roundMoney(selectedParty.totalPaid + selectedParty.totalCredits))}</strong></div>
                <div><span>Net Receivable</span><strong className={selectedParty.balanceDue > 0.009 ? 'purchases-due-value' : 'payments-amount-in'}>{formatINR(selectedParty.balanceDue)}</strong></div>
              </div>

              <div className="swipe-table-wrap">
                <table className="swipe-table">
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Invoice #</th>
                      <th>Due Date</th>
                      <th>Total</th>
                      <th>Paid</th>
                      <th>Balance</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedParty.invoices.length === 0 ? (
                      <tr><td colSpan={7} className="empty-row">No invoices billed to this customer yet.</td></tr>
                    ) : selectedParty.invoices.map(inv => (
                      <tr key={inv.id}>
                        <td>{formatDate(inv.invoiceDate)}</td>
                        <td><strong>{inv.invoiceNumber}</strong></td>
                        <td>{formatDate(inv.dueDate)}</td>
                        <td>{formatINR(inv._state.grandTotal)}</td>
                        <td className="payments-amount-in">{formatINR(inv._state.paid)}</td>
                        <td><strong className={inv._state.balance > 0.009 ? 'purchases-due-value' : ''}>{formatINR(inv._state.balance)}</strong></td>
                        <td><span className={`status-pill ${inv._state.status.toLowerCase().replace(/\s+/g, '-')}`}>{inv._state.status}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <footer className="purchase-modal-footer">
              <button type="button" className="btn-secondary-action" onClick={() => handleExportPartyCsv(selectedParty)} disabled={!selectedParty.invoices.length}>
                <Icon name="download" size={14} /> Export Statement CSV
              </button>
              {selectedParty.balanceDue > 0.009 && (
                <a
                  className="btn-secondary-action"
                  href={buildWhatsAppShareUrl({
                    phone: selectedParty.phone,
                    businessName,
                    partyName: selectedParty.name,
                    amount: selectedParty.balanceDue,
                    upiId,
                    bankDetails,
                    note: `Outstanding statement balance across ${selectedParty.invoices.filter(i => i._state.balance > 0.009).length} invoice(s)`
                  })}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <Icon name="whatsapp" size={14} /> Remind on WhatsApp
                </a>
              )}
              {selectedParty.balanceDue > 0.009 && (
                <button
                  type="button"
                  className="btn-primary-action"
                  onClick={() => {
                    const target = selectedParty
                    setSelectedPartyKey('')
                    openPayInForCustomer(target)
                  }}
                >
                  Settle Balance
                </button>
              )}
              <button type="button" className="btn-secondary-action" onClick={() => setSelectedPartyKey('')}>Close</button>
            </footer>
          </div>
        </div>
      )}
    </div>
  )
}
