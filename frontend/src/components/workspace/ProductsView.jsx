import React, { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { formatINR } from '../../utils/calculations'
import Icon from '../ui/Icon'
import ActionMenu from '../ui/ActionMenu'
import BulkDirectoryModal from './BulkDirectoryModal'
import { INDUSTRY_STARTERS } from '../../utils/industryTemplatesData'
import { INDUSTRY_PROFILES, buildItemSubtitle, resolveProductIndustry } from '../../utils/industryProfiles'

const blankProduct = () => ({ name: '', itemType: 'product', industry: 'standard', sku: '', category: 'General', hsnSac: '', unit: 'Pcs', rate: '', buyPrice: '', taxRate: 18, trackInventory: false, stock: 0, minStock: 0, batchNo: '', expiryDate: '', mrp: '', purity: '', grossWeight: '', makingCharges: '', itemSpec: '' })
const COMMON_UNITS = ['Pcs', 'Nos', 'Kg', 'Gram', 'Litre', 'Meter', 'Box', 'Pack', 'Set', 'Hour', 'Day', 'Month', 'Session', 'Trip', 'Job', 'Service', 'Custom']
const productRate = product => Number(product.rate ?? product.price ?? 0)
const getItemType = product => product.itemType || (product.trackInventory ? 'product' : 'service')

export default function ProductsView({ products = [], onAddProduct, onBulkAdd, onUpdateProduct, onDeleteProduct, searchQuery = '', businessProfile = {} }) {
  const [bulkMode, setBulkMode] = useState(null)
  const [showForm, setShowForm] = useState(false)
  const [editingId, setEditingId] = useState(null)
  const [form, setForm] = useState(blankProduct)
  const [filter, setFilter] = useState('All')
  const [error, setError] = useState('')
  const [actionError, setActionError] = useState('')
  const [saving, setSaving] = useState(false)
  const [addingStarter, setAddingStarter] = useState('')
  const industryName = String(businessProfile.industry || businessProfile.businessType || '').toLowerCase()
  const industryStarter = INDUSTRY_STARTERS.find(starter => industryName && (starter.id.toLowerCase() === industryName || starter.name.toLowerCase().includes(industryName) || industryName.includes(starter.name.toLowerCase())))
  const starterItems = (industryStarter?.sampleItems || []).filter(item => !products.some(product => product.name?.trim().toLowerCase() === item.description?.trim().toLowerCase()))
  const addStarterItem = async item => {
    setAddingStarter(item.description)
    try {
      await onAddProduct?.({ id: `prod_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, name: item.description, itemType: 'product', sku: '', category: industryStarter?.tag || 'General', hsnSac: item.hsnSac || '', unit: 'Pcs', rate: Number(item.rate) || 0, price: Number(item.rate) || 0, buyPrice: 0, taxRate: Number(item.taxRate ?? industryStarter?.defaultTax ?? 0), stock: 0, minStock: 0, trackInventory: false })
    } finally { setAddingStarter('') }
  }
  const stockProducts = products.filter(product => product.trackInventory)
  const stockValue = stockProducts.reduce((sum, product) => sum + (Number(product.stock) || 0) * (Number(product.buyPrice) || 0), 0)
  const visible = useMemo(() => {
    const query = searchQuery.trim().toLowerCase()
    return products.filter(product => {
      const kindMatches = filter === 'All' || getItemType(product) === (filter === 'Products' ? 'product' : 'service')
      const textMatches = !query || [product.name, product.category, product.sku, product.hsnSac].some(value => String(value || '').toLowerCase().includes(query))
      return kindMatches && textMatches
    })
  }, [products, filter, searchQuery])

  const openNew = () => { setEditingId(null); setForm(blankProduct()); setError(''); setShowForm(true) }
  const openEdit = product => {
    setEditingId(product.id)
    setForm({ ...blankProduct(), ...product, industry: resolveProductIndustry(product), rate: productRate(product), buyPrice: product.buyPrice ?? '' })
    setError('')
    setShowForm(true)
  }
  const handleSave = async event => {
    event.preventDefault()
    if (saving) return
    const rate = Number(form.rate)
    if (!form.name.trim() || !Number.isFinite(rate) || rate < 0) {
      setError('Enter an item name and a valid selling price.')
      return
    }
    const saved = {
      ...form,
      id: editingId || `prod_${Date.now()}`,
      name: form.name.trim(),
      category: form.category.trim() || 'General',
      sku: form.sku.trim(),
      hsnSac: form.hsnSac.trim(),
      itemType: form.itemType,
      rate,
      price: rate,
      buyPrice: Number(form.buyPrice) || 0,
      taxRate: Number(form.taxRate) || 0,
      stock: form.itemType === 'product' && form.trackInventory ? Math.max(0, Number(form.stock) || 0) : 0,
      minStock: form.itemType === 'product' && form.trackInventory ? Math.max(0, Number(form.minStock) || 0) : 0,
      trackInventory: form.itemType === 'product' && Boolean(form.trackInventory)
    }
    setSaving(true)
    setError('')
    try {
      if (editingId) await onUpdateProduct?.(editingId, saved)
      else await onAddProduct?.(saved)
      setShowForm(false)
      setEditingId(null)
    } catch (saveError) {
      setError(saveError.message || 'The item could not be saved. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const removeProduct = async product => {
    if (!window.confirm(`Delete ${product.name} from your catalog?`)) return
    setActionError('')
    try {
      await onDeleteProduct?.(product.id)
    } catch (deleteError) {
      setActionError(deleteError.message || 'The item could not be deleted. Please try again.')
    }
  }

  const productCount = products.filter(p => getItemType(p) === 'product').length
  const serviceCount = products.length - productCount

  return (
    <div className="workspace-view-container catalog-page">
      {bulkMode && <BulkDirectoryModal kind="products" existing={products} initialMode={bulkMode} onClose={() => setBulkMode(null)} onImport={onBulkAdd} />}
      <div className="catalog-banner">
        <div className="catalog-banner-left">
          <h3>Products &amp; Services</h3>
          <p>{productCount} products · {serviceCount} services in catalog</p>
        </div>
        <div className="catalog-banner-stats">
          <div className="catalog-stat-chip">
            <span>Catalog SKUs</span>
            <strong>{products.length}</strong>
          </div>
          <div className="catalog-stat-chip">
            <span>Stock Tracked</span>
            <strong>{stockProducts.length}</strong>
          </div>
          <div className="catalog-stat-chip">
            <span>Stock Value</span>
            <strong>{formatINR(stockValue)}</strong>
          </div>
          <div className="directory-entry-actions">
            <button type="button" onClick={() => setBulkMode('manual')}>Bulk add</button>
            <button type="button" onClick={() => setBulkMode('file')}>Import</button>
            <button type="button" className="btn-primary-action" onClick={openNew}>+ Add Item</button>
          </div>
        </div>
      </div>

      <div className="purchases-toolbar">
        <div className="tab-filters" role="group" aria-label="Filter catalog items">{['All', 'Products', 'Services'].map(value => <button type="button" key={value} className={`filter-btn ${filter === value ? 'active' : ''}`} onClick={() => setFilter(value)}>{value}</button>)}</div>
        <span className="purchases-count">{visible.length} {visible.length === 1 ? 'item' : 'items'}</span>
      </div>
      {industryStarter && starterItems.length > 0 && <section className="industry-product-suggestions" aria-label="Suggested items for your industry">
        <h4>Suggested for {industryStarter.name}</h4>
        <p>Add relevant starter items to your catalog. You can edit them or add your own items anytime.</p>
        <div>{starterItems.map(item => <article key={item.description}><span><strong>{item.description}</strong><small>HSN/SAC {item.hsnSac || '—'} · GST {item.taxRate ?? industryStarter.defaultTax}% · ₹{Number(item.rate || 0).toLocaleString('en-IN')}</small></span><button type="button" disabled={Boolean(addingStarter)} onClick={() => addStarterItem(item)}>{addingStarter === item.description ? 'Adding…' : 'Add to catalog'}</button></article>)}</div>
      </section>}
      {actionError && <p className="purchase-form-error" role="alert">{actionError}</p>}

      <div className="swipe-table-wrap purchases-table-wrap">
        <table className="swipe-table purchases-table">
          <thead><tr><th>Item</th><th>SKU / HSN</th><th>Category</th><th>Unit</th><th>Sell Price</th><th>GST</th><th>Stock</th><th>Actions</th></tr></thead>
          <tbody>
            {visible.length === 0 ? <tr><td colSpan={8} className="empty-row">{products.length ? 'No items match your search.' : 'Your catalog is empty. Add a product or service to use it in invoices.'}</td></tr> : visible.map(product => {
              const stock = Number(product.stock) || 0
              const threshold = Number(product.minStock) || 0
              const itemType = getItemType(product)
              const stockStatus = !product.trackInventory ? 'Not tracked' : stock === 0 ? 'Out of stock' : stock <= threshold ? 'Low stock' : 'In stock'
              const itemSub = buildItemSubtitle(product)
              return <tr key={product.id}>
                <td><div className="purchase-vendor-cell"><strong>{product.name}</strong><small>{itemType === 'product' ? 'Product' : 'Service'}{itemType === 'product' && product.trackInventory ? ` · Cost: ${formatINR(Number(product.buyPrice) || 0)}` : ''}{itemSub ? ` · ${itemSub}` : ''}</small></div></td>
                <td><div className="purchase-vendor-cell"><span>{product.sku || '—'}</span>{product.hsnSac && <small>HSN/SAC: {product.hsnSac}</small>}</div></td>
                <td>{product.category || 'General'}</td><td>{product.unit || 'Pcs'}</td><td><strong>{formatINR(productRate(product))}</strong></td><td>{Number(product.taxRate) || 0}%</td>
                <td><span className={`status-pill ${stockStatus === 'In stock' ? 'pill-paid' : stockStatus === 'Low stock' || stockStatus === 'Out of stock' ? 'pill-unpaid' : 'pill-draft'}`}>{product.trackInventory ? `${stock} ${product.unit || 'Pcs'}` : 'Untracked'}</span></td>
                <td><div className="row-actions"><ActionMenu label={`Actions for ${product.name}`} items={[{ label: 'Edit Item', icon: 'edit', onClick: () => openEdit(product) }, { label: 'Delete', icon: 'trash', danger: true, onClick: () => removeProduct(product) }]} /></div></td>
              </tr>
            })}
          </tbody>
        </table>
      </div>

      {showForm && createPortal(<div className="purchase-modal-backdrop" onMouseDown={event => { if (!saving && event.target === event.currentTarget) setShowForm(false) }}>
        <form className="purchase-modal catalog-modal" onSubmit={handleSave} role="dialog" aria-modal="true" aria-labelledby="catalog-modal-title">
          <header className="purchase-modal-header"><div><span className="purchases-eyebrow">ITEM CATALOG</span><h2 id="catalog-modal-title">{editingId ? 'Edit item' : 'Add product or service'}</h2><p>Choose whether this is a product or service. Stock tracking is optional for products.</p></div><button className="purchase-modal-close" type="button" aria-label="Close item form" disabled={saving} onClick={() => setShowForm(false)}>×</button></header>
          <div className="purchase-modal-content">
            <div className="purchase-form-grid">
              <label className="purchase-field purchase-field-wide">Item name *<input autoFocus required value={form.name} onChange={event => setForm(current => ({ ...current, name: event.target.value }))} placeholder="Product or service name" /></label>
              <label className="purchase-field">Item type<select value={form.itemType} onChange={event => setForm(current => ({
                ...current,
                itemType: event.target.value,
                trackInventory: event.target.value === 'product' ? current.trackInventory : false,
                unit: event.target.value === 'product' && current.unit === 'Hour'
                  ? 'Pcs'
                  : event.target.value === 'service' && current.unit === 'Pcs'
                    ? 'Hour'
                    : current.unit
              }))}><option value="product">Product</option><option value="service">Service</option></select></label>
              <label className="purchase-field">Industry / Category<select value={form.industry || 'standard'} onChange={event => {
                const nextIndustry = event.target.value
                const profile = INDUSTRY_PROFILES.find(p => p.id === nextIndustry)
                setForm(current => ({
                  ...current,
                  industry: nextIndustry,
                  category: profile ? profile.category : current.category,
                  itemType: nextIndustry === 'services' ? 'service' : current.itemType,
                  unit: nextIndustry === 'services' ? 'Hour' : nextIndustry === 'jewellery' ? 'Pcs' : nextIndustry === 'wholesale' ? 'Box' : current.unit
                }))
              }}>{INDUSTRY_PROFILES.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}</select></label>
              <label className="purchase-field">SKU / code<input value={form.sku} onChange={event => setForm(current => ({ ...current, sku: event.target.value }))} /></label>
              <label className="purchase-field">HSN / SAC<input value={form.hsnSac} onChange={event => setForm(current => ({ ...current, hsnSac: event.target.value }))} /></label>
              <label className="purchase-field">Unit (billing measure){form.industry === 'jewellery' && <small>Use Qty for pieces sold; enter the jewellery weight separately in Weight (g).</small>}<select value={COMMON_UNITS.includes(form.unit) ? form.unit : 'Custom'} onChange={event => setForm(current => ({ ...current, unit: event.target.value === 'Custom' ? (COMMON_UNITS.includes(current.unit) ? '' : current.unit) : event.target.value }))}><option value="Pcs">Piece (Pcs)</option><option value="Nos">Number (Nos)</option><option value="Kg">Kilogram (Kg)</option><option value="Gram">Gram (g)</option><option value="Litre">Litre (L)</option><option value="Meter">Meter (m)</option><option value="Box">Box</option><option value="Pack">Pack</option><option value="Set">Set</option><option value="Hour">Hour</option><option value="Day">Day</option><option value="Month">Month</option><option value="Session">Session</option><option value="Trip">Trip</option><option value="Job">Job</option><option value="Service">Service</option><option value="Custom">Custom unit…</option></select>{(!COMMON_UNITS.includes(form.unit) || form.unit === '') && <input aria-label="Custom unit" value={form.unit} onChange={event => setForm(current => ({ ...current, unit: event.target.value }))} placeholder="Type a unit, e.g. pallet" />}</label>
              <label className="purchase-field">Selling price (₹) *<input type="number" min="0" step="0.01" required value={form.rate} onChange={event => setForm(current => ({ ...current, rate: event.target.value }))} /></label>
              <label className="purchase-field">GST rate<select value={form.taxRate} onChange={event => setForm(current => ({ ...current, taxRate: event.target.value }))}>{[0, 3, 5, 12, 18, 28].map(rate => <option key={rate} value={rate}>{rate}%</option>)}</select></label>
              {form.itemType === 'product' && <label className="purchase-field purchase-stock-toggle"><span><input type="checkbox" checked={Boolean(form.trackInventory)} onChange={event => setForm(current => ({ ...current, trackInventory: event.target.checked }))} /> Track stock for this product</span></label>}
              {form.itemType === 'product' && <label className="purchase-field">Cost / buy price (₹)<input type="number" min="0" step="0.01" value={form.buyPrice} onChange={event => setForm(current => ({ ...current, buyPrice: event.target.value }))} /></label>}
              {form.itemType === 'product' && form.trackInventory && <>
                <label className="purchase-field">Opening stock<input type="number" min="0" step="any" value={form.stock} onChange={event => setForm(current => ({ ...current, stock: event.target.value }))} /></label>
                <label className="purchase-field">Low stock alert at<input type="number" min="0" step="any" value={form.minStock} onChange={event => setForm(current => ({ ...current, minStock: event.target.value }))} /></label>
              </>}
              {form.industry === 'pharmacy' && <>
                <label className="purchase-field">Batch No.<input value={form.batchNo || ''} onChange={event => setForm(current => ({ ...current, batchNo: event.target.value }))} placeholder="e.g. B-409" /></label>
                <label className="purchase-field">Expiry Date<input value={form.expiryDate || ''} onChange={event => setForm(current => ({ ...current, expiryDate: event.target.value }))} placeholder="e.g. 12/2027" /></label>
                <label className="purchase-field">MRP (₹)<input type="number" min="0" step="0.01" value={form.mrp || ''} onChange={event => setForm(current => ({ ...current, mrp: event.target.value }))} placeholder="0.00" /></label>
              </>}
              {form.industry === 'jewellery' && <>
                <label className="purchase-field">Purity<input value={form.purity || ''} onChange={event => setForm(current => ({ ...current, purity: event.target.value }))} placeholder="e.g. 22K / 999" /></label>
                <label className="purchase-field">Weight (g)<input type="number" min="0" step="0.001" value={form.grossWeight || ''} onChange={event => setForm(current => ({ ...current, grossWeight: event.target.value }))} placeholder="e.g. 10.500" /></label>
                <label className="purchase-field">Making Charges (₹)<input type="number" min="0" step="0.01" value={form.makingCharges || ''} onChange={event => setForm(current => ({ ...current, makingCharges: event.target.value }))} placeholder="0.00" /></label>
              </>}
              {['wholesale', 'construction', 'hospitality'].includes(form.industry) && (
                <label className="purchase-field purchase-field-wide">
                  {form.industry === 'wholesale' ? 'Pack / Case Spec' : form.industry === 'construction' ? 'Work / Stage Spec' : 'Room / Package Spec'}
                  <input value={form.itemSpec || ''} onChange={event => setForm(current => ({ ...current, itemSpec: event.target.value }))} placeholder="Optional default item specification" />
                </label>
              )}
            </div>
            {error && <p className="purchase-form-error" role="alert">{error}</p>}
          </div>
          <footer className="purchase-modal-footer"><button type="button" className="btn-secondary-action" disabled={saving} onClick={() => setShowForm(false)}>Cancel</button><button type="submit" className="btn-primary-action" disabled={saving}>{saving ? 'Saving…' : editingId ? 'Save changes' : 'Save item'}</button></footer>
        </form>
      </div>, document.body)}
    </div>
  )
}
