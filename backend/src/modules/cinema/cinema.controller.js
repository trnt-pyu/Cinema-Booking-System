import { logger } from '../../config/security-logger.js';
import {
  cinemaIdParamSchema,
  cinemaIdPathParamSchema,
  createCinemaSchema,
  createRoomSchema,
  listCinemasQuerySchema,
  replaceSeatsSchema,
  roomIdParamSchema,
  roomIdPathParamSchema,
  updateCinemaSchema,
  updateRoomSchema,
} from './cinema.schema.js';
import { CinemaRepository } from './cinema.repository.js';
import { CinemaService } from './cinema.service.js';

function getService(req) {
  if (req.app.get('cinemaService')) return req.app.get('cinemaService');
  const db = req.app.get('database');
  return new CinemaService(new CinemaRepository(db));
}

function handleZodError(res, error) {
  const details = error.issues?.map((issue) => ({
    field: issue.path.join('.'),
    message: issue.message,
  })) || null;
  return res.status(400).json({
    error: { code: 'VALIDATION_ERROR', message: 'Dữ liệu gửi lên không hợp lệ.', details },
  });
}

function handleError(req, res, error) {
  if (error.code === 'RESOURCE_NOT_FOUND' || error.status === 404) {
    return res.status(404).json({
      error: { code: 'RESOURCE_NOT_FOUND', message: error.message, details: null },
    });
  }
  if (error.code === 'RESOURCE_IN_USE' || error.status === 409) {
    return res.status(409).json({
      error: { code: 'RESOURCE_IN_USE', message: error.message, details: null },
    });
  }
  (req.log || logger).error({ event: 'cinema_module_failure' }, 'unexpected module failure');
  return res.status(500).json({
    error: { code: 'INTERNAL_SERVER_ERROR', message: 'Lỗi xử lý máy chủ nội bộ.', details: null },
  });
}

function requireNonEmptyUpdate(res, data) {
  if (Object.keys(data).length === 0) {
    return res.status(400).json({
      error: { code: 'VALIDATION_ERROR', message: 'Cần ít nhất một trường dữ liệu để cập nhật.', details: null },
    });
  }
  return null;
}

export async function listCinemasHandler(req, res) {
  const parsed = listCinemasQuerySchema.safeParse(req.query);
  if (!parsed.success) return handleZodError(res, parsed.error);
  try {
    return res.status(200).json(await getService(req).listCinemas(parsed.data));
  } catch (error) { return handleError(req, res, error); }
}

export async function getCinemaHandler(req, res) {
  const parsed = cinemaIdParamSchema.safeParse(req.params);
  if (!parsed.success) return handleZodError(res, parsed.error);
  try {
    return res.status(200).json(await getService(req).getCinema(parsed.data.id));
  } catch (error) { return handleError(req, res, error); }
}

export async function createCinemaHandler(req, res) {
  const parsed = createCinemaSchema.safeParse(req.body);
  if (!parsed.success) return handleZodError(res, parsed.error);
  try {
    return res.status(201).json(await getService(req).createCinema(parsed.data));
  } catch (error) { return handleError(req, res, error); }
}

export async function updateCinemaHandler(req, res) {
  const params = cinemaIdParamSchema.safeParse(req.params);
  if (!params.success) return handleZodError(res, params.error);
  const parsed = updateCinemaSchema.safeParse(req.body);
  if (!parsed.success) return handleZodError(res, parsed.error);
  if (requireNonEmptyUpdate(res, parsed.data)) return;
  try {
    return res.status(200).json(await getService(req).updateCinema(params.data.id, parsed.data));
  } catch (error) { return handleError(req, res, error); }
}

export async function deleteCinemaHandler(req, res) {
  const parsed = cinemaIdParamSchema.safeParse(req.params);
  if (!parsed.success) return handleZodError(res, parsed.error);
  try {
    return res.status(200).json(await getService(req).deleteCinema(parsed.data.id));
  } catch (error) { return handleError(req, res, error); }
}

export async function listRoomsHandler(req, res) {
  const parsed = cinemaIdPathParamSchema.safeParse(req.params.cinemaId ? req.params : req.query);
  if (!parsed.success) return handleZodError(res, parsed.error);
  try {
    return res.status(200).json(await getService(req).listRooms(parsed.data.cinemaId));
  } catch (error) { return handleError(req, res, error); }
}

export async function createRoomHandler(req, res) {
  const params = cinemaIdPathParamSchema.safeParse(req.params);
  if (!params.success) return handleZodError(res, params.error);
  const parsed = createRoomSchema.safeParse(req.body);
  if (!parsed.success) return handleZodError(res, parsed.error);
  try {
    return res.status(201).json(await getService(req).createRoom(params.data.cinemaId, parsed.data));
  } catch (error) { return handleError(req, res, error); }
}

export async function updateRoomHandler(req, res) {
  const params = roomIdParamSchema.safeParse(req.params);
  if (!params.success) return handleZodError(res, params.error);
  const parsed = updateRoomSchema.safeParse(req.body);
  if (!parsed.success) return handleZodError(res, parsed.error);
  try {
    return res.status(200).json(await getService(req).updateRoom(params.data.id, parsed.data));
  } catch (error) { return handleError(req, res, error); }
}

export async function deleteRoomHandler(req, res) {
  const parsed = roomIdParamSchema.safeParse(req.params);
  if (!parsed.success) return handleZodError(res, parsed.error);
  try {
    return res.status(200).json(await getService(req).deleteRoom(parsed.data.id));
  } catch (error) { return handleError(req, res, error); }
}

export async function listSeatsHandler(req, res) {
  const parsed = roomIdPathParamSchema.safeParse(req.params);
  if (!parsed.success) return handleZodError(res, parsed.error);
  try {
    return res.status(200).json(await getService(req).listSeats(parsed.data.roomId));
  } catch (error) { return handleError(req, res, error); }
}

export async function replaceSeatsHandler(req, res) {
  const params = roomIdPathParamSchema.safeParse(req.params);
  if (!params.success) return handleZodError(res, params.error);
  const parsed = replaceSeatsSchema.safeParse(req.body);
  if (!parsed.success) return handleZodError(res, parsed.error);
  try {
    return res.status(200).json(await getService(req).replaceSeats(params.data.roomId, parsed.data.seats));
  } catch (error) { return handleError(req, res, error); }
}
