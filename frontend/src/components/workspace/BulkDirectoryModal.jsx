import React, { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import './BulkDirectoryModal.css'
import {
  DIRECTORY_FIELDS, downloadDirectoryTemplate, emptyDirectoryRow, readDirectoryFile, reviewDirectoryRows
} from '../../utils/directoryBulk'

const PAGE_SIZE = 15
let nextKey = 0
const makeRow = (kind, values) => ({ key: ++nextKey, values: values || emptyDirectoryRow(kind) })
const isEmptyRow = (kind, row) => JSON.stringify(row.values) === JSON.stringify(emptyDirectoryRow(kind))

export default function BulkDirectoryModal({ kind, existing, initialMode = 'manual', onClose, onImport }) {
  const isCustomer = kind === 'customers'
  const noun = isCustomer ? 'customers' : 'products and services'
  const [mode, setMode] = useState(initialMode)
  const [manualRows, setManualRows] = useState(() => Array.from({ length: 3 }, () => makeRow(kind)))
  const [fileRows, setFileRows] = useState([])
  const [fileName, setFileName] = useState('')
  const [page, setPage] = useState(0)
  const [busy, setBusy] = useState(false)
  const [reading, setReading] = useState(false)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState(null)
  const [result, setResult] = useState(null)
  const rows = mode === 'manual' ? manualRows : fileRows
  const setRows = mode === 'manual' ? setManualRows : setFileRows
  const reviewed = useMemo(() => reviewDirectoryRows(kind, rows, existing), [kind, rows, existing])
  const activeRows = reviewed.filter(row => mode === 'file' || !isEmptyRow(kind, row))
  const ready = activeRows.filter(row => row.status === 'ready')
  const duplicates = activeRows.filter(row => row.status === 'duplicate').length
  const invalid = activeRows.filter(row => row.status === 'error').length
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  const currentPage = Math.min(page, pages - 1)
  const visible = reviewed.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE)

  const changeMode = next => {
    if (busy || reading) return
    setMode(next); setPage(0); setError(''); setResult(null); setProgress(null)
  }
  const update = (key, field, value) => {
    setRows(previous => previous.map(row => {
      if (row.key !== key) return row
      const values = { ...row.values, [field]: value }
      if (field === 'itemType' && value === 'service') {
        values.trackInventory = false
        if (values.unit === 'Pcs') values.unit = 'Job'
      }
      if (field === 'itemType' && value === 'product' && values.unit === 'Job') values.unit = 'Pcs'
      return { ...row, values }
    }))
    setError(''); setResult(null)
  }
  const remove = key => setRows(previous => previous.filter(row => row.key !== key))
  const addRow = () => {
    if (rows.length >= 10000) { setError('Add up to 10,000 rows at a time.'); return }
    const nextLength = rows.length + 1
    setRows(previous => [...previous, makeRow(kind)])
    setPage(Math.floor((nextLength - 1) / PAGE_SIZE))
    setResult(null); setError('')
  }
  const loadFile = async event => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setReading(true); setError(''); setResult(null)
    try {
      const values = await readDirectoryFile(kind, file)
      setFileRows(values.map(value => makeRow(kind, value)))
      setFileName(file.name); setPage(0)
    } catch (readError) {
      setError(readError.message || 'The file could not be read.')
    } finally { setReading(false) }
  }
  const download = async format => {
    try { setError(''); await downloadDirectoryTemplate(kind, format) }
    catch { setError('The template could not be downloaded. Please try again.') }
  }
  const save = async () => {
    if (busy || invalid || !ready.length) return
    const selected = ready.map(row => ({ key: row.key, values: row.valuesToSave }))
    setBusy(true); setError(''); setResult(null); setProgress({ processed: 0 })
    try {
      const response = await onImport(selected.map(row => row.values), setProgress)
      const keys = new Set(selected.map(row => row.key))
      setRows(previous => previous.filter(row => !keys.has(row.key)))
      setResult({ created: response.created, skipped: duplicates + response.skipped })
      setPage(0)
    } catch (saveError) {
      const processed = Number(saveError.processed) || 0
      const keys = new Set(selected.slice(0, processed).map(row => row.key))
      setRows(previous => previous.filter(row => !keys.has(row.key)))
      setError((processed ? 'Some rows were processed. ' : '') + (saveError.message || 'Could not save these rows. Please try again.'))
      setPage(0)
    } finally { setBusy(false); setProgress(null) }
  }

  const renderField = (row, field) => {
    const { key, label } = field
    const value = row.values[key] ?? ''
    if (!isCustomer && row.values.itemType === 'service' && ['trackInventory', 'stock', 'minStock', 'buyPrice'].includes(key)) return null
    if (['stock', 'minStock'].includes(key) && !row.values.trackInventory) return null
    if (key === 'trackInventory') return <label key={key} className="bulk-checkbox"><input type="checkbox" checked={Boolean(value)} onChange={event => update(row.key, key, event.target.checked)} /> Track stock</label>
    if (key === 'itemType') return <label key={key} className="purchase-field">{label}<select value={value || 'product'} onChange={event => update(row.key, key, event.target.value)}>
      <option value="product">Product</option><option value="service">Service</option>
    </select></label>
    const numeric = ['rate', 'taxRate', 'stock', 'minStock', 'buyPrice'].includes(key)
    return <label key={key} className="purchase-field">{label}{key === 'name' ? ' *' : ''}
      <input type={numeric ? 'number' : key === 'email' ? 'email' : key === 'phone' ? 'tel' : 'text'}
        min={numeric ? 0 : undefined} max={key === 'taxRate' ? 100 : undefined} step={numeric ? 'any' : undefined}
        value={value} onChange={event => update(row.key, key, event.target.value)} />
    </label>
  }

  return createPortal(<div className="purchase-modal-backdrop bulk-backdrop" onMouseDown={event => {
    if (!busy && !reading && event.target === event.currentTarget) onClose()
  }}>
    <section className="purchase-modal bulk-directory-modal" role="dialog" aria-modal="true" aria-labelledby="bulk-directory-title">
      <header className="purchase-modal-header">
        <div><span className="purchases-eyebrow">{isCustomer ? 'CUSTOMERS' : 'ITEM CATALOG'}</span>
          <h2 id="bulk-directory-title">Bulk add {noun}</h2><p>Enter multiple rows or import a spreadsheet, then review before saving.</p></div>
        <button type="button" className="purchase-modal-close" aria-label="Close bulk entry" disabled={busy || reading} onClick={onClose}>×</button>
      </header>
      <div className="purchase-modal-content bulk-content">
        <div className="bulk-tabs" role="group" aria-label="Entry method">
          <button type="button" className={mode === 'manual' ? 'active' : ''} disabled={busy || reading} onClick={() => changeMode('manual')}>Manual entry</button>
          <button type="button" className={mode === 'file' ? 'active' : ''} disabled={busy || reading} onClick={() => changeMode('file')}>Import Excel / CSV</button>
        </div>
        {mode === 'file' && <div className="bulk-file-box">
          <strong>1. Download a template or use your own file</strong>
          <p>Keep the column headings in the first row. The first Excel sheet is imported.</p>
          <div className="bulk-actions">
            <button type="button" disabled={busy || reading} onClick={() => download('xlsx')}>Excel template</button>
            <button type="button" disabled={busy || reading} onClick={() => download('csv')}>CSV template</button>
            <label className="bulk-file-upload">Choose file<input type="file" accept=".xlsx,.csv" disabled={busy || reading} onChange={loadFile} /></label>
          </div>
          <small>{reading ? 'Reading file…' : fileName ? 'Selected file — ' + fileName : 'Excel .xlsx or .csv, up to 15 MB and 10,000 rows'}</small>
        </div>}
        {error && <p className="purchase-form-error" role="alert">{error}</p>}
        {result && <p className="bulk-success" role="status">Added {result.created} {noun}. Skipped {result.skipped} duplicate or rejected rows.</p>}
        {rows.length > 0 && <div className="bulk-review-heading"><strong>Review rows</strong><span>{ready.length} ready · {duplicates} duplicates · {invalid} need attention</span></div>}
        {visible.map((row, index) => <article className="bulk-row" key={row.key}>
          <div className="bulk-row-header"><strong>Row {currentPage * PAGE_SIZE + index + 1}</strong>
            <span className={'bulk-status ' + row.status}>{isEmptyRow(kind, row) && mode === 'manual' ? 'Empty' : row.message}</span>
            <button type="button" disabled={busy || reading} onClick={() => remove(row.key)}>Remove</button>
          </div>
          <fieldset disabled={busy || reading} className="bulk-fields">
            {DIRECTORY_FIELDS[kind].map(field => renderField(row, field))}
          </fieldset>
        </article>)}
        <div className="bulk-actions">
          {mode === 'manual' && <button type="button" disabled={busy || reading} onClick={addRow}>+ Add row</button>}
          {pages > 1 && <><button type="button" disabled={busy || currentPage === 0} onClick={() => setPage(currentPage - 1)}>Previous</button>
            <span>Page {currentPage + 1} of {pages}</span>
            <button type="button" disabled={busy || currentPage >= pages - 1} onClick={() => setPage(currentPage + 1)}>Next</button></>}
        </div>
      </div>
      <footer className="purchase-modal-footer bulk-footer">
        <span>{busy ? 'Processed ' + (progress?.processed || 0) + ' rows…' : 'Duplicates are skipped.'}</span>
        <button type="button" className="btn-secondary-action" disabled={busy || reading} onClick={onClose}>Close</button>
        <button type="button" className="btn-primary-action" disabled={busy || reading || invalid > 0 || !ready.length} onClick={save}>
          {busy ? 'Saving…' : 'Add ' + ready.length + ' ' + (isCustomer ? 'customers' : 'items')}
        </button>
      </footer>
    </section>
  </div>, document.body)
}
