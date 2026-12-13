export function createMovieSchemas(z) {
const movieBaseSchema = z.object({
  title: z.string().trim().min(1, 'Tên phim không được để trống').max(255),
  durationMinutes: z.coerce.number().int().min(1, 'Thời lượng phim phải lớn hơn 0'),
  posterUrl: z.string().trim().max(1000).optional().nullable(),
  description: z.string().trim().optional().nullable(),
  genre: z.string().trim().max(150).optional().nullable(),
  director: z.string().trim().max(255).optional().nullable(),
  cast: z.string().trim().optional().nullable(),
  releaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ngày công chiếu phải theo định dạng YYYY-MM-DD').optional().nullable(),
  rating: z.enum(['P', 'K', 'T13', 'T16', 'T18', 'C']),
  format: z.enum(['2D', '3D', 'IMAX']),
  language: z.string().trim().max(100),
  trailerUrl: z.string().trim().max(1000).optional().nullable(),
  status: z.enum(['now_showing', 'coming_soon', 'ended']),
});

const createMovieSchema = movieBaseSchema.extend({
  rating: z.enum(['P', 'K', 'T13', 'T16', 'T18', 'C']).default('P'),
  format: z.enum(['2D', '3D', 'IMAX']).default('2D'),
  language: z.string().trim().max(100).default('Phụ đề Tiếng Việt'),
  status: z.enum(['now_showing', 'coming_soon', 'ended']).default('now_showing'),
});

const updateMovieSchema = movieBaseSchema.partial();

return { createMovieSchema, updateMovieSchema };
}
