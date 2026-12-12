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
  const getBreadcrumbTitle = () => {
    switch (activeTab) {
      case 'invoices': return 'Invoices'
      case 'quotations': return 'Quotations'
      case 'templates': return 'Templates'
      case 'customers': return 'Customers'
      case 'products': return 'Products'
      case 'payments': return 'Payments'
      case 'purchases': return 'Purchases'
      case 'expenses': return 'Expenses'
      case 'inventory': return 'Inventory'
      case 'credit-notes': return 'Credit Notes'
      case 'einvoices': return 'E-Invoices'
      case 'ewaybills': return 'E-Way Bills'
      case 'subscriptions': return 'Plans'
      case 'api': return 'Developer API'
      case 'invite-users': return 'Team'
      case 'settings': return 'Settings'
      case 'refer': return 'Refer & Earn'
      case 'pos': return 'POS Billing'
      default: return 'Workspace'
    }
  }

  return (
    <header className="swipe-header">
      <div className="swipe-header-left">
        <button
          type="button"
          className="mobile-hamburger-btn"
          onClick={onToggleMobileMenu}
          aria-label="Toggle navigation menu"
        >
          <Icon name="menu" size={20} />
        </button>
        <span className="breadcrumb-title">{getBreadcrumbTitle()}</span>
        <span className="mobile-breadcrumb-title">
          {activeTab === 'invoices' ? 'Invoices' :
           activeTab === 'templates' ? 'Templates' :
           activeTab === 'pos' ? 'POS Billing' :
           activeTab === 'products' ? 'Products & Services' :
           activeTab === 'payments' ? 'Payments' :
           activeTab === 'ewaybills' ? 'E-Way Bills' : 'Invoxa'}
        </span>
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
          placeholder={
            activeTab === 'customers' ? 'Search customers...' :
            activeTab === 'products' ? 'Search products...' :
            activeTab === 'payments' ? 'Search payments...' :
            activeTab === 'purchases' ? 'Search purchases...' :
            activeTab === 'expenses' ? 'Search expenses...' :
            activeTab === 'quotations' ? 'Search quotes...' :
            activeTab === 'inventory' ? 'Search stock...' :
            'Search invoices...'
          }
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
