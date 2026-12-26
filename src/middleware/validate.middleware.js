// Usage: validate(schema, "body") in route definitions.
export function validate(schema, source = "body") {
  return (req, res, next) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      return res.status(400).json({
        error: {
          code: "VALIDATION_ERROR",
          message: "Request validation failed",
          details: result.error.flatten()
        }
      });
    }
    req[source] = result.data;
    next();
  };
}
