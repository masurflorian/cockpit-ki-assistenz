import type { Context } from "hono";
import { z } from "zod";
import { AppError } from "./errors.js";

/** JSON-Körper lesen und prüfen; Fehler werden 400 mit lesbarer Meldung. */
export async function body<T extends z.ZodType>(c: Context, schema: T): Promise<z.infer<T>> {
  let json: unknown;
  try {
    json = await c.req.json();
  } catch {
    throw new AppError(400, "Ungültiges JSON");
  }
  const parsed = schema.safeParse(json);
  if (!parsed.success) throw new AppError(400, z.prettifyError(parsed.error));
  return parsed.data;
}
