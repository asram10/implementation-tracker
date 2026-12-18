import type { Request } from 'express';
import { z, type ZodTypeAny } from 'zod';
import { isValidDateStr } from './dates.js';

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

export const notFound = (what = 'Record') => new HttpError(404, `${what} not found`, 'NOT_FOUND');
export const forbidden = (msg = 'You do not have permission to do this') => new HttpError(403, msg, 'FORBIDDEN');
export const badRequest = (msg: string, details?: unknown) => new HttpError(400, msg, 'BAD_REQUEST', details);

export function parse<T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) {
    const msg = r.error.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; ');
    throw badRequest(msg, r.error.issues);
  }
  return r.data;
}

export function idParam(req: Request, name = 'id'): number {
  const n = Number(req.params[name]);
  if (!Number.isInteger(n) || n <= 0) throw badRequest(`Invalid ${name}`);
  return n;
}

// Reusable zod pieces
export const zDate = z.string().refine(isValidDateStr, 'must be a date YYYY-MM-DD');
export const zDateOpt = z.union([zDate, z.null()]).optional();
export const zText = (max = 2000) => z.string().trim().max(max);
export const zTextOpt = (max = 2000) =>
  z
    .union([z.string().trim().max(max), z.null()])
    .optional()
    .transform((v) => (v === '' ? null : v));
export const zIdOpt = z.union([z.number().int().positive(), z.null()]).optional();

export function qStr(v: unknown): string | undefined {
  if (Array.isArray(v)) return v.length ? String(v[0]) : undefined;
  return v === undefined || v === null || v === '' ? undefined : String(v);
}
export function qList(v: unknown): string[] {
  if (v === undefined || v === null || v === '') return [];
  const arr = Array.isArray(v) ? v : [v];
  return arr.flatMap((x) => String(x).split(',')).map((s) => s.trim()).filter(Boolean);
}
