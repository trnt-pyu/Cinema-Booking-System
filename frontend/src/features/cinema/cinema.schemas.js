import { z } from 'zod';
import { createCinemaSchemas } from '../../../../shared/validation/cinema.js';

const schemas = createCinemaSchemas(z, { frontend: true });
export const cinemaSchema = schemas.createCinemaSchema;
export const roomSchema = schemas.createRoomSchema;

export const { seatSchema, seatCountSchema } = schemas;
