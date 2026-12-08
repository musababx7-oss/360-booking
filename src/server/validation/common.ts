// IdParam and ErrorBody are for the route files. Money is the one rule the validation files share.
import { z } from "@hono/zod-openapi";

/** LYD amount: 0 to 1,000,000, at most 2 decimal places. */
export const Money = z
  .number()
  .min(0)
  .max(1_000_000)
  .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, "At most 2 decimal places")
  .openapi({ example: 50 });

export const IdParam = z.object({ id: z.uuid().openapi({ param: { name: "id", in: "path" } }) });

export const ErrorBody = z
  .object({
    error: z.object({ code: z.string(), message: z.string(), details: z.unknown().optional() }),
  })
  .openapi("Error");
