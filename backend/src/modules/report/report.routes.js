import { Router } from 'express';
import {
  getRevenueReportHandler,
  getOccupancyReportHandler,
} from './report.controller.js';
import { authenticate, requireRole } from '../../middleware/auth.middleware.js';

export const reportRouter = Router();

// Báo cáo chỉ dành cho Admin (toàn hệ thống) và Manager (giới hạn cinemaId trong JWT)
const reportAccess = [authenticate, requireRole('admin', 'manager')];
reportRouter.get('/reports/revenue', ...reportAccess, getRevenueReportHandler);
reportRouter.get('/reports/occupancy', ...reportAccess, getOccupancyReportHandler);
