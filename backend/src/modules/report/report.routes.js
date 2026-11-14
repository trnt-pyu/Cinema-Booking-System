import { Router } from 'express';
import {
  getRevenueReportHandler,
  getOccupancyReportHandler,
} from './report.controller.js';

export const reportRouter = Router();

reportRouter.get('/reports/revenue', getRevenueReportHandler);
reportRouter.get('/reports/occupancy', getOccupancyReportHandler);
