// Short, plain error text. Never exposes err.message ("Request failed with status code 500");
// only server-written messages pass through.
export function friendlyAuthError(err, fallback = 'Something went wrong') {
  const res = err?.response;
  if (!res) return err?.request || err?.code ? "Can't reach the server" : fallback;

  const serverMessage = res.data?.error;
  if (typeof serverMessage === 'string' && serverMessage.trim()) return serverMessage;

  if (res.status === 429) return 'Too many attempts. Try again shortly';
  if (res.status === 408) return 'Request timed out';
  if (res.status >= 502 && res.status <= 504) return 'Service unavailable. Try again shortly';
  if (res.status >= 500) return 'Something went wrong. Try again';
  return fallback;
}