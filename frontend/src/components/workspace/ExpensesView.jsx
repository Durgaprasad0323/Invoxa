import React, { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatINR } from '../../utils/calculations'
import { api } from '../../utils/apiClient'
import Icon from '../ui/Icon'
import ActionMenu from '../ui/ActionMenu'

const getStorageKey = user => `invoxa_expenses_${user?.companyId || user?.id || user?.email || 'workspace'}`
const CATEGORIES = ['Office rent', 'Travel', 'Vehicle & fuel', 'Utilities', 'Telephone & internet', 'Office supplies', 'Marketing', 'Professional fees', 'Repairs & maintenance', 'Shipping & delivery', 'Software & subscriptions', 'Insurance', 'Bank charges', 'Taxes & government fees', 'Other']
const roundMoney = amount => Math.round((Number(amount || 0) + Number.EPSILON) * 100) / 100
const makePaymentId = () => `expay_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
const todayValue = () => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date())
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]))
  return `${values.year}-${values.month}-${values.day}`
}
const readExpenses = storageKey => {
  try {
    const saved = localStorage.getItem(storageKey)
    const legacy = saved === null ? localStorage.getItem('invoxa_expenses') : null
    const expenses = JSON.parse(saved ?? legacy ?? '[]')
    const cleaned = Array.isArray(expenses) ? expenses : []
    if (legacy !== null) {
      localStorage.setItem(storageKey, JSON.stringify(cleaned))
      localStorage.removeItem('invoxa_expenses')
    }
    return cleaned
  } catch { return [] }
}
const blankForm = expenseNo => ({ expenseNo, date: todayValue(), dueDate: '', billNumber: '', vendorGstin: '', category: 'Office supplies', payee: '', amount: '', taxRate: 0, paymentMode: 'Bank transfer', status: 'Unpaid', initialPaidAmount: '', note: '', receipt: null })
const getTotal = expense => roundMoney((Number(expense.amount) || 0) * (1 + (Number(expense.taxRate) || 0) / 100))
const getPaidAmount = expense => {
  const recorded = (expense.payments || []).reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0)
  const legacy = expense.legacyPaidAmount !== undefined
    ? Number(expense.legacyPaidAmount) || 0
    : expense.status === 'Paid' ? getTotal(expense) : 0
  return Math.min(getTotal(expense), roundMoney(recorded + legacy))
}
const getBalanceDue = expense => Math.max(0, roundMoney(getTotal(expense) - getPaidAmount(expense)))
const getExpenseStatus = expense => {
  if (getBalanceDue(expense) <= 0.009) return 'Paid'
  if (expense.dueDate && expense.dueDate < todayValue()) return 'Overdue'
  return getPaidAmount(expense) > 0 ? 'Partially paid' : 'Unpaid'
}
const formatDate = value => {
  if (!value) return '—'
  const date = new Date(`${value}T12:00:00`)
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(date)
}

export default function ExpensesView({ currentUser = {}, searchQuery = '' }) {
  const storageKey = getStorageKey(currentUser)
  const migrationKey = `${storageKey}_cloud_migrated_v1`
  const [expenses, setExpenses] = useState(() => readExpenses(storageKey))
  const [filter, setFilter] = useState('All')
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(() => blankForm(''))
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(Boolean(localStorage.getItem('invoxa_token')))
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [loadError, setLoadError] = useState('')
  const [showPayment, setShowPayment] = useState(false)
  const [selectedExpense, setSelectedExpense] = useState(null)
  const [paymentForm, setPaymentForm] = useState({ id: makePaymentId(), amount: '', date: todayValue(), method: 'Bank transfer', reference: '', notes: '' })
  const [paymentError, setPaymentError] = useState('')
  const [receiptChanged, setReceiptChanged] = useState(false)
  const [receiptLoadingId, setReceiptLoadingId] = useState('')

  const total = expenses.reduce((sum, expense) => sum + getTotal(expense), 0)
  const gstRecorded = roundMoney(expenses.reduce((sum, expense) => sum + (Number(expense.amount) || 0) * (Number(expense.taxRate) || 0) / 100, 0))
  const pending = expenses.reduce((sum, expense) => sum + getBalanceDue(expense), 0)
  const visible = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return expenses.filter(expense => {
      const status = getExpenseStatus(expense)
      const matchesFilter = filter === 'All' || status === filter
      const matchesQuery = !query || [expense.expenseNo, expense.billNumber, expense.vendorGstin, expense.payee, expense.category, expense.note].some(value => String(value || '').toLowerCase().includes(query))
      return matchesFilter && matchesQuery
    }).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))
  }, [expenses, filter, searchQuery])

  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(expenses)) } catch { }
  }, [storageKey, expenses])

  useEffect(() => {
    let isCurrent = true
    const token = localStorage.getItem('invoxa_token')
    if (!token) {
      setExpenses(readExpenses(storageKey))
      setLoading(false)
      setLoadError('')
      return () => { isCurrent = false }
    }

    setLoading(true)
    setLoadError('')
    api.getExpenses().then(async data => {
      let loadedExpenses = data.expenses || []
      const cachedExpenses = readExpenses(storageKey)
      let migrationError = ''
      if (!localStorage.getItem(migrationKey)) {
        const knownIds = new Set(loadedExpenses.map(expense => expense.id))
        for (const cached of cachedExpenses.filter(expense => !knownIds.has(expense.id))) {
          try {
            const imported = {
              ...cached,
              legacyImport: true,
              payments: Array.isArray(cached.payments) ? cached.payments : [],
              legacyPaidAmount: cached.legacyPaidAmount !== undefined
                ? Number(cached.legacyPaidAmount) || 0
                : cached.status === 'Paid' && !(cached.payments || []).length ? getTotal(cached) : 0
            }
            const result = await api.createExpense(imported)
            if (result.expense && !knownIds.has(result.expense.id)) {
              loadedExpenses = [result.expense, ...loadedExpenses]
              knownIds.add(result.expense.id)
            }
          } catch (error) {
            migrationError = error.message || 'Older device expenses could not be moved to your account.'
            break
          }
        }
        if (!migrationError) localStorage.setItem(migrationKey, '1')
      }
      if (!isCurrent) return
      setExpenses(loadedExpenses)
      if (migrationError) setLoadError(`Your account expenses loaded, but older device expenses could not be moved: ${migrationError}`)
    }).catch(error => {
      if (isCurrent) setLoadError(error.message || 'Expenses could not be loaded from your account.')
    }).finally(() => {
      if (isCurrent) setLoading(false)
    })
    return () => { isCurrent = false }
  }, [storageKey, migrationKey, currentUser?.id])

  const newExpenseNo = () => {
    const year = new Date().getFullYear()
    const highest = expenses.reduce((max, expense) => {
      const match = String(expense.expenseNo || '').match(/(\d+)$/)
      return match ? Math.max(max, Number(match[1])) : max
    }, 0)
    return `EXP-${year}-${String(highest + 1).padStart(3, '0')}`
  }
  const openNew = () => {
    setEditingId(null)
    setForm(blankForm(newExpenseNo()))
    setReceiptChanged(false)
    setError('')
    setFeedback('')
    setShowForm(true)
  }
  const openEdit = expense => {
    setEditingId(expense.id)
    setForm({ ...blankForm(expense.expenseNo), ...expense, status: getExpenseStatus(expense) })
    setReceiptChanged(false)
    setError('')
    setFeedback('')
    setShowForm(true)
  }
  const updateExpenseList = expense => setExpenses(current => current.some(item => item.id === expense.id)
    ? current.map(item => item.id === expense.id ? expense : item)
    : [expense, ...current])

  const saveExpense = async event => {
    event.preventDefault()
    setError('')
    setFeedback('')
    const amount = roundMoney(form.amount)
    const taxRate = Number(form.taxRate) || 0
    if (!form.payee.trim() || !Number.isFinite(amount) || amount <= 0 || taxRate < 0 || taxRate > 100) {
      setError('Add a payee, an amount greater than zero, and a valid GST rate.')
      return
    }
    const vendorGstin = String(form.vendorGstin || '').trim().toUpperCase()
    if (vendorGstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z0-9]Z[A-Z0-9]$/.test(vendorGstin)) {
      setError('Enter a valid 15-character supplier GSTIN or leave it blank.')
      return
    }

    const expenseTotal = roundMoney(amount * (1 + taxRate / 100))
    const existing = expenses.find(expense => expense.id === editingId)
    const existingPayments = existing?.payments || []
    const existingLegacyPaid = existing
      ? existing.legacyPaidAmount !== undefined
        ? Number(existing.legacyPaidAmount) || 0
        : existing.status === 'Paid' && !existingPayments.length ? getTotal(existing) : 0
      : 0
    const existingPaidAmount = roundMoney(existingLegacyPaid + existingPayments.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0))
    if (existing && existingPaidAmount > expenseTotal + 0.01) {
      setError('The new expense total is lower than payments already recorded. Review the expense or payment history.')
      return
    }
    const initialPaidAmount = form.status === 'Paid'
      ? expenseTotal
      : form.status === 'Partially paid' ? roundMoney(form.initialPaidAmount) : 0
    if (!editingId && form.status === 'Partially paid' && (initialPaidAmount <= 0 || initialPaidAmount >= expenseTotal)) {
      setError('For a partial payment, enter an amount greater than zero and less than the total expense.')
      return
    }
    const initialPayment = !editingId && initialPaidAmount > 0 ? [{
      id: makePaymentId(),
      amount: initialPaidAmount,
      date: form.date,
      method: form.paymentMode,
      reference: '',
      notes: 'Paid when expense was recorded'
    }] : []
    const nextExpense = {
      ...form,
      id: editingId || `exp_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      payee: form.payee.trim(),
      vendorGstin,
      amount,
      taxRate,
      payments: editingId ? (existing?.payments || []) : initialPayment,
      legacyPaidAmount: editingId ? existingLegacyPaid : 0,
      updatedAt: new Date().toISOString()
    }

    setSaving(true)
    try {
      let savedExpense = nextExpense
      const token = localStorage.getItem('invoxa_token')
      if (token) {
        const payload = { ...nextExpense }
        if (editingId && !receiptChanged) delete payload.receipt
        const result = editingId
          ? await api.updateExpense(editingId, payload)
          : await api.createExpense(payload)
        savedExpense = result.expense
      } else {
        const nextExpenses = expenses.some(expense => expense.id === savedExpense.id)
          ? expenses.map(expense => expense.id === savedExpense.id ? savedExpense : expense)
          : [savedExpense, ...expenses]
        try {
          localStorage.setItem(storageKey, JSON.stringify(nextExpenses))
        } catch {
          throw new Error('This device is out of storage. Remove older expense receipts or sign in to save this expense.')
        }
      }
      updateExpenseList(savedExpense)
      setShowForm(false)
      setEditingId(null)
      setFeedback(token
        ? editingId ? 'Expense updated in your account.' : 'Expense saved in your account.'
        : editingId ? 'Expense updated on this device.' : 'Expense saved on this device.')
    } catch (error) {
      setError(error.message || 'Expense could not be saved. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const handleReceiptUpload = event => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
    if (!allowedTypes.includes(file.type)) {
      setError('Upload a JPG, PNG, WebP, or PDF receipt.')
      return
    }
    if (file.size > 2 * 1024 * 1024) {
      setError('Receipt files must be 2 MB or smaller.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        setError('This receipt could not be read. Please choose another file.')
        return
      }
      setForm(current => ({ ...current, receipt: { name: file.name, mimeType: file.type, dataUrl: reader.result } }))
      setReceiptChanged(true)
      setError('')
    }
    reader.onerror = () => setError('This receipt could not be read. Please choose another file.')
    reader.readAsDataURL(file)
  }

  const downloadReceipt = async expense => {
    setReceiptLoadingId(expense.id)
    try {
      const receipt = expense.receipt?.dataUrl
        ? expense.receipt
        : (await api.getExpenseReceipt(expense.id)).receipt
      if (!receipt?.dataUrl) throw new Error('Receipt file is not available.')
      const blob = await (await fetch(receipt.dataUrl)).blob()
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = receipt.name || 'expense-receipt'
      document.body.appendChild(link)
      link.click()
      link.remove()
      window.setTimeout(() => URL.revokeObjectURL(url), 1000)
    } catch (error) {
      setFeedback(error.message || 'Receipt could not be downloaded.')
    } finally {
      setReceiptLoadingId('')
    }
  }

  const openPaymentHistory = expense => {
    setSelectedExpense(expense)
    setPaymentForm({
      id: makePaymentId(),
      amount: getBalanceDue(expense) > 0 ? getBalanceDue(expense).toFixed(2) : '',
      date: todayValue(),
      method: 'Bank transfer',
      reference: '',
      notes: ''
    })
    setPaymentError('')
    setFeedback('')
    setShowPayment(true)
  }

  const recordPayment = async event => {
    event.preventDefault()
    setPaymentError('')
    const amount = roundMoney(paymentForm.amount)
    const remaining = getBalanceDue(selectedExpense)
    if (!Number.isFinite(amount) || amount <= 0) {
      setPaymentError('Enter a payment amount greater than zero.')
      return
    }
    if (amount > remaining + 0.01) {
      setPaymentError(`Payment cannot be more than the remaining balance of ${formatINR(remaining)}.`)
      return
    }
    setSaving(true)
    try {
      let updatedExpense
      if (localStorage.getItem('invoxa_token')) {
        const result = await api.recordExpensePayment(selectedExpense.id, paymentForm)
        updatedExpense = result.expense
      } else {
        const payment = { ...paymentForm, amount, createdAt: new Date().toISOString() }
        updatedExpense = { ...selectedExpense, payments: [...(selectedExpense.payments || []), payment] }
      }
      updateExpenseList(updatedExpense)
      setSelectedExpense(updatedExpense)
      setPaymentForm(current => ({ ...current, id: makePaymentId(), amount: getBalanceDue(updatedExpense).toFixed(2), reference: '', notes: '' }))
      setFeedback('Payment recorded in Invoxa. This does not transfer money from your bank.')
    } catch (error) {
      setPaymentError(error.message || 'Payment could not be recorded. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const removeExpense = async expense => {
    setFeedback('')
    if (!window.confirm(`Delete expense ${expense.expenseNo}?`)) return
    try {
      if (localStorage.getItem('invoxa_token')) await api.deleteExpense(expense.id)
      setExpenses(current => current.filter(item => item.id !== expense.id))
      setFeedback('Expense deleted.')
    } catch (error) {
      setFeedback(error.message || 'Expense could not be deleted.')
    }
  }

  const topCategories = Object.entries(
    expenses.reduce((acc, exp) => {
      const key = exp.category || 'General'
      acc[key] = (acc[key] || 0) + getTotal(exp)
      return acc
    }, {})
  )
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)

  return (
    <div className="workspace-view-container expenses-page">
      <div className="expenses-overview-grid">
        <div className="expenses-hero-card">
          <div className="expenses-hero-top">
            <div>
              <span className="expenses-eyebrow">Operating Spend</span>
              <h3>Expenses</h3>
            </div>
            <button type="button" className="btn-primary-action" onClick={openNew} disabled={loading || Boolean(loadError)}>+ Add Expense</button>
          </div>
          <div className="expenses-hero-stats">
            <div><span>Total Spend</span><strong>{formatINR(total)}</strong></div>
            <div><span>GST Recorded</span><strong className="purchases-itc-value">{formatINR(gstRecorded)}</strong></div>
            <div><span>Unpaid</span><strong className="purchases-due-value">{formatINR(pending)}</strong></div>
          </div>
        </div>

        <div className="expenses-category-card">
          <div className="expenses-cat-head">
            <span>Top Spend Categories</span>
            <small>{expenses.length} entries</small>
          </div>
          {topCategories.length === 0 ? (
            <p className="expenses-cat-empty">Add an expense to see your category breakdown.</p>
          ) : (
            <div className="expenses-cat-list">
              {topCategories.map(([cat, amount]) => {
                const pct = total > 0 ? Math.round((amount / total) * 100) : 0
                return (
                  <div key={cat} className="expenses-cat-row">
                    <div className="expenses-cat-meta">
                      <span>{cat}</span>
                      <strong>{formatINR(amount)}</strong>
                    </div>
                    <div className="expenses-cat-bar">
                      <div style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {loading && <p className="purchase-feedback" role="status">Loading expenses from your account…</p>}
      {loadError && <p className="purchase-form-error" role="alert">{loadError} Refresh the page after the connection is restored.</p>}
      {feedback && <p className="purchase-feedback" role="status">{feedback}</p>}

      <div className="purchases-toolbar">
        <div className="tab-filters" role="group" aria-label="Filter expenses by payment status">
          {['All', 'Unpaid', 'Partially paid', 'Overdue', 'Paid'].map(value => <button type="button" key={value} className={`filter-btn ${filter === value ? 'active' : ''}`} onClick={() => setFilter(value)}>{value}</button>)}
        </div>
        <span className="purchases-count">{visible.length} {visible.length === 1 ? 'expense' : 'expenses'}</span>
      </div>

      <div className="swipe-table-wrap purchases-table-wrap">
        <table className="swipe-table purchases-table expenses-table">
          <thead><tr><th>Expense No.</th><th>Date / Due date</th><th>Category / Payee</th><th>Total</th><th>GST amount</th><th>Paid / Due</th><th>Status</th><th>Receipt</th><th>Actions</th></tr></thead>
          <tbody>
            {visible.length === 0 ? <tr><td colSpan={9} className="empty-row">{expenses.length ? 'No expenses match this filter.' : 'No expenses recorded yet. Add your first business expense.'}</td></tr> : visible.map(expense => {
              const status = getExpenseStatus(expense)
              return <tr key={expense.id}>
                <td><strong>{expense.expenseNo}</strong>{expense.billNumber && <div className="expense-secondary-line">Bill {expense.billNumber}</div>}</td>
                <td><div className="purchase-vendor-cell"><span>{formatDate(expense.date)}</span><small>Due {formatDate(expense.dueDate)}</small></div></td>
                <td><div className="purchase-vendor-cell"><strong>{expense.category}</strong><small>{expense.payee}{expense.vendorGstin ? ` · ${expense.vendorGstin}` : ''}</small></div></td>
                <td><strong>{formatINR(getTotal(expense))}</strong></td>
                <td>{formatINR((Number(expense.amount) || 0) * (Number(expense.taxRate) || 0) / 100)}</td>
                <td><div className="purchase-vendor-cell"><span>Paid {formatINR(getPaidAmount(expense))}</span><small>Due {formatINR(getBalanceDue(expense))}</small></div></td>
                <td><span className={`status-pill purchase-status-${status.toLowerCase().replace(/\s+/g, '-')}`}>{status}</span></td>
                <td>{expense.receipt?.available || expense.receipt?.dataUrl ? <button type="button" className="row-action-btn" title="Download receipt" aria-label={`Download receipt for ${expense.expenseNo}`} disabled={receiptLoadingId === expense.id} onClick={() => downloadReceipt(expense)}><Icon name="download" size={15} /></button> : <span className="expense-secondary-line">—</span>}</td>
                <td><div className="row-actions">
                  <button type="button" className="row-action-btn" title={getBalanceDue(expense) > 0 ? 'Record payment' : 'Payment history'} aria-label={`${getBalanceDue(expense) > 0 ? 'Record payment for' : 'Payment history for'} ${expense.expenseNo}`} disabled={loading || saving} onClick={() => openPaymentHistory(expense)}><Icon name="wallet" size={15} /></button>
                  <ActionMenu
                    label={`Actions for ${expense.expenseNo}`}
                    disabled={loading || saving}
                    items={[
                      { label: 'Edit Expense', icon: 'edit', onClick: () => openEdit(expense) },
                      { label: 'Delete', icon: 'trash', danger: true, onClick: () => removeExpense(expense) }
                    ]}
                  />
                </div></td>
              </tr>
            })}
          </tbody>
        </table>
      </div>
      <p className="purchases-storage-note">{localStorage.getItem('invoxa_token') ? 'Expenses are saved to your account and remain available across devices.' : 'Expenses are saved in this browser on this device.'} Recording a payment updates Invoxa’s records; it does not transfer money.</p>

      {showForm && createPortal(<div className="purchase-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !saving) setShowForm(false) }}>
        <form className="purchase-modal" onSubmit={saveExpense} role="dialog" aria-modal="true" aria-labelledby="expense-modal-title">
          <header className="purchase-modal-header"><div><span className="purchases-eyebrow">EXPENSES</span><h2 id="expense-modal-title">{editingId ? 'Edit expense' : 'Add expense'}</h2><p>Enter the business cost details. Record payments separately to keep a history.</p></div><button type="button" className="purchase-modal-close" aria-label="Close expense form" disabled={saving} onClick={() => setShowForm(false)}>×</button></header>
          <div className="purchase-modal-content">
            <div className="purchase-form-grid">
              <label className="purchase-field">Expense number<input value={form.expenseNo} onChange={event => setForm(current => ({ ...current, expenseNo: event.target.value }))} /></label>
              <label className="purchase-field">Expense date<input type="date" required value={form.date} onChange={event => setForm(current => ({ ...current, date: event.target.value }))} /></label>
              <label className="purchase-field">Due date<input type="date" value={form.dueDate || ''} onChange={event => setForm(current => ({ ...current, dueDate: event.target.value }))} /></label>
              <label className="purchase-field">Supplier bill number<input value={form.billNumber || ''} onChange={event => setForm(current => ({ ...current, billNumber: event.target.value }))} placeholder="Optional reference" /></label>
              <label className="purchase-field">Category<select value={form.category} onChange={event => setForm(current => ({ ...current, category: event.target.value }))}>{CATEGORIES.map(category => <option key={category}>{category}</option>)}</select></label>
              <label className="purchase-field">Supplier / payee *<input required value={form.payee} onChange={event => setForm(current => ({ ...current, payee: event.target.value }))} placeholder="Who was paid or billed you?" /></label>
              <label className="purchase-field">Supplier GSTIN<input maxLength={15} value={form.vendorGstin || ''} onChange={event => setForm(current => ({ ...current, vendorGstin: event.target.value.toUpperCase() }))} placeholder="Optional GSTIN" /></label>
              <label className="purchase-field">Amount before GST (₹) *<input type="number" min="0.01" step="0.01" required value={form.amount} onChange={event => setForm(current => ({ ...current, amount: event.target.value }))} /></label>
              <label className="purchase-field">GST rate<select value={form.taxRate} onChange={event => setForm(current => ({ ...current, taxRate: event.target.value }))}>{[0, 0.25, 3, 5, 12, 18, 28].map(rate => <option value={rate} key={rate}>{rate}%</option>)}</select></label>
              <label className="purchase-field">Payment method<select value={form.paymentMode} onChange={event => setForm(current => ({ ...current, paymentMode: event.target.value }))}>{['Bank transfer', 'UPI', 'Cash', 'Cheque', 'Card', 'Other'].map(method => <option key={method}>{method}</option>)}</select></label>
              {!editingId
                ? <label className="purchase-field">Payment status<select value={form.status} onChange={event => setForm(current => ({ ...current, status: event.target.value, initialPaidAmount: event.target.value === 'Partially paid' ? current.initialPaidAmount : '' }))}><option value="Unpaid">Unpaid</option><option value="Partially paid">Partially paid</option><option value="Paid">Paid in full</option></select></label>
                : <div className="purchase-field"><span>Payment status</span><strong>{getExpenseStatus(expenses.find(expense => expense.id === editingId) || form)}</strong><small>Use Record payment to update payment history.</small></div>}
              {!editingId && form.status === 'Partially paid' && <label className="purchase-field">Amount already paid (₹) *<input type="number" min="0.01" max={Math.max(0, getTotal(form) - 0.01)} step="0.01" required value={form.initialPaidAmount} onChange={event => setForm(current => ({ ...current, initialPaidAmount: event.target.value }))} /></label>}
              <label className="purchase-field purchase-field-wide expense-receipt-field">Receipt attachment
                <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" onChange={handleReceiptUpload} />
                <small>JPG, PNG, WebP or PDF, up to 2 MB. Saved with this expense.</small>
                {form.receipt && <span className="expense-receipt-name"><Icon name="receipt" size={14} /> {form.receipt.name || 'Receipt attached'} <button type="button" onClick={() => { setForm(current => ({ ...current, receipt: null })); setReceiptChanged(true) }}>Remove</button></span>}
                {!form.receipt && !receiptChanged && editingId && expenses.find(expense => expense.id === editingId)?.receipt?.available && <span className="expense-receipt-name"><Icon name="receipt" size={14} /> Receipt already attached; use Download in the expense list to view it.</span>}
              </label>
            </div>
            <label className="purchase-field purchase-notes-field">Notes<textarea rows="3" value={form.note} onChange={event => setForm(current => ({ ...current, note: event.target.value }))} placeholder="Optional details or reference" /></label>
            <div className="purchase-totals"><div><span>GST recorded</span><strong>{formatINR((Number(form.amount) || 0) * (Number(form.taxRate) || 0) / 100)}</strong></div><div className="purchase-grand-total"><span>Total expense</span><strong>{formatINR(getTotal(form))}</strong></div></div>
            {error && <p className="purchase-form-error" role="alert">{error}</p>}
          </div>
          <footer className="purchase-modal-footer"><button type="button" className="btn-secondary-action" disabled={saving} onClick={() => setShowForm(false)}>Cancel</button><button type="submit" className="btn-primary-action" disabled={saving}>{saving ? 'Saving…' : editingId ? 'Save changes' : 'Save expense'}</button></footer>
        </form>
      </div>, document.body)}

      {showPayment && selectedExpense && createPortal(<div className="purchase-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !saving) setShowPayment(false) }}>
        <form className="purchase-modal purchase-payment-modal" onSubmit={recordPayment} role="dialog" aria-modal="true" aria-labelledby="expense-payment-title">
          <header className="purchase-modal-header">
            <div><span className="purchases-eyebrow">EXPENSE PAYMENT</span><h2 id="expense-payment-title">{getBalanceDue(selectedExpense) > 0 ? 'Record payment' : 'Payment history'}</h2><p>{selectedExpense.expenseNo} · {selectedExpense.payee}</p></div>
            <button type="button" className="purchase-modal-close" aria-label="Close payment history" disabled={saving} onClick={() => setShowPayment(false)}>×</button>
          </header>
          <div className="purchase-modal-content">
            <div className="purchase-payment-summary">
              <div><span>Total expense</span><strong>{formatINR(getTotal(selectedExpense))}</strong></div>
              <div><span>Paid</span><strong>{formatINR(getPaidAmount(selectedExpense))}</strong></div>
              <div><span>Balance due</span><strong className={getBalanceDue(selectedExpense) > 0 ? 'purchases-due-value' : 'purchases-itc-value'}>{formatINR(getBalanceDue(selectedExpense))}</strong></div>
            </div>
            <section className="purchase-form-section">
              <div className="purchase-section-title"><span>01</span><div><h3>Payment history</h3><p>Payments recorded in Invoxa for this expense.</p></div></div>
              <div className="purchase-payment-history">
                {Number(selectedExpense.legacyPaidAmount) > 0 && <article><div><strong>Previously marked as paid</strong><small>Imported from an earlier expense record</small></div><span>{formatINR(selectedExpense.legacyPaidAmount)}</span></article>}
                {[...(selectedExpense.payments || [])].reverse().map(payment => <article key={payment.id}><div><strong>{payment.method}</strong><small>{formatDate(payment.date)}{payment.reference ? ` · Ref ${payment.reference}` : ''}</small>{payment.notes && <small>{payment.notes}</small>}</div><span>{formatINR(payment.amount)}</span></article>)}
                {!(selectedExpense.payments || []).length && !(Number(selectedExpense.legacyPaidAmount) > 0) && <p className="empty-row">No payments recorded yet.</p>}
              </div>
            </section>
            {getBalanceDue(selectedExpense) > 0 && <section className="purchase-form-section">
              <div className="purchase-section-title"><span>02</span><div><h3>Add a payment</h3><p>This records a payment already made; it does not transfer money from your bank.</p></div></div>
              <div className="purchase-form-grid">
                <label className="purchase-field">Amount paid (₹) *<input type="number" min="0.01" max={getBalanceDue(selectedExpense)} step="0.01" required value={paymentForm.amount} onChange={event => setPaymentForm(current => ({ ...current, amount: event.target.value }))} /></label>
                <label className="purchase-field">Payment date<input type="date" required value={paymentForm.date} onChange={event => setPaymentForm(current => ({ ...current, date: event.target.value }))} /></label>
                <label className="purchase-field">Payment method<select value={paymentForm.method} onChange={event => setPaymentForm(current => ({ ...current, method: event.target.value }))}>{['Bank transfer', 'UPI', 'Cash', 'Cheque', 'Card', 'Other'].map(method => <option key={method}>{method}</option>)}</select></label>
                <label className="purchase-field">Reference number<input value={paymentForm.reference} onChange={event => setPaymentForm(current => ({ ...current, reference: event.target.value }))} placeholder="Optional transaction reference" /></label>
                <label className="purchase-field purchase-field-wide">Notes<input value={paymentForm.notes} onChange={event => setPaymentForm(current => ({ ...current, notes: event.target.value }))} placeholder="Optional payment note" /></label>
              </div>
              {paymentError && <p className="purchase-form-error" role="alert">{paymentError}</p>}
            </section>}
          </div>
          <footer className="purchase-modal-footer"><button type="button" className="btn-secondary-action" disabled={saving} onClick={() => setShowPayment(false)}>Close</button>{getBalanceDue(selectedExpense) > 0 && <button type="submit" className="btn-primary-action" disabled={saving}>{saving ? 'Saving…' : 'Save payment'}</button>}</footer>
        </form>
      </div>, document.body)}
    </div>
  )
}
