import React, { useState, useEffect } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { invoxaInvoiceToEngineTemplate, render, renderA4, LAYOUTS, INVOICE_RENDER_VERSION } from '../utils/engineRenderer'
import { calculateInvoiceTotals, formatINR } from '../utils/calculations'
import { numberToIndianWords } from '../utils/numberToWords'
import { loadHtml2Pdf } from '../utils/pdfGenerator'
import { sanitizeInvoiceHtml } from '../utils/sanitizeInvoiceHtml'
import Icon from './ui/Icon'
import '../templateEngine.css'

export default function InvoicePreview({ invoice, previewRef, printableId = 'printable-invoice', isPrintOnly = false, isReadOnly = false, isLiveEditing = false, isPro = false, onUpgrade, onLayoutChange, onThemeChange, highlightSection = '', highlightItemIndex = null, hideToolbar = false }) {
  const [selectedLayout, setSelectedLayout] = useState(invoice?.layout || 'classic')
  const [paperTexture, setPaperTexture] = useState('white')
  const [stampActive, setStampActive] = useState('brand')
  const [isPdfDownloading, setIsPdfDownloading] = useState(false)
  const [isDirectEditable, setIsDirectEditable] = useState(true)
  const [todayValue] = useState(() => {
    const today = new Date()
    today.setMinutes(today.getMinutes() - today.getTimezoneOffset())
    return today.toISOString().slice(0, 10)
  })

  const handleLayoutChange = (layout) => {
    setSelectedLayout(layout)
    onLayoutChange?.(layout)
  }

  useEffect(() => {
    if (invoice?.layout) {
      setSelectedLayout(invoice.layout)
    }
  }, [invoice?.layout])

  if (!invoice) return null
  const totals = calculateInvoiceTotals(invoice)
  const customerCreditApplied = Math.min(Math.max(0, Number(invoice.customerCreditApplied) || 0), totals.grandTotal)
  const amountPayable = Math.max(0, totals.grandTotal - customerCreditApplied)
  const recordedPayments = (invoice.payments || []).reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0)
  const legacyPaidAmount = invoice.legacyPaidAmount !== undefined
    ? Number(invoice.legacyPaidAmount) || 0
    : String(invoice.status || '').toLowerCase() === 'paid' && !(invoice.payments || []).length ? amountPayable : 0
  const amountPaid = Math.min(amountPayable, Math.max(0, recordedPayments + legacyPaidAmount))
  const invoiceBalanceDue = Math.max(0, amountPayable - amountPaid)
  const documentType = ['quotation', 'quote', 'estimate'].includes(invoice.docType) ? 'quote' : 'invoice'
  const documentTypeLabel = documentType === 'quote' ? 'Quotation' : 'Tax Invoice'
  const isQuotation = documentType === 'quote'
  const displayInvoiceStatus = isQuotation
    ? (invoice.status || 'Draft')
    : totals.grandTotal <= 0.009
      ? 'Unpaid'
      : invoiceBalanceDue <= 0.009
        ? 'Paid'
        : invoice.dueDate && invoice.dueDate < todayValue
          ? 'Overdue'
          : amountPaid > 0 ? 'Partially paid' : 'Unpaid'
  const displayInvoiceStatusKey = String(displayInvoiceStatus).toLowerCase()
  const paymentStatusClass = ['paid', 'partially paid', 'overdue'].includes(displayInvoiceStatusKey)
    ? `status-${displayInvoiceStatusKey.replace(/\s+/g, '-')}`
    : 'status-unpaid'

  // Direct PDF Download with html2pdf
  const handleDownloadPdf = async () => {
    setIsPdfDownloading(true)
    const element = document.getElementById('printable-invoice')
    if (!element) {
      window.print()
      setIsPdfDownloading(false)
      return
    }

    const previewHighlight = element.getAttribute('data-preview-highlight')
    element.removeAttribute('data-preview-highlight')
    try {
      const html2pdf = await loadHtml2Pdf()
      await html2pdf().set({
        margin: 0,
        filename: `${(invoice.seller?.name || 'Invoice').replace(/\s+/g, '_')}_${invoice.invoiceNumber || 'INV'}.pdf`,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff' },
        jsPDF: selectedLayout === 'thermal'
          ? { unit: 'px', format: [300, 1100] }
          : selectedLayout === 'phone'
          ? { unit: 'px', format: [390, 1100] }
          : { unit: 'mm', format: 'a4' }
      }).from(element).save()
    } catch (error) {
      console.warn('Invoice PDF download failed; opening the print dialog instead.', error)
      window.print()
    } finally {
      if (previewHighlight) element.setAttribute('data-preview-highlight', previewHighlight)
      setIsPdfDownloading(false)
    }
  }

  // Convert Invoxa invoice object to engine template using current selectedLayout
  const engineTemplate = invoxaInvoiceToEngineTemplate({
    ...invoice,
    layout: selectedLayout,
    artStyle: selectedLayout === 'classic' || selectedLayout === 'receipt' || selectedLayout === 'thermal' ? 'none' : invoice.artStyle
  })

  // Render modern HTML based on layout
  const renderEngineHtml = () => {
    // Reuse the saved invoice render until a form edit clears it.
    const hasQuotationTitle = !isQuotation || /\bquotation\b/i.test(invoice.renderedHtml || '')
    if (invoice?.renderedHtml && invoice.renderedHtmlVersion >= INVOICE_RENDER_VERSION && hasQuotationTitle && (selectedLayout === invoice.layout || !selectedLayout)) {
      return invoice.renderedHtml
    }

    const hidden = invoice?.hiddenSections || {}
    const opts = {
      l: selectedLayout,
      out: selectedLayout === 'phone' ? 'phone' : selectedLayout === 'thermal' ? 'thermal' : 'a4',
      paper: paperTexture,
      stamp: hidden.branding ? 'off' : (invoice.stampStyle !== undefined ? invoice.stampStyle : stampActive),
      sig: hidden.branding ? 'none' : (invoice.sigType || 'script'),
      sigImg: hidden.branding ? null : (invoice.sigImgData || null),
      logoImg: hidden.branding ? null : (invoice.logoImgUrl || null),
      qrImg: hidden.bankUpi ? null : (invoice.paymentDetails?.upiQrUrl || invoice.upiQrUrl || null),
      reviewQrImg: invoice.reviewQrUrl || null,
      showUpiQrPlaceholder: isLiveEditing && !isPrintOnly && !isReadOnly && !hidden.bankUpi,
      showReviewQrPlaceholder: isLiveEditing && !isPrintOnly && !isReadOnly && !hidden.bankUpi,
      msg: invoice.reviewQrUrl ? 'review' : 'none',
      msgText: 'Loved our work? Scan to rate us on Google',
      status: displayInvoiceStatusKey === 'paid'
        ? 'paid'
        : displayInvoiceStatusKey === 'partially paid'
          ? 'part'
          : displayInvoiceStatusKey === 'overdue'
            ? 'overdue'
            : displayInvoiceStatusKey === 'draft' ? 'draft' : displayInvoiceStatusKey === 'unpaid' ? 'unpaid' : 'sent',
      paidAmount: amountPaid,
      balanceDue: invoiceBalanceDue,
      highlightItemIndex: highlightSection === 'items' ? highlightItemIndex : null,
      seal: hidden.branding ? false : (invoice.verifiedSeal !== undefined ? invoice.verifiedSeal : true)
    }
    return render(engineTemplate, opts)
  }

  const renderPhotoCloneInvoiceHtml = () => {
    const hasQuotationTitle = !isQuotation || /\bquotation\b/i.test(invoice.renderedHtml || '')
    if (invoice?.renderedHtml && invoice.renderedHtmlVersion >= INVOICE_RENDER_VERSION && hasQuotationTitle && selectedLayout === invoice.layout) {
      return invoice.renderedHtml
    }
    return renderA4(engineTemplate, { l: 'classic', out: 'a4', paper: paperTexture, stamp: stampActive, status: displayInvoiceStatusKey === 'paid' ? 'paid' : displayInvoiceStatusKey === 'partially paid' ? 'part' : displayInvoiceStatusKey === 'overdue' ? 'overdue' : displayInvoiceStatusKey === 'draft' ? 'draft' : displayInvoiceStatusKey === 'unpaid' ? 'unpaid' : 'sent', highlightItemIndex: highlightSection === 'items' ? highlightItemIndex : null, seal: true, msg: invoice.reviewQrUrl ? 'review' : 'none', reviewQrImg: invoice.reviewQrUrl || null, showUpiQrPlaceholder: showQrGuides, showReviewQrPlaceholder: showQrGuides })
  }

  const hasProductLines = (invoice.items || []).some(item => item.itemType !== 'service')
  const allServiceLines = (invoice.items || []).length > 0 && !hasProductLines
  const lineDescriptionHeading = allServiceLines ? 'Service Description' : hasProductLines && invoice.items?.some(item => item.itemType === 'service') ? 'Product / Service' : 'Product Description'
  const invoiceBadgeClass = isQuotation ? 'status-quotation' : paymentStatusClass
  const documentStatusLabel = String(displayInvoiceStatus || 'Unpaid').toUpperCase()
  const paymentDetails = invoice.paymentDetails || {}
  const upiId = paymentDetails.upiId || invoice.seller?.upiId || ''
  const upiQrUrl = paymentDetails.upiQrUrl || invoice.upiQrUrl || ''
  const hasUpiDetails = Boolean(upiId || upiQrUrl)
  const bankDetails = [
    ['Bank', paymentDetails.bankName],
    ['A/C No', paymentDetails.accountNumber],
    ['IFSC', paymentDetails.ifsc],
    ['Branch', paymentDetails.branch]
  ].filter(([, value]) => Boolean(value))
  const hasPaymentDetails = bankDetails.length > 0 || hasUpiDetails
  const showQrGuides = isLiveEditing && !isPrintOnly && !isReadOnly && !invoice.hiddenSections?.bankUpi
  const themeClass = `theme-${invoice.theme || 'emerald'}`
  const freePlanWatermark = null

  return (
    <div className="invoice-preview-wrapper" ref={previewRef}>
      {/* Design Engine Toolbar (hidden when in print-only mode) */}
      {!isPrintOnly && !isReadOnly && !hideToolbar && (
      <>
      <div className="preview-engine-toolbar no-print" style={{
        background: '#f8fafc',
        border: '1px solid #e2e8f0',
        borderRadius: 10,
        padding: '10px 14px',
        marginBottom: 16,
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span style={{ fontSize: '0.8rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
             Design Layout:
          </span>
          <select
            className="form-input"
            style={{ width: 'auto', padding: '5px 10px', fontSize: '0.85rem' }}
            value={selectedLayout}
            onChange={(e) => handleLayoutChange(e.target.value)}
          >
            <optgroup label="Physical & Traditional Formats">
              <option value="classic"> Traditional Indian GST Bill (Boxed Grid)</option>
              <option value="receipt"> Retail Store Cash Memo / Receipt</option>
              <option value="thermal"> 80mm Thermal Slip</option>
              {invoice?.originalPhotoUrl && (
                <option value="photo-clone"> Original Photo + Digital Copy</option>
              )}
            </optgroup>
            <optgroup label="Modern Engine Layouts">
              {LAYOUTS.map(([id, name]) => (
                <option key={id} value={id}>{name} Layout</option>
              ))}
            </optgroup>
            <optgroup label="Special Formats">
              <option value="phone"> Mobile Phone View</option>
              <option value="classic-invoxa"> Invoxa Classic</option>
            </optgroup>
          </select>

          {onThemeChange && (
            <select
              className="form-input"
              aria-label="Theme color"
              title="Theme Color"
              style={{ width: 'auto', padding: '5px 8px', fontSize: '0.8rem' }}
              value={invoice?.theme || 'emerald'}
              onChange={(e) => onThemeChange(e.target.value)}
            >
              <option value="emerald">Emerald</option>
              <option value="navy">Navy</option>
              <option value="charcoal">Mono</option>
            </select>
          )}

          {selectedLayout !== 'classic-invoxa' && (
            <>
              <select
                className="form-input"
                style={{ width: 'auto', padding: '5px 10px', fontSize: '0.85rem' }}
                value={paperTexture}
                onChange={(e) => setPaperTexture(e.target.value)}
              >
                <option value="white">Paper: White</option>
                <option value="cream">Paper: Cream</option>
                <option value="kraft">Paper: Kraft Texture</option>
                <option value="linen">Paper: Linen Texture</option>
                <option value="dotted">Paper: Dotted Grid</option>
              </select>

              <select
                className="form-input"
                style={{ width: 'auto', padding: '5px 10px', fontSize: '0.85rem' }}
                value={stampActive}
                onChange={(e) => setStampActive(e.target.value)}
              >
                <option value="brand">Seal: Brand Color</option>
                <option value="#1E3A8A">Seal: Blue Ink</option>
                <option value="#B91C1C">Seal: Red Ink</option>
                <option value="off">Seal: None</option>
              </select>
            </>
          )}

          <button
            type="button"
            className="row-action-btn"
            onClick={() => setIsDirectEditable(!isDirectEditable)}
            style={isDirectEditable ? { background: '#EEF2FF', color: '#4F46E5', borderColor: '#C7D2FE' } : undefined}
            title={isDirectEditable ? 'Direct Edit: ON (click to lock)' : 'View Only (click to enable direct edit)'}
            aria-label={isDirectEditable ? 'Direct Edit ON' : 'View Only'}
          >
            <Icon name={isDirectEditable ? 'edit' : 'fileText'} size={15} />
          </button>
        </div>

        <div className="invoice-preview-toolbar-actions">
        <button
          type="button"
          className="btn-primary-action"
          style={{ width: 34, height: 32, minHeight: 32, padding: 0 }}
          onClick={handleDownloadPdf}
          disabled={isPdfDownloading}
          title={isPdfDownloading ? 'Saving PDF…' : 'Download PDF'}
          aria-label="Download PDF"
        >
          <Icon name={isPdfDownloading ? 'clock' : 'download'} size={15} />
        </button>
        </div>
      </div>

      {isDirectEditable && (
        <div className="no-print invoice-direct-edit-hint" style={{
          background: '#EEF2FF',
          border: '1px solid #C7D2FE',
          color: '#3730A3',
          borderRadius: 8,
          padding: '6px 12px',
          fontSize: '0.78rem',
          fontWeight: 500,
          marginBottom: 10,
          display: 'flex',
          alignItems: 'center',
          gap: 6
        }}>
          <Icon name="edit" size={14} />
          <span>Click any text on the invoice below to edit directly.</span>
        </div>
      )}
      </>
      )}

      {/* Render Selected View */}
      {selectedLayout === 'photo-clone' && invoice?.originalPhotoUrl ? (
        <div
          id={printableId}
          className=""
          data-preview-highlight={highlightSection || undefined}
          data-preview-item-index={highlightSection === 'items' && highlightItemIndex !== null ? highlightItemIndex : undefined}
          style={{ position: 'relative', width: '100%', maxWidth: 840, margin: '0 auto', background: '#fff', borderRadius: 8, padding: 16, border: '1px solid #cbd5e1' }}
        >
          <div style={{ marginBottom: 20, textAlign: 'center', borderBottom: '2px solid #e2e8f0', paddingBottom: 16 }}>
            <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#475569', textTransform: 'uppercase', letterSpacing: '0.05em', display: 'block', marginBottom: 8 }}>
               Original Uploaded Bill Photo:
            </span>
            <img
              src={invoice.originalPhotoUrl}
              alt="Original Bill Photo"
              style={{ maxHeight: 380, maxWidth: '100%', borderRadius: 8, border: '1px solid #cbd5e1', boxShadow: '0 4px 12px rgba(0,0,0,0.08)' }}
            />
          </div>
          <div style={{ textAlign: 'center', marginBottom: 12 }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 700, color: '#4F46E5', textTransform: 'uppercase' }}>
              <Icon name="checkCircle" size={16} /> {isQuotation ? 'Quotation Preview' : 'Digitized Tax Invoice (Exact Matching Items & Calculations)'}
            </span>
          </div>
          <div className="invoice-preview-document-with-upgrade">
            <div
              className="inv"
              data-preview-highlight={highlightSection || undefined}
              data-preview-item-index={highlightSection === 'items' && highlightItemIndex !== null ? highlightItemIndex : undefined}
              contentEditable={isDirectEditable && !isReadOnly}
              suppressContentEditableWarning={true}
              style={{ width: '100%', outline: (isDirectEditable && !isReadOnly) ? '1.5px dashed #86efac' : 'none', borderRadius: 6 }}
              dangerouslySetInnerHTML={{ __html: sanitizeInvoiceHtml(renderPhotoCloneInvoiceHtml()) }}
            />
            {freePlanWatermark}
          </div>
        </div>
      ) : selectedLayout !== 'classic-invoxa' ? (
        <div
          id={printableId}
          className="inv"
          data-preview-highlight={highlightSection || undefined}
          data-preview-item-index={highlightSection === 'items' && highlightItemIndex !== null ? highlightItemIndex : undefined}
          contentEditable={isDirectEditable && !isPrintOnly && !isReadOnly}
          suppressContentEditableWarning={true}
          style={{
            width: '100%',
            maxWidth: selectedLayout === 'thermal' ? 300 : selectedLayout === 'phone' ? 340 : 800,
            margin: '0 auto',
            outline: (isDirectEditable && !isPrintOnly && !isReadOnly) ? '1.5px dashed #86efac' : 'none',
            borderRadius: 6,
            position: 'relative'
          }}
        >
          <div dangerouslySetInnerHTML={{ __html: sanitizeInvoiceHtml(renderEngineHtml()) }} />
          {freePlanWatermark}
        </div>
      ) : invoice.manualPreviewHtml ? (
        <div
          className={'invoice-document ' + themeClass}
          id={printableId}
          contentEditable={isDirectEditable && !isReadOnly}
          suppressContentEditableWarning={true}
          style={{ outline: (isDirectEditable && !isReadOnly) ? '1.5px dashed #86efac' : 'none', borderRadius: 6, position: 'relative' }}
        >
          <div data-manual-preview-content dangerouslySetInnerHTML={{ __html: sanitizeInvoiceHtml(invoice.manualPreviewHtml) }} />
          {freePlanWatermark}
        </div>
      ) : (
        /* Classic Invoxa View */
        <div
          className={`invoice-document ${themeClass}`}
          id={printableId}
          data-preview-highlight={highlightSection || undefined}
          data-preview-item-index={highlightSection === 'items' && highlightItemIndex !== null ? highlightItemIndex : undefined}
          contentEditable={isDirectEditable && !isReadOnly}
          suppressContentEditableWarning={true}
          style={{ outline: (isDirectEditable && !isReadOnly) ? '1.5px dashed #86efac' : 'none', borderRadius: 6, position: 'relative' }}
        >
          <div className="doc-header">
            <div className="doc-seller">
              <div className="doc-brand">
                {invoice.logoImgUrl ? (
                  <img className="doc-logo-image" src={invoice.logoImgUrl} alt={`${invoice.seller?.name || 'Business'} logo`} />
                ) : (
                  <span className="doc-logo-badge">I</span>
                )}
                {!invoice.logoImgUrl && <h2>{invoice.seller?.name || 'Your Business'}</h2>}
              </div>
              <p className="doc-seller-address">{invoice.seller?.address}, {invoice.seller?.city}, {invoice.seller?.state} - {invoice.seller?.pincode}</p>
              <div className="doc-seller-tax-ids">
                <span><strong>GSTIN:</strong> {invoice.seller?.gstin || 'N/A'}</span>
                <span><strong>PAN:</strong> {invoice.seller?.pan || 'N/A'}</span>
              </div>
              <div className="doc-seller-contact">
                <span>Email: {invoice.seller?.email}</span>
                <span>Phone: {invoice.seller?.phone}</span>
              </div>
            </div>

            <div className="doc-meta">
              <div className="doc-type-title">{documentTypeLabel.toUpperCase()}</div>
              <div className={`doc-status-badge ${invoiceBadgeClass}`}>
                {documentStatusLabel}
              </div>
              <table className="doc-meta-table">
                <tbody>
                  <tr>
                    <td><strong>{documentType === 'invoice' ? 'Invoice No' : 'Quotation No'}:</strong></td>
                    <td>{invoice.invoiceNumber || invoice.quoteNumber}</td>
                  </tr>
                  <tr>
                    <td><strong>{documentType === 'invoice' ? 'Invoice Date' : 'Quotation Date'}:</strong></td>
                    <td>{invoice.invoiceDate || invoice.quoteDate}</td>
                  </tr>
                  <tr>
                    <td><strong>{documentType === 'invoice' ? 'Due Date' : 'Valid Until'}:</strong></td>
                    <td>{documentType === 'invoice' ? invoice.dueDate : invoice.validUntil || invoice.dueDate}</td>
                  </tr>
                  <tr>
                    <td><strong>Place of Supply:</strong></td>
                    <td>{invoice.client?.state || invoice.seller?.state || 'Maharashtra'}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div className="doc-divider"></div>

          <div className="doc-billing-grid">
            <div className="doc-bill-box">
              <span className="doc-box-title">{isQuotation ? 'QUOTATION PREPARED FOR:' : 'BILLED TO (BUYER):'}</span>
              <h3 className="doc-client-name">{invoice.client?.name || 'Customer Name'}</h3>
              <p className="doc-client-address">{invoice.client?.address || 'Address Line'}</p>
              <p>{invoice.client?.city}, {invoice.client?.state} {invoice.client?.pincode ? `- ${invoice.client.pincode}` : ''}</p>
              <div className="doc-client-extra">
                <p><strong>GSTIN:</strong> {invoice.client?.gstin || 'Unregistered'}</p>
                {invoice.client?.phone && <p><strong>Phone:</strong> {invoice.client.phone}</p>}
                {invoice.client?.email && <p><strong>Email:</strong> {invoice.client.email}</p>}
              </div>
            </div>

            {(hasPaymentDetails || showQrGuides) && (
              <div className="doc-payment-summary-box">
                <span className="doc-box-title">PAYMENT DETAILS:</span>
                <div className="doc-bank-info">
                  {bankDetails.map(([label, value]) => <p key={label}><strong>{label}:</strong> {value}</p>)}
                  {upiId && <p><strong>UPI ID:</strong> {upiId}</p>}
                  <div className="doc-payment-qr-list">
                    {hasUpiDetails ? (
                      <div className="doc-payment-qr">
                        <div className="qr-box">
                          {upiQrUrl
                            ? <img src={upiQrUrl} alt="UPI payment QR" />
                            : <QRCodeSVG value={`upi://pay?pa=${encodeURIComponent(upiId)}&pn=${encodeURIComponent(invoice.seller?.name || 'Business')}&am=${invoiceBalanceDue.toFixed(2)}&cu=INR&tn=Invoice%20${encodeURIComponent(invoice.invoiceNumber || 'INV')}`} size={48} level="M" />}
                        </div>
                        <div className="qr-info"><small>UPI payment QR</small><strong>Scan to pay</strong></div>
                      </div>
                    ) : showQrGuides && (
                      <div className="doc-payment-qr">
                        <span className="invoice-qr-placeholder"><span>QR</span><small>UPI</small></span>
                        <div className="qr-info"><small>UPI payment QR</small><strong>Upload in Fill Details</strong></div>
                      </div>
                    )}
                    {invoice.reviewQrUrl ? (
                      <div className="doc-payment-qr">
                        <div className="qr-box"><img src={invoice.reviewQrUrl} alt="Rate us QR" /></div>
                        <div className="qr-info"><small>Rate us QR</small><strong>Scan to leave a review</strong></div>
                      </div>
                    ) : showQrGuides && (
                      <div className="doc-payment-qr">
                        <span className="invoice-qr-placeholder"><span>QR</span><small>Rate us</small></span>
                        <div className="qr-info"><small>Rate us QR</small><strong>Upload in Fill Details</strong></div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>

          <table className="doc-items-table">
            <thead>
              <tr>
                <th style={{ width: '5%' }}>#</th>
                <th style={{ width: hasProductLines ? '45%' : '42%' }}>{lineDescriptionHeading}</th>
                <th style={{ width: hasProductLines ? '12%' : '15%' }}>{allServiceLines ? 'SAC' : 'HSN/SAC'}</th>
                {hasProductLines && <th style={{ width: '8%', textAlign: 'center' }}>Qty</th>}
                <th style={{ width: hasProductLines ? '15%' : '18%', textAlign: 'right' }}>Rate (₹)</th>
                <th style={{ width: hasProductLines ? '15%' : '20%', textAlign: 'right' }}>Amount (₹)</th>
              </tr>
            </thead>
            <tbody>
              {invoice.items?.map((item, index) => {
                const isService = item.itemType === 'service'
                const qty = parseFloat(item.quantity) || 0
                const rate = parseFloat(item.rate) || 0
                const lineTotal = isService ? rate : qty * rate

                return (
                  <tr key={item.id || index} className={highlightSection === 'items' && highlightItemIndex === index ? 'invoice-preview-highlight-row' : undefined}>
                    <td style={{ textAlign: 'center' }}>{index + 1}</td>
                    <td>
                      <strong>{item.description}</strong>
                      {item.taxRate ? <span className="item-tax-tag">GST: {item.taxRate}%</span> : null}
                    </td>
                    <td className="doc-mono">{item.hsnSac || '—'}</td>
                    {hasProductLines && <td style={{ textAlign: 'center' }}>{isService ? '—' : qty}</td>}
                    <td style={{ textAlign: 'right' }}>{formatINR(rate)}</td>
                    <td style={{ textAlign: 'right' }}><strong>{formatINR(lineTotal)}</strong></td>
                  </tr>
                )
              })}
            </tbody>
          </table>

          <div className="doc-totals-section">
            <div className="doc-words-and-notes">
              <div className="doc-amount-words">
                <span className="doc-box-title">{isQuotation ? 'QUOTATION TOTAL IN WORDS:' : customerCreditApplied > 0 ? 'BALANCE DUE IN WORDS:' : 'AMOUNT IN WORDS:'}</span>
              <p>{numberToIndianWords(!isQuotation && (amountPaid > 0 || customerCreditApplied > 0) ? invoiceBalanceDue : totals.grandTotal)}</p>
              </div>

              {invoice.notes && (
                <div className="doc-notes-box">
                  <span className="doc-box-title">NOTES:</span>
                  <p>{invoice.notes}</p>
                </div>
              )}

              {invoice.terms && (
                <div className="doc-terms-box">
                  <span className="doc-box-title">TERMS &amp; CONDITIONS:</span>
                  <p>{invoice.terms}</p>
                </div>
              )}
            </div>

            <div className="doc-breakdown-card">
              <div className="breakdown-row">
                <span>Subtotal:</span>
                <span>{formatINR(totals.subtotal)}</span>
              </div>

              {totals.discountAmount > 0 && (
                <div className="breakdown-row discount">
                  <span>Discount ({invoice.discountRate}%):</span>
                  <span>- {formatINR(totals.discountAmount)}</span>
                </div>
              )}

              <div className="breakdown-row">
                <span>Taxable Amount:</span>
                <span>{formatINR(totals.taxableAmount)}</span>
              </div>

              {totals.isInterState ? (
                <div className="breakdown-row tax">
                  <span>Integrated GST (IGST):</span>
                  <span>{formatINR(totals.igst)}</span>
                </div>
              ) : (
                <>
                  <div className="breakdown-row tax">
                    <span>Central GST (CGST):</span>
                    <span>{formatINR(totals.cgst)}</span>
                  </div>
                  <div className="breakdown-row tax">
                    <span>State GST (SGST):</span>
                    <span>{formatINR(totals.sgst)}</span>
                  </div>
                </>
              )}

              {invoice.rcm && !isQuotation && (
                <div className="breakdown-row tax">
                  <span>Reverse charge applies. GST is payable by the recipient and excluded from the invoice amount.</span>
                </div>
              )}

              <div className="breakdown-divider"></div>

              {!isQuotation && customerCreditApplied > 0 && <div className="breakdown-row discount"><span>Customer credit applied:</span><span>- {formatINR(customerCreditApplied)}</span></div>}
              {!isQuotation && amountPaid > 0 && <div className="breakdown-row discount"><span>Payment received:</span><span>- {formatINR(amountPaid)}</span></div>}
              <div className="breakdown-row grand-total">
                <span>{isQuotation ? 'Quotation Total:' : amountPaid > 0 || customerCreditApplied > 0 ? 'Balance Due:' : 'Total Payable:'}</span>
                <span>{formatINR(isQuotation ? totals.grandTotal : invoiceBalanceDue)}</span>
              </div>
            </div>
          </div>

          <div className="doc-footer-row">
            <div className="doc-signatory">
              <p>For <strong>{invoice.seller?.name || 'Invoxa Enterprise'}</strong></p>
              <div className="signature-space">
                <div className="signature-mark">
                  {(invoice.sigType || 'script') === 'drawn' && invoice.sigImgData ? (
                    <img src={invoice.sigImgData} alt="Authorized signature" />
                  ) : (invoice.sigType || 'script') !== 'none' ? (
                    <span>{invoice.seller?.authorizedSignatory || invoice.seller?.name || 'Authorized Signatory'}</span>
                  ) : null}
                </div>
                {(invoice.sigType || 'script') !== 'none' && <small className="sign-seal">AUTHORIZED SIGNATORY</small>}
              </div>
            </div>
          </div>

          <div className="doc-bottom-note">
            {isQuotation
              ? `This quotation is valid until ${invoice.validUntil || invoice.dueDate || 'the date shown above'}. It is not a tax invoice.`
              : 'This is a computer-generated tax invoice verified under GST compliance.'}
          </div>
          {freePlanWatermark}
        </div>
      )}
    </div>
  )
}
