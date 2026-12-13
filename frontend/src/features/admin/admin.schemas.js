import { z } from 'zod';
import { createMovieSchemas } from '../../../../shared/validation/movie.js';
import { createProductSchemas } from '../../../../shared/validation/product.js';
import { createPriceSchemas } from '../../../../shared/validation/price.js';
import { createShowtimeSchemas } from '../../../../shared/validation/showtime.js';

export const { createMovieSchema, updateMovieSchema } = createMovieSchemas(z);
export const { createProductSchema, updateProductSchema } = createProductSchemas(z);
export const { priceItemSchema, createPriceSchema, updatePriceSchema } = createPriceSchemas(z);
export const { createShowtimeSchema, updateShowtimeSchema, updateShowtimeStatusSchema } = createShowtimeSchemas(z, priceItemSchema);
