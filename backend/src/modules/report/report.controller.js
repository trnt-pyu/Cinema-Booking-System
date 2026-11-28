import { logger } from '../../config/security-logger.js';
import {
  revenueReportQuerySchema,
  occupancyReportQuerySchema,
} from './report.schema.js';
import { ReportRepository } from './report.repository.js';
import { ReportService } from './report.service.js';

function getService(req) {
  if (req.app && req.app.get('reportService')) {
    return req.app.get('reportService');
  }
  const db = req.app?.get('database');
  const repo = new ReportRepository(db);
  return new ReportService(repo);
}

// Phạm vi truy cập CHỈ lấy từ JWT đã được middleware `authenticate` xác minh.
// Không đọc header do client tự gửi và không mặc định quyền Admin.
function getUserScope(req) {
  return {
    role: req.user?.role ?? null,
    cinemaId: req.user?.cinemaId ?? null,
  };
}

function handleZodError(res, error) {
  const details = error.issues?.map((issue) => ({
    field: issue.path.join('.'),
    message: issue.message,
  })) || null;

  return res.status(400).json({
    error: {
      code: 'VALIDATION_ERROR',
      message: 'Dữ liệu gửi lên không hợp lệ.',
      details,
    },
  });
}

function handleError(res, error) {
  if (error.code === 'FORBIDDEN_CINEMA_SCOPE' || error.status === 403) {
    return res.status(403).json({
      error: {
        code: 'FORBIDDEN_CINEMA_SCOPE',
        message: error.message || 'Quản lý chỉ được phép truy cập dữ liệu của rạp được phân công.',
        details: null,
      },
    });
  }

  if (error.code === 'RESOURCE_NOT_FOUND' || error.status === 404) {
    return res.status(404).json({
      error: {
        code: 'RESOURCE_NOT_FOUND',
        message: error.message || 'Tài nguyên không tìm thấy.',
        details: null,
      },
    });
  }

  (res.req?.log || logger).error({ event: 'report_module_failure' }, 'unexpected module failure');
  return res.status(500).json({
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Lỗi máy chủ nội bộ.',
      details: null,
    },
  });
}

export async function getRevenueReportHandler(req, res) {
  const parseResult = revenueReportQuerySchema.safeParse(req.query);
  if (!parseResult.success) {
    return handleZodError(res, parseResult.error);
  }

  try {
    const service = getService(req);
    const userScope = getUserScope(req);
    const result = await service.getRevenueReport(parseResult.data, userScope);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}

export async function getOccupancyReportHandler(req, res) {
  const parseResult = occupancyReportQuerySchema.safeParse(req.query);
  if (!parseResult.success) {
    return handleZodError(res, parseResult.error);
  }

  try {
    const service = getService(req);
    const userScope = getUserScope(req);
    const result = await service.getOccupancyReport(parseResult.data, userScope);
    return res.status(200).json(result);
  } catch (error) {
    return handleError(res, error);
  }
}
