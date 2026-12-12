import React from 'react'
import Icon from './ui/Icon'
import KrinvoiceLogo, { KrinvoiceMark } from './ui/KrinvoiceLogo'

export default function LandingPage({
  onCreateInvoice,
  onOpenDashboard
}) {
  const features = [
    {
      icon: 'fileText',
      title: 'Invoices and quotations',
      description: 'Prepare tax invoices and quotations with customer and item details.'
    },
    { 
      icon: 'wallet',
      title: 'GST calculations',
      description: 'Calculate applicable GST and show tax amounts clearly on your billing documents.'
    },
    {
      icon: 'layout',
      title: 'Professional Templates',
      description: 'Choose from modern, clean templates optimized for Indian businesses and global clients.'
    },
    {
      icon: 'users',
      title: 'Customer and item records',
      description: 'Keep customer and product or service details ready for your billing workflow.'
    },
    {
      icon: 'clock',
      title: 'Payment Tracking',
      description: 'Keep track of paid, pending, and overdue invoices in one unified dashboard.'
    },
    {
      icon: 'download',
      title: 'Instant PDF Export',
      description: 'Download crisp, high-resolution tax invoice PDFs ready to email or WhatsApp directly.'
    }
  ]

  const industries = [
    'IT & SaaS Services',
    'Interior Design & Architecture',
    'Healthcare & Clinics',
    'Manufacturing & Supply',
    'Freelancers & Creators',
    'Consulting & Legal',
    'Retail & E-commerce',
    'Construction & Logistics'
  ]

  return (
    <div className="landing-page">
      {/* HERO SECTION */}
      <section className="hero-section krin-hero" id="home">
        <div className="krin-hero-bg" aria-hidden="true">
          <div className="krin-grid-overlay" />
          <div className="krin-orb krin-orb-one" />
          <div className="krin-orb krin-orb-two" />
        </div>
        <div className="hero-content">
          <div className="announcement">
            <Icon name="sparkles" size={14} /> Next-Gen GST Billing by Krinvoice
          </div>

          <h1>
            Create invoices
            <br />
            <span>the smarter way.</span>
          </h1>

          <p className="hero-description">
            Create invoices and quotations, manage billing details, calculate GST,
            and export PDF documents from one workspace.
          </p>

          <div className="hero-buttons">
            <button type="button" onClick={onCreateInvoice} className="primary-btn">
              Create Invoice <Icon name="arrowUpRight" size={16} />
            </button>
            <button
              type="button"
              className="secondary-btn"
              onClick={onOpenDashboard}
            >
              Open Dashboard
            </button>
          </div>

          <div className="hero-trust">
            <span><Icon name="checkCircle" size={15} /> Instant Auto GST Calculation</span>
            <span><Icon name="checkCircle" size={15} /> Undo &amp; Revert Editing</span>
            <span><Icon name="checkCircle" size={15} /> One-Click PDF Export</span>
          </div>
        </div>

        {/* HERO VISUAL PREVIEW CARD */}
        <div className="hero-visual">
          <div className="floating-label label-one">
              <Icon name="fileText" size={15} /> Invoice preview
          </div>

          <div className="invoice-card" onClick={onOpenDashboard} style={{ cursor: 'pointer' }} title="Click to view in dashboard">
            <div className="invoice-top">
              <div>
                <span className="invoice-small">LIVE PREVIEW</span>
                <h3>Krinvoice Enterprise</h3>
              </div>
              <div className="invoice-logo krin-preview-mark"><KrinvoiceMark size={24} /></div>
            </div>

            <div className="invoice-number">
              <div>
                <span>INVOICE NUMBER</span>
                <strong>#INV-2026-001</strong>
              </div>
              <div className="paid-badge">UNPAID</div>
            </div>

            <div className="invoice-divider"></div>

            <div className="invoice-details">
              <div>
                <span>BILL TO</span>
                <strong>Mehta Homes</strong>
                <small>Mumbai, Maharashtra</small>
              </div>
              <div>
                <span>INVOICE DATE</span>
                <strong>14 Nov 2026</strong>
              </div>
            </div>

            <div className="invoice-table">
              <div className="table-heading">
                <span>DESCRIPTION</span>
                <span>AMOUNT</span>
              </div>
              <div className="table-row">
                <span>Kitchen Design & 3D Render</span>
                <strong>₹45,000</strong>
              </div>
              <div className="table-row">
                <span>GST (18%)</span>
                <strong>₹8,100</strong>
              </div>
            </div>

            <div className="invoice-total">
              <span>Total Amount</span>
              <strong>₹53,100</strong>
            </div>

            <div className="invoice-footer">
              <span><Icon name="checkCircle" size={14} /> Created with Krinvoice</span>
              <span>PDF Ready</span>
            </div>
          </div>

          <div className="floating-label label-two">
            <Icon name="checkCircle" size={16} /> GST Calculated
          </div>
        </div>
      </section>

      {/* FEATURES SECTION */}
      <section className="features-section" id="features">
        <div className="section-heading">
          <span className="eyebrow">POWERFUL FEATURES</span>
          <h2>Everything your business needs.</h2>
          <p>Simple tools to make invoicing easier, smarter, and faster.</p>
        </div>

        <div className="features-grid">
          {features.map((feature, index) => (
            <div className="feature-card" key={index}>
              <div className="feature-icon"><Icon name={feature.icon} size={22} /></div>
              <h3>{feature.title}</h3>
              <p>{feature.description}</p>
              <a href="#how-it-works">Learn more <Icon name="arrowUpRight" size={14} /></a>
            </div>
          ))}
        </div>
      </section>

      {/* HOW IT WORKS */}
      <section className="how-section" id="how-it-works">
        <div className="section-heading">
          <span className="eyebrow">SIMPLE PROCESS</span>
          <h2>Three steps to create an invoice.</h2>
        </div>

        <div className="steps-grid">
          <div className="step-card">
            <span className="step-number">01</span>
            <h3>Enter your details</h3>
            <p>Enter your business and customer details, then choose an invoice or quotation type.</p>
          </div>

          <div className="step-card">
            <span className="step-number">02</span>
            <h3>Add items and review tax</h3>
            <p>Add products or services, quantities, prices, and GST details. Review the calculated totals.</p>
          </div>

          <div className="step-card">
            <span className="step-number">03</span>
            <h3>Edit, Undo & Download PDF</h3>
            <p>Review the document, make any edits, then save it or download a PDF.</p>
          </div>
        </div>
      </section>

      {/* INDUSTRIES */}
      <section className="industries-section" id="industries">
        <div className="section-heading">
          <span className="eyebrow">MADE FOR YOUR BUSINESS</span>
          <h2>Solutions for every industry.</h2>
          <p>Compliant invoice templates tailored for your business domain.</p>
        </div>

        <div className="industry-grid">
          {industries.map((industry, index) => (
            <div className="industry-card" key={index}>
              <Icon name="sparkles" size={15} />
              {industry}
              <span className="industry-arrow"><Icon name="arrowUpRight" size={15} /></span>
            </div>
          ))}
        </div>
      </section>

      {/* CTA SECTION */}
      <section className="cta-section">
        <div>
          <span className="eyebrow">START SMARTER BILLING</span>
          <h2>Spend less time creating invoices.</h2>
          <p>Make your business billing and GST management 10x faster with Krinvoice.</p>
        </div>
        <button type="button" onClick={onCreateInvoice} className="cta-button">
          Create Invoice Now <Icon name="arrowUpRight" size={16} />
        </button>
      </section>

      {/* FOOTER */}
      <footer className="footer">
        <div className="brand">
          <KrinvoiceLogo size={26} />
        </div>

        <p>Smarter invoicing. Simpler business.</p>

        <span>© 2026 Krinvoice. All rights reserved.</span>
      </footer>
    </div>
  )
}
