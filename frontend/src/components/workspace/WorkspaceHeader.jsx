import React from 'react'
import Icon from '../ui/Icon'

export default function WorkspaceHeader({
  activeTab,
  onNewInvoice,
  onNewQuotation,
  onOpenPos,
  onOpenTemplates,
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

      {/* Center Search Bar */}
      <div className="swipe-search-container">
        <span className="search-icon" aria-hidden="true"><Icon name="search" size={17} /></span>
        <input
          type="text"
          className="swipe-search-input"
          placeholder="Search invoices, customers, HSN..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>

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
