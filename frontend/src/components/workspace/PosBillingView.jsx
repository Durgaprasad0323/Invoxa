import React, { useMemo, useState } from 'react'
import { formatINR } from '../../utils/calculations'
import Icon from '../ui/Icon'

const todayIso = () => new Date().toISOString().slice(0, 10)
const blankItem = () => ({ name: '', category: 'General', sku: '', hsnSac: '', unit: 'Pcs', rate: '', buyPrice: '', taxRate: 18, itemType: 'product', trackInventory: false, stock: 0, minStock: 0 })

export default function PosBillingView({ products = [], businessProfile = {}, onAddProduct, onUpdateProduct, onDeleteProduct, onCompletePosBill }) {
  const [cart, setCart] = useState([])
  const [customer, setCustomer] = useState({
    name: 'Walk-in Customer',
    phone: '',
    email: '',
    gstin: '',
    address: '',
    city: businessProfile.city || '',
    state: businessProfile.state || 'Maharashtra'
  })
  const [seller, setSeller] = useState({
    name: businessProfile.name || 'My Business',
    gstin: businessProfile.gstin || '',
    phone: businessProfile.phone || '',
    email: businessProfile.email || '',
    address: businessProfile.address || '',
    city: businessProfile.city || '',
    state: businessProfile.state || 'Maharashtra',
    bankName: businessProfile.bankName || '',
    accountNumber: businessProfile.accountNumber || '',
    ifsc: businessProfile.ifsc || '',
    upiId: businessProfile.upiId || ''
  })
  const [invoiceDate, setInvoiceDate] = useState(todayIso)
  const [billNumber, setBillNumber] = useState(() => `POS-${Date.now().toString().slice(-6)}`)
  const [paymentMethod, setPaymentMethod] = useState('UPI')
  const [paymentStatus, setPaymentStatus] = useState('Paid')
  const [discountRate, setDiscountRate] = useState(0)
  const [editingItemId, setEditingItemId] = useState(null)
  const [isSaving, setIsSaving] = useState(false)
  const [showItemForm, setShowItemForm] = useState(false)
  const [editingCatalogId, setEditingCatalogId] = useState(null)
  const [itemForm, setItemForm] = useState(blankItem)
  const [itemFormError, setItemFormError] = useState('')
  const [catalogActionError, setCatalogActionError] = useState('')
  const [catalogSearch, setCatalogSearch] = useState('')
  const [catalogFilter, setCatalogFilter] = useState('All')

  const updateCustomer = (field, value) => setCustomer(previous => ({ ...previous, [field]: value }))
  const updateSeller = (field, value) => setSeller(previous => ({ ...previous, [field]: value }))

  const visibleProducts = useMemo(() => {
    const query = catalogSearch.trim().toLowerCase()
    return products.filter(product => {
      const isProduct = (product.itemType || (product.trackInventory ? 'product' : 'service')) === 'product'
      const kindMatches = catalogFilter === 'All' || (catalogFilter === 'Products' && isProduct) || (catalogFilter === 'Services' && !isProduct)
      const searchMatches = !query || [product.name, product.sku, product.category, product.hsnSac].some(value => String(value || '').toLowerCase().includes(query))
      return kindMatches && searchMatches
    })
  }, [products, catalogFilter, catalogSearch])

  const openNewItem = () => {
    setEditingCatalogId(null)
    setItemForm(blankItem())
    setItemFormError('')
    setShowItemForm(true)
  }

  const openEditItem = product => {
    setEditingCatalogId(product.id)
    setItemForm({
      ...blankItem(),
      ...product,
      rate: Number(product.rate ?? product.price ?? 0),
      itemType: product.itemType || (product.trackInventory ? 'product' : 'service'),
      trackInventory: Boolean(product.trackInventory),
      stock: Number(product.stock) || 0,
      minStock: Number(product.minStock) || 0
    })
    setItemFormError('')
    setShowItemForm(true)
  }

  const saveCatalogItem = async event => {
    event.preventDefault()
    const rate = Number(itemForm.rate)
    if (!itemForm.name.trim() || !Number.isFinite(rate) || rate < 0) {
      setItemFormError('Enter an item name and a valid selling price.')
      return
    }
    const isProduct = itemForm.itemType === 'product'
    const item = {
      ...itemForm,
      id: editingCatalogId || `prod_${Date.now()}`,
      name: itemForm.name.trim(),
      category: itemForm.category.trim() || 'General',
      sku: itemForm.sku.trim(),
      hsnSac: itemForm.hsnSac.trim(),
      unit: itemForm.unit.trim() || (isProduct ? 'Pcs' : 'Hour'),
      rate,
      price: rate,
      buyPrice: isProduct ? Number(itemForm.buyPrice) || 0 : 0,
      taxRate: Number(itemForm.taxRate) || 0,
      itemType: itemForm.itemType,
      trackInventory: isProduct && Boolean(itemForm.trackInventory),
      stock: isProduct && itemForm.trackInventory ? Math.max(0, Number(itemForm.stock) || 0) : 0,
      minStock: isProduct && itemForm.trackInventory ? Math.max(0, Number(itemForm.minStock) || 0) : 0
    }

    try {
      if (editingCatalogId) {
        await onUpdateProduct?.(editingCatalogId, item)
        setCart(previous => previous.map(line => line.id === item.id ? { ...line, ...item, qty: line.qty } : line))
      } else {
        const savedItem = await onAddProduct?.(item) || item
        addToCart(savedItem)
      }
      setShowItemForm(false)
      setEditingCatalogId(null)
    } catch (error) {
      setItemFormError(error.message || 'The item could not be saved.')
    }
  }

  const deleteCatalogItem = async product => {
    if (!window.confirm(`Delete ${product.name} from your item list?`)) return
    setCatalogActionError('')
    try {
      await onDeleteProduct?.(product.id)
      setCart(previous => previous.filter(item => item.id !== product.id))
    } catch (error) {
      setCatalogActionError(error.message || 'The item could not be deleted. Please try again.')
    }
  }

  const addToCart = (product) => {
    const existingIndex = cart.findIndex(item => item.id === product.id)
    if (existingIndex > -1) {
      const itemType = product.itemType || (product.trackInventory ? 'product' : 'service')
      if (itemType !== 'product') return
      setCart(previous => previous.map((item, index) => index === existingIndex
        ? { ...item, qty: item.qty + 1 }
        : item))
    } else {
      setCart(previous => [...previous, {
        ...product,
        rate: Number(product.rate ?? product.price) || 0,
        taxRate: Number(product.taxRate) || 0,
        qty: 1
      }])
    }
  }

  const updateCartItem = (id, field, value) => {
    setCart(previous => previous.map(item => {
      if (item.id !== id) return item
      if (field === 'rate' || field === 'taxRate') {
        return { ...item, [field]: value === '' ? '' : Number(value) }
      }
      return { ...item, [field]: value }
    }))
  }

  const updateQty = (id, delta) => {
    setCart(previous => previous
      .map(item => item.id === id ? { ...item, qty: item.qty + delta } : item)
      .filter(item => item.qty > 0))
  }

  const subtotal = cart.reduce((sum, item) => sum + (Number(item.rate) || 0) * item.qty, 0)
  const safeDiscountRate = Math.min(100, Math.max(0, Number(discountRate) || 0))
  const discountAmount = subtotal * safeDiscountRate / 100
  const taxableSubtotal = subtotal - discountAmount
  const tax = cart.reduce((sum, item) => {
    const itemBase = (Number(item.rate) || 0) * item.qty * (1 - safeDiscountRate / 100)
    return sum + itemBase * (Number(item.taxRate) || 0) / 100
  }, 0)
  const total = Math.round(taxableSubtotal + tax)
  const displayDate = invoiceDate
    ? new Date(`${invoiceDate}T00:00:00`).toLocaleDateString('en-IN')
    : ''

  const handlePrintReceipt = async () => {
    if (cart.length === 0) {
      alert('Please add at least one item to print a receipt.')
      return
    }
    if (!seller.name.trim() || !customer.name.trim() || !billNumber.trim()) {
      alert('Business name, customer name, and bill number are required.')
      return
    }

    const newInvoice = {
      id: `inv_pos_${Date.now()}`,
      docType: 'pos',
      invoiceNumber: billNumber.trim(),
      invoiceDate,
      dueDate: invoiceDate,
      status: paymentStatus,
      theme: 'emerald',
      layout: 'thermal',
      seller: { ...seller },
      client: { ...customer },
      items: cart.map(item => ({
        id: item.id,
        productId: item.id,
        itemType: item.itemType || (item.trackInventory ? 'product' : 'service'),
        description: item.name,
        hsnSac: item.hsnSac || '',
        quantity: item.qty,
        rate: Number(item.rate) || 0,
        taxRate: Number(item.taxRate) || 0,
        unit: item.unit || ''
      })),
      discountRate: safeDiscountRate,
      paymentDetails: {
        bankName: seller.bankName,
        accountNumber: seller.accountNumber,
        ifsc: seller.ifsc,
        upiId: seller.upiId
      },
      notes: `Payment method: ${paymentMethod}`
    }

    setIsSaving(true)
    try {
      const saved = await onCompletePosBill?.(newInvoice)
      if (saved === false) return
      window.print()
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="workspace-view-container">
      <div className="table-controls-bar">
        <div>
          <h3>POS Terminal &amp; 80mm Thermal Receipt</h3>
          <p className="section-subtext">Quick counter billing optimized for thermal receipt printers. Edit bill and item details before saving.</p>
        </div>
      </div>

      <div className="pos-terminal-layout">
        <div className="pos-items-catalog" data-plan-preview-allowed="true">
          <div className="pos-catalog-heading">
            <div><h4>Products &amp; Services</h4><p>Add an item here, then tap it to put it on this bill.</p></div>
            <button type="button" className="btn-primary-action" onClick={openNewItem}>+ Add item</button>
          </div>
          {catalogActionError && <p className="purchase-form-error" role="alert">{catalogActionError}</p>}
          <div className="pos-catalog-toolbar">
            <input aria-label="Search products and services" value={catalogSearch} onChange={event => setCatalogSearch(event.target.value)} placeholder="Search name, SKU or HSN/SAC" />
            <div className="tab-filters" role="group" aria-label="Filter item type">
              {['All', 'Products', 'Services'].map(value => <button type="button" key={value} className={`filter-btn ${catalogFilter === value ? 'active' : ''}`} onClick={() => setCatalogFilter(value)}>{value}</button>)}
            </div>
          </div>
          <div className="pos-items-grid">
            {visibleProducts.map(product => (
              <div key={product.id} className="pos-catalog-item">
                <button type="button" className="pos-item-card" onClick={() => addToCart(product)}>
                  <span className="pos-item-kind">{(product.itemType || (product.trackInventory ? 'product' : 'service')) === 'product' ? 'Product' : 'Service'}</span>
                  <span className="pos-item-name">{product.name}</span>
                  <span className="pos-item-price">{formatINR(Number(product.rate ?? product.price) || 0)}</span>
                  <small className="pos-item-hsn">HSN/SAC {product.hsnSac || '—'} · GST {Number(product.taxRate) || 0}%</small>
                </button>
                <div className="pos-catalog-item-actions">
                  <button type="button" onClick={() => openEditItem(product)} aria-label={`Edit ${product.name}`}><Icon name="edit" size={14} /> Edit</button>
                  <button type="button" className="danger" onClick={() => deleteCatalogItem(product)} aria-label={`Delete ${product.name}`}><Icon name="trash" size={14} /> Delete</button>
                </div>
              </div>
            ))}
            {visibleProducts.length === 0 && <div className="pos-catalog-empty"><p>{products.length ? 'No items match this search or filter.' : 'Your item list is empty. Add a product or service to start a POS bill.'}</p>{products.length === 0 && <button type="button" className="btn-secondary-action" onClick={openNewItem}>Add your first item</button>}</div>}
          </div>
        </div>

        <div className="thermal-receipt-container">
          <details className="pos-details-editor">
            <summary>Edit bill details</summary>
            <div className="pos-edit-fields">
              <h5>Business details</h5>
              <label>Business name<input value={seller.name} onChange={event => updateSeller('name', event.target.value)} /></label>
              <label>GSTIN<input value={seller.gstin} onChange={event => updateSeller('gstin', event.target.value)} /></label>
              <label>Phone<input value={seller.phone} onChange={event => updateSeller('phone', event.target.value)} /></label>
              <label>Address<input value={seller.address} onChange={event => updateSeller('address', event.target.value)} /></label>
              <div className="pos-edit-fields-row">
                <label>City<input value={seller.city} onChange={event => updateSeller('city', event.target.value)} /></label>
                <label>State<input value={seller.state} onChange={event => updateSeller('state', event.target.value)} /></label>
              </div>
              <label>UPI ID<input value={seller.upiId} onChange={event => updateSeller('upiId', event.target.value)} /></label>

              <h5>Bill and customer</h5>
              <label>Bill number<input value={billNumber} onChange={event => setBillNumber(event.target.value)} /></label>
              <label>Bill date<input type="date" value={invoiceDate} onChange={event => setInvoiceDate(event.target.value)} /></label>
              <label>Customer name<input value={customer.name} onChange={event => updateCustomer('name', event.target.value)} /></label>
              <label>Customer phone<input type="tel" value={customer.phone} onChange={event => updateCustomer('phone', event.target.value)} /></label>
              <label>Customer email<input type="email" value={customer.email} onChange={event => updateCustomer('email', event.target.value)} /></label>
              <label>Customer GSTIN<input value={customer.gstin} onChange={event => updateCustomer('gstin', event.target.value)} /></label>
              <label>Customer address<input value={customer.address} onChange={event => updateCustomer('address', event.target.value)} /></label>
              <div className="pos-edit-fields-row">
                <label>Customer city<input value={customer.city} onChange={event => updateCustomer('city', event.target.value)} /></label>
                <label>Customer state<input value={customer.state} onChange={event => updateCustomer('state', event.target.value)} /></label>
              </div>
              <div className="pos-edit-fields-row">
                <label>Payment method
                  <select value={paymentMethod} onChange={event => setPaymentMethod(event.target.value)}>
                    <option>UPI</option><option>Cash</option><option>Card</option><option>Bank transfer</option><option>Credit</option>
                  </select>
                </label>
                <label>Payment status
                  <select value={paymentStatus} onChange={event => setPaymentStatus(event.target.value)}>
                    <option>Paid</option><option>Unpaid</option>
                  </select>
                </label>
              </div>
              <label>Discount (%)<input type="number" min="0" max="100" step="0.01" value={discountRate} onChange={event => setDiscountRate(event.target.value)} /></label>
            </div>
          </details>

          <div className="thermal-paper">
            <div className="thermal-header">
              <h3>{seller.name || 'Business Name'}</h3>
              <p>TAX INVOICE / POS RECEIPT</p>
              {seller.gstin && <p>GSTIN: {seller.gstin}</p>}
              {seller.phone && <p>Phone: {seller.phone}</p>}
              {seller.address && <p>{seller.address}</p>}
              {(seller.city || seller.state) && <p>{[seller.city, seller.state].filter(Boolean).join(', ')}</p>}
              <p>Date: {displayDate}</p>
              <p>Bill No: {billNumber}</p>
              <div className="dotted-line">--------------------------------</div>
            </div>

            <div className="pos-receipt-customer">
              <strong>{customer.name || 'Customer'}</strong>
              {customer.phone && <span>{customer.phone}</span>}
              {customer.email && <span>{customer.email}</span>}
              {customer.gstin && <span>GSTIN: {customer.gstin}</span>}
              {customer.address && <span>{customer.address}</span>}
              {(customer.city || customer.state) && <span>{[customer.city, customer.state].filter(Boolean).join(', ')}</span>}
            </div>

            <div className="dotted-line">--------------------------------</div>

            <div className="thermal-items-list">
              {cart.length === 0 ? (
                <p className="empty-cart-hint">Tap an item in Products &amp; Services to add it</p>
              ) : cart.map(item => (
                <div key={item.id} className="thermal-item-row">
                  <div className="item-meta">
                    <span className="name">{item.name}</span>
                    <small>{(item.itemType || (item.trackInventory ? 'product' : 'service')) === 'product' ? `${item.qty} × ` : ''}{formatINR(Number(item.rate) || 0)} · GST {Number(item.taxRate) || 0}%</small>
                    {item.hsnSac && <small>HSN/SAC {item.hsnSac}</small>}
                    {editingItemId === item.id && (
                      <div className="pos-item-edit-panel no-print">
                        <label>Description<input value={item.name} onChange={event => updateCartItem(item.id, 'name', event.target.value)} /></label>
                        <label>HSN/SAC<input value={item.hsnSac || ''} onChange={event => updateCartItem(item.id, 'hsnSac', event.target.value)} /></label>
                        <div className="pos-edit-fields-row">
                          <label>Rate<input type="number" min="0" step="0.01" value={item.rate} onChange={event => updateCartItem(item.id, 'rate', event.target.value)} /></label>
                          <label>GST %<input type="number" min="0" max="100" step="0.01" value={item.taxRate} onChange={event => updateCartItem(item.id, 'taxRate', event.target.value)} /></label>
                        </div>
                      </div>
                    )}
                    <button type="button" className="pos-item-edit-toggle no-print" onClick={() => setEditingItemId(editingItemId === item.id ? null : item.id)}>
                      {editingItemId === item.id ? 'Done editing' : 'Edit item details'}
                    </button>
                  </div>
                  {(item.itemType || (item.trackInventory ? 'product' : 'service')) === 'product' && <div className="item-qty-actions no-print">
                    <button type="button" aria-label={`Remove one ${item.name}`} onClick={() => updateQty(item.id, -1)}>-</button>
                    <span>{item.qty}</span>
                    <button type="button" aria-label={`Add one ${item.name}`} onClick={() => updateQty(item.id, 1)}>+</button>
                  </div>}
                  <span className="item-sub">{formatINR(item.qty * (Number(item.rate) || 0))}</span>
                </div>
              ))}
            </div>

            <div className="dotted-line">--------------------------------</div>

            <div className="thermal-totals">
              <div className="calc-row"><span>Subtotal:</span><span>{formatINR(subtotal)}</span></div>
              {discountAmount > 0 && <div className="calc-row"><span>Discount ({safeDiscountRate}%):</span><span>-{formatINR(discountAmount)}</span></div>}
              <div className="calc-row"><span>GST:</span><span>{formatINR(tax)}</span></div>
              <div className="calc-row grand-total-row"><strong>GRAND TOTAL:</strong><strong>{formatINR(total)}</strong></div>
            </div>

            <div className="dotted-line">--------------------------------</div>

            <div className="thermal-footer">
              <p>Payment: {paymentMethod} · {paymentStatus}</p>
              {paymentMethod === 'UPI' && seller.upiId && <p>UPI ID: {seller.upiId}</p>}
              <p className="thankyou-msg">*** THANK YOU! VISIT AGAIN ***</p>
            </div>

            <button className="thermal-print-btn no-print" onClick={handlePrintReceipt} disabled={isSaving}>
              {isSaving ? 'Saving bill…' : ' Save & Print 80mm Receipt'}
            </button>
          </div>
        </div>
      </div>

      {showItemForm && <div className="purchase-modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setShowItemForm(false) }}>
        <form className="purchase-modal pos-item-modal" data-plan-preview-allowed="true" onSubmit={saveCatalogItem} role="dialog" aria-modal="true" aria-labelledby="pos-item-title">
          <header className="purchase-modal-header"><div><span className="purchases-eyebrow">POS ITEM LIST</span><h2 id="pos-item-title">{editingCatalogId ? 'Edit product or service' : 'Add product or service'}</h2><p>Save it to the shared item list and add new items straight to this bill.</p></div><button type="button" className="purchase-modal-close" aria-label="Close item form" onClick={() => setShowItemForm(false)}>×</button></header>
          <div className="purchase-modal-content"><div className="purchase-form-grid">
            <label className="purchase-field purchase-field-wide">Item name *<input autoFocus required value={itemForm.name} onChange={event => setItemForm(current => ({ ...current, name: event.target.value }))} placeholder="Product or service name" /></label>
            <label className="purchase-field">Item type<select value={itemForm.itemType} onChange={event => setItemForm(current => ({ ...current, itemType: event.target.value, trackInventory: event.target.value === 'product' ? current.trackInventory : false, unit: event.target.value === 'product' ? 'Pcs' : 'Hour' }))}><option value="product">Product</option><option value="service">Service</option></select></label>
            <label className="purchase-field">Category<input value={itemForm.category} onChange={event => setItemForm(current => ({ ...current, category: event.target.value }))} placeholder="General" /></label>
            <label className="purchase-field">SKU / code<input value={itemForm.sku} onChange={event => setItemForm(current => ({ ...current, sku: event.target.value }))} /></label>
            <label className="purchase-field">HSN / SAC<input value={itemForm.hsnSac} onChange={event => setItemForm(current => ({ ...current, hsnSac: event.target.value }))} /></label>
            <label className="purchase-field">Unit<input value={itemForm.unit} onChange={event => setItemForm(current => ({ ...current, unit: event.target.value }))} placeholder={itemForm.itemType === 'product' ? 'Pcs' : 'Hour'} /></label>
            <label className="purchase-field">Selling price (₹) *<input type="number" min="0" step="0.01" required value={itemForm.rate} onChange={event => setItemForm(current => ({ ...current, rate: event.target.value }))} /></label>
            <label className="purchase-field">GST rate<select value={itemForm.taxRate} onChange={event => setItemForm(current => ({ ...current, taxRate: event.target.value }))}>{[0, 3, 5, 12, 18, 28].map(rate => <option key={rate} value={rate}>{rate}%</option>)}</select></label>
            {itemForm.itemType === 'product' && <>
              <label className="purchase-field">Cost / buy price (₹)<input type="number" min="0" step="0.01" value={itemForm.buyPrice} onChange={event => setItemForm(current => ({ ...current, buyPrice: event.target.value }))} /></label>
              <label className="purchase-field purchase-stock-toggle"><span><input type="checkbox" checked={Boolean(itemForm.trackInventory)} onChange={event => setItemForm(current => ({ ...current, trackInventory: event.target.checked }))} /> Track stock for this product</span></label>
              {itemForm.trackInventory && <>
                <label className="purchase-field">Opening stock<input type="number" min="0" step="any" value={itemForm.stock} onChange={event => setItemForm(current => ({ ...current, stock: event.target.value }))} /></label>
                <label className="purchase-field">Low stock alert at<input type="number" min="0" step="any" value={itemForm.minStock} onChange={event => setItemForm(current => ({ ...current, minStock: event.target.value }))} /></label>
              </>}
            </>}
          </div>{itemFormError && <p className="purchase-form-error" role="alert">{itemFormError}</p>}</div>
          <footer className="purchase-modal-footer"><button type="button" className="btn-secondary-action" onClick={() => setShowItemForm(false)}>Cancel</button><button type="submit" className="btn-primary-action">{editingCatalogId ? 'Save changes' : 'Save item and add to bill'}</button></footer>
        </form>
      </div>}
    </div>
  )
}
