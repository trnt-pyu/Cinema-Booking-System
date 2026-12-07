import {
  createProductSchema,
  listAdminProductsQuerySchema,
  productIdParamSchema,
  updateProductSchema,
} from './product.schema.js';
import { ProductRepository } from './product.repository.js';
import { ProductError, ProductService } from './product.service.js';
import { validationDetails } from '../../utils/validation.js';
import { logModuleError } from '../../config/security-logger.js';

function getService(req) {
  const override = req.app?.get('productService');
  if (override) return override;
  const db = req.app?.locals?.db || req.app?.get('database');
  if (!db) {
    throw new ProductError(503, 'DATABASE_UNAVAILABLE', 'Cơ sở dữ liệu chưa sẵn sàng.');
  }
  return new ProductService(new ProductRepository(db));
}

function sendValidationError(res, error, message = 'Dữ liệu combo không hợp lệ.') {
  return res.status(400).json({
    error: {
      code: 'VALIDATION_ERROR',
      message,
      details: validationDetails(error),
    },
  });
}

function handleError(req, res, error) {
  if (error instanceof ProductError) {
    return res.status(error.status).json({
      error: { code: error.code, message: error.message, details: null },
    });
  }
  logModuleError(req, 'admin_product_module_failure');
  return res.status(500).json({
    error: { code: 'INTERNAL_SERVER_ERROR', message: 'Lỗi xử lý máy chủ nội bộ.', details: null },
  });
}

export async function listAdminProductsHandler(req, res) {
  res.set('Cache-Control', 'no-store');
  const parsed = listAdminProductsQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    return sendValidationError(res, parsed.error, 'Tham số lọc combo không hợp lệ.');
  }
  try {
    return res.status(200).json(await getService(req).listAdminProducts(parsed.data));
  } catch (error) {
    return handleError(req, res, error);
  }
}

export async function createAdminProductHandler(req, res) {
  res.set('Cache-Control', 'no-store');
  const parsed = createProductSchema.safeParse(req.body);
  if (!parsed.success) {
    return sendValidationError(res, parsed.error);
  }
  try {
    return res.status(201).json(await getService(req).createProduct(parsed.data));
  } catch (error) {
    return handleError(req, res, error);
  }
}

export async function updateAdminProductHandler(req, res) {
  res.set('Cache-Control', 'no-store');
  const params = productIdParamSchema.safeParse(req.params);
  if (!params.success) {
    return sendValidationError(res, params.error, 'ID combo không hợp lệ.');
  }
  const parsed = updateProductSchema.safeParse(req.body);
  if (!parsed.success) {
    return sendValidationError(res, parsed.error);
  }
  if (Object.keys(parsed.data).length === 0) {
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Cần ít nhất một trường dữ liệu để cập nhật.',
        details: null,
      },
    });
  }
  try {
    return res.status(200).json(await getService(req).updateProduct(params.data.id, parsed.data));
  } catch (error) {
    return handleError(req, res, error);
  }
}

export async function deleteAdminProductHandler(req, res) {
  res.set('Cache-Control', 'no-store');
  const params = productIdParamSchema.safeParse(req.params);
  if (!params.success) {
    return sendValidationError(res, params.error, 'ID combo không hợp lệ.');
  }
  try {
    return res.status(200).json(await getService(req).deleteProduct(params.data.id));
  } catch (error) {
    return handleError(req, res, error);
  }
}
