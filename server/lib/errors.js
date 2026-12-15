export class AppError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export const invalid = (message, fields) => new AppError(400, 'invalid_input', message, fields);
export const invalidField = (field, message) => invalid(`${field}: ${message}`, { [field]: message });
export const notFound = (what) => new AppError(404, 'not_found', `${what} not found`);
export const conflict = (message) => new AppError(409, 'conflict', message);
