import { z } from 'zod';
export const paymentHistoryPath='/internal/v1/payments/booking-history';
const uuid=z.uuid().refine(x=>x===x.toLowerCase());
export const paymentHistoryRequest=z.object({bookingIds:z.array(uuid).min(1).max(100).refine(ids=>new Set(ids).size===ids.length)}).strict();
export const paymentHistoryResponse=z.object({
  data:z.array(z.object({
    bookingId:uuid,
    payment:z.object({
      status:z.enum(['pending','succeeded','failed','refunded']),
      confirmationStatus:z.enum(['pending','processing','completed','refund_pending','refunded']).nullable(),
    }).strict().nullable(),
  }).strict()).min(1).max(100),
}).strict();
