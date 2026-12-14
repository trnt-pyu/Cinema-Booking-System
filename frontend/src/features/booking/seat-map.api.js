const baseURL = import.meta.env.VITE_API_BASE_URL || '/api/v1';

function isSeat(seat) {
  return seat && typeof seat.seatId === 'string'
    && typeof seat.rowLabel === 'string'
    && Number.isInteger(seat.seatNumber)
    && ['standard', 'vip', 'couple'].includes(seat.seatType)
    && ['available', 'held', 'sold'].includes(seat.status)
    && (seat.amountVnd === null || (Number.isInteger(seat.amountVnd) && seat.amountVnd >= 0))
    && (seat.couplePairId === null || typeof seat.couplePairId === 'string');
}

export async function getShowtimeSeats(showtimeId, signal) {
  const response = await fetch(`${baseURL}/showtimes/${encodeURIComponent(showtimeId)}/seats`, {
    signal,
    cache: 'no-store',
  });
  if (!response.ok) {
    let body;
    try {
      body = await response.json();
    } catch (cause) {
      if (!(cause instanceof SyntaxError)) throw cause;
      const error = new Error(`Invalid error response (HTTP ${response.status})`, { cause });
      error.status = response.status;
      throw error;
    }
    const validError = typeof body?.error?.code === 'string'
      && typeof body.error.message === 'string';
    const error = new Error(validError ? body.error.message : `Invalid error response (HTTP ${response.status})`);
    if (validError) error.code = body.error.code;
    error.status = response.status;
    throw error;
  }
  const body = await response.json();
  if (!Array.isArray(body?.data) || !body.data.every(isSeat)) {
    throw new Error('Invalid seat availability response');
  }
  const screening = body.screening;
  const valid = screening?.id === showtimeId
    && [screening.title, screening.cinemaName, screening.roomName, screening.startsAt].every((s) => typeof s === 'string')
    && (screening.posterUrl == null || typeof screening.posterUrl === 'string');
  return { seats: body.data, screening: valid ? screening : null };
}
