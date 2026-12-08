import { OpenAPIHono } from "@hono/zod-openapi";
import type { AppEnv } from "../types";

/** Every router answers invalid input the same way: 422 with the failing fields. */
export const router = () =>
  new OpenAPIHono<AppEnv>({
    defaultHook: (result, c) => {
      if (!result.success) {
        return c.json(
          {
            error: {
              code: "validation_error",
              message: "Some fields are invalid.",
              details: result.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
            },
          },
          422,
        );
      }
    },
  });

import { ErrorBody } from "../validation/common";
const errorContent = { "application/json": { schema: ErrorBody } };
export const errors = {
  401: { description: "Not signed in", content: errorContent },
  403: { description: "Role not allowed or account suspended", content: errorContent },
  404: { description: "Not found", content: errorContent },
  409: { description: "Conflict: taken, duplicate or wrong state", content: errorContent },
  422: { description: "Invalid input or a business rule refused it", content: errorContent },
};

import type { z } from "@hono/zod-openapi";
export const json = <T extends z.ZodType>(schema: T, description = "OK") => ({
  description,
  content: { "application/json": { schema } },
});
export const body = <T extends z.ZodType>(schema: T) => ({
  body: { content: { "application/json": { schema } }, required: true },
});
