import { Router } from 'express';
import {
  createAdminProductHandler,
  deleteAdminProductHandler,
  listAdminProductsHandler,
  updateAdminProductHandler,
} from './product.controller.js';
import { authenticate, requireRole } from '../../middleware/auth.middleware.js';

export const productRouter = Router();

const adminOnly = [authenticate, requireRole('admin')];

productRouter.get('/admin/products', ...adminOnly, listAdminProductsHandler);
productRouter.post('/admin/products', ...adminOnly, createAdminProductHandler);
productRouter.patch('/admin/products/:id', ...adminOnly, updateAdminProductHandler);
productRouter.delete('/admin/products/:id', ...adminOnly, deleteAdminProductHandler);
