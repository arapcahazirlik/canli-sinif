export class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function createApi(role) {
  return async function api(method, path, body) {
    const binary = body instanceof Blob;
    let response;
    try {
      response = await fetch(`/api${path}`, {
        method,
        body: binary ? body : body && JSON.stringify(body),
        headers: {
          ...(role && { 'X-Role': role }),
          ...(body && { 'Content-Type': binary ? 'application/octet-stream' : 'application/json' }),
        },
      });
    } catch {
      throw new ApiError(0, 'İnternet bağlantısı yok, tekrar dene.');
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new ApiError(response.status, data?.error ?? 'Bir sorun oldu, tekrar dene.');
    return data;
  };
}
