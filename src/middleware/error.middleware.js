export function notFoundHandler(req, res, next) {
  res.status(404).json({
    error: {
      code: "NOT_FOUND",
      message: `Route ${req.method} ${req.originalUrl} not found`
    }
  });
}

export function errorHandler(err, req, res, next) {
  console.error(err);
  const statusCode = Number(err.statusCode || 500);
  res.status(statusCode).json({
    error: {
      code: err.code || "INTERNAL_SERVER_ERROR",
      message: statusCode >= 500 ? "Something went wrong" : err.message,
      details: err.details || null
    }
  });
}
