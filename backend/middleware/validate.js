const { z } = require("zod");
const mongoose = require("mongoose");
const { AppError } = require("./resilience");

const objectIdSchema = z
  .string()
  .refine((v) => mongoose.Types.ObjectId.isValid(v), "Invalid resource ID");

const indianPhoneSchema = z
  .string()
  .trim()
  .min(10, "Phone number is required")
  .max(16, "Phone number is too long");

const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  sort: z.string().trim().max(40).optional(),
  order: z.enum(["asc", "desc"]).optional().default("desc"),
  search: z.string().trim().max(120).optional().default(""),
});

function validate(schemas = {}) {
  return (req, _res, next) => {
    try {
      if (schemas.params) {
        const parsedParams = schemas.params.parse(req.params);
        Object.assign(req.params, parsedParams);
      }
      if (schemas.query) {
        const parsedQuery = schemas.query.parse(req.query);
        req.validatedQuery = parsedQuery;
      }
      if (schemas.body) {
        if (!req.body || typeof req.body !== "object" || Array.isArray(req.body)) {
          return next(new AppError(400, "INVALID_BODY", "Request body must be a JSON object."));
        }
        req.body = schemas.body.parse(req.body);
      }
      next();
    } catch (err) {
      next(err);
    }
  };
}

module.exports = {
  validate,
  objectIdSchema,
  indianPhoneSchema,
  paginationQuerySchema,
};
