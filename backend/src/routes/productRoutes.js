import { Router } from 'express'
import {
  getProducts,
  createProduct,
  updateProduct,
  deleteProduct
} from '../controllers/productController.js'
import { verifyToken } from '../middleware/authMiddleware.js'
import { createDirectoryBulk } from '../services/directoryBulkService.js'

const router = Router()

router.use(verifyToken)

router.get('/', getProducts)
router.post('/', createProduct)
router.post('/bulk', createDirectoryBulk('products'))
router.put('/:id', updateProduct)
router.delete('/:id', deleteProduct)

export default router
