import fs from 'node:fs';
import { config } from './config.js';
import { createApp } from './app.js';
import { prisma } from './db.js';
import { generateActionReminders } from './services/notifications.js';

fs.mkdirSync(config.uploadDir, { recursive: true });

const app = createApp();
const server = app.listen(config.port, () => {
  console.log(`Implementation Tracker API listening on http://localhost:${config.port}`);
});

// In-app reminders for overdue / due-soon next actions. Deduplicated, so running often is safe.
async function runReminders() {
  try {
    const n = await generateActionReminders();
    if (n) console.log(`Created ${n} reminder notification(s)`);
  } catch (e) {
    console.error('Reminder job failed', e);
  }
}
setTimeout(runReminders, 10_000);
const timer = setInterval(runReminders, config.reminderIntervalMinutes * 60_000);

function shutdown() {
  clearInterval(timer);
  server.close(() => prisma.$disconnect().finally(() => process.exit(0)));
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
