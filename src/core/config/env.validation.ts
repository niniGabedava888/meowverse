import * as Joi from 'joi';

/**
 * Validates environment variables at startup so a misconfigured deploy fails fast
 * instead of crashing on the first request. S3 variables are optional so the API
 * (and tests) can run without a bucket; StorageService reports a 503 if it's used unconfigured.
 */
export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'production').default('development'),
  PORT: Joi.number().port().default(3000),
  DATABASE_URL: Joi.string().required(),
  JWT_SECRET: Joi.string().required(),
  // Access tokens are short-lived on purpose; the long session comes from the refresh token.
  JWT_ACCESS_TTL: Joi.string()
    .pattern(/^\d+\s?(s|m|h|d)$/)
    .default('15m'),
  REFRESH_TOKEN_TTL_DAYS: Joi.number().integer().min(1).max(365).default(30),

  // Comma-separated list of frontend origins allowed to call the API (CORS).
  CORS_ORIGINS: Joi.string().default('http://localhost:5173'),

  S3_BUCKET: Joi.string().allow('').optional(),
  S3_REGION: Joi.string().default('us-east-1'),
  S3_ENDPOINT: Joi.string().uri().allow('').optional(), // for R2 / MinIO / other S3-compatible providers
  S3_FORCE_PATH_STYLE: Joi.boolean().default(false),
  S3_ACCESS_KEY_ID: Joi.string().allow('').optional(),
  S3_SECRET_ACCESS_KEY: Joi.string().allow('').optional(),
});
