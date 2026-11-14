export function toMovieDto(row) {
  if (!row) return null;

  let releaseDateStr = null;
  if (row.release_date) {
    if (typeof row.release_date === 'string') {
      releaseDateStr = row.release_date.split('T')[0];
    } else if (row.release_date instanceof Date) {
      releaseDateStr = row.release_date.toLocaleDateString('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' });
    }
  }

  return {
    id: row.id,
    title: row.title,
    durationMinutes: Number(row.duration_minutes),
    posterUrl: row.poster_url || null,
    description: row.description || null,
    genre: row.genre || null,
    director: row.director || null,
    cast: row.cast || null,
    releaseDate: releaseDateStr,
    rating: row.rating || 'P',
    format: row.format || '2D',
    language: row.language || 'Phụ đề Tiếng Việt',
    trailerUrl: row.trailer_url || null,
    status: row.status || 'now_showing',
    createdAt: row.created_at || null,
    updatedAt: row.updated_at || null,
  };
}

export function toMovieDb(dto) {
  const dbRow = {};
  if (dto.title !== undefined) dbRow.title = dto.title;
  if (dto.durationMinutes !== undefined) dbRow.duration_minutes = dto.durationMinutes;
  if (dto.posterUrl !== undefined) dbRow.poster_url = dto.posterUrl;
  if (dto.description !== undefined) dbRow.description = dto.description;
  if (dto.genre !== undefined) dbRow.genre = dto.genre;
  if (dto.director !== undefined) dbRow.director = dto.director;
  if (dto.cast !== undefined) dbRow.cast = dto.cast;
  if (dto.releaseDate !== undefined) dbRow.release_date = dto.releaseDate;
  if (dto.rating !== undefined) dbRow.rating = dto.rating;
  if (dto.format !== undefined) dbRow.format = dto.format;
  if (dto.language !== undefined) dbRow.language = dto.language;
  if (dto.trailerUrl !== undefined) dbRow.trailer_url = dto.trailerUrl;
  if (dto.status !== undefined) dbRow.status = dto.status;
  return dbRow;
}
