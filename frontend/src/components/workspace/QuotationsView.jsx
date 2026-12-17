import React, { useState } from 'react'
import { createPortal } from 'react-dom'
import { calculateInvoiceTotals, formatINR } from '../../utils/calculations'
import Icon from '../ui/Icon'
import ActionMenu from '../ui/ActionMenu'
import InvoicePreview from '../InvoicePreview'

export default function QuotationsView({
  quotations,
  onNewQuotation,
  onEditQuotation,
  onDeleteQuotation,
  onConvertQuoteToInvoice,
  onPrintQuotation,
  searchQuery = ''
}) {
  const [filter, setFilter] = useState('all')
  const [previewQuote, setPreviewQuote] = useState(null)

  const totals = quotations.reduce(
    (acc, q) => {
      const { grandTotal } = calculateInvoiceTotals(q)
      acc.totalValue += grandTotal
      if (q.status === 'Converted') {
        acc.convertedCount += 1
      } else {
        acc.openValue += grandTotal
        acc.openCount += 1
      }
      return acc
    },
    { totalValue: 0, openValue: 0, openCount: 0, convertedCount: 0 }
  )

  const filteredQuotes = quotations.filter((q) => {
    const matchesFilter =
      filter === 'all' ||
      (filter === 'open' && q.status !== 'Converted') ||
      (filter === 'converted' && q.status === 'Converted')

    const search = searchQuery.toLowerCase().trim()
    const matchesSearch =
      !search ||
      String(q.quoteNumber || '').toLowerCase().includes(search) ||
      String(q.client?.name || '').toLowerCase().includes(search) ||
      String(q.client?.city || '').toLowerCase().includes(search)

    return matchesFilter && matchesSearch
  })

  const handleWhatsAppQuote = (q) => {
    const { grandTotal } = calculateInvoiceTotals(q)
    const clientName = q.client?.name || 'Customer'
    const sellerName = q.seller?.name || 'Krishna Enterprises'
    const quoteNo = q.quoteNumber
    const documentTypeLabel = 'Quotation'

    const message = `Dear ${clientName},\n\nThank you for your interest! Here is ${documentTypeLabel} ${quoteNo} for ${formatINR(grandTotal)} from ${sellerName}.\n\nValid Until: ${q.validUntil}\nStatus: ${q.status || 'Draft'}\n\nPlease reply to confirm or ask any questions.\n\nBest regards,\n${sellerName}`
    const url = `https://wa.me/?text=${encodeURIComponent(message)}`
    window.open(url, '_blank')
  }

  const conversionRate = quotations.length > 0 ? Math.round((totals.convertedCount / quotations.length) * 100) : 0

  return (
    <div className="workspace-view-container quotations-dashboard">
      {/* Pipeline Funnel Banner */}
      <div className="quote-pipeline-banner">
        <div className="quote-pipeline-main">
          <div className="quote-pipeline-copy">
            <span className="quote-eyebrow">Sales Pipeline</span>
            <h3>Quotations &amp; Estimates</h3>
            <p>{quotations.length} total quotes · {totals.openCount} open ({formatINR(totals.openValue)})</p>
          </div>
          <button className="primary-create-btn" onClick={onNewQuotation}>
            + New Quote
          </button>
        </div>

        <div className="quote-funnel-strip">
          <div className="quote-funnel-stat">
            <span>Pipeline Value</span>
            <strong>{formatINR(totals.totalValue)}</strong>
          </div>
          <div className="quote-funnel-meter">
            <div className="quote-funnel-meter-head">
              <span>Conversion Rate</span>
              <strong>{conversionRate}% ({totals.convertedCount}/{quotations.length})</strong>
            </div>
            <div className="quote-funnel-track">
              <div className="quote-funnel-fill" style={{ width: `${conversionRate}%` }} />
            </div>
          </div>
          <div className="quote-funnel-stat">
            <span>Open Pending</span>
            <strong>{formatINR(totals.openValue)}</strong>
          </div>
        </div>
      </div>

      {/* Controls & Filter Bar */}
      <div className="table-controls-bar">
        <div className="tab-filters">
          <button
            className={`filter-btn ${filter === 'all' ? 'active' : ''}`}
            onClick={() => setFilter('all')}
          >
            All ({quotations.length})
          </button>
          <button
            className={`filter-btn ${filter === 'open' ? 'active' : ''}`}
            onClick={() => setFilter('open')}
          >
            Open ({totals.openCount})
          </button>
          <button
            className={`filter-btn ${filter === 'converted' ? 'active' : ''}`}
            onClick={() => setFilter('converted')}
          >
            Converted ({totals.convertedCount})
          </button>
        </div>
      </div>

      {/* Quotes Table */}
      {filteredQuotes.length === 0 ? (
        <div className="swipe-empty-state">
          <div className="empty-illustration"><Icon name="fileCheck" size={28} /></div>
          <h3>No quotations yet</h3>
          <p>Create a quote, share it on WhatsApp, or convert it to an invoice in one click.</p>
          <button className="swipe-cta-btn" onClick={onNewQuotation}>
            + New Quote
          </button>
        </div>
      ) : (
        <>
          {/* Mobile Card View (visible on <= 768px) */}
          <div className="mobile-invoice-cards">
            {filteredQuotes.map((q) => {
              const { grandTotal, totalTax } = calculateInvoiceTotals(q)
              const isConverted = q.status === 'Converted'

              return (
                <div key={`mq_${q.id}`} className="mobile-inv-card" onClick={() => setPreviewQuote(q)}>
                  <div className="mic-header">
                    <div className="mic-doc-info">
                      <strong className="mic-num quote-num">{q.quoteNumber}</strong>
                      <span className="badge-type-pill">Quotation</span>
                    </div>
                    <span className={`status-pill ${isConverted ? 'converted' : 'draft'}`}>
                      {isConverted ? 'Converted' : 'Open'}
                    </span>
                  </div>

                  <div className="mic-body">
                    <div className="mic-client-col">
                      <h4 className="mic-client-name">{q.client?.name || 'Customer'}</h4>
                      <span className="mic-client-loc">{q.client?.city || q.client?.state || 'Direct Client'}</span>
                    </div>
                    <div className="mic-amount-col">
                      <span className="mic-total">{formatINR(grandTotal)}</span>
                      <small className="mic-tax">Tax {formatINR(totalTax)}</small>
                    </div>
                  </div>

                  <div className="mic-dates-row">
                    <span>{q.quoteDate}</span>
                    <span className="valid-until-cell">Valid {q.validUntil}</span>
                  </div>

                  <div className="mic-actions" onClick={(e) => e.stopPropagation()}>
                    {!isConverted ? (
                      <button
                        className="mic-btn mic-convert"
                        onClick={() => onConvertQuoteToInvoice(q)}
                      >
                        Convert
                      </button>
                    ) : (
                      <button className="mic-btn mic-pdf" onClick={() => onPrintQuotation(q)}>
                        PDF
                      </button>
                    )}

                    <button
                      className="mic-btn mic-edit"
                      onClick={() => onEditQuotation(q)}
                    >
                      Edit
                    </button>

                    <ActionMenu
                      label={`Actions for ${q.quoteNumber}`}
                      items={[
                        !isConverted ? { label: 'Download PDF', icon: 'download', onClick: () => onPrintQuotation(q) } : null,
                        { label: 'Share WhatsApp', icon: 'whatsapp', onClick: () => handleWhatsAppQuote(q) },
                        {
                          label: 'Delete',
                          icon: 'trash',
                          danger: true,
                          onClick: () => {
                            if (window.confirm(`Delete quote ${q.quoteNumber}?`)) onDeleteQuotation(q.id)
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
                  <th>QUOTE NUMBER</th>
                  <th>CUSTOMER</th>
                  <th>DATE</th>
                  <th>VALID UNTIL</th>
                  <th>AMOUNT</th>
                  <th>STATUS</th>
                  <th className="actions-header">ACTIONS</th>
                </tr>
              </thead>
              <tbody>
                {filteredQuotes.map((q) => {
                  const { grandTotal, totalTax } = calculateInvoiceTotals(q)
                  const isConverted = q.status === 'Converted'

                  return (
                    <tr key={q.id} className="swipe-row swipe-row-clickable" onClick={() => setPreviewQuote(q)} title="Click to preview quotation">
                      <td>
                        <div className="doc-num-cell">
                          <strong className="doc-num quote-num">{q.quoteNumber}</strong>
                          <span className="badge-type-pill">Quotation</span>
                        </div>
                      </td>
                      <td>
                        <div className="customer-cell">
                          <span className="cust-name">{q.client?.name}</span>
                          <small className="cust-city">{q.client?.city || q.client?.state}</small>
                        </div>
                      </td>
                      <td>{q.quoteDate}</td>
                      <td>
                        <span className="valid-until-cell">{q.validUntil}</span>
                      </td>
                      <td>
                        <div className="amount-cell">
                          <strong>{formatINR(grandTotal)}</strong>
                          <small>Tax: {formatINR(totalTax)}</small>
                        </div>
                      </td>
                      <td>
                        <span className={`status-pill ${isConverted ? 'converted' : 'draft'}`}>
                          {isConverted ? 'Converted' : 'Open'}
                        </span>
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <div className="action-buttons-group">
                          {!isConverted ? (
                            <button
                              className="action-convert-btn"
                              onClick={() => onConvertQuoteToInvoice(q)}
                              title="Convert to Invoice"
                            >
                              Convert
                            </button>
                          ) : (
                            <span className="converted-label">Invoiced</span>
                          )}
                          <button
                            type="button"
                            className="row-action-btn"
                            onClick={() => onPrintQuotation(q)}
                            title="Download PDF"
                            aria-label={`Download PDF for ${q.quoteNumber}`}
                          >
                            <Icon name="download" size={15} />
                          </button>
                          <ActionMenu
                            label={`More actions for ${q.quoteNumber}`}
                            items={[
                              { label: 'Edit Quote', icon: 'edit', onClick: () => onEditQuotation(q) },
                              { label: 'Share WhatsApp', icon: 'whatsapp', onClick: () => handleWhatsAppQuote(q) },
                              {
                                label: 'Delete',
                                icon: 'trash',
                                danger: true,
                                onClick: () => {
                                  if (window.confirm(`Delete quote ${q.quoteNumber}?`)) onDeleteQuotation(q.id)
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

      {previewQuote && createPortal(
        <div className="saved-invoice-modal-backdrop" role="presentation" onClick={() => setPreviewQuote(null)}>
          <section className="saved-invoice-modal" role="dialog" aria-modal="true" aria-labelledby="quick-quote-preview-title" onClick={e => e.stopPropagation()}>
            <header className="saved-invoice-modal-header">
              <div>
                <strong id="quick-quote-preview-title">{previewQuote.quoteNumber}</strong>
                <span>{previewQuote.client?.name || 'Customer'} · {formatINR(calculateInvoiceTotals(previewQuote).grandTotal)}</span>
              </div>
              <div className="saved-invoice-modal-actions">
                {previewQuote.status !== 'Converted' && (
                  <button type="button" className="btn-secondary-action" onClick={() => { const t = previewQuote; setPreviewQuote(null); onConvertQuoteToInvoice(t) }}>
                    Convert
                  </button>
                )}
                <button type="button" className="row-action-btn" title="Share WhatsApp" onClick={() => handleWhatsAppQuote(previewQuote)}><Icon name="whatsapp" size={16} /></button>
                <button type="button" className="row-action-btn" title="Download PDF" onClick={() => onPrintQuotation(previewQuote)}><Icon name="download" size={16} /></button>
                <button type="button" className="row-action-btn" title="Edit Quote" onClick={() => { const t = previewQuote; setPreviewQuote(null); onEditQuotation(t) }}><Icon name="edit" size={16} /></button>
                <button type="button" className="row-action-btn" title="Close" onClick={() => setPreviewQuote(null)}><Icon name="x" size={16} /></button>
              </div>
            </header>
            <div className="saved-invoice-modal-preview">
              <InvoicePreview invoice={previewQuote} printableId="quick-quote-preview" isReadOnly />
            </div>
          </section>
        </div>,
        document.body
      )}
    </div>
  )
}
