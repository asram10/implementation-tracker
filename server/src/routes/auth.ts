import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../db.js';
import { config } from '../config.js';
import { HttpError, badRequest, parse } from '../lib/http.js';
import { clearSession, hashPassword, issueSession, requireAuth, verifyPassword } from '../lib/auth.js';
import { validatePassword } from '../lib/rules.js';
import { audit } from '../lib/audit.js';

export const authRouter = Router();
let dummyHash: string | undefined;

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: config.isTest ? 1000 : 50,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many sign-in attempts from this computer. Try again later.' },
});

authRouter.post('/login', loginLimiter, async (req, res) => {
  const body = parse(z.object({ login: z.string().trim().min(1), password: z.string().min(1) }), req.body);
  const login = body.login.toLowerCase();
  const user = await prisma.user.findFirst({
    where: { OR: [{ username: { equals: login, mode: 'insensitive' } }, { email: { equals: login, mode: 'insensitive' } }] },
  });
  const invalid = new HttpError(401, 'Incorrect username or password', 'INVALID_LOGIN');
  if (!user || !user.active) {
    // Spend similar time as a real check so usernames cannot be probed by timing.
    dummyHash ??= await hashPassword('not-a-real-password-1');
    await verifyPassword(body.password, dummyHash);
    throw invalid;
  }
  if (user.lockedUntil && user.lockedUntil > new Date()) {
    const mins = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000);
    throw new HttpError(423, `Account locked after too many failed attempts. Try again in ${mins} minute(s) or ask an Admin to unlock it.`, 'LOCKED');
  }
  const ok = await verifyPassword(body.password, user.passwordHash);
  if (!ok) {
    const attempts = user.failedLoginAttempts + 1;
    const lock = attempts >= config.maxFailedLogins;
    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLoginAttempts: lock ? 0 : attempts,
        lockedUntil: lock ? new Date(Date.now() + config.lockoutMinutes * 60000) : null,
      },
    });
    await audit(prisma, { userId: user.id }, { entityType: 'User', entityId: user.id, action: lock ? 'LOCKED' : 'LOGIN_FAILED' });
    if (lock) {
      throw new HttpError(423, `Too many failed attempts. Account locked for ${config.lockoutMinutes} minutes.`, 'LOCKED');
    }
    throw invalid;
  }
  await prisma.user.update({
    where: { id: user.id },
    data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
  });
  await audit(prisma, { userId: user.id }, { entityType: 'User', entityId: user.id, action: 'LOGIN' });
  issueSession(res, user);
  res.json({
    user: { id: user.id, name: user.name, username: user.username, email: user.email, role: user.role, mustChangePassword: user.mustChangePassword },
  });
});

authRouter.post('/logout', (_req, res) => {
  clearSession(res);
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

authRouter.post('/change-password', requireAuth, async (req, res) => {
  const body = parse(z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(1) }), req.body);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: req.user!.id } });
  if (!(await verifyPassword(body.currentPassword, user.passwordHash))) throw badRequest('Current password is incorrect');
  const problem = validatePassword(body.newPassword);
  if (problem) throw badRequest(problem);
  if (body.newPassword === body.currentPassword) throw badRequest('New password must be different from the current one');
  const updated = await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(body.newPassword), mustChangePassword: false, tokenVersion: { increment: 1 } },
  });
  await audit(prisma, { userId: user.id }, { entityType: 'User', entityId: user.id, action: 'PASSWORD_CHANGED' });
  issueSession(res, updated); // old sessions on other devices stop working
  res.json({ ok: true });
});
