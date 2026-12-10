export class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export class ValidationError extends HttpError {
  constructor(message) {
    super(400, 'VALIDATION_ERROR', message);
  }
}

export class NotFoundError extends HttpError {
  constructor(message) {
    super(404, 'NOT_FOUND', message);
  }
}

export function methodNotAllowed(allowedMethods) {
  const allowHeader = allowedMethods.join(', ');
  return (req, res) => {
    res.set('Allow', allowHeader);
    res.status(405).json({
      error: 'METHOD_NOT_ALLOWED',
      message: `Метод ${req.method} не підтримується для шляху ${req.path}. Дозволені методи: ${allowHeader}`
    });
  };
}