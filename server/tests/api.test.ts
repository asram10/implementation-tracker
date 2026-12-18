import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { todayIST } from '../src/lib/dates';

const today = todayIST();

const run = process.env.DATABASE_URL && process.env.DATABASE_URL === process.env.TEST_DATABASE_URL;

/** Signs in and, if needed, changes the temporary password; returns a supertest agent holding the session cookie. */
async function login(app: Express, username: string, temp: string, final: string) {
  const agent = request.agent(app);
  const r = await agent.post('/api/auth/login').send({ login: username, password: temp });
  expect(r.status).toBe(200);
  if (r.body.user.mustChangePassword) {
    const c = await agent.post('/api/auth/change-password').send({ currentPassword: temp, newPassword: final });
    expect(c.status).toBe(200);
  }
  return agent;
}

describe.runIf(run)('API', () => {
  let app: Express;
  let admin: request.Agent, editor: request.Agent, viewer: request.Agent;
  let stages: { id: number; name: string }[];
  const stageId = (n: string) => stages.find((s) => s.name === n)!.id;
  let mine: number; // a customer priya.raman owns
  let notMine: number;

  beforeAll(async () => {
    const { createApp } = await import('../src/app');
    app = createApp();
    admin = await login(app, 'admin', 'Admin@12345', 'Admin@2026x');
    editor = await login(app, 'priya.raman', 'Welcome@123', 'Priya@2026x');
    viewer = await login(app, 'rahul.verma', 'Welcome@123', 'Rahul@2026x');
    stages = (await admin.get('/api/lookups/stages')).body;
    const list = (await editor.get('/api/customers')).body.items as { id: number; canEdit: boolean; stage: { name: string } }[];
    const created = await editor.post('/api/customers').send({ name: 'API Test Mill', stageId: stageId('Discussion') });
    expect(created.status).toBe(201);
    mine = created.body.id; // the creating Editor becomes a team member
    notMine = list.find((c) => !c.canEdit)!.id;
  });

  afterAll(async () => {
    const { prisma } = await import('../src/db');
    await prisma.$disconnect();
  });

  describe('auth', () => {
    it('rejects anonymous requests', async () => {
      expect((await request(app).get('/api/customers')).status).toBe(401);
    });
    it('forces a password change before anything else', async () => {
      const a = request.agent(app);
      await a.post('/api/auth/login').send({ login: 'kavya.nair', password: 'Welcome@123' });
      const r = await a.get('/api/customers');
      expect(r.status).toBe(403);
      expect(r.body.code).toBe('PASSWORD_CHANGE_REQUIRED');
    });
    it('locks an account after repeated wrong passwords', async () => {
      for (let i = 0; i < 5; i++) await request(app).post('/api/auth/login').send({ login: 'sneha.iyer', password: 'wrong-pass1' });
      const r = await request(app).post('/api/auth/login').send({ login: 'sneha.iyer', password: 'Welcome@123' });
      expect(r.status).not.toBe(200);
      const users = (await admin.get('/api/admin/users')).body as { id: number; username: string }[];
      const sneha = users.find((u) => u.username === 'sneha.iyer')!;
      expect((await admin.post(`/api/admin/users/${sneha.id}/unlock`)).status).toBe(200);
      expect((await request(app).post('/api/auth/login').send({ login: 'sneha.iyer', password: 'Welcome@123' })).status).toBe(200);
    });
  });

  describe('permissions', () => {
    it('viewers can read but not write', async () => {
      expect((await viewer.get(`/api/customers/${mine}`)).status).toBe(200);
      expect((await viewer.patch(`/api/customers/${mine}`).send({ remarks: 'x' })).status).toBe(403);
      expect((await viewer.post(`/api/customers/${mine}/tasks`).send({ title: 'x' })).status).toBe(403);
      expect((await viewer.post(`/api/customers/${mine}/comments`).send({ body: 'x' })).status).toBe(403);
      expect((await viewer.post('/api/customers').send({ name: 'Viewer Mill' })).status).toBe(403);
    });
    it('editors change only their own customers', async () => {
      expect((await editor.patch(`/api/customers/${mine}`).send({ remarks: 'Updated by owner' })).status).toBe(200);
      expect((await editor.patch(`/api/customers/${notMine}`).send({ remarks: 'Not mine' })).status).toBe(403);
      expect((await editor.post(`/api/customers/${notMine}/stage`).send({ toStageId: stageId('Dropped'), note: 'x', reason: 'x' })).status).toBe(403);
    });
    it('only admins reach admin screens and delete customers', async () => {
      expect((await editor.get('/api/admin/users')).status).toBe(403);
      expect((await editor.delete(`/api/customers/${mine}`)).status).toBe(403);
      expect((await admin.get('/api/admin/users')).status).toBe(200);
    });
  });

  describe('stage changes', () => {
    it('rejects a change without a note', async () => {
      const r = await editor.post(`/api/customers/${mine}/stage`).send({ changeDate: today, toStageId: stageId('Approval Confirmed') });
      expect(r.status).toBe(422);
    });
    it('blocks Implementation Started without Approval actual', async () => {
      const r = await editor.post(`/api/customers/${mine}/stage`).send({ changeDate: today, toStageId: stageId('Implementation Started'), note: 'Kick-off', confirmSkip: true });
      expect(r.status).toBe(422);
      expect(JSON.stringify(r.body)).toMatch(/Approval actual/);
    });
    it('moves forward, records history and audit, and recomputes progress', async () => {
      const r = await editor.post(`/api/customers/${mine}/stage`).send({ changeDate: today, toStageId: stageId('Approval Confirmed'), note: 'PO received', dateUpdates: { approvalActual: '2026-12-01' } });
      expect(r.status).toBe(200);
      const c = (await editor.get(`/api/customers/${mine}`)).body;
      expect(c.stage.name).toBe('Approval Confirmed');
      expect(c.progress).toBe(35);
      expect(c.approvalActual).toBe('2026-12-01');
      const hist = (await editor.get(`/api/customers/${mine}/history`)).body as { toStage: { name: string }; note: string }[];
      expect(hist.at(-1)!.toStage.name).toBe('Approval Confirmed');
      const audit = (await editor.get(`/api/customers/${mine}/activity`)).body as { action: string }[];
      expect(audit.some((a) => a.action === 'STAGE_CHANGE')).toBe(true);
    });
    it('needs a reason to go backwards', async () => {
      expect((await editor.post(`/api/customers/${mine}/stage`).send({ changeDate: today, toStageId: stageId('Discussion'), note: 'Scope reopened' })).status).toBe(422);
      expect((await editor.post(`/api/customers/${mine}/stage`).send({ changeDate: today, toStageId: stageId('Discussion'), note: 'Scope reopened', reason: 'Customer added modules' })).status).toBe(200);
    });
    it('On Hold needs a reason and restart date', async () => {
      expect((await editor.post(`/api/customers/${mine}/stage`).send({ changeDate: today, toStageId: stageId('On Hold'), note: 'Paused', reason: 'Budget' })).status).toBe(422);
      const r = await editor.post(`/api/customers/${mine}/stage`).send({ changeDate: today, toStageId: stageId('On Hold'), note: 'Paused', reason: 'Budget', restartDate: '2027-02-01' });
      expect(r.status).toBe(200);
      const c = (await editor.get(`/api/customers/${mine}`)).body;
      expect(c.rag).toBe('AMBER');
      expect(c.onHoldReason).toBe('Budget');
    });
    it('stage cannot be changed through a normal edit', async () => {
      expect((await editor.patch(`/api/customers/${mine}`).send({ stageId: stageId('Completed') })).status).toBe(400);
    });
  });

  describe('soft delete', () => {
    it('admin deletes and restores a customer', async () => {
      const created = await admin.post('/api/customers').send({ name: 'Test Delete Mill' });
      expect(created.status).toBe(201);
      const id = created.body.id;
      expect((await admin.delete(`/api/customers/${id}`)).status).toBe(200);
      const list = (await editor.get('/api/customers')).body.items as { id: number }[];
      expect(list.some((c) => c.id === id)).toBe(false);
      expect((await admin.post(`/api/customers/${id}/restore`)).status).toBe(200);
      expect((await editor.get(`/api/customers/${id}`)).status).toBe(200);
    });
  });

  describe('reports and exports', () => {
    it('produce JSON, PDF and Excel', async () => {
      expect((await viewer.get('/api/reports/weekly')).status).toBe(200);
      const pdf = await viewer.get('/api/reports/weekly?format=pdf');
      expect(pdf.headers['content-type']).toMatch(/pdf/);
      const xlsx = await viewer.get('/api/customers/export?format=xlsx');
      expect(xlsx.headers['content-type']).toMatch(/spreadsheetml/);
      const csv = await viewer.get('/api/customers/export?format=csv');
      expect(csv.text).toMatch(/Customer/);
    });
  });
});
