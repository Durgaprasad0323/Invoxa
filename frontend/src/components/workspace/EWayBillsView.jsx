import React, { useMemo, useState } from 'react'
import { calculateInvoiceTotals, formatINR } from '../../utils/calculations'
import Icon from '../ui/Icon'

// Never simulate a provider connection or E-Way Bill in the UI. Live
// generation requires a server-side provider integration and credentials.
const localDemoAvailable = false
const hasDemoConnection = key => {
  if (!localDemoAvailable || typeof window === 'undefined') return false
  try { return window.sessionStorage.getItem(key) === 'connected' } catch { return false }
}
const emptyForm = {
  number: '',
  validUntil: '',
  transportMode: 'road',
  transporterName: '',
  transporterId: '',
  vehicleNumber: '',
  distanceKm: '',
  transportDocumentNumber: '',
  transportDocumentDate: ''
}

const formatDate = value => {
  if (!value) return '—'
  const date = new Date(`${value}T00:00:00`)
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium' }).format(date)
}

const getEWayBill = invoice => invoice.eWayBill || invoice.ewayBill || null

export default function EWayBillsView({
  invoices = [],
  searchQuery = '',
  onNewInvoice,
  onSaveEWayBill = async () => {},
  onConsumeTrialCreation = async () => true
}) {
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('')
  const [form, setForm] = useState(emptyForm)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [demoConnected, setDemoConnected] = useState(() => hasDemoConnection('invoxa_ewaybill_demo_connection'))
  const [connectionStep, setConnectionStep] = useState('provider')
  const [demoResults, setDemoResults] = useState({})
  const [demoConnectionForm, setDemoConnectionForm] = useState({ provider: 'iris', gstin: '', username: '', password: '' })

  const salesInvoices = useMemo(() => invoices.filter(invoice => (
    invoice.docType !== 'quotation' && invoice.docType !== 'estimate' && invoice.invoiceNumber
  )), [invoices])
  const query = searchQuery.trim().toLowerCase()
  const visibleInvoices = salesInvoices.filter(invoice => !query || [
    invoice.invoiceNumber,
    invoice.client?.name,
    invoice.client?.gstin,
    getEWayBill(invoice)?.number
  ].some(value => String(value || '').toLowerCase().includes(query)))
  const selectedInvoice = salesInvoices.find(invoice => invoice.id === selectedInvoiceId)
  const recordedCount = salesInvoices.filter(invoice => getEWayBill(invoice)?.number).length

  const openRecord = invoice => {
    const eWayBill = getEWayBill(invoice) || {}
    setForm({ ...emptyForm, ...eWayBill, distanceKm: eWayBill.distanceKm ?? '' })
    setSelectedInvoiceId(invoice.id)
    setMessage('')
  }

  const connectDemoProvider = event => {
    event.preventDefault()
    if (!localDemoAvailable) return
    try { window.sessionStorage.setItem('invoxa_ewaybill_demo_connection', 'connected') } catch {}
    setDemoConnected(true)
    setConnectionStep('provider')
    setDemoConnectionForm({ provider: 'iris', gstin: '', username: '', password: '' })
  }

  const disconnectDemoProvider = () => {
    try { window.sessionStorage.removeItem('invoxa_ewaybill_demo_connection') } catch {}
    setDemoConnected(false)
    setDemoResults({})
  }

  const closeRecord = () => {
    setSelectedInvoiceId('')
    setMessage('')
  }

  const updateForm = event => setForm(previous => ({ ...previous, [event.target.name]: event.target.value }))

  const simulateEWayBill = () => {
    if (!localDemoAvailable || !demoConnected || !selectedInvoice) return
    const validUntil = new Date()
    validUntil.setDate(validUntil.getDate() + 1)
    setDemoResults(previous => ({
      ...previous,
      [selectedInvoice.id]: {
        reference: 'DEMO-ONLY-' + Date.now(),
        validUntil: validUntil.toISOString().slice(0, 10),
        generatedAt: new Date().toISOString()
      }
    }))
    setMessage('')
  }

  const downloadDemoResult = () => {
    if (!selectedInvoice || !demoResults[selectedInvoice.id]) return
    const result = demoResults[selectedInvoice.id]
    const payload = {
      mode: 'LOCAL_DEMO_ONLY',
      invoiceNumber: selectedInvoice.invoiceNumber,
      demoReference: result.reference,
      sampleValidUntil: result.validUntil,
      transportDetails: {
        mode: form.transportMode,
        transporterName: form.transporterName,
        vehicleNumber: form.vehicleNumber,
        distanceKm: form.distanceKm
      },
      notice: 'This is not an official E-Way Bill and cannot be used to transport goods.'
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const objectUrl = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = objectUrl
    link.download = String(selectedInvoice.invoiceNumber || 'invoice').replace(/[^a-z0-9_-]+/gi, '_') + '_ewaybill_demo.json'
    document.body.appendChild(link)
    link.click()
    link.remove()
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000)
  }

  const saveRecord = async event => {
    event.preventDefault()
    if (!selectedInvoice) return
    const number = String(form.number || '').trim()
    if (!/^\d{12}$/.test(number)) {
      setMessage('Enter the 12-digit E-Way Bill number issued by the GST portal or your GSP.')
      return
    }
    setSaving(true)
    setMessage('')
    try {
      const existing = getEWayBill(selectedInvoice)
      if (!existing?.number) {
        const allowed = await onConsumeTrialCreation('E-Way Bill record', `ewaybill-${selectedInvoice.id}-${number}`)
        if (!allowed) return
      }
      await onSaveEWayBill(selectedInvoice.id, {
        ...form,
        number,
        distanceKm: form.distanceKm === '' ? undefined : Number(form.distanceKm),
        recordedAt: new Date().toISOString()
      })
      closeRecord()
    } catch (error) {
      setMessage(error.message || 'E-Way Bill details could not be saved. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  if (!demoConnected && !localDemoAvailable) {
    return (
      <div className="workspace-view-container integration-flow-page">
        <header className="integration-flow-heading"><span>SALES · E-WAY BILLS</span><h2>Connect to E-Way Bill Portal</h2><p>Choose the provider to begin. The live provider connection is not configured for this Invoxa deployment yet.</p></header>
        <section className="integration-flow-card">
          <div className="integration-flow-steps"><span className="active">1 <b>Connect portal</b></span><span>2 <b>Verify details</b></span><span>3 <b>Select invoice</b></span><span>4 <b>Transport details</b></span><span>5 <b>Generate</b></span></div>
          <div className="integration-provider-option"><span className="integration-provider-mark">IR</span><div><strong>IRIS GSP</strong><small>E-Way Bill provider</small></div><span className="integration-provider-state">Setup required</span></div>
          <div className="integration-flow-notice"><strong>Provider integration setup is required</strong><p>For security, this page will only accept portal credentials after Invoxa’s server-side provider integration is configured.</p></div>
          <button type="button" className="btn-primary-action" disabled>Verify &amp; Continue</button>
        </section>
      </div>
    )
  }

  if (!demoConnected) {
    return (
      <div className="workspace-view-container integration-flow-page">
        <header className="integration-flow-heading"><span>SALES · E-WAY BILLS</span><h2>Connect to E-Way Bill Portal</h2><p>Connect once, then choose an invoice and fill in the transport details.</p></header>
        <section className="integration-flow-card">
          <div className="integration-flow-steps"><span className={connectionStep === 'provider' ? 'active' : 'complete'}>1 <b>Connect portal</b></span><span className={connectionStep === 'credentials' ? 'active' : ''}>2 <b>Verify details</b></span><span>3 <b>Select invoice</b></span><span>4 <b>Generate</b></span></div>
          {connectionStep === 'provider' ? <>
            <label className="local-demo-field"><span>Select provider</span><select value={demoConnectionForm.provider} onChange={event => setDemoConnectionForm(previous => ({ ...previous, provider: event.target.value }))}><option value="iris">IRIS GSP</option></select></label>
            <div className="integration-provider-option"><span className="integration-provider-mark">IR</span><div><strong>IRIS GSP</strong><small>Sandbox flow · local simulation</small></div><span className="integration-provider-state">Selected</span></div>
            <div className="integration-flow-notice"><strong>Local developer test</strong><p>This walkthrough uses sample values and stays in your browser. It does not connect to IRIS or issue a legal E-Way Bill.</p></div>
            <button type="button" className="btn-primary-action" onClick={() => setConnectionStep('credentials')}>Continue</button>
          </> : <form className="integration-credentials-form" onSubmit={connectDemoProvider}>
            <div className="integration-provider-option"><span className="integration-provider-mark">IR</span><div><strong>IRIS GSP</strong><small>Selected provider</small></div><button type="button" className="local-demo-sample-button" onClick={() => setConnectionStep('provider')}>Change</button></div>
            <label className="local-demo-field"><span>GSTIN for this test</span><input value={demoConnectionForm.gstin} onChange={event => setDemoConnectionForm(previous => ({ ...previous, gstin: event.target.value }))} placeholder="Use the sample placeholder" required /></label>
            <label className="local-demo-field"><span>GSP username</span><input value={demoConnectionForm.username} onChange={event => setDemoConnectionForm(previous => ({ ...previous, username: event.target.value }))} placeholder="Demo GSP username" autoComplete="off" required /></label>
            <label className="local-demo-field"><span>GSP password</span><input type="password" value={demoConnectionForm.password} onChange={event => setDemoConnectionForm(previous => ({ ...previous, password: event.target.value }))} placeholder="Demo GSP password" autoComplete="new-password" required /></label>
            <button type="button" className="local-demo-sample-button" onClick={() => setDemoConnectionForm({ provider: 'iris', gstin: 'DEMO-SELLER-GSTIN', username: 'demo_gsp_user', password: 'demo-only-password' })}>Fill sample details</button>
            <div className="integration-flow-notice"><strong>Sample credentials only</strong><p>No real GSTIN or password is needed. This demo verifies the screen flow locally and sends no request.</p></div>
            <div className="integration-flow-actions"><button type="button" className="btn-secondary-action" onClick={() => setConnectionStep('provider')}>Back</button><button type="submit" className="btn-primary-action">Verify &amp; Continue</button></div>
          </form>}
        </section>
      </div>
    )
  }

  return (
    <div className="workspace-view-container ewaybill-page">
      <div className="table-controls-bar">
        <div>
          <h3>Select an invoice for an E-Way Bill</h3>
          <p className="section-subtext">Choose a sales invoice. Its details will fill in automatically before you add transport information.</p>
        </div>
      </div>

      <div className="ewaybill-connection-banner">
        <span className="ewaybill-connection-icon"><Icon name="truck" size={20} /></span>
        <div>
          <strong>{demoConnected ? 'Local demo simulator connected' : 'Government E-Way Bill connection is not configured'}</strong>
          <p>{demoConnected
            ? 'This browser is simulating the E-Way Bill steps. It sends no data to a government portal and creates no official bill.'
            : 'Generate an official E-Way Bill through the GST portal or an authorised GSP, then record its issued number here. Invoxa is not connected to issue it directly.'}</p>
        </div>
        {localDemoAvailable && <button type="button" className="local-demo-button" onClick={disconnectDemoProvider}>Disconnect demo</button>}
        <a href="https://ewaybillgst.gov.in/" target="_blank" rel="noreferrer">Open GST portal</a>
      </div>

      <div className="metrics-row ewaybill-metrics">
        <div className="metric-card"><span className="metric-label">Sales invoices</span><span className="metric-value">{salesInvoices.length}</span><span className="metric-sub">Available to link</span></div>
        <div className="metric-card"><span className="metric-label">Numbers recorded</span><span className="metric-value">{recordedCount}</span><span className="metric-sub">Manually recorded from the portal</span></div>
        <div className="metric-card"><span className="metric-label">Not recorded</span><span className="metric-value">{salesInvoices.length - recordedCount}</span><span className="metric-sub">No E-Way Bill number saved</span></div>
      </div>

      <div className="table-wrapper ewaybill-table-wrap">
        <table className="swipe-table">
          <thead><tr><th>Invoice</th><th>Date</th><th>Customer</th><th>Amount</th><th>E-Way Bill status</th><th className="actions-header">Actions</th></tr></thead>
          <tbody>
            {!visibleInvoices.length ? (
              <tr><td colSpan={6} className="empty-row">{salesInvoices.length ? 'No invoices match this search.' : <><span>Create a sales invoice first, then record its E-Way Bill details here.</span>{onNewInvoice && <button className="ewaybill-empty-create" onClick={onNewInvoice}>+ Create an invoice</button>}</>}</td></tr>
            ) : visibleInvoices.map(invoice => {
              const eWayBill = getEWayBill(invoice)
              const recorded = Boolean(eWayBill?.number)
              const simulated = demoResults[invoice.id]
              const totals = calculateInvoiceTotals(invoice)
              return <tr key={invoice.id} className="swipe-row">
                <td><strong>{invoice.invoiceNumber}</strong></td>
                <td>{formatDate(invoice.invoiceDate)}</td>
                <td>{invoice.client?.name || '—'}</td>
                <td><strong>{formatINR(totals.grandTotal)}</strong></td>
                <td><span className={`ewaybill-status ${recorded ? 'ewaybill-status-recorded' : 'ewaybill-status-empty'}`}>{recorded ? `No. ${eWayBill.number}` : 'Not recorded'}</span></td>
                <td><div className="row-actions">{simulated && <small className="local-demo-inline-label">Demo generated locally · not official</small>}<button className="row-action-btn" onClick={() => openRecord(invoice)}>{recorded ? 'View / Edit' : simulated ? 'View test' : demoConnected ? 'Generate E-Way Bill' : 'Record details'}</button></div></td>
              </tr>
            })}
          </tbody>
        </table>
      </div>

      {selectedInvoice && <div className="ewaybill-modal-overlay" onMouseDown={event => { if (event.target === event.currentTarget) closeRecord() }}>
        <form className="ewaybill-modal-card" onSubmit={saveRecord}>
          <div className="ewaybill-modal-header">
            <div><span className="ewaybill-kicker">{demoConnected ? 'GENERATE TEST E-WAY BILL' : 'LINK TO SALES INVOICE'}</span><h2>{selectedInvoice.invoiceNumber}</h2><p>{selectedInvoice.client?.name || 'Customer'} · {formatDate(selectedInvoice.invoiceDate)}</p></div>
            <button type="button" className="modal-close-btn" onClick={closeRecord} aria-label="Close"><Icon name="x" /></button>
          </div>
          <div className="ewaybill-modal-body">
            {demoConnected
              ? <div className="local-demo-warning"><strong>Local demo mode is active.</strong><span>Transport details below are used only to simulate the flow. No GSTIN, credentials, or invoice data leave this browser.</span></div>
              : <div className="ewaybill-warning"><strong>This records an already-issued E-Way Bill.</strong><span>Create the official bill on the GST portal or through your GSP first. Invoxa is not connected to issue it directly.</span></div>}
            {message && <div className="ewaybill-form-message" role="alert">{message}</div>}
            {demoResults[selectedInvoice.id] ? <div className="integration-result-card">
              <div className="integration-result-heading"><span>LOCAL TEST RESPONSE</span><h3>Demo E-Way Bill generated</h3><p>A live provider response will supply the official E-Way Bill number and validity after production integration.</p></div>
              <dl className="integration-result-fields"><div><dt>Invoice</dt><dd>{selectedInvoice.invoiceNumber}</dd></div><div><dt>Demo reference</dt><dd>{demoResults[selectedInvoice.id].reference}</dd></div><div><dt>Sample validity</dt><dd>{formatDate(demoResults[selectedInvoice.id].validUntil)}</dd></div><div><dt>Status</dt><dd>Demo only · no official E-Way Bill</dd></div></dl>
              <div className="integration-result-actions"><button type="button" onClick={downloadDemoResult}>Download demo result</button></div>
            </div> : <>
            {demoConnected && <div className="local-demo-provider"><span>Invoice details filled in</span><strong>{selectedInvoice.invoiceNumber} · {selectedInvoice.client?.name || 'Customer'} · {formatINR(calculateInvoiceTotals(selectedInvoice).grandTotal)}</strong></div>}
            {!demoConnected && <label className="ewaybill-field"><span>E-Way Bill number <b>*</b></span><input name="number" value={form.number} onChange={updateForm} inputMode="numeric" maxLength={12} placeholder="12-digit number from the portal" required /></label>}
            <div className="ewaybill-form-grid">
              {!demoConnected && <label className="ewaybill-field"><span>Valid until</span><input type="date" name="validUntil" value={form.validUntil || ''} onChange={updateForm} /></label>}
              <label className="ewaybill-field"><span>Transport mode</span><select name="transportMode" value={form.transportMode || 'road'} onChange={updateForm}><option value="road">Road</option><option value="rail">Rail</option><option value="air">Air</option><option value="ship">Ship</option><option value="other">Other</option></select></label>
              <label className="ewaybill-field"><span>Transporter name</span><input name="transporterName" value={form.transporterName || ''} onChange={updateForm} placeholder="Transport company" /></label>
              <label className="ewaybill-field"><span>Transporter ID / GSTIN</span><input name="transporterId" value={form.transporterId || ''} onChange={updateForm} placeholder="Optional" /></label>
              <label className="ewaybill-field"><span>Vehicle number</span><input name="vehicleNumber" value={form.vehicleNumber || ''} onChange={updateForm} placeholder="e.g. MH12AB1234" /></label>
              <label className="ewaybill-field"><span>Distance (km)</span><input type="number" name="distanceKm" min="0" value={form.distanceKm} onChange={updateForm} placeholder="Optional" /></label>
              <label className="ewaybill-field"><span>Transport document number</span><input name="transportDocumentNumber" value={form.transportDocumentNumber || ''} onChange={updateForm} placeholder="LR / RR / AWB number" /></label>
              <label className="ewaybill-field"><span>Transport document date</span><input type="date" name="transportDocumentDate" value={form.transportDocumentDate || ''} onChange={updateForm} /></label>
            </div>
            </>}
          </div>
          <div className="ewaybill-modal-footer"><span>{demoConnected ? 'Demo response stays in this page only.' : 'Details are saved against this invoice.'}</span><div><button type="button" className="btn-secondary-action" onClick={closeRecord}>Cancel</button>{localDemoAvailable && demoConnected && !demoResults[selectedInvoice.id] ? <button type="button" className="btn-primary-action" onClick={simulateEWayBill}>Generate E-Way Bill (Demo)</button> : !demoConnected && <button type="submit" className="btn-primary-action" disabled={saving}>{saving ? 'Saving…' : 'Save E-Way Bill details'}</button>}</div></div>
        </form>
      </div>}
    </div>
  )
}
