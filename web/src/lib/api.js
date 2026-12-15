export class ApiError extends Error {
  constructor(status, { message, fields } = {}) {
    super(message ?? 'Something went wrong. Please try again.');
    this.status = status;
    this.fields = fields ?? {};
  }
}

let onSignedOut = () => {};
export const setSignedOutHandler = (handler) => { onSignedOut = handler; };

async function call(method, path, body) {
  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, { message: 'Cannot reach the server. Check your connection and try again.' });
  }
  if (response.status === 204) return null;
  const data = await response.json().catch(() => ({}));
  if (response.ok) return data;
  if (response.status === 401 && !path.startsWith('/auth/')) onSignedOut();
  throw new ApiError(response.status, data.error);
}

export const api = {
  get: (path, query = {}) => call('GET', path + toQuery(query)),
  post: (path, body) => call('POST', path, body),
  put: (path, body) => call('PUT', path, body),
  patch: (path, body) => call('PATCH', path, body),
  delete: (path) => call('DELETE', path),
};

export function toQuery(values) {
  const used = Object.entries(values).filter(([, value]) => value !== '' && value != null);
  return used.length ? `?${new URLSearchParams(used)}` : '';
}
