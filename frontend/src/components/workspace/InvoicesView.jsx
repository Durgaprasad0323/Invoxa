import React, { useState } from 'react'
import { createPortal } from 'react-dom'
import { calculateInvoiceTotals, formatINR } from '../../utils/calculations'
import { invoxaInvoiceToEngineTemplate, render, INVOICE_RENDER_VERSION } from '../../utils/engineRenderer'
import { addFreeInvoiceWatermark } from '../../utils/invoiceWatermark'
import { loadHtml2Pdf } from '../../utils/pdfGenerator'
import { sanitizeInvoiceHtml } from '../../utils/sanitizeInvoiceHtml'
import Icon from '../ui/Icon'
import ActionMenu from '../ui/ActionMenu'
import InvoicePreview from '../InvoicePreview'
import '../../templateEngine.css'

const todayValue = () => {
  const today = new Date()
  today.setMinutes(today.getMinutes() - today.getTimezoneOffset())
  return today.toISOString().slice(0, 10)
}
const makePaymentId = () => `invpay_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
const getInvoicePaidAmount = (invoice, amountDue = 0) => {
  const payments = (invoice.payments || []).reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0)
  const legacyPaid = invoice.legacyPaidAmount !== undefined
    ? Number(invoice.legacyPaidAmount) || 0
    : String(invoice.status || '').toLowerCase() === 'paid' && !(invoice.payments || []).length ? amountDue : 0
  return Math.min(amountDue, Math.max(0, payments + legacyPaid))
}
const getInvoiceAmounts = (invoice, grandTotal) => {
  const credit = Math.min(grandTotal, Math.max(0, Number(invoice.customerCreditApplied) || 0))
  const amountDue = Math.max(0, grandTotal - credit)
  const paid = getInvoicePaidAmount(invoice, amountDue)
  return { credit, amountDue, paid, balance: Math.max(0, amountDue - paid) }
}
const getInvoiceStatus = (invoice, balance, paid) => {
  if (calculateInvoiceTotals(invoice).grandTotal <= 0.009) return 'Unpaid'
  if (balance <= 0.009) return 'Paid'
  if (invoice.dueDate && invoice.dueDate < todayValue()) return 'Overdue'
  if (paid > 0) return 'Partially paid'
  return 'Unpaid'
}
const statusClass = status => status.toLowerCase().replace(/\s+/g, '-')
const formatPaymentDate = value => {
  if (!value) return '—'
  const date = new Date(`${value}T12:00:00`)
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }).format(date)
}

export default function InvoicesView({
  invoices,
  onNewInvoice,
  onEditInvoice,
  onDeleteInvoice,
  onRecordPayment,
  onPrintInvoice,
  searchQuery = '',
  isPro = false
}) {
  const [statusFilter, setStatusFilter] = useState('all')
  const [downloadingPdfId, setDownloadingPdfId] = useState(null)
  const [selectedInvoice, setSelectedInvoice] = useState(null)
  const [previewInvoice, setPreviewInvoice] = useState(null)
  const [paymentForm, setPaymentForm] = useState({ id: makePaymentId(), amount: '', date: todayValue(), method: 'Bank Transfer', reference: '', notes: '' })
  const [paymentError, setPaymentError] = useState('')
  const [savingPayment, setSavingPayment] = useState(false)

  const openPaymentHistory = invoice => {
    const { grandTotal } = calculateInvoiceTotals(invoice)
    const amounts = getInvoiceAmounts(invoice, grandTotal)
    setSelectedInvoice(invoice)
    setPaymentForm({ id: makePaymentId(), amount: amounts.balance > 0 ? amounts.balance.toFixed(2) : '', date: todayValue(), method: 'Bank Transfer', reference: '', notes: '' })
    setPaymentError('')
  }

  const handleRecordPayment = async event => {
    event.preventDefault()
    if (!selectedInvoice) return
    const { grandTotal } = calculateInvoiceTotals(selectedInvoice)
    const { balance } = getInvoiceAmounts(selectedInvoice, grandTotal)
    const amount = Math.round((Number(paymentForm.amount) + Number.EPSILON) * 100) / 100
    if (!Number.isFinite(amount) || amount <= 0) {
      setPaymentError('Enter a payment amount greater than zero.')
      return
    }
    if (amount > balance + 0.01) {
      setPaymentError(`Payment cannot exceed the remaining balance of ${formatINR(balance)}.`)
      return
    }
    setSavingPayment(true)
    setPaymentError('')
    try {
      await onRecordPayment?.(selectedInvoice.id, { ...paymentForm, amount })
      const updated = { ...selectedInvoice, payments: [...(selectedInvoice.payments || []), { ...paymentForm, amount }] }
      const totals = calculateInvoiceTotals(updated)
      const paidState = getInvoiceAmounts(updated, totals.grandTotal)
      updated.status = getInvoiceStatus(updated, paidState.balance, paidState.paid)
      setSelectedInvoice(updated)
      setPaymentForm(form => ({ ...form, id: makePaymentId(), amount: paidState.balance > 0 ? paidState.balance.toFixed(2) : '', reference: '', notes: '' }))
    } catch (error) {
      setPaymentError(error.message || 'Payment could not be recorded. Please try again.')
    } finally {
      setSavingPayment(false)
    }
  }

  // Direct clean PDF download matching exact saved invoice
  const handleDownloadPdf = async (inv) => {
    setDownloadingPdfId(inv.id)
    const invoiceTotal = calculateInvoiceTotals(inv).grandTotal
    const invoiceAmounts = getInvoiceAmounts(inv, invoiceTotal)
    const invoiceStatus = getInvoiceStatus(inv, invoiceAmounts.balance, invoiceAmounts.paid).toLowerCase()
    const renderOptions = inv.templateRenderOptions || {}
    const output = renderOptions.out || 'a4'
    const element = document.createElement('div')
    element.className = 'inv'
    element.style.width = output === 'thermal' ? '300px' : output === 'phone' ? '390px' : '794px'
    element.style.margin = '0 auto'
    element.style.padding = '0'
    element.style.backgroundColor = '#ffffff'

    if (inv.renderedHtml && inv.renderedHtmlVersion >= INVOICE_RENDER_VERSION) {
      element.innerHTML = sanitizeInvoiceHtml(inv.renderedHtml)
    } else {
      const engineTemplate = invoxaInvoiceToEngineTemplate(inv)
      element.innerHTML = sanitizeInvoiceHtml(render(engineTemplate, {
        ...renderOptions,
        l: inv.layout || renderOptions.l || 'band',
        out: output,
        paper: inv.paperTexture || 'white',
        stamp: inv.stampActive || 'brand',
        sig: inv.sigType || renderOptions.sig || 'script',
        sigImg: inv.sigImgData || renderOptions.sigImg || null,
        logoImg: inv.logoImgUrl || renderOptions.logoImg || null,
        qrImg: inv.paymentDetails?.upiQrUrl || inv.upiQrUrl || renderOptions.qrImg || null,
        reviewQrImg: inv.reviewQrUrl || renderOptions.reviewQrImg || null,
        status: invoiceStatus === 'paid' ? 'paid' : invoiceStatus === 'partially paid' ? 'part' : invoiceStatus === 'overdue' ? 'overdue' : invoiceStatus === 'unpaid' ? 'unpaid' : 'sent',
        seal: inv.verifiedSeal !== undefined ? inv.verifiedSeal : true
      }))
    }

    if (!isPro) addFreeInvoiceWatermark(element)

    try {
      const html2pdf = await loadHtml2Pdf()
      document.body.appendChild(element)
      await html2pdf().set({
        margin: 0,
        filename: `${(inv.seller?.name || 'Invoice').replace(/\s+/g, '_')}_${inv.invoiceNumber || 'INV'}.pdf`,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
        jsPDF: inv.layout === 'thermal'
          ? { unit: 'px', format: [300, 1100] }
          : inv.layout === 'phone'
          ? { unit: 'px', format: [390, 1100] }
          : { unit: 'mm', format: 'a4', orientation: 'portrait' }
      }).from(element).save()
    } catch (err) {
      console.warn('Invoice PDF download failed, falling back to print:', err)
      onPrintInvoice?.(inv)
    } finally {
      element.remove()
      setDownloadingPdfId(null)
    }
  }

  // Calculate high-level financial metrics
  const totals = invoices.reduce(
    (acc, inv) => {
      const { grandTotal } = calculateInvoiceTotals(inv)
      const { paid, balance: balanceDue } = getInvoiceAmounts(inv, grandTotal)
      acc.totalSales += grandTotal
      acc.paidAmount += paid
      const status = getInvoiceStatus(inv, balanceDue, paid)
      if (status === 'Paid') {
        acc.paidCount += 1
      } else {
        acc.unpaidAmount += balanceDue
        acc.unpaidCount += 1
      }
      if (status === 'Partially paid') acc.partialCount += 1
      if (status === 'Overdue') acc.overdueCount += 1
      return acc
    },
    { totalSales: 0, paidAmount: 0, unpaidAmount: 0, paidCount: 0, unpaidCount: 0, partialCount: 0, overdueCount: 0 }
  )

  // Filter invoices
  const filteredInvoices = invoices.filter((inv) => {
    const { grandTotal } = calculateInvoiceTotals(inv)
    const { balance, paid } = getInvoiceAmounts(inv, grandTotal)
    const status = getInvoiceStatus(inv, balance, paid)
    const matchesStatus = statusFilter === 'all' || status.toLowerCase() === statusFilter

    const q = searchQuery.toLowerCase().trim()
    const matchesSearch =
      !q ||
      String(inv.invoiceNumber || '').toLowerCase().includes(q) ||
      String(inv.client?.name || '').toLowerCase().includes(q) ||
      String(inv.client?.city || '').toLowerCase().includes(q) ||
      String(inv.client?.phone || '').toLowerCase().includes(q) ||
      String(inv.status || '').toLowerCase().includes(q)

    return matchesStatus && matchesSearch
  })

  const handleWhatsAppShare = (inv) => {
    const { grandTotal } = calculateInvoiceTotals(inv)
    const { balance: balanceDue, paid } = getInvoiceAmounts(inv, grandTotal)
    const clientName = inv.client?.name || 'Customer'
    const sellerName = inv.seller?.name || 'Krishna Enterprises'
    const invoiceNo = inv.invoiceNumber
    const upiId = inv.paymentDetails?.upiId || inv.seller?.upiId || ''

    const status = getInvoiceStatus(inv, balanceDue, paid)
    const message = `Dear ${clientName},\n\nHere is your Tax Invoice ${invoiceNo} for ${formatINR(grandTotal)} from ${sellerName}.${paid > 0 ? `\nPaid: ${formatINR(paid)}` : ''}${balanceDue < grandTotal ? `\nCustomer credit applied: ${formatINR(grandTotal - balanceDue)}` : ''}\nBalance due: ${formatINR(balanceDue)}\n\nDue Date: ${inv.dueDate}\nStatus: ${status.toUpperCase()}\n\n${upiId && balanceDue > 0 ? `Pay instantly via UPI: ${upiId} · Amount: ${formatINR(balanceDue)}\n\n` : ''}Thank you for your business!`
    const url = `https://wa.me/?text=${encodeURIComponent(message)}`
    window.open(url, '_blank')
  }

  const collectionPct = totals.totalSales > 0 ? Math.min(100, Math.round((totals.paidAmount / totals.totalSales) * 100)) : 0

  return (
    <div className="workspace-view-container invoices-dashboard">
      {/* Billing Command Center */}
      <div className="inv-command-hero">
        <div className="inv-command-top">
          <div className="inv-command-copy">
            <span className="inv-command-eyebrow">Billing Command Center</span>
            <div className="inv-command-amount-row">
              <h3>{formatINR(totals.totalSales)}</h3>
              <span className="inv-command-badge">{invoices.length} invoices</span>
            </div>
            <div className="inv-collection-meter">
              <div className="inv-collection-head">
                <span>Collected {collectionPct}%</span>
                <span>Pending {formatINR(totals.unpaidAmount)}</span>
              </div>
              <div className="inv-collection-track">
                <div className="inv-collection-fill" style={{ width: `${collectionPct}%` }} />
              </div>
            </div>
          </div>

          <div className="inv-command-right">
            <div className="inv-command-tiles">
              <div className="inv-command-tile paid">
                <span>Collected</span>
                <strong>{formatINR(totals.paidAmount)}</strong>
                <small>{totals.paidCount} paid</small>
              </div>
              <div className="inv-command-tile pending">
                <span>Pending Due</span>
                <strong>{formatINR(totals.unpaidAmount)}</strong>
                <small>{totals.unpaidCount} open</small>
              </div>
              <div className="inv-command-tile overdue">
                <span>Overdue</span>
                <strong>{totals.overdueCount}</strong>
                <small>Need follow-up</small>
              </div>
            </div>
            <button className="primary-create-btn inv-hero-cta" onClick={() => onNewInvoice && onNewInvoice()}>
              + New Invoice
            </button>
          </div>
        </div>
      </div>

      {/* Action & Filter Bar */}
      <div className="table-controls-bar">
        <div className="tab-filters">
          <button
            className={`filter-btn ${statusFilter === 'all' ? 'active' : ''}`}
            onClick={() => setStatusFilter('all')}
          >
            All ({invoices.length})
          </button>
          {[
            ['Unpaid', 'Unpaid', totals.unpaidCount - totals.partialCount - totals.overdueCount],
            ['Partially paid', 'Partial', totals.partialCount],
            ['Overdue', 'Overdue', totals.overdueCount],
            ['Paid', 'Paid', totals.paidCount]
          ].map(([filterKey, label, count]) => (
            <button key={filterKey} className={`filter-btn ${statusFilter === filterKey.toLowerCase() ? 'active' : ''}`} onClick={() => setStatusFilter(filterKey.toLowerCase())}>
              {label} ({Math.max(0, count)})
            </button>
          ))}
        </div>
      </div>

      {/* Invoices List / Empty State */}
      {filteredInvoices.length === 0 ? (
        <div className="swipe-empty-state">
          <div className="empty-illustration"><Icon name="fileText" size={28} /></div>
          <h3>No invoices yet</h3>
          <p>Create your first GST invoice and export or share it in seconds.</p>
          <button className="swipe-cta-btn" onClick={() => onNewInvoice && onNewInvoice()}>
            + New Invoice
          </button>
        </div>
      ) : (
        <>
          {/* Mobile Card View (visible on <= 768px) */}
          <div className="mobile-invoice-cards">
            {filteredInvoices.map((inv) => {
              const { grandTotal, totalTax, isInterState } = calculateInvoiceTotals(inv)
              const { credit: creditApplied, balance: balanceDue, paid } = getInvoiceAmounts(inv, grandTotal)
              const status = getInvoiceStatus(inv, balanceDue, paid)

              return (
                <div key={`m_${inv.id}`} className="mobile-inv-card" onClick={() => setPreviewInvoice(inv)}>
                  <div className="mic-header">
                    <div className="mic-doc-info">
                      <strong className="mic-num">{inv.invoiceNumber}</strong>
                      <span className="badge-tax-type">
                        {isInterState ? 'IGST' : 'CGST+SGST'}
                      </span>
                    </div>
                    <span
                      className={`status-pill ${statusClass(status)}`}
                      title={`Invoice status: ${status}`}
                    >
                      {status}
                    </span>
                  </div>

                  <div className="mic-body">
                    <div className="mic-client-col">
                      <h4 className="mic-client-name">{inv.client?.name || 'Customer'}</h4>
                      <span className="mic-client-loc">{inv.client?.city || inv.client?.state || 'Direct Client'}</span>
                    </div>
                    <div className="mic-amount-col">
                      <span className="mic-total">{formatINR(grandTotal)}</span>
                      <small className="mic-tax">{balanceDue > 0 ? `Due ${formatINR(balanceDue)}` : 'Settled'}</small>
                    </div>
                  </div>

                  <div className="mic-dates-row">
                    <span>{inv.invoiceDate || 'Today'}</span>
                    <span className={status === 'Overdue' ? 'due-alert' : ''}>
                      Due {inv.dueDate || 'Immediate'}
                    </span>
                  </div>

                  <div className="mic-actions" onClick={(e) => e.stopPropagation()}>
                    {balanceDue > 0 ? (
                      <button type="button" className="mic-btn mic-payment" onClick={() => openPaymentHistory(inv)}>
                        Pay
                      </button>
                    ) : (
                      <button type="button" className="mic-btn mic-pdf" onClick={() => handleDownloadPdf(inv)} disabled={downloadingPdfId === inv.id}>
                        {downloadingPdfId === inv.id ? 'PDF…' : 'PDF'}
                      </button>
                    )}
                    <button
                      type="button"
                      className="mic-btn mic-edit"
                      onClick={() => onEditInvoice(inv)}
                    >
                      Edit
                    </button>
                    <ActionMenu
                      label={`Actions for ${inv.invoiceNumber}`}
                      items={[
                        balanceDue <= 0 && (inv.payments || []).length > 0 ? { label: 'Payment History', icon: 'wallet', onClick: () => openPaymentHistory(inv) } : null,
                        balanceDue > 0 ? { label: downloadingPdfId === inv.id ? 'Generating PDF…' : 'Download PDF', icon: 'download', disabled: downloadingPdfId === inv.id, onClick: () => handleDownloadPdf(inv) } : null,
                        { label: 'Share WhatsApp', icon: 'whatsapp', onClick: () => handleWhatsAppShare(inv) },
                        {
                          label: 'Delete',
                          icon: 'trash',
                          danger: true,
                          onClick: () => {
                            if (window.confirm(`Delete invoice ${inv.invoiceNumber}?`)) onDeleteInvoice(inv.id)
                          }
                        }
                      ]}
                    />
                  </div>
                </div>
              )
            })}
          </div>

          {/* Desktop Table View (visible on > 768px) */}
          <div className="table-wrapper desktop-table-wrapper">
            <table className="swipe-table">
              <thead>
                <tr>
                  <th>INVOICE NUMBER</th>
                  <th>CUSTOMER</th>
                  <th>DATE</th>
                  <th>DUE DATE</th>
                  <th>AMOUNT</th>
                  <th>STATUS</th>
                  <th className="actions-header">ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {filteredInvoices.map((inv) => {
                  const { grandTotal, totalTax, isInterState } = calculateInvoiceTotals(inv)
                  const { credit: creditApplied, balance: balanceDue, paid } = getInvoiceAmounts(inv, grandTotal)
                  const status = getInvoiceStatus(inv, balanceDue, paid)

                  return (
                    <tr
                      key={inv.id}
                      className="swipe-row swipe-row-clickable"
                      onClick={() => setPreviewInvoice(inv)}
                      title="Click to preview invoice"
                    >
                      <td>
                        <div className="doc-num-cell">
                          <strong className="doc-num">{inv.invoiceNumber}</strong>
                          <span className="badge-tax-type">
                            {isInterState ? 'IGST' : 'CGST+SGST'}
                          </span>
                        </div>
                      </td>
                      <td>
                        <div className="customer-cell">
                          <span className="cust-name">{inv.client?.name}</span>
                          <small className="cust-city">{inv.client?.city || inv.client?.state}</small>
                        </div>
                      </td>
                      <td>{inv.invoiceDate}</td>
                      <td>
                        <span className={status === 'Overdue' ? 'due-alert' : ''}>{inv.dueDate}</span>
                      </td>
                      <td>
                        <div className="amount-cell">
                          <strong>{formatINR(grandTotal)}</strong>
                          <small>{balanceDue > 0 ? `Due: ${formatINR(balanceDue)}` : `Tax: ${formatINR(totalTax)}`}</small>
                        </div>
                      </td>
                      <td>
                        <span className={`status-pill ${statusClass(status)}`} title={`Invoice status: ${status}`}>
                          {status}
                        </span>
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <div className="action-buttons-group">
                          {balanceDue > 0 && (
                            <button type="button" className="action-icon-btn invoice-payment-btn" onClick={() => openPaymentHistory(inv)} title="Record payment">
                              Pay
                            </button>
                          )}
                          <button
                            type="button"
                            className="row-action-btn"
                            onClick={() => handleDownloadPdf(inv)}
                            disabled={downloadingPdfId === inv.id}
                            title="Download PDF"
                            aria-label={`Download PDF for ${inv.invoiceNumber}`}
                          >
                            <Icon name="download" size={15} />
                          </button>
                          <ActionMenu
                            label={`More actions for ${inv.invoiceNumber}`}
                            items={[
                              { label: 'Edit Invoice', icon: 'edit', onClick: () => onEditInvoice(inv) },
                              { label: 'Share WhatsApp', icon: 'whatsapp', onClick: () => handleWhatsAppShare(inv) },
                              (inv.payments || []).length > 0 ? { label: 'Payment History', icon: 'wallet', onClick: () => openPaymentHistory(inv) } : null,
                              {
                                label: 'Delete',
                                icon: 'trash',
                                danger: true,
                                onClick: () => {
                                  if (window.confirm(`Delete invoice ${inv.invoiceNumber}?`)) onDeleteInvoice(inv.id)
                                }
                              }
                            ]}
                          />
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      {previewInvoice && (() => {
        const { grandTotal } = calculateInvoiceTotals(previewInvoice)
        const { balance } = getInvoiceAmounts(previewInvoice, grandTotal)
        return createPortal(
          <div
            className="saved-invoice-modal-backdrop"
            role="presentation"
            onClick={() => setPreviewInvoice(null)}
          >
            <section
              className="saved-invoice-modal"
              role="dialog"
              aria-modal="true"
              aria-labelledby="quick-invoice-preview-title"
              onClick={event => event.stopPropagation()}
            >
              <header className="saved-invoice-modal-header">
                <div>
                  <strong id="quick-invoice-preview-title">{previewInvoice.invoiceNumber}</strong>
                  <span>{previewInvoice.client?.name || 'Customer'} · {formatINR(grandTotal)}</span>
                </div>
                <div className="saved-invoice-modal-actions">
                  {balance > 0 && (
                    <button
                      type="button"
                      className="btn-secondary-action"
                      title="Record payment"
                      onClick={() => {
                        const target = previewInvoice
                        setPreviewInvoice(null)
                        openPaymentHistory(target)
                      }}
                    >
                      <Icon name="wallet" size={15} /> Pay
                    </button>
                  )}
                  <button
                    type="button"
                    className="row-action-btn"
                    title="Share on WhatsApp"
                    aria-label="Share on WhatsApp"
                    onClick={() => handleWhatsAppShare(previewInvoice)}
                  >
                    <Icon name="whatsapp" size={16} />
                  </button>
                  <button
                    type="button"
                    className="row-action-btn"
                    title="Download PDF"
                    aria-label="Download PDF"
                    disabled={downloadingPdfId === previewInvoice.id}
                    onClick={() => handleDownloadPdf(previewInvoice)}
                  >
                    <Icon name="download" size={16} />
                  </button>
                  <button
                    type="button"
                    className="row-action-btn"
                    title="Edit invoice"
                    aria-label="Edit invoice"
                    onClick={() => {
                      const target = previewInvoice
                      setPreviewInvoice(null)
                      onEditInvoice(target)
                    }}
                  >
                    <Icon name="edit" size={16} />
                  </button>
                  <button
                    type="button"
                    className="row-action-btn"
                    title="Close preview"
                    aria-label="Close preview"
                    onClick={() => setPreviewInvoice(null)}
                  >
                    <Icon name="x" size={16} />
                  </button>
                </div>
              </header>
              <div className="saved-invoice-modal-preview">
                <InvoicePreview invoice={previewInvoice} printableId="quick-invoice-preview" isReadOnly isPro={isPro} />
              </div>
            </section>
          </div>,
          document.body
        )
      })()}
      {selectedInvoice && (() => {
        const { grandTotal } = calculateInvoiceTotals(selectedInvoice)
        const amounts = getInvoiceAmounts(selectedInvoice, grandTotal)
        return (
          <div className="purchase-modal-backdrop invoice-payment-backdrop" onMouseDown={event => { if (event.target === event.currentTarget && !savingPayment) setSelectedInvoice(null) }}>
            <form className="purchase-modal purchase-payment-modal" onSubmit={handleRecordPayment} role="dialog" aria-modal="true" aria-labelledby="invoice-payment-title">
              <header className="purchase-modal-header">
                <div><span className="purchases-eyebrow">CUSTOMER PAYMENT</span><h2 id="invoice-payment-title">{amounts.balance > 0 ? 'Record payment' : 'Payment history'}</h2><p>{selectedInvoice.invoiceNumber} · {selectedInvoice.client?.name || 'Customer'}</p></div>
                <button type="button" className="purchase-modal-close" aria-label="Close payment history" disabled={savingPayment} onClick={() => setSelectedInvoice(null)}>×</button>
              </header>
              <div className="purchase-modal-content">
                <div className="purchase-payment-summary">
                  <div><span>Invoice total</span><strong>{formatINR(grandTotal)}</strong></div>
                  <div><span>Paid</span><strong>{formatINR(amounts.paid)}</strong></div>
                  <div><span>Balance due</span><strong className={amounts.balance > 0 ? 'purchases-due-value' : 'purchases-itc-value'}>{formatINR(amounts.balance)}</strong></div>
                </div>
                <section className="purchase-form-section">
                  <div className="purchase-section-title"><span>01</span><div><h3>Payment history</h3><p>Payments recorded against this invoice in Invoxa.</p></div></div>
                  <div className="purchase-payment-history">
                    {(selectedInvoice.legacyPaidAmount > 0 || (String(selectedInvoice.status || '').toLowerCase() === 'paid' && !(selectedInvoice.payments || []).length)) && <article><div><strong>Previously marked as paid</strong><small>Imported from the earlier invoice record</small></div><span>{formatINR(selectedInvoice.legacyPaidAmount || amounts.paid)}</span></article>}
                    {(selectedInvoice.payments || []).map(payment => <article key={payment.id}><div><strong>{formatPaymentDate(payment.date)} · {payment.method || 'Payment'}</strong><small>{payment.reference || payment.notes || 'No reference added'}</small></div><span>{formatINR(payment.amount)}</span></article>)}
                    {!selectedInvoice.legacyPaidAmount && !(String(selectedInvoice.status || '').toLowerCase() === 'paid' && !(selectedInvoice.payments || []).length) && !(selectedInvoice.payments || []).length && <p className="empty-row">No payments recorded yet.</p>}
                  </div>
                </section>
                {amounts.balance > 0 && <section className="purchase-form-section">
                  <div className="purchase-section-title"><span>02</span><div><h3>Add a payment</h3><p>This records a payment received; Invoxa does not transfer money.</p></div></div>
                  <div className="purchase-form-grid">
                    <label className="purchase-field">Amount received (₹) *<input type="number" min="0.01" max={amounts.balance} step="0.01" required value={paymentForm.amount} onChange={event => setPaymentForm(current => ({ ...current, amount: event.target.value }))} /></label>
                    <label className="purchase-field">Payment date<input type="date" required value={paymentForm.date} onChange={event => setPaymentForm(current => ({ ...current, date: event.target.value }))} /></label>
                    <label className="purchase-field">Payment method<select value={paymentForm.method} onChange={event => setPaymentForm(current => ({ ...current, method: event.target.value }))}><option>Bank Transfer</option><option>UPI</option><option>Cash</option><option>Cheque</option><option>Card</option><option>Other</option></select></label>
                    <label className="purchase-field">Reference number<input value={paymentForm.reference} onChange={event => setPaymentForm(current => ({ ...current, reference: event.target.value }))} placeholder="Optional transaction or cheque number" /></label>
                    <label className="purchase-field purchase-field-wide">Notes<input value={paymentForm.notes} onChange={event => setPaymentForm(current => ({ ...current, notes: event.target.value }))} placeholder="Optional payment note" /></label>
                  </div>
                  {paymentError && <p className="purchase-form-error" role="alert">{paymentError}</p>}
                </section>}
              </div>
              <footer className="purchase-modal-footer"><button type="button" className="btn-secondary-action" disabled={savingPayment} onClick={() => setSelectedInvoice(null)}>Close</button>{amounts.balance > 0 && <button type="submit" className="btn-primary-action" disabled={savingPayment}>{savingPayment ? 'Saving…' : 'Save payment'}</button>}</footer>
            </form>
          </div>
        )
      })()}
    </div>
  )
}
