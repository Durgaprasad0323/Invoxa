import mongoose from 'mongoose'

const expensePaymentSchema = new mongoose.Schema({
  id: { type: String, required: true },
  amount: { type: Number, required: true, min: 0.01 },
  date: { type: String, required: true },
  method: { type: String, required: true },
  reference: { type: String, default: '' },
  notes: { type: String, default: '' },
  createdAt: { type: Date, default: Date.now }
}, { _id: false })

const expenseReceiptSchema = new mongoose.Schema({
  name: { type: String, required: true, maxlength: 180 },
  mimeType: { type: String, required: true, enum: ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'] },
  dataUrl: { type: String, required: true }
}, { _id: false })

const expenseSchema = new mongoose.Schema({
  id: { type: String, required: true, unique: true },
  companyId: { type: String, required: true, index: true },
  userId: { type: String, required: true },
  expenseNo: { type: String, required: true },
  date: { type: String, required: true },
  dueDate: { type: String, default: '' },
  billNumber: { type: String, default: '' },
  vendorGstin: { type: String, default: '' },
  category: { type: String, default: 'Other' },
  payee: { type: String, required: true },
  amount: { type: Number, required: true, min: 0.01 },
  taxRate: { type: Number, default: 0, min: 0, max: 100 },
  paymentMode: { type: String, default: 'Bank transfer' },
  note: { type: String, default: '' },
  receipt: { type: expenseReceiptSchema, default: null },
  payments: [expensePaymentSchema],
  legacyPaidAmount: { type: Number, default: 0, min: 0 },
  updatedAt: { type: Date, default: Date.now }
}, { timestamps: true })

export const ExpenseModel = mongoose.models.Expense || mongoose.model('Expense', expenseSchema)
export default ExpenseModel
