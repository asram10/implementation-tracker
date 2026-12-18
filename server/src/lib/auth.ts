import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { config } from '../config.js';
import { prisma } from '../db.js';
import { HttpError, forbidden, notFound } from './http.js';
import { canEditCustomer, type RoleName } from './rules.js';

export const COOKIE_NAME = 'cit_session';

export interface AuthUser {
  id: number;
  name: string;
  username: string;
  email: string | null;
  role: RoleName;
  mustChangePassword: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export const hashPassword = (pw: string) => bcrypt.hash(pw, 12);
export const verifyPassword = (pw: string, hash: string) => bcrypt.compare(pw, hash);

/** Readable temporary password, e.g. "Kite-7342-Moss". */
export function tempPassword(): string {
  const words = ['Kraft', 'Pulp', 'Reel', 'Mill', 'Sheet', 'Coat', 'Board', 'Fibre', 'Press', 'Roll', 'Duplex', 'Tissue'];
  const pick = () => words[crypto.randomInt(words.length)];
  return `${pick()}-${crypto.randomInt(1000, 9999)}-${pick()}`;
}

export function issueSession(res: Response, user: { id: number; tokenVersion: number }) {
  const token = jwt.sign({ sub: user.id, v: user.tokenVersion }, config.jwtSecret, {
    expiresIn: `${config.sessionHours}h`,
  });
  res.cookie(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'strict',
    secure: config.cookieSecure,
    maxAge: config.sessionHours * 3600 * 1000,
    path: '/',
  });
}

export function clearSession(res: Response) {
  res.clearCookie(COOKIE_NAME, { path: '/' });
}

/** Loads the user from the session cookie. Blocks everything except /api/auth/* until a forced password change is done. */
export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[COOKIE_NAME];
  if (!token) throw new HttpError(401, 'Please sign in', 'UNAUTHENTICATED');
  let payload: { sub: number; v: number };
  try {
    payload = jwt.verify(token, config.jwtSecret) as unknown as { sub: number; v: number };
  } catch {
    throw new HttpError(401, 'Your session has expired. Please sign in again.', 'UNAUTHENTICATED');
  }
  const u = await prisma.user.findUnique({ where: { id: Number(payload.sub) } });
  if (!u || !u.active || u.tokenVersion !== payload.v) {
    throw new HttpError(401, 'Your session is no longer valid. Please sign in again.', 'UNAUTHENTICATED');
  }
  req.user = {
    id: u.id,
    name: u.name,
    username: u.username,
    email: u.email,
    role: u.role,
    mustChangePassword: u.mustChangePassword,
  };
  if (u.mustChangePassword && !req.originalUrl.startsWith('/api/auth/')) {
    throw new HttpError(403, 'You must change your password before continuing', 'PASSWORD_CHANGE_REQUIRED');
  }
  next();
}

export function requireRole(...roles: RoleName[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) throw new HttpError(401, 'Please sign in', 'UNAUTHENTICATED');
    if (!roles.includes(req.user.role)) throw forbidden();
    next();
  };
}

export const requireEditor = requireRole('EDITOR', 'ADMIN');
export const requireAdmin = requireRole('ADMIN');

/** Throws unless the current user may edit this customer. Returns the customer row. */
export async function assertCanEditCustomer(req: Request, customerId: number) {
  const user = req.user!;
  const c = await prisma.customer.findUnique({
    where: { id: customerId },
    include: { members: { select: { userId: true } } },
  });
  if (!c || (c.deletedAt && user.role !== 'ADMIN')) throw notFound('Customer');
  if (c.deletedAt) throw forbidden('This customer is deleted. Restore it first.');
  const ok = canEditCustomer(user, {
    internalOwnerId: c.internalOwnerId,
    salesOwnerId: c.salesOwnerId,
    nextActionOwnerId: c.nextActionOwnerId,
    memberIds: c.members.map((m) => m.userId),
  });
  if (!ok) {
    throw forbidden(
      user.role === 'VIEWER'
        ? 'Viewers have read-only access'
        : 'You can only edit customers you own or are assigned to. Ask the owner or an Admin to add you to the team.',
    );
  }
  return c;
}
