import mongoose from 'mongoose'

const invoiceItemSchema = new mongoose.Schema({
  id: { type: String },
  productId: { type: String },
  itemType: { type: String, enum: ['product', 'service'] },
  description: { type: String },
  hsnSac: { type: String },
  quantity: { type: Number, default: 1 },
  rate: { type: Number, default: 0 },
  taxRate: { type: Number, default: 18 },
  unit: { type: String }
}, { _id: false })

const customerCreditApplicationSchema = new mongoose.Schema({
  creditNoteId: { type: String, required: true },
  amount: { type: Number, required: true, min: 0 }
}, { _id: false })

const invoicePaymentSchema = new mongoose.Schema({
  id: { type: String, required: true },
  amount: { type: Number, required: true, min: 0 },
  date: { type: String },
  method: { type: String },
  reference: { type: String },
  notes: { type: String },
  createdAt: { type: Date, default: Date.now }
}, { _id: false })

const eWayBillSchema = new mongoose.Schema({
  number: { type: String, trim: true },
  validUntil: { type: String },
  transportMode: { type: String, enum: ['road', 'rail', 'air', 'ship', 'other'] },
  transporterName: { type: String, trim: true },
  transporterId: { type: String, trim: true },
  vehicleNumber: { type: String, trim: true },
  distanceKm: { type: Number, min: 0 },
  transportDocumentNumber: { type: String, trim: true },
  transportDocumentDate: { type: String },
  recordedAt: { type: Date }
}, { _id: false })

const sellerSchema = new mongoose.Schema({
  name: { type: String },
  gstin: { type: String },
  phone: { type: String },
  email: { type: String },
  address: { type: String },
  city: { type: String },
  state: { type: String },
  pincode: { type: String },
  pan: { type: String },
  authorizedSignatory: { type: String }
}, { _id: false })

const invoiceSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  companyId: { type: String, required: true },
  userId: { type: String, required: true },
  invoiceNumber: { type: String, required: true },
  docType: { type: String, default: 'invoice' },
  rcm: { type: Boolean, default: false },
  inventorySynced: { type: Boolean, default: false },
  inventoryProductQuantities: { type: mongoose.Schema.Types.Mixed, default: {} },
  creationSource: { type: String, enum: ['invoice-editor', 'template-mixer'] },
  customerId: { type: String },
  invoiceDate: { type: String },
  dueDate: { type: String },
  status: { type: String, default: 'Unpaid' },
  theme: { type: String, default: 'emerald' },
  themeColor: { type: String },
  layout: { type: String, default: 'band' },
  artStyle: { type: String },
  paperTexture: { type: String },
  stampActive: { type: String },
  logoImgUrl: { type: String },
  sigType: { type: String, enum: ['script', 'drawn', 'none'] },
  sigImgData: { type: String },
  verifiedSeal: { type: Boolean, default: true },
  reviewQrUrl: { type: String },
  renderedHtml: { type: String },
  renderedHtmlVersion: { type: Number, default: 0 },
  manualPreviewHtml: { type: String },
  templateId: { type: String },
  templateStyle: { type: mongoose.Schema.Types.Mixed },
  templateRenderOptions: { type: mongoose.Schema.Types.Mixed },
  advancePaid: { type: Number, default: 0 },
  poNumber: { type: String },
  seller: { type: sellerSchema },
  client: {
    name: { type: String },
    city: { type: String },
    state: { type: String },
    gstin: { type: String },
    email: { type: String },
    phone: { type: String },
    address: { type: String },
    pincode: { type: String }
  },
  items: [invoiceItemSchema],
  discountRate: { type: Number, default: 0 },
  isInterState: { type: Boolean, default: undefined },
  customerCreditApplied: { type: Number, default: 0, min: 0 },
  customerCreditApplications: [customerCreditApplicationSchema],
  payments: { type: [invoicePaymentSchema], default: [] },
  paymentDetails: {
    bankName: { type: String },
    accountNumber: { type: String },
    ifsc: { type: String },
    branch: { type: String },
    upiId: { type: String },
    upiQrUrl: { type: String }
  },
  eWayBill: { type: eWayBillSchema, default: undefined },
  upiQrUrl: { type: String },
  notes: { type: String },
  terms: { type: String },
  createdAt: { type: Date, default: Date.now }
}, {
  timestamps: true
})

export const InvoiceModel = mongoose.models.Invoice || mongoose.model('Invoice', invoiceSchema)
export default InvoiceModel
