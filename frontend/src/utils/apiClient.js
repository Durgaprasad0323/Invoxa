const API_BASE_URL = import.meta.env.VITE_API_URL
  ? (import.meta.env.VITE_API_URL.replace(/\/+$/, '').endsWith('/api') ? import.meta.env.VITE_API_URL.replace(/\/+$/, '') : `${import.meta.env.VITE_API_URL.replace(/\/+$/, '')}/api`)
  : (typeof window !== 'undefined'
      ? (import.meta.env.DEV ? '/api' : 'https://invoxa-api-nqo8.onrender.com/api')
      : 'http://localhost:5000/api')

// Helper for authorized API calls
async function request(endpoint, options = {}) {
  const token = localStorage.getItem('invoxa_token')
  const headers = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.headers || {})
  }

  try {
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), 75000)
    const res = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...options,
      signal: options.signal || controller.signal,
      headers
    })
    clearTimeout(timeoutId)

    const responseText = await res.text()
    let data = {}
    if (responseText.trim()) {
      try {
        data = JSON.parse(responseText)
      } catch {
        const message = res.ok
          ? 'The server returned an invalid response. Please check that the local API server is running.'
          : `The server returned an unreadable response (HTTP ${res.status}). Please check the API server.`
        throw new Error(message)
      }
    } else if (res.status !== 204) {
      throw new Error(`The server returned an empty response (HTTP ${res.status}). Please check that the API server is running.`)
    }

    if (!res.ok) {
      const error = new Error(data.error || 'API Request failed')
      Object.assign(error, data)
      throw error
    }
    return data
  } catch (err) {
    console.warn(`[API error] ${endpoint}:`, err.message)
    if (err.name === 'AbortError') {
      throw new Error('The server took too long to respond. Please try again in a moment.')
    }
    throw err
  }
}

export const api = {
  wakeServer: () => request('/health', { method: 'GET' }),
  // Auth
  login: (email, password) => request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password })
  }),

  sendRegistrationOtp: (data) => request('/auth/register-send-otp', {
    method: 'POST',
    body: JSON.stringify(data)
  }),

  verifyRegistrationOtp: (data) => request('/auth/register-verify', {
    method: 'POST',
    body: JSON.stringify(data)
  }),

  sendOtp: (phone) => request('/auth/send-otp', {
    method: 'POST',
    body: JSON.stringify({ phone })
  }),

  verifyOtp: (phone, otp) => request('/auth/verify-otp', {
    method: 'POST',
    body: JSON.stringify({ phone, otp })
  }),

  forgotPasswordSendOtp: (email) => request('/auth/forgot-password-send', {
    method: 'POST',
    body: JSON.stringify({ email })
  }),

  forgotPasswordReset: (data) => request('/auth/forgot-password-reset', {
    method: 'POST',
    body: JSON.stringify(data)
  }),

  getMe: () => request('/auth/me'),

  updateCompanyProfile: (profile) => request('/auth/company', {
    method: 'PUT',
    body: JSON.stringify(profile)
  }),

  // Invoices
  getInvoices: () => request('/invoices'),
  createInvoice: (inv) => request('/invoices', {
    method: 'POST',
    body: JSON.stringify(inv)
  }),
  updateInvoice: (id, inv) => request(`/invoices/${id}`, {
    method: 'PUT',
    body: JSON.stringify(inv)
  }),
  deleteInvoice: (id) => request(`/invoices/${id}`, {
    method: 'DELETE'
  }),

  // Credit notes
  getCreditNotes: () => request('/credit-notes'),
  createCreditNote: (creditNote) => request('/credit-notes', {
    method: 'POST',
    body: JSON.stringify(creditNote)
  }),
  deleteCreditNote: (id) => request(`/credit-notes/${id}`, {
    method: 'DELETE'
  }),

  // Developer API keys and API integration
  getDeveloperKeys: () => request('/developer/keys'),
  createDeveloperKey: (name, environment = 'live', developerInfo) => request('/developer/keys', {
    method: 'POST',
    body: JSON.stringify({ name, environment, developerInfo })
  }),
  revokeDeveloperKey: (id) => request(`/developer/keys/${id}`, {
    method: 'DELETE'
  }),
  verifyDeveloperKey: (secret) => request('/v1/status', {
    method: 'GET',
    headers: { Authorization: `Bearer ${secret}` }
  }),
  createApiSampleInvoice: (secret) => request('/v1/invoices', {
    method: 'POST',
    headers: { Authorization: `Bearer ${secret}` },
    body: JSON.stringify({
      client: { name: 'Invoxa API Sample Customer', city: 'Mumbai', state: 'Maharashtra' },
      items: [{ description: 'Sample item created from the Developer API page', quantity: 1, rate: 100, taxRate: 18 }],
      notes: 'Created by the Invoxa Developer API sample request.'
    })
  }),

  // Customers
  getCustomers: () => request('/customers'),
  createCustomer: (cust) => request('/customers', {
    method: 'POST',
    body: JSON.stringify(cust)
  }),
  bulkCreateCustomers: records => request('/customers/bulk', {
    method: 'POST',
    body: JSON.stringify({ records })
  }),
  updateCustomer: (id, cust) => request(`/customers/${id}`, {
    method: 'PUT',
    body: JSON.stringify(cust)
  }),
  deleteCustomer: (id) => request(`/customers/${id}`, {
    method: 'DELETE'
  }),

  // Products
  getProducts: () => request('/products'),
  createProduct: (prod) => request('/products', {
    method: 'POST',
    body: JSON.stringify(prod)
  }),
  bulkCreateProducts: records => request('/products/bulk', {
    method: 'POST',
    body: JSON.stringify({ records })
  }),
  updateProduct: (id, prod) => request(`/products/${id}`, {
    method: 'PUT',
    body: JSON.stringify(prod)
  }),
  deleteProduct: (id) => request(`/products/${id}`, {
    method: 'DELETE'
  }),

  // Purchases and supplier payments
  getPurchases: () => request('/purchases'),
  createPurchase: (purchase) => request('/purchases', {
    method: 'POST',
    body: JSON.stringify(purchase)
  }),
  updatePurchase: (id, purchase) => request(`/purchases/${id}`, {
    method: 'PUT',
    body: JSON.stringify(purchase)
  }),
  recordPurchasePayment: (id, payment) => request(`/purchases/${id}/payments`, {
    method: 'POST',
    body: JSON.stringify(payment)
  }),
  deletePurchase: (id) => request(`/purchases/${id}`, { method: 'DELETE' }),

  // Expenses and expense payments
  getExpenses: () => request('/expenses'),
  getExpenseReceipt: (id) => request(`/expenses/${id}/receipt`),
  createExpense: (expense) => request('/expenses', {
    method: 'POST',
    body: JSON.stringify(expense)
  }),
  updateExpense: (id, expense) => request(`/expenses/${id}`, {
    method: 'PUT',
    body: JSON.stringify(expense)
  }),
  recordExpensePayment: (id, payment) => request(`/expenses/${id}/payments`, {
    method: 'POST',
    body: JSON.stringify(payment)
  }),
  deleteExpense: (id) => request(`/expenses/${id}`, { method: 'DELETE' }),

  // Super Admin
  getAdminStats: () => request('/admin/stats'),
  getAllUsers: () => request('/admin/users'),
  updateUserPlan: (id, plan) => request(`/admin/users/${id}/plan`, {
    method: 'PUT',
    body: JSON.stringify({ plan })
  }),
  toggleUserStatus: (id) => request(`/admin/users/${id}/status`, {
    method: 'PUT'
  }),

  // Payments & Subscriptions
  createSubscriptionOrder: (plan = 'pro', billingCycle = 'yearly') => request('/payments/order', {
    method: 'POST',
    body: JSON.stringify({ plan, billingCycle })
  }),
  verifySubscriptionPayment: (payment) => request('/payments/verify', {
    method: 'POST',
    body: JSON.stringify(payment)
  }),

  // Free Pro trial
  getProTrial: () => request('/plans/pro-trial'),
  startProTrial: () => request('/plans/pro-trial/start', { method: 'POST' }),
  consumeProTrialCreation: (usage) => request('/plans/pro-trial/creation', {
    method: 'POST',
    body: JSON.stringify(usage)
  })
}
