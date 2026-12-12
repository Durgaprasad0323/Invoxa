import mongoose from 'mongoose'

const purchaseItemSchema = new mongoose.Schema({
  id: { type: String, required: true },
  productId: { type: String, default: '' },
  description: { type: String, required: true },
  hsnSac: { type: String, default: '' },
  unit: { type: String, default: '' },
  quantity: { type: Number, required: true, min: 0.01 },
  receivedQuantity: { type: Number, default: 0, min: 0 },
  rate: { type: Number, required: true, min: 0 },
  taxRate: { type: Number, default: 0, min: 0 }
}, { _id: false })

const purchasePaymentSchema = new mongoose.Schema({
  id: { type: String, required: true },
  amount: { type: Number, required: true, min: 0.01 },
  date: { type: String, required: true },
  method: { type: String, required: true },
  reference: { type: String, default: '' },
  notes: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
}, { _id: false })

const purchaseSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  companyId: { type: String, required: true, index: true },
  userId: { type: String, required: true },
  purchaseNo: { type: String, required: true },
  vendorBillNo: { type: String, required: true },
  vendor: { type: String, required: true },
  vendorGstin: { type: String, default: '' },
  date: { type: String, required: true },
  dueDate: { type: String, default: '' },
  notes: { type: String, default: '' },
  items: [purchaseItemSchema],
  payments: [purchasePaymentSchema],
  legacyPaidAmount: { type: Number, default: 0 },
  subtotal: { type: Number, default: 0 },
  gstPaid: { type: Number, default: 0 },
  total: { type: Number, default: 0 },
  updatedAt: { type: Date, default: Date.now }
}, { timestamps: true })

export const PurchaseModel = mongoose.models.Purchase || mongoose.model('Purchase', purchaseSchema)
export default PurchaseModel
