import React from 'react'
import Icon from '../ui/Icon'

export default function WorkspaceHeader({
  activeTab,
  onNewInvoice,
  onNewQuotation,
  onSearchSubmit,
  searchQuery,
  setSearchQuery,
  onToggleMobileMenu
}) {
  const FEATURE_META = {
    invoices: { title: 'Invoices', icon: 'fileText', placeholder: 'Search invoices...' },
    quotations: { title: 'Quotations', icon: 'fileCheck', placeholder: 'Search quotes...' },
    templates: { title: 'Templates', icon: 'sparkles', placeholder: 'Search templates...' },
    customers: { title: 'Customers', icon: 'users', placeholder: 'Search customers...' },
    products: { title: 'Products & Services', icon: 'package', placeholder: 'Search products...' },
    payments: { title: 'Payments', icon: 'wallet', placeholder: 'Search payments...' },
    purchases: { title: 'Purchases', icon: 'shoppingBag', placeholder: 'Search purchases...' },
    expenses: { title: 'Expenses', icon: 'receipt', placeholder: 'Search expenses...' },
    inventory: { title: 'Inventory', icon: 'layers', placeholder: 'Search stock...' },
    'credit-notes': { title: 'Credit Notes', icon: 'fileText', placeholder: 'Search credit notes...' },
    einvoices: { title: 'E-Invoices', icon: 'shieldCheck', placeholder: 'Search e-invoices...' },
    ewaybills: { title: 'E-Way Bills', icon: 'truck', placeholder: 'Search e-way bills...' },
    subscriptions: { title: 'Plans & Billing', icon: 'crown', placeholder: 'Search...' },
    api: { title: 'Developer API', icon: 'code', placeholder: 'Search...' },
    settings: { title: 'Settings', icon: 'settings', placeholder: 'Search settings...' },
    pos: { title: 'POS Billing', icon: 'zap', placeholder: 'Search items...' }
  }
  const activeFeature = FEATURE_META[activeTab] || { title: 'Workspace', icon: 'fileText', placeholder: 'Search...' }

  return (
    <header className="swipe-header" data-feature={activeTab}>
      <div className="swipe-header-left">
        <button
          type="button"
          className="mobile-hamburger-btn"
          onClick={onToggleMobileMenu}
          aria-label="Toggle navigation menu"
        >
          <Icon name="menu" size={20} />
        </button>
        <span className="header-feature-badge" aria-hidden="true">
          <Icon name={activeFeature.icon} size={15} />
        </span>
        <span className="breadcrumb-title">{activeFeature.title}</span>
        <span className="mobile-breadcrumb-title">{activeFeature.title}</span>
      </div>

      {/* Compact Search Bar */}
      <form
        className="swipe-search-container"
        onSubmit={(event) => {
          event.preventDefault()
          onSearchSubmit?.()
        }}
      >
        <span className="search-icon" aria-hidden="true"><Icon name="search" size={15} /></span>
        <input
          type="text"
          className="swipe-search-input"
          placeholder={activeFeature.placeholder}
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
        {searchQuery && (
          <button
            type="button"
            className="search-clear-btn"
            aria-label="Clear search"
            onClick={() => setSearchQuery('')}
          >
            <Icon name="x" size={13} />
          </button>
        )}
      </form>

      {/* Right Action Buttons */}
      <div className="swipe-header-right">
        <button
          className="header-action-btn quote-action-btn"
          onClick={onNewQuotation}
        >
          + Quote
        </button>

        <button
          className="header-action-btn primary-action-btn"
          onClick={onNewInvoice}
        >
          + New Invoice
        </button>

      </div>
    </header>
  )
}
