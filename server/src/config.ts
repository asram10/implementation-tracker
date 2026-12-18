import 'dotenv/config';
import path from 'node:path';

function required(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`Missing required environment variable ${name}`);
  return v;
}

const isProd = process.env.NODE_ENV === 'production';

export const config = {
  isProd,
  isTest: process.env.NODE_ENV === 'test',
  port: Number(process.env.PORT ?? 4000),
  jwtSecret: required('JWT_SECRET'),
  sessionHours: Number(process.env.SESSION_HOURS ?? 12),
  cookieSecure: (process.env.COOKIE_SECURE ?? (isProd ? 'true' : 'false')) === 'true',
  uploadDir: path.resolve(process.cwd(), process.env.UPLOAD_DIR ?? '../uploads'),
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB ?? 25),
  clientDist: path.resolve(process.cwd(), process.env.CLIENT_DIST ?? '../client/dist'),
  maxFailedLogins: Number(process.env.MAX_FAILED_LOGINS ?? 5),
  lockoutMinutes: Number(process.env.LOCKOUT_MINUTES ?? 15),
  reminderIntervalMinutes: Number(process.env.REMINDER_INTERVAL_MINUTES ?? 60),
};
