import { AppError } from '../utils/AppError.js';

/**
 * validate({ body: schema, query: schema, params: schema })
 * On success the parsed (and normalised) data is in req.validated.body / .query / .params.
 */
export function validate(schemas) {
  return (req, res, next) => {
    const validated = {};
    const problems = [];

    for (const [part, schema] of Object.entries(schemas)) {
      if (!schema) continue;
      const result = schema.safeParse(req[part]);
      if (result.success) {
        validated[part] = result.data;
      } else {
        for (const issue of result.error.issues) {
          problems.push({ field: [part, ...issue.path].join('.'), message: issue.message });
        }
      }
    }

    if (problems.length > 0) {
      return next(new AppError(400, 'VALIDATION_ERROR', 'Invalid request data', problems));
    }
    req.validated = validated;
    return next();
  };
}