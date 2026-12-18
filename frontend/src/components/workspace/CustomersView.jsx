import React, { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { calculateInvoiceTotals, formatINR } from '../../utils/calculations'
import Icon from '../ui/Icon'
import ActionMenu from '../ui/ActionMenu'
import BulkDirectoryModal from './BulkDirectoryModal'

const blankCustomer = () => ({ name: '', phone: '', email: '', gstin: '', city: '', state: '', pincode: '', address: '', creditPeriod: 'Due on receipt' })
const clean = value => String(value || '').trim().toLowerCase()
const digits = value => String(value || '').replace(/\D/g, '')
const isInvoice = invoice => !['quote', 'quotation', 'estimate'].includes(String(invoice?.docType || '').toLowerCase())
  && !['draft', 'void', 'voided', 'cancelled'].includes(String(invoice?.status || '').toLowerCase())

const belongsToCustomer = (invoice, customer) => {
  if (invoice.customerId && String(invoice.customerId) === String(customer.id)) return true
  const client = invoice.client || {}
  const emailMatches = clean(customer.email) && clean(client.email) && clean(customer.email) === clean(client.email)
  const phoneMatches = digits(customer.phone) && digits(client.phone) && digits(customer.phone) === digits(client.phone)
  if (emailMatches || phoneMatches) return true
  if (invoice.customerId) return false
  return Boolean(clean(customer.name) && clean(customer.name) === clean(client.name))
}

const getInvoiceAmounts = invoice => {
  const grandTotal = Number(calculateInvoiceTotals(invoice).grandTotal) || 0
  const credit = Math.min(grandTotal, Math.max(0, Number(invoice.customerCreditApplied) || 0))
  const amountDue = Math.max(0, grandTotal - credit)
  const payments = Array.isArray(invoice.payments) ? invoice.payments : []
  const recorded = payments.reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0)
  const legacyPaid = invoice.legacyPaidAmount !== undefined
    ? Number(invoice.legacyPaidAmount) || 0
    : String(invoice.status || '').toLowerCase() === 'paid' && !payments.length ? amountDue : 0
  return {
    sales: grandTotal,
    due: Math.max(0, amountDue - Math.min(amountDue, recorded + legacyPaid))
  }
}

export default function CustomersView({ customers = [], invoices = [], onAddCustomer, onBulkAdd, onUpdateCustomer, onDeleteCustomer, onBillCustomer, searchQuery = '' }) {
  const [bulkMode, setBulkMode] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(blankCustomer)
  const [filter, setFilter] = useState('All customers')
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState('')
  const financials = useMemo(() => new Map(customers.map(customer => {
    const amounts = invoices.filter(invoice => isInvoice(invoice) && belongsToCustomer(invoice, customer))
      .reduce((total, invoice) => {
        const invoiceAmounts = getInvoiceAmounts(invoice)
        return { sales: total.sales + invoiceAmounts.sales, due: total.due + invoiceAmounts.due }
      }, { sales: 0, due: 0 })
    return [String(customer.id), amounts]
  })), [customers, invoices])
  const getCustomerFinancials = customer => financials.get(String(customer.id)) || { sales: 0, due: 0 }
  const totalOutstanding = [...financials.values()].reduce((sum, amounts) => sum + amounts.due, 0)
  const totalSales = [...financials.values()].reduce((sum, amounts) => sum + amounts.sales, 0)
  const visible = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return customers.filter(customer => {
      const hasDue = getCustomerFinancials(customer).due > 0.009
      const statusMatches = filter === 'All customers' || (filter === 'With balance' && hasDue) || (filter === 'Clear balance' && !hasDue)
      const searchMatches = !query || [customer.name, customer.phone, customer.email, customer.gstin, customer.city, customer.state, customer.pincode, customer.address].some(value => String(value || '').toLowerCase().includes(query))
      return statusMatches && searchMatches
    }).sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')))
  }, [customers, filter, searchQuery, financials])

  const openNew = () => { setEditingId(null); setForm(blankCustomer()); setError(''); setShowForm(true) }
  const openEdit = customer => { setEditingId(customer.id); setForm({ ...blankCustomer(), ...customer }); setError(''); setShowForm(true) }
  const saveCustomer = async event => {
    event.preventDefault()
    setError('')
    if (!form.name.trim()) { setError('Enter a customer or business name.'); return }
    const profile = { ...form }
    delete profile.outstandingDue
    delete profile.totalPurchases
    const saved = { ...profile, id: editingId || `cust_${Date.now()}`, name: form.name.trim(), phone: form.phone.trim(), email: form.email.trim(), gstin: form.gstin.trim().toUpperCase() }
    setSaving(true)
    try {
      if (editingId) await onUpdateCustomer?.(editingId, saved)
      else await onAddCustomer?.(saved)
      setShowForm(false)
      setEditingId(null)
    } catch (saveError) {
      setError(saveError.message || 'Customer could not be saved. Please try again.')
    } finally {
      setSaving(false)
    }
  }
  const removeCustomer = async customer => {
    if (!window.confirm(`Delete ${customer.name} from your customer list?`)) return
    setActionError('')
    setDeletingId(customer.id)
    try {
      await onDeleteCustomer?.(customer.id)
    } catch (deleteError) {
      setActionError(deleteError.message || 'Customer could not be deleted. Please try again.')
    } finally {
      setDeletingId('')
    }
  }
  const sendReminder = customer => {
    const balanceDue = getCustomerFinancials(customer).due
    if (balanceDue <= 0.009) return
    const phone = String(customer.phone || '').replace(/\D/g, '')
    if (!phone) { window.alert('Add a phone number to this customer before sending a WhatsApp reminder.'); return }
    const message = `Hello ${customer.name}, this is a reminder that ${formatINR(balanceDue)} is due on your Invoxa account. Please contact us if you have already paid. Thank you.`
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(message)}`, '_blank', 'noopener,noreferrer')
  }

  return (
    <div className="workspace-view-container customers-page">
      {bulkMode && <BulkDirectoryModal kind="customers" existing={customers} initialMode={bulkMode} onClose={() => setBulkMode(null)} onImport={onBulkAdd} />}
      <div className="customers-directory-bar">
        <div className="cdb-left">
          <span className="cdb-eyebrow">Client Directory</span>
          <h3>Customers &amp; Balances</h3>
          <p>Track party billing, GSTINs, and receivables.</p>
        </div>
        <div className="cdb-kpis">
          <div className="cdb-kpi"><span>Customers</span><strong>{customers.length}</strong></div>
          <div className="cdb-kpi"><span>Total Billed</span><strong>{formatINR(totalSales)}</strong></div>
          <div className="cdb-kpi due"><span>Receivable</span><strong>{formatINR(totalOutstanding)}</strong></div>
        </div>
        <div className="directory-entry-actions">
          <button type="button" onClick={() => setBulkMode('manual')}>Bulk add</button>
          <button type="button" onClick={() => setBulkMode('file')}>Import</button>
          <button type="button" className="btn-primary-action" onClick={openNew}>+ Add Customer</button>
        </div>
      </div>
      {actionError && <p className="purchase-form-error" role="alert">{actionError}</p>}
      <div className="purchases-toolbar"><div className="tab-filters" role="group" aria-label="Filter customers">{['All customers', 'With balance', 'Clear balance'].map(value => <button type="button" key={value} className={`filter-btn ${filter === value ? 'active' : ''}`} onClick={() => setFilter(value)}>{value}</button>)}</div><span className="purchases-count">{visible.length} {visible.length === 1 ? 'customer' : 'customers'}</span></div>
      <div className="swipe-table-wrap purchases-table-wrap"><table className="swipe-table customers-table">
        <thead><tr><th>Customer</th><th>Phone / Email</th><th>GSTIN</th><th>Location</th><th>Total Sales</th><th>Balance Due</th><th>Actions</th></tr></thead>
        <tbody>{visible.length === 0 ? <tr><td colSpan={7} className="empty-row">{customers.length ? 'No customers match your search or filter.' : 'No customers yet. Add a customer to save their details for billing.'}</td></tr> : visible.map(customer => {
          const amounts = getCustomerFinancials(customer)
          return <tr key={customer.id}>
          <td><div className="purchase-vendor-cell"><strong>{customer.name}</strong><small>{customer.address || ''}</small></div></td>
          <td><div className="purchase-vendor-cell"><span>{customer.phone || '—'}</span><small>{customer.email || ''}</small></div></td>
          <td>{customer.gstin || 'Unregistered'}</td><td>{[customer.city, customer.state].filter(Boolean).join(', ') || '—'}</td>
          <td><strong>{formatINR(amounts.sales)}</strong></td><td><strong className={amounts.due > 0.009 ? 'purchases-due-value' : 'purchases-itc-value'}>{formatINR(amounts.due)}</strong></td>
          <td><div className="row-actions"><button type="button" className="row-action-btn" title="Create invoice" aria-label={`Create invoice for ${customer.name}`} disabled={saving || deletingId === customer.id} onClick={() => onBillCustomer?.(customer)}><Icon name="plus" size={15} /></button><ActionMenu label={`Actions for ${customer.name}`} disabled={saving || deletingId === customer.id} items={[{ label: 'Edit Customer', icon: 'edit', onClick: () => openEdit(customer) }, amounts.due > 0.009 ? { label: 'WhatsApp Reminder', icon: 'whatsapp', onClick: () => sendReminder(customer) } : null, { label: 'Delete', icon: 'trash', danger: true, onClick: () => removeCustomer(customer) }]} /></div></td>
        </tr>
        })}</tbody>
      </table></div>

      {showForm && createPortal(<div className="purchase-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setShowForm(false) }}><form className="purchase-modal" onSubmit={saveCustomer} role="dialog" aria-modal="true" aria-labelledby="customer-modal-title">
        <header className="purchase-modal-header"><div><span className="purchases-eyebrow">CUSTOMERS</span><h2 id="customer-modal-title">{editingId ? 'Edit customer' : 'Add customer'}</h2><p>Save the contact and billing details used on invoices.</p></div><button type="button" className="purchase-modal-close" aria-label="Close customer form" disabled={saving} onClick={() => setShowForm(false)}>×</button></header>
        <div className="purchase-modal-content"><div className="purchase-form-grid">
          <label className="purchase-field purchase-field-wide">Customer or business name *<input autoFocus required value={form.name} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} /></label>
          <label className="purchase-field">Phone<input type="tel" value={form.phone} onChange={event => setForm(current => ({ ...current, phone: event.target.value }))} /></label>
          <label className="purchase-field">Email<input type="email" value={form.email} onChange={event => setForm(current => ({ ...current, email: event.target.value }))} /></label>
          <label className="purchase-field">GSTIN<input maxLength={15} value={form.gstin} onChange={event => setForm(current => ({ ...current, gstin: event.target.value.toUpperCase() }))} /></label>
          <label className="purchase-field">State<input value={form.state} onChange={event => setForm(current => ({ ...current, state: event.target.value }))} /></label>
          <label className="purchase-field">City<input value={form.city} onChange={event => setForm(current => ({ ...current, city: event.target.value }))} /></label>
          <label className="purchase-field">Pincode<input inputMode="numeric" value={form.pincode} onChange={event => setForm(current => ({ ...current, pincode: event.target.value }))} /></label>
          <label className="purchase-field">Payment terms<select value={form.creditPeriod} onChange={event => setForm(current => ({ ...current, creditPeriod: event.target.value }))}>{['Due on receipt', '7 days', '15 days', '30 days', '45 days'].map(value => <option key={value}>{value}</option>)}</select></label>
          <label className="purchase-field purchase-field-wide">Billing address<input value={form.address} onChange={event => setForm(current => ({ ...current, address: event.target.value }))} /></label>
        </div>{error && <p className="purchase-form-error" role="alert">{error}</p>}</div>
        <footer className="purchase-modal-footer"><button type="button" className="btn-secondary-action" disabled={saving} onClick={() => setShowForm(false)}>Cancel</button><button type="submit" className="btn-primary-action" disabled={saving}>{saving ? 'Saving…' : editingId ? 'Save changes' : 'Save customer'}</button></footer>
      </form></div>, document.body)}
    </div>
  )
}
