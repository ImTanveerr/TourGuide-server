import { Prisma } from "@prisma/client";
import { ErrorRequestHandler } from "express";
import httpStatus from "http-status";
import { JsonWebTokenError, TokenExpiredError } from "jsonwebtoken";
import { MulterError } from "multer";
import { ZodError } from "zod";

import { config } from "../config/env";
import { AppError } from "../errorHelpers/AppError";
import { handlePrismaError } from "../helpers/handlePrismaError";
import { handlerZodError } from "../helpers/handlerZodError";
import { TErrorSources } from "../interfaces/error.types";

/**
 * Turns any thrown error into a consistent JSON response:
 *   { success: false, message, errorSources? }
 * Unknown errors become a generic 500 so internals never leak to clients.
 */
export const globalErrorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  let statusCode: number = httpStatus.INTERNAL_SERVER_ERROR;
  let message = "Something went wrong";
  let errorSources: TErrorSources[] | undefined;

  if (err instanceof AppError) {
    statusCode = err.statusCode;
    message = err.message;
  } else if (err instanceof TokenExpiredError) {
    // The frontend refreshes the session when it sees this 401.
    statusCode = httpStatus.UNAUTHORIZED;
    message = "Access token expired";
  } else if (err instanceof JsonWebTokenError) {
    statusCode = httpStatus.UNAUTHORIZED;
    message = "Invalid token. Please login again.";
  } else if (err instanceof ZodError) {
    ({ statusCode, message, errorSources } = handlerZodError(err));
  } else if (err instanceof Prisma.PrismaClientKnownRequestError) {
    ({ statusCode, message, errorSources } = handlePrismaError(err));
  } else if (err instanceof Prisma.PrismaClientValidationError) {
    // e.g. an unknown sort or filter field in the query string
    statusCode = httpStatus.BAD_REQUEST;
    message = "Invalid query parameters";
  } else if (err instanceof MulterError) {
    statusCode = httpStatus.BAD_REQUEST;
    message = err.code === "LIMIT_FILE_SIZE" ? "File is too large" : err.message;
  } else if (err instanceof SyntaxError && "body" in err) {
    statusCode = httpStatus.BAD_REQUEST;
    message = "Malformed JSON body";
  }

  if (statusCode >= 500 || !config.isProduction) {
    console.error(err);
  }

  res.status(statusCode).json({
    success: false,
    message,
    ...(errorSources ? { errorSources } : {}),
  });
};
