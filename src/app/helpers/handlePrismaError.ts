import { Prisma } from "@prisma/client";
import httpStatus from "http-status";
import { TGenericErrorResponse } from "../interfaces/error.types";

/**
 * Maps known Prisma errors to client-facing responses.
 * Raw Prisma messages are never returned: they can expose table/column names.
 */
export const handlePrismaError = (
  err: Prisma.PrismaClientKnownRequestError
): TGenericErrorResponse => {
  switch (err.code) {
    case "P2002": {
      // Unique constraint violation
      const target = err.meta?.target;
      const field = Array.isArray(target) ? target.join(", ") : "value";
      return {
        statusCode: httpStatus.CONFLICT,
        message: `A record with this ${field} already exists`,
        errorSources: [{ path: field, message: `${field} must be unique` }],
      };
    }
    case "P2025":
      return { statusCode: httpStatus.NOT_FOUND, message: "Record not found" };
    case "P2003":
      return {
        statusCode: httpStatus.BAD_REQUEST,
        message: "Invalid reference: related record does not exist",
      };
    case "P2000":
      return { statusCode: httpStatus.BAD_REQUEST, message: "Input value is too long" };
    default:
      return { statusCode: httpStatus.BAD_REQUEST, message: "Invalid request" };
  }
};
