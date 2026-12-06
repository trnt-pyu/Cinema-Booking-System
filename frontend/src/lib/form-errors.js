export function applyServerFieldErrors(error, fields, setError, messages = {}) {
  if (error?.code !== 'VALIDATION_ERROR' || !Array.isArray(error.details)) return;

  for (const detail of error.details) {
    if (fields.includes(detail?.field) && typeof detail.message === 'string') {
      setError(detail.field, {
        type: 'server',
        message: Object.hasOwn(messages, detail.message) ? messages[detail.message] : detail.message,
      });
    }
  }
}
