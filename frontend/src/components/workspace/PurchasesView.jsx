import React, { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatINR } from '../../utils/calculations'
import { api } from '../../utils/apiClient'
import Icon from '../ui/Icon'
import ActionMenu from '../ui/ActionMenu'

const getStorageKey = user => `invoxa_purchases_${user?.companyId || user?.id || user?.email || 'workspace'}`
const todayValue = () => {
  const today = new Date()
  today.setMinutes(today.getMinutes() - today.getTimezoneOffset())
  return today.toISOString().slice(0, 10)
}
const addDays = (dateString, days) => {
  const date = new Date(`${dateString}T12:00:00`)
  date.setDate(date.getDate() + days)
  date.setMinutes(date.getMinutes() - date.getTimezoneOffset())
  return date.toISOString().slice(0, 10)
}
const makeLine = () => ({
  id: `line_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
  productId: '', description: '', hsnSac: '', unit: '', quantity: 1,
  receivedQuantity: 0, receivedQuantityTouched: false, rate: '', taxRate: 18
})
const blankForm = (purchaseNo = '') => {
  const date = todayValue()
  return {
    purchaseNo, vendorBillNo: '', vendor: '', vendorGstin: '', date,
    dueDate: addDays(date, 15), notes: '', items: [makeLine()]
  }
}

const DEMO_SUPPLIERS = new Set(['Ambuja Cements Ltd', 'Surat Textile Hub', 'Apex Office Supplies'])
const readPurchases = storageKey => {
  try {
    const saved = localStorage.getItem(storageKey)
    const legacy = saved === null ? localStorage.getItem('invoxa_purchases') : null
    const purchases = JSON.parse(saved ?? legacy ?? '[]')
    const cleaned = Array.isArray(purchases) ? purchases.filter(purchase => !DEMO_SUPPLIERS.has(purchase.vendor)) : []
    if (legacy !== null) {
      localStorage.setItem(storageKey, JSON.stringify(cleaned))
      localStorage.removeItem('invoxa_purchases')
    }
    return cleaned
  } catch { return [] }
}

const formatDate = value => {
  if (!value) return '—'
  const date = new Date(`${value}T12:00:00`)
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(date)
}
const roundMoney = amount => Math.round((Number(amount || 0) + Number.EPSILON) * 100) / 100
const makePaymentId = () => `ppay_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
const calculateTotals = items => {
  const subtotal = roundMoney(items.reduce((sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.rate) || 0), 0))
  const gstPaid = roundMoney(items.reduce((sum, item) => sum + (Number(item.quantity) || 0) * (Number(item.rate) || 0) * (Number(item.taxRate) || 0) / 100, 0))
  return { subtotal, gstPaid, total: roundMoney(subtotal + gstPaid) }
}
const getPaidAmount = purchase => {
  const recorded = (purchase.payments || []).reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0)
  const legacy = purchase.legacyPaidAmount !== undefined
    ? Number(purchase.legacyPaidAmount) || 0
    : purchase.status === 'Paid' ? Number(purchase.total) || 0 : 0
  return Math.min(Number(purchase.total) || 0, roundMoney(recorded + legacy))
}
const getBalanceDue = purchase => Math.max(0, roundMoney((Number(purchase.total) || 0) - getPaidAmount(purchase)))
const getPurchaseStatus = purchase => {
  const paid = getPaidAmount(purchase)
  if (getBalanceDue(purchase) <= 0.009) return 'Paid'
  if (purchase.dueDate && purchase.dueDate < todayValue()) return 'Overdue'
  if (paid > 0) return 'Partially paid'
  return 'Unpaid'
}
const nextPurchaseNumber = purchases => {
  const year = new Date().getFullYear()
  const highest = purchases.reduce((max, item) => {
    const match = String(item.purchaseNo || '').match(/(\d+)$/)
    return match ? Math.max(max, Number(match[1])) : max
  }, 0)
  return `PUR-${year}-${String(highest + 1).padStart(3, '0')}`
}
const normalizeFormItem = item => ({
  ...makeLine(),
  ...item,
  productId: item.productId || '',
  quantity: item.quantity ?? 1,
  receivedQuantity: Number(item.receivedQuantity) || 0,
  receivedQuantityTouched: item.receivedQuantityTouched ?? (item.receivedQuantity !== undefined),
  rate: item.rate ?? '',
  taxRate: item.taxRate ?? 18
})

const applyLocalStockChanges = (previousPurchase, nextPurchase, products = []) => {
  const before = new Map()
  const after = new Map()
  const latestItem = new Map()
  for (const item of previousPurchase?.items || []) {
    if (item.productId) before.set(item.productId, (before.get(item.productId) || 0) + (Number(item.receivedQuantity) || 0))
  }
  for (const item of nextPurchase.items || []) {
    if (!item.productId) continue
    after.set(item.productId, (after.get(item.productId) || 0) + (Number(item.receivedQuantity) || 0))
    if (Number(item.receivedQuantity) > 0) latestItem.set(item.productId, item)
  }

  const updates = []
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const delta = roundMoney((after.get(id) || 0) - (before.get(id) || 0))
    if (!delta) continue
    const product = products.find(item => item.id === id)
    if (!product) return { error: 'A linked inventory product could not be found. Remove the link or refresh your inventory and try again.' }
    if (delta > 0 && !product.trackInventory) return { error: `${product.name} does not have stock tracking enabled.` }
    const previousStock = Number(product.stock) || 0
    const newStock = roundMoney(previousStock + delta)
    if (newStock < -0.000001) return { error: `This change would reduce ${product.name} below zero stock. Review its received quantity first.` }
    const item = latestItem.get(id)
    const date = new Date().toISOString()
    updates.push({
      ...product,
      stock: Math.max(0, newStock),
      ...(delta > 0 && item ? { buyPrice: Number(item.rate) || 0 } : {}),
      stockMovements: [...(product.stockMovements || []), {
        id: `stock_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        quantity: Math.abs(delta),
        direction: delta > 0 ? 'add' : 'remove',
        reason: delta > 0 ? `Purchase received · ${nextPurchase.purchaseNo}` : `Purchase receipt correction · ${nextPurchase.purchaseNo}`,
        date,
        previousStock,
        newStock: Math.max(0, newStock),
        sourceType: 'purchase',
        sourceId: nextPurchase.id,
        sourceReference: nextPurchase.purchaseNo
      }]
    })
  }
  return { updates }
}

export default function PurchasesView({ currentUser = {}, products = [], onProductsUpdated, searchQuery = '' }) {
  const storageKey = getStorageKey(currentUser)
  const migrationKey = `${storageKey}_cloud_migrated_v1`
  const [purchases, setPurchases] = useState(() => readPurchases(storageKey))
  const [activeFilter, setActiveFilter] = useState('All')
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(() => blankForm())
  const [formError, setFormError] = useState('')
  const [showPayment, setShowPayment] = useState(false)
  const [selectedPurchase, setSelectedPurchase] = useState(null)
  const [paymentForm, setPaymentForm] = useState({ amount: '', date: todayValue(), method: 'Bank Transfer', reference: '', notes: '' })
  const [paymentError, setPaymentError] = useState('')
  const [loading, setLoading] = useState(Boolean(localStorage.getItem('invoxa_token')))
  const [saving, setSaving] = useState(false)
  const [feedback, setFeedback] = useState('')
  const [loadError, setLoadError] = useState('')
  const totals = useMemo(() => calculateTotals(form.items), [form.items])
  const trackedProducts = products.filter(product => product.trackInventory)

  useEffect(() => {
    try { localStorage.setItem(storageKey, JSON.stringify(purchases)) } catch { }
  }, [storageKey, purchases])

  useEffect(() => {
    let isCurrent = true
    const token = localStorage.getItem('invoxa_token')
    if (!token) {
      setPurchases(readPurchases(storageKey))
      setLoading(false)
      setLoadError('')
      return () => { isCurrent = false }
    }

    setLoading(true)
    setLoadError('')
    api.getPurchases().then(async data => {
      let loadedPurchases = data.purchases || []
      const cachedPurchases = readPurchases(storageKey)
      if (!localStorage.getItem(migrationKey) && cachedPurchases.length) {
        const knownIds = new Set(loadedPurchases.map(purchase => purchase.id))
        for (const cached of cachedPurchases.filter(purchase => !knownIds.has(purchase.id))) {
          const imported = {
            ...cached,
            legacyImport: true,
            payments: [],
            items: (cached.items || []).map(item => ({ ...item, productId: '', receivedQuantity: 0 }))
          }
          const result = await api.createPurchase(imported)
          if (result.purchase && !knownIds.has(result.purchase.id)) {
            loadedPurchases = [result.purchase, ...loadedPurchases]
            knownIds.add(result.purchase.id)
          }
        }
        localStorage.setItem(migrationKey, '1')
      }
      if (!isCurrent) return
      setPurchases(loadedPurchases)
    }).catch(error => {
      if (isCurrent) setLoadError(error.message || 'Purchases could not be loaded from your account.')
    }).finally(() => {
      if (isCurrent) setLoading(false)
    })
    return () => { isCurrent = false }
  }, [storageKey, migrationKey, currentUser?.id])

  const query = searchQuery.trim().toLowerCase()
  const filtered = purchases
    .filter(purchase => {
      const status = getPurchaseStatus(purchase)
      const matchesStatus = activeFilter === 'All' || status === activeFilter
      const matchesSearch = !query || [purchase.purchaseNo, purchase.vendorBillNo, purchase.vendor, purchase.vendorGstin]
        .some(value => String(value || '').toLowerCase().includes(query))
      return matchesStatus && matchesSearch
    })
    .sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')))

  const totalPurchases = purchases.reduce((sum, purchase) => sum + (Number(purchase.total) || 0), 0)
  const totalITC = purchases.reduce((sum, purchase) => sum + (Number(purchase.gstPaid) || 0), 0)
  const pendingPayables = purchases.reduce((sum, purchase) => sum + getBalanceDue(purchase), 0)

  const openNewForm = () => {
    setEditingId(null)
    setForm({ ...blankForm(nextPurchaseNumber(purchases)), id: `pur_${Date.now()}_${Math.random().toString(36).slice(2, 9)}` })
    setFormError('')
    setShowForm(true)
  }

  const openEditForm = purchase => {
    setEditingId(purchase.id)
    setForm({ ...blankForm(purchase.purchaseNo), ...purchase, items: purchase.items?.length ? purchase.items.map(normalizeFormItem) : [makeLine()] })
    setFormError('')
    setShowForm(true)
  }

  const updateItem = (itemId, field, value) => {
    setForm(current => ({
      ...current,
      items: current.items.map(item => {
        if (item.id !== itemId) return item
        if (field === 'productId') {
          const product = trackedProducts.find(entry => entry.id === value)
          return {
            ...item,
            productId: value,
            description: product ? product.name : value ? item.description : item.description,
            hsnSac: product?.hsnSac || (value ? item.hsnSac : item.hsnSac),
            unit: product?.unit || (value ? item.unit : ''),
            receivedQuantity: product
              ? (item.receivedQuantityTouched ? Number(item.receivedQuantity) || 0 : Number(item.quantity) || 0)
              : Number(item.receivedQuantity) || 0
          }
        }
        if (field === 'quantity') {
          const previousQuantity = Number(item.quantity) || 0
          const nextQuantity = Number(value) || 0
          const wasFullyReceived = item.productId && Math.abs((Number(item.receivedQuantity) || 0) - previousQuantity) < 0.000001
          return {
            ...item,
            quantity: value,
            receivedQuantity: wasFullyReceived ? nextQuantity : Math.min(Number(item.receivedQuantity) || 0, nextQuantity)
          }
        }
        return {
          ...item,
          [field]: value,
          ...(field === 'receivedQuantity' ? { receivedQuantityTouched: true } : {})
        }
      })
    }))
  }

  const updatePurchaseList = purchase => setPurchases(current => {
    const next = current.some(item => item.id === purchase.id)
      ? current.map(item => item.id === purchase.id ? purchase : item)
      : [purchase, ...current]
    return next
  })

  const handleSave = async event => {
    event.preventDefault()
    setFormError('')
    setFeedback('')
    const cleanItems = form.items.filter(item => String(item.description || '').trim())
    if (!String(form.vendor || '').trim() || !String(form.vendorBillNo || '').trim()) {
      setFormError('Add the supplier name and supplier bill number to continue.')
      return
    }
    if (!cleanItems.length || cleanItems.some(item => {
      const quantity = Number(item.quantity)
      const receivedQuantity = Number(item.receivedQuantity || 0)
      const rate = Number(item.rate)
      const taxRate = Number(item.taxRate) || 0
      return !Number.isFinite(quantity) || quantity <= 0
        || !Number.isFinite(rate) || rate < 0
        || !Number.isFinite(receivedQuantity) || receivedQuantity < 0 || receivedQuantity > quantity
        || !Number.isFinite(taxRate) || taxRate < 0 || taxRate > 100
    })) {
      setFormError('Add at least one item with valid quantity, rate, GST, and received quantity.')
      return
    }

    const purchaseTotals = calculateTotals(cleanItems)
    const previousPurchase = purchases.find(item => item.id === editingId)
    if (previousPurchase && getPaidAmount(previousPurchase) > purchaseTotals.total + 0.01) {
      setFormError('The new bill total is lower than payments already recorded. Review the bill or payment history.')
      return
    }
    const nextPurchase = {
      ...form,
      id: editingId || form.id || `pur_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      purchaseNo: form.purchaseNo || nextPurchaseNumber(purchases),
      vendor: String(form.vendor).trim(),
      vendorBillNo: String(form.vendorBillNo).trim(),
      vendorGstin: String(form.vendorGstin || '').trim().toUpperCase(),
      items: cleanItems.map(item => ({
        ...item,
        description: String(item.description).trim(),
        hsnSac: String(item.hsnSac || '').trim(),
        quantity: Number(item.quantity),
        receivedQuantity: Number(item.receivedQuantity) || 0,
        rate: Number(item.rate),
        taxRate: Number(item.taxRate) || 0
      })),
      ...purchaseTotals,
      updatedAt: new Date().toISOString()
    }

    setSaving(true)
    try {
      let savedPurchase = nextPurchase
      const token = localStorage.getItem('invoxa_token')
      if (token) {
        const result = editingId
          ? await api.updatePurchase(editingId, nextPurchase)
          : await api.createPurchase(nextPurchase)
        savedPurchase = result.purchase
        onProductsUpdated?.(result.products || [])
      } else {
        const { updates, error } = applyLocalStockChanges(previousPurchase, nextPurchase, products)
        if (error) {
          setFormError(error)
          return
        }
        onProductsUpdated?.(updates)
      }
      updatePurchaseList(savedPurchase)
      setShowForm(false)
      setEditingId(null)
      setFormError('')
      setFeedback(editingId ? 'Purchase updated and received stock synchronized.' : 'Purchase saved and received stock updated.')
    } catch (error) {
      setFormError(error.message || 'Purchase could not be saved. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const openPaymentHistory = purchase => {
    setSelectedPurchase(purchase)
    setPaymentForm({
      id: makePaymentId(),
      amount: getBalanceDue(purchase) > 0 ? getBalanceDue(purchase).toFixed(2) : '',
      date: todayValue(), method: 'Bank Transfer', reference: '', notes: ''
    })
    setPaymentError('')
    setShowPayment(true)
  }

  const handleRecordPayment = async event => {
    event.preventDefault()
    setPaymentError('')
    const amount = roundMoney(paymentForm.amount)
    const remaining = getBalanceDue(selectedPurchase)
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
      let updatedPurchase
      if (localStorage.getItem('invoxa_token')) {
        const result = await api.recordPurchasePayment(selectedPurchase.id, paymentForm)
        updatedPurchase = result.purchase
      } else {
        const payment = {
          ...paymentForm,
          amount,
          createdAt: new Date().toISOString()
        }
        updatedPurchase = { ...selectedPurchase, payments: [...(selectedPurchase.payments || []), payment] }
      }
      updatePurchaseList(updatedPurchase)
      setSelectedPurchase(updatedPurchase)
      setPaymentForm(current => ({ ...current, id: makePaymentId(), amount: getBalanceDue(updatedPurchase).toFixed(2), reference: '', notes: '' }))
      setFeedback('Supplier payment recorded. This updates Invoxa’s records; it does not transfer money from your bank.')
    } catch (error) {
      setPaymentError(error.message || 'Payment could not be recorded. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const removePurchase = async purchase => {
    setFeedback('')
    if ((purchase.items || []).some(item => Number(item.receivedQuantity) > 0) || (purchase.payments || []).length || getPaidAmount(purchase) > 0) {
      setFeedback('This purchase has a stock receipt or payment history, so it cannot be deleted.')
      return
    }
    if (!window.confirm(`Delete purchase ${purchase.purchaseNo}?`)) return
    try {
      if (localStorage.getItem('invoxa_token')) await api.deletePurchase(purchase.id)
      setPurchases(current => current.filter(item => item.id !== purchase.id))
      setFeedback('Purchase deleted.')
    } catch (error) {
      setFeedback(error.message || 'Purchase could not be deleted.')
    }
  }

  const paidPct = totalPurchases > 0 ? Math.min(100, Math.round(((totalPurchases - pendingPayables) / totalPurchases) * 100)) : 100

  return (
    <div className="workspace-view-container purchases-page">
      <div className="purchases-payables-strip">
        <div className="pps-left">
          <span className="pps-eyebrow">Procurement &amp; ITC</span>
          <h3>Supplier Bills &amp; Payables</h3>
          <div className="pps-progress-wrap">
            <div className="pps-progress-head">
              <span>Settled {paidPct}%</span>
              <span>Due {formatINR(pendingPayables)}</span>
            </div>
            <div className="pps-progress-track">
              <div className="pps-progress-fill" style={{ width: `${paidPct}%` }} />
            </div>
          </div>
        </div>
        <div className="pps-kpis">
          <div className="pps-kpi">
            <span>Total Purchases</span>
            <strong>{formatINR(totalPurchases)}</strong>
          </div>
          <div className="pps-kpi itc">
            <span>GST Input Credit</span>
            <strong>{formatINR(totalITC)}</strong>
          </div>
          <div className="pps-kpi due">
            <span>Payables Due</span>
            <strong>{formatINR(pendingPayables)}</strong>
          </div>
        </div>
        <button className="btn-primary-action pps-cta" type="button" onClick={openNewForm} disabled={loading || Boolean(loadError)}>+ Add Purchase</button>
      </div>

      {loadError && <p className="purchase-form-error" role="alert">{loadError} Refresh the page after your connection is restored.</p>}
      {feedback && <p className="purchase-feedback" role="status">{feedback}</p>}

      <div className="purchases-toolbar">
        <div className="tab-filters" role="group" aria-label="Filter purchases by payment status">
          {['All', 'Unpaid', 'Partially paid', 'Overdue', 'Paid'].map(filter => (
            <button key={filter} type="button" className={`filter-btn ${activeFilter === filter ? 'active' : ''}`} onClick={() => setActiveFilter(filter)}>{filter}</button>
          ))}
        </div>
        <span className="purchases-count">{loading ? 'Loading purchases…' : `${filtered.length} ${filtered.length === 1 ? 'purchase' : 'purchases'}`}</span>
      </div>

      <div className="swipe-table-wrap purchases-table-wrap">
        <table className="swipe-table purchases-table">
          <thead><tr><th>Purchase No.</th><th>Bill Date</th><th>Supplier</th><th>Supplier Bill No.</th><th>Total</th><th>Paid</th><th>Balance</th><th>GST / ITC</th><th>Due Date</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr><td colSpan={11} className="empty-row">{loading ? 'Loading purchases…' : purchases.length ? 'No purchases match this filter.' : 'No purchase bills yet. Add your first supplier bill to get started.'}</td></tr>
            ) : filtered.map(purchase => {
              const status = getPurchaseStatus(purchase)
              const hasStockOrPayments = (purchase.items || []).some(item => Number(item.receivedQuantity) > 0) || (purchase.payments || []).length > 0 || getPaidAmount(purchase) > 0
              return (
                <tr key={purchase.id}>
                  <td><strong>{purchase.purchaseNo || '—'}</strong></td>
                  <td>{formatDate(purchase.date)}</td>
                  <td><div className="purchase-vendor-cell"><strong>{purchase.vendor}</strong>{purchase.vendorGstin && <small>GSTIN: {purchase.vendorGstin}</small>}</div></td>
                  <td>{purchase.vendorBillNo || '—'}</td>
                  <td><strong>{formatINR(Number(purchase.total) || 0)}</strong></td>
                  <td>{formatINR(getPaidAmount(purchase))}</td>
                  <td><strong className={getBalanceDue(purchase) > 0 ? 'purchases-due-value' : 'purchases-itc-value'}>{formatINR(getBalanceDue(purchase))}</strong></td>
                  <td><span className="purchases-itc-value">{formatINR(Number(purchase.gstPaid) || 0)}</span></td>
                  <td>{formatDate(purchase.dueDate)}</td>
                  <td><span className={`status-pill purchase-status-${status.toLowerCase().replace(/\s+/g, '-')}`}>{status}</span></td>
                  <td><div className="row-actions">
                    <button type="button" className="row-action-btn" title={getBalanceDue(purchase) > 0 ? 'Record payment' : 'Payment history'} aria-label={`${getBalanceDue(purchase) > 0 ? 'Record payment for' : 'Payment history for'} ${purchase.purchaseNo}`} disabled={loading} onClick={() => openPaymentHistory(purchase)}><Icon name="wallet" size={15} /></button>
                    <ActionMenu
                      label={`Actions for ${purchase.purchaseNo}`}
                      disabled={loading}
                      items={[
                        { label: 'Edit Purchase', icon: 'edit', onClick: () => openEditForm(purchase) },
                        {
                          label: 'Delete',
                          icon: 'trash',
                          danger: true,
                          disabled: hasStockOrPayments,
                          title: hasStockOrPayments ? 'Cannot delete a purchase with stock or payment history' : 'Delete purchase',
                          onClick: () => removePurchase(purchase)
                        }
                      ]}
                    />
                  </div></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="purchases-storage-note">{localStorage.getItem('invoxa_token') ? 'Purchases and payment history are saved to your account.' : 'Purchases are saved in this browser on this device.'}</p>

      {showForm && createPortal(
        <div className="purchase-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !saving) setShowForm(false) }}>
          <form className="purchase-modal" onSubmit={handleSave} role="dialog" aria-modal="true" aria-labelledby="purchase-modal-title">
            <header className="purchase-modal-header">
              <div><span className="purchases-eyebrow">PURCHASES</span><h2 id="purchase-modal-title">{editingId ? 'Edit purchase bill' : 'Add purchase bill'}</h2><p>Enter the supplier bill and confirm how many goods have arrived.</p></div>
              <button type="button" className="purchase-modal-close" aria-label="Close purchase form" disabled={saving} onClick={() => setShowForm(false)}>×</button>
            </header>

            <div className="purchase-modal-content">
              <section className="purchase-form-section">
                <div className="purchase-section-title"><span>01</span><div><h3>Supplier and bill details</h3><p>Use the details printed on the supplier’s bill.</p></div></div>
                <div className="purchase-form-grid">
                  <label className="purchase-field purchase-field-wide">Supplier name *<input autoFocus value={form.vendor} onChange={event => setForm(current => ({ ...current, vendor: event.target.value }))} placeholder="Supplier or vendor name" required /></label>
                  <label className="purchase-field">Supplier GSTIN<input value={form.vendorGstin} onChange={event => setForm(current => ({ ...current, vendorGstin: event.target.value.toUpperCase() }))} placeholder="Optional GSTIN" maxLength={15} /></label>
                  <label className="purchase-field">Supplier bill number *<input value={form.vendorBillNo} onChange={event => setForm(current => ({ ...current, vendorBillNo: event.target.value }))} placeholder="e.g. INV-2041" required /></label>
                  <label className="purchase-field">Purchase number<input value={form.purchaseNo} onChange={event => setForm(current => ({ ...current, purchaseNo: event.target.value }))} /></label>
                  <label className="purchase-field">Bill date<input type="date" value={form.date} onChange={event => setForm(current => ({ ...current, date: event.target.value }))} required /></label>
                  <label className="purchase-field">Due date<input type="date" value={form.dueDate} onChange={event => setForm(current => ({ ...current, dueDate: event.target.value }))} /></label>
                </div>
              </section>

              <section className="purchase-form-section">
                <div className="purchase-section-title"><span>02</span><div><h3>Items, taxes and stock received</h3><p>Enter the quantity actually received for each item. Link a tracked inventory product if this receipt should also update stock.</p></div></div>
                <div className="purchase-items-list">
                  {form.items.map((item, index) => {
                    const lineSubtotal = (Number(item.quantity) || 0) * (Number(item.rate) || 0)
                    const lineTotal = lineSubtotal * (1 + (Number(item.taxRate) || 0) / 100)
                    const linkedProduct = trackedProducts.find(product => product.id === item.productId)
                    return (
                      <div className="purchase-item-row" key={item.id}>
                        <div className="purchase-item-top">
                          <label className="purchase-field">Link inventory product (optional)
                            <select value={item.productId || ''} onChange={event => updateItem(item.id, 'productId', event.target.value)}>
                              <option value="">No inventory update</option>
                              {item.productId && !linkedProduct && <option value={item.productId}>Linked item unavailable</option>}
                              {trackedProducts.map(product => <option key={product.id} value={product.id}>{product.name}{product.sku ? ` · ${product.sku}` : ''}</option>)}
                            </select>
                          </label>
                          <button type="button" className="purchase-remove-item" aria-label={`Remove item ${index + 1}`} disabled={form.items.length === 1 || saving} onClick={() => setForm(current => ({ ...current, items: current.items.filter(row => row.id !== item.id) }))}>×</button>
                        </div>
                        <div className="purchase-item-fields">
                          <label className="purchase-field purchase-item-description"><span className="purchase-mobile-label">Item</span><input aria-label={`Item ${index + 1} description`} value={item.description} onChange={event => updateItem(item.id, 'description', event.target.value)} placeholder="Item or service" required /></label>
                          <label className="purchase-field"><span className="purchase-mobile-label">HSN/SAC</span><input aria-label={`Item ${index + 1} HSN/SAC`} value={item.hsnSac} onChange={event => updateItem(item.id, 'hsnSac', event.target.value)} placeholder="Code" /></label>
                          <label className="purchase-field"><span className="purchase-mobile-label">Billed qty</span><input aria-label={`Item ${index + 1} billed quantity`} type="number" min="0.01" step="any" value={item.quantity} onChange={event => updateItem(item.id, 'quantity', event.target.value)} required /></label>
                          <label className="purchase-field"><span className="purchase-mobile-label">Received qty</span><input aria-label={`Item ${index + 1} received quantity`} type="number" min="0" step="any" max={item.quantity} value={item.receivedQuantity ?? 0} disabled={saving} onChange={event => updateItem(item.id, 'receivedQuantity', event.target.value)} /></label>
                          <label className="purchase-field"><span className="purchase-mobile-label">Unit rate (₹)</span><input aria-label={`Item ${index + 1} unit rate`} type="number" min="0" step="0.01" value={item.rate} onChange={event => updateItem(item.id, 'rate', event.target.value)} placeholder="0.00" required /></label>
                          <label className="purchase-field"><span className="purchase-mobile-label">GST</span><select aria-label={`Item ${index + 1} GST rate`} value={item.taxRate} onChange={event => updateItem(item.id, 'taxRate', event.target.value)}>{[0, 3, 5, 12, 18, 28].map(rate => <option key={rate} value={rate}>{rate}%</option>)}</select></label>
                          <div className="purchase-line-summary"><span>Line total</span><strong>{formatINR(lineTotal)}</strong>{item.productId && <small>{item.receivedQuantity || 0} of {item.quantity || 0} {item.unit || linkedProduct?.unit || 'units'} received</small>}</div>
                        </div>
                      </div>
                    )
                  })}
                </div>
                <button type="button" className="purchase-add-item" disabled={saving} onClick={() => setForm(current => ({ ...current, items: [...current.items, makeLine()] }))}>+ Add another item</button>
                <div className="purchase-totals">
                  <div><span>Subtotal</span><strong>{formatINR(totals.subtotal)}</strong></div>
                  <div><span>GST</span><strong>{formatINR(totals.gstPaid)}</strong></div>
                  <div className="purchase-grand-total"><span>Bill total</span><strong>{formatINR(totals.total)}</strong></div>
                </div>
              </section>

              <label className="purchase-field purchase-notes-field">Notes<textarea rows="2" value={form.notes} onChange={event => setForm(current => ({ ...current, notes: event.target.value }))} placeholder="Optional notes about this purchase" /></label>
              {formError && <p className="purchase-form-error" role="alert">{formError}</p>}
            </div>

            <footer className="purchase-modal-footer"><button type="button" className="btn-secondary-action" disabled={saving} onClick={() => setShowForm(false)}>Cancel</button><button type="submit" className="btn-primary-action" disabled={saving}>{saving ? 'Saving…' : editingId ? 'Save changes' : 'Save purchase'}</button></footer>
          </form>
        </div>,
        document.body
      )}

      {showPayment && selectedPurchase && createPortal(
        <div className="purchase-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !saving) setShowPayment(false) }}>
          <form className="purchase-modal purchase-payment-modal" onSubmit={handleRecordPayment} role="dialog" aria-modal="true" aria-labelledby="purchase-payment-title">
            <header className="purchase-modal-header">
              <div><span className="purchases-eyebrow">SUPPLIER PAYMENT</span><h2 id="purchase-payment-title">{getBalanceDue(selectedPurchase) > 0 ? 'Record payment' : 'Payment history'}</h2><p>{selectedPurchase.purchaseNo} · {selectedPurchase.vendor}</p></div>
              <button type="button" className="purchase-modal-close" aria-label="Close payment history" disabled={saving} onClick={() => setShowPayment(false)}>×</button>
            </header>
            <div className="purchase-modal-content">
              <div className="purchase-payment-summary">
                <div><span>Bill total</span><strong>{formatINR(selectedPurchase.total)}</strong></div>
                <div><span>Paid</span><strong>{formatINR(getPaidAmount(selectedPurchase))}</strong></div>
                <div><span>Balance due</span><strong className={getBalanceDue(selectedPurchase) > 0 ? 'purchases-due-value' : 'purchases-itc-value'}>{formatINR(getBalanceDue(selectedPurchase))}</strong></div>
              </div>
              <section className="purchase-form-section">
                <div className="purchase-section-title"><span>01</span><div><h3>Payment history</h3><p>Payments recorded in Invoxa for this supplier bill.</p></div></div>
                <div className="purchase-payment-history">
                  {selectedPurchase.legacyPaidAmount > 0 && <article><div><strong>Previously marked as paid</strong><small>Imported from the earlier purchase record</small></div><span>{formatINR(selectedPurchase.legacyPaidAmount)}</span></article>}
                  {(selectedPurchase.payments || []).map(payment => <article key={payment.id}><div><strong>{formatDate(payment.date)} · {payment.method}</strong><small>{payment.reference || payment.notes || 'No reference added'}</small></div><span>{formatINR(payment.amount)}</span></article>)}
                  {!selectedPurchase.legacyPaidAmount && !(selectedPurchase.payments || []).length && <p className="empty-row">No payments recorded yet.</p>}
                </div>
              </section>
              {getBalanceDue(selectedPurchase) > 0 && <section className="purchase-form-section">
                <div className="purchase-section-title"><span>02</span><div><h3>Add a payment</h3><p>This records a payment already made; it does not transfer money from your bank.</p></div></div>
                <div className="purchase-form-grid">
                  <label className="purchase-field">Amount paid (₹) *<input type="number" min="0.01" max={getBalanceDue(selectedPurchase)} step="0.01" required value={paymentForm.amount} onChange={event => setPaymentForm(current => ({ ...current, amount: event.target.value }))} /></label>
                  <label className="purchase-field">Payment date<input type="date" required value={paymentForm.date} onChange={event => setPaymentForm(current => ({ ...current, date: event.target.value }))} /></label>
                  <label className="purchase-field">Payment method<select value={paymentForm.method} onChange={event => setPaymentForm(current => ({ ...current, method: event.target.value }))}><option>Bank Transfer</option><option>UPI</option><option>Cash</option><option>Cheque</option><option>Card</option><option>Other</option></select></label>
                  <label className="purchase-field">Reference number<input value={paymentForm.reference} onChange={event => setPaymentForm(current => ({ ...current, reference: event.target.value }))} placeholder="Optional transaction or cheque number" /></label>
                  <label className="purchase-field purchase-field-wide">Notes<input value={paymentForm.notes} onChange={event => setPaymentForm(current => ({ ...current, notes: event.target.value }))} placeholder="Optional payment note" /></label>
                </div>
                {paymentError && <p className="purchase-form-error" role="alert">{paymentError}</p>}
              </section>}
            </div>
            <footer className="purchase-modal-footer"><button type="button" className="btn-secondary-action" disabled={saving} onClick={() => setShowPayment(false)}>Close</button>{getBalanceDue(selectedPurchase) > 0 && <button type="submit" className="btn-primary-action" disabled={saving}>{saving ? 'Saving…' : 'Save payment'}</button>}</footer>
          </form>
        </div>,
        document.body
      )}
    </div>
  )
}
