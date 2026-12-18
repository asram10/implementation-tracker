/* Seeds master data (stages, settings, modules) every run, and sample data on an empty database.
 * Usage: npm run db:seed            (SEED_SAMPLE_DATA=false to skip sample customers)
 */
import 'dotenv/config';
import { PrismaClient, type DateField, type Priority, type TaskStatus, type ModuleStatus, type IssueType, type IssueStatus, type Rag } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const IST = 5.5 * 3600 * 1000;
const today = new Date(Date.now() + IST).toISOString().slice(0, 10);
const d = (offset: number) => new Date(Date.parse(`${today}T00:00:00Z`) + offset * 86400000);

const STAGES: {
  name: string; kind: 'ACTIVE' | 'COMPLETED' | 'ON_HOLD' | 'DROPPED'; sortOrder: number; progressPercent: number;
  entryCriteria: string; exitCriteria: string; color: string;
  targetDateField?: DateField; daysFromField?: DateField; entryDateField?: DateField; requiredDateField?: DateField; adminCanOverride?: boolean;
}[] = [
  { name: 'Discussion', kind: 'ACTIVE', sortOrder: 10, progressPercent: 10, entryCriteria: 'First meeting or demo held', exitCriteria: 'Written approval or PO received', color: '#6366f1', targetDateField: 'approvalPlanned', daysFromField: 'discussionStarted', entryDateField: 'discussionStarted' },
  { name: 'Approval Confirmed', kind: 'ACTIVE', sortOrder: 20, progressPercent: 35, entryCriteria: 'Approval or PO received', exitCriteria: 'Kick-off done and plan agreed', color: '#0ea5e9', targetDateField: 'implStartPlanned', daysFromField: 'approvalActual', entryDateField: 'approvalActual' },
  { name: 'Implementation Started', kind: 'ACTIVE', sortOrder: 30, progressPercent: 65, entryCriteria: 'Project kick-off completed', exitCriteria: 'Go-live and customer sign-off', color: '#f59e0b', targetDateField: 'completionPlanned', daysFromField: 'implStartActual', entryDateField: 'implStartActual', requiredDateField: 'approvalActual', adminCanOverride: false },
  { name: 'Completed', kind: 'COMPLETED', sortOrder: 40, progressPercent: 100, entryCriteria: 'Customer sign-off received', exitCriteria: 'Handed over to support', color: '#16a34a', entryDateField: 'completionActual', requiredDateField: 'completionActual', adminCanOverride: true },
  { name: 'On Hold', kind: 'ON_HOLD', sortOrder: 90, progressPercent: 0, entryCriteria: 'Customer or internal pause', exitCriteria: 'Restart date agreed', color: '#a855f7' },
  { name: 'Dropped', kind: 'DROPPED', sortOrder: 99, progressPercent: 0, entryCriteria: 'Customer declined or cancelled', exitCriteria: 'None', color: '#64748b' },
];

const MODULES: [string, string[]][] = [
  ['Order Management', ['sales', 'sales & distribution', 'sales and distribution', 's&d', 'order', 'orders', 'om']],
  ['Pricing', ['price', 'price list', 'pricing engine']],
  ['Production', ['production management', 'production planning', 'ppc', 'mes']],
  ['Gate/Security', ['gate', 'security', 'gate entry', 'gate & security', 'gate management']],
  ['Invoicing', ['invoice', 'billing', 'e-invoice', 'einvoice']],
  ['Export', ['exports', 'export documentation']],
  ['HRMS', ['hr', 'payroll', 'human resources']],
  ['Inventory', ['stores', 'inventory management', 'warehouse', 'stock']],
  ['Quality', ['qc', 'quality control', 'quality assurance', 'qa', 'lab']],
  ['Smart Mill / Industry 4.0', ['smart mill', 'industry 4.0', 'industry 4.0 smart mill', 'iot', 'smartmill']],
  ['Integrations', ['external interfaces', 'interfaces', 'integration', 'api', 'tally', 'sap integration']],
];

async function seedMaster() {
  for (const s of STAGES) {
    await prisma.stage.upsert({ where: { name: s.name }, create: s, update: {} });
  }
  const defaults: Record<string, string> = {
    warnDays: '7', ageingThresholdDays: '30', dueSoonDays: '7',
    notifyStageChange: 'true', notifyActionOverdue: 'true', notifyActionDueSoon: 'true', notifyMention: 'true',
  };
  for (const [key, value] of Object.entries(defaults)) {
    await prisma.setting.upsert({ where: { key }, create: { key, value }, update: {} });
  }
  let order = 10;
  for (const [name, aliases] of MODULES) {
    const m = await prisma.module.upsert({ where: { name }, create: { name, sortOrder: order }, update: {} });
    order += 10;
    for (const alias of aliases) {
      await prisma.moduleAlias.upsert({ where: { alias }, create: { alias, moduleId: m.id }, update: {} });
    }
  }
}

async function seedAdmin() {
  const pw = process.env.SEED_ADMIN_PASSWORD || 'Admin@12345';
  const existing = await prisma.user.findUnique({ where: { username: 'admin' } });
  if (existing) return existing;
  console.log(`Creating admin user "admin" (password: ${pw}; you will be asked to change it on first login)`);
  return prisma.user.create({
    data: { name: 'Administrator', username: 'admin', email: null, role: 'ADMIN', passwordHash: await bcrypt.hash(pw, 12), mustChangePassword: true },
  });
}

async function seedSample() {
  if ((await prisma.customer.count()) > 0) {
    console.log('Customers already exist; sample data not added.');
    return;
  }
  const pw = await bcrypt.hash(process.env.SEED_USER_PASSWORD || 'Welcome@123', 12);
  const mk = (name: string, username: string, role: 'EDITOR' | 'VIEWER') =>
    prisma.user.upsert({ where: { username }, create: { name, username, role, passwordHash: pw, mustChangePassword: true }, update: {} });
  const priya = await mk('Priya Raman', 'priya.raman', 'EDITOR');
  const arjun = await mk('Arjun Mehta', 'arjun.mehta', 'EDITOR');
  const kavya = await mk('Kavya Nair', 'kavya.nair', 'EDITOR');
  const rahul = await mk('Rahul Verma', 'rahul.verma', 'VIEWER');
  await mk('Sneha Iyer', 'sneha.iyer', 'VIEWER');
  const admin = (await prisma.user.findUniqueOrThrow({ where: { username: 'admin' } }));

  const stage = Object.fromEntries((await prisma.stage.findMany()).map((s) => [s.name, s.id]));
  const mod = Object.fromEntries((await prisma.module.findMany()).map((m) => [m.name, m.id]));

  type H = [from: string | null, to: string, offset: number, note: string, by?: number];
  interface Sample {
    code: string; name: string; segment: string; stage: string; owner: number; sales: number;
    locations: [string, string, string?][]; contacts: [string, string, string, string, boolean?][];
    dates: Partial<Record<'discussionStarted' | 'approvalPlanned' | 'approvalActual' | 'implStartPlanned' | 'implStartActual' | 'completionPlanned' | 'completionActual', number>>;
    next?: [string, number | null, number, string?]; remarks?: string; deal?: number; po?: [string, number];
    modules: [string, ModuleStatus][]; history: H[]; onHold?: [string, number]; dropped?: string; members?: number[];
    tasks?: [string, string, TaskStatus, number, number, Priority, boolean?][];
    issues?: [IssueType, string, Priority, IssueStatus, number | null, string?][];
    updates?: [number, Rag, string, string][];
  }

  const samples: Sample[] = [
    {
      code: 'C001', name: 'Shree Ganesh Kraft Papers', segment: 'Kraft', stage: 'Discussion', owner: kavya.id, sales: kavya.id,
      locations: [['Vapi', 'Gujarat']], contacts: [['Mahesh Patel', 'Director', '+91 98250 11223', 'mahesh@sgkraft.example', true]],
      dates: { discussionStarted: -12, approvalPlanned: 35 },
      next: ['Share commercial proposal', kavya.id, 12], remarks: 'Interested in order management and invoicing first.',
      modules: [['Order Management', 'NOT_STARTED'], ['Invoicing', 'NOT_STARTED'], ['Pricing', 'NOT_STARTED']],
      history: [[null, 'Discussion', -12, 'First demo at Vapi plant', kavya.id]],
      updates: [[-5, 'GREEN', 'Demo well received; owner wants proposal by month end.', 'Send proposal and pricing sheet.']],
    },
    {
      code: 'C002', name: 'Narmada Duplex Boards', segment: 'Duplex Board', stage: 'Discussion', owner: kavya.id, sales: kavya.id,
      locations: [['Morbi', 'Gujarat']], contacts: [['Ketan Shah', 'CFO', '+91 99099 44556', 'ketan@narmadaboards.example', true]],
      dates: { discussionStarted: -40, approvalPlanned: 4 },
      next: ['Follow up on PO approval with CFO', kavya.id, 3], remarks: 'Comparing with another vendor; price-sensitive.', deal: 1850000,
      modules: [['Order Management', 'NOT_STARTED'], ['Production', 'NOT_STARTED'], ['Inventory', 'NOT_STARTED']],
      history: [[null, 'Discussion', -40, 'Intro call and demo', kavya.id]],
      issues: [['RISK', 'Competing vendor quote lower by ~15%', 'HIGH', 'OPEN', 5, 'Prepare value comparison']],
      updates: [[-6, 'AMBER', 'CFO reviewing proposal; asked for revised payment terms.', 'Send revised terms; call on Friday.']],
    },
    {
      code: 'C003', name: 'Kaveri Tissue Mills', segment: 'Tissue', stage: 'Approval Confirmed', owner: priya.id, sales: kavya.id,
      locations: [['Erode', 'Tamil Nadu']], contacts: [['S. Karthik', 'GM Operations', '+91 94433 22110', 'karthik@kaveritissue.example', true], ['Lakshmi R', 'IT Manager', '+91 94433 88771', 'lakshmi@kaveritissue.example']],
      dates: { discussionStarted: -95, approvalPlanned: -50, approvalActual: -45, implStartPlanned: -5 },
      next: ['Fix kick-off date with GM Operations', priya.id, 2], remarks: 'Kick-off slipped: customer IT manager on leave.', deal: 2400000, po: ['KTM/PO/2026/118', -45],
      modules: [['Order Management', 'NOT_STARTED'], ['Production', 'NOT_STARTED'], ['Quality', 'NOT_STARTED'], ['Invoicing', 'NOT_STARTED']],
      history: [[null, 'Discussion', -95, 'Demo at Erode', kavya.id], ['Discussion', 'Approval Confirmed', -45, 'PO received', kavya.id]],
      issues: [['BLOCKER', 'Kick-off pending: customer IT manager unavailable', 'HIGH', 'OPEN', 3]],
      updates: [[-7, 'RED', 'Kick-off planned date missed. Customer IT manager back next week.', 'Lock kick-off date; share plan.'], [-14, 'AMBER', 'Plan draft shared with customer.', 'Await feedback.']],
    },
    {
      code: 'C004', name: 'Himalaya Writing & Printing Papers', segment: 'Writing & Printing', stage: 'Approval Confirmed', owner: arjun.id, sales: kavya.id,
      locations: [['Kashipur', 'Uttarakhand']], contacts: [['Anil Rawat', 'MD', '+91 97190 33445', 'anil@himalayawp.example', true]],
      dates: { discussionStarted: -70, approvalPlanned: -20, approvalActual: -18, implStartPlanned: 21 },
      next: ['Collect master data templates', arjun.id, 14], remarks: 'Kick-off scheduled; MD is the sponsor.', deal: 3200000, po: ['HWP/IT/0457', -18],
      modules: [['Order Management', 'NOT_STARTED'], ['Pricing', 'NOT_STARTED'], ['Production', 'NOT_STARTED'], ['Export', 'NOT_STARTED'], ['Gate/Security', 'NOT_STARTED']],
      history: [[null, 'Discussion', -70, 'Reference visit', kavya.id], ['Discussion', 'Approval Confirmed', -18, 'Approval email from MD', arjun.id]],
      tasks: [['Kick-off meeting', 'Approval Confirmed', 'NOT_STARTED', 18, 21, 'HIGH', true], ['Share master data templates', 'Approval Confirmed', 'IN_PROGRESS', -5, 14, 'MEDIUM']],
      updates: [[-4, 'GREEN', 'Kick-off agenda agreed with MD.', 'Send master data templates.']],
    },
    {
      code: 'C005', name: 'Ganga Kraft Industries', segment: 'Kraft', stage: 'Implementation Started', owner: priya.id, sales: kavya.id,
      locations: [['Muzaffarnagar', 'Uttar Pradesh']], contacts: [['Vikas Goel', 'Director', '+91 98370 55667', 'vikas@gangakraft.example', true]],
      dates: { discussionStarted: -200, approvalPlanned: -160, approvalActual: -155, implStartPlanned: -130, implStartActual: -128, completionPlanned: 40 },
      next: ['User training for dispatch team', priya.id, 3], remarks: 'Go-live planned after training.', deal: 2750000, po: ['GKI/2026/22', -155],
      modules: [['Order Management', 'LIVE'], ['Invoicing', 'UAT'], ['Gate/Security', 'IN_PROGRESS'], ['Inventory', 'IN_PROGRESS']],
      history: [[null, 'Discussion', -200, 'Demo', kavya.id], ['Discussion', 'Approval Confirmed', -155, 'PO received', kavya.id], ['Approval Confirmed', 'Implementation Started', -128, 'Kick-off done', priya.id]],
      tasks: [
        ['Requirement sign-off', 'Requirement sign-off', 'DONE', -128, -110, 'HIGH', true], ['Master data upload', 'Master data', 'DONE', -110, -85, 'HIGH'],
        ['Configuration', 'Configuration', 'DONE', -85, -50, 'MEDIUM'], ['UAT: invoicing', 'UAT', 'IN_PROGRESS', -20, 5, 'HIGH'],
        ['Dispatch team training', 'Training', 'NOT_STARTED', 2, 10, 'MEDIUM'], ['Go-live', 'Go-live', 'NOT_STARTED', 30, 40, 'CRITICAL', true],
      ],
      issues: [['ISSUE', 'E-invoice IRN generation failing for SEZ customers', 'HIGH', 'IN_PROGRESS', 6, 'Vendor patch requested']],
      updates: [[-3, 'AMBER', 'Invoicing UAT 70% done; SEZ e-invoice issue open.', 'Close SEZ fix; start training.'], [-10, 'GREEN', 'Order management live since last week.', 'Continue invoicing UAT.']],
    },
    {
      code: 'C006', name: 'Sahyadri Paper & Boards', segment: 'Paperboard', stage: 'Implementation Started', owner: arjun.id, sales: kavya.id,
      locations: [['Satara', 'Maharashtra', 'Unit 1'], ['Kolhapur', 'Maharashtra', 'Unit 2']], contacts: [['Rohit Jadhav', 'VP Operations', '+91 98220 66778', 'rohit@sahyadripb.example', true]],
      dates: { discussionStarted: -160, approvalPlanned: -120, approvalActual: -118, implStartPlanned: -95, implStartActual: -92, completionPlanned: 95 },
      next: ['Configure production plans for Unit 2', arjun.id, 20], remarks: 'Two-plant rollout; Unit 1 first.', deal: 5600000, po: ['SPB/PO/7781', -118],
      modules: [['Order Management', 'IN_PROGRESS'], ['Production', 'IN_PROGRESS'], ['Quality', 'NOT_STARTED'], ['Smart Mill / Industry 4.0', 'NOT_STARTED'], ['Integrations', 'IN_PROGRESS']],
      history: [[null, 'Discussion', -160, 'Demo at Satara', kavya.id], ['Discussion', 'Approval Confirmed', -118, 'PO', kavya.id], ['Approval Confirmed', 'Implementation Started', -92, 'Kick-off at Satara', arjun.id]],
      members: [priya.id],
      tasks: [
        ['Requirement sign-off', 'Requirement sign-off', 'DONE', -92, -70, 'HIGH', true], ['Master data: Unit 1', 'Master data', 'DONE', -70, -45, 'HIGH'],
        ['Configuration: Unit 1', 'Configuration', 'IN_PROGRESS', -45, 15, 'HIGH'], ['Integration with weighbridge', 'Integrations', 'IN_PROGRESS', -30, 25, 'MEDIUM'],
        ['UAT: Unit 1', 'UAT', 'NOT_STARTED', 20, 45, 'HIGH'], ['Go-live: Unit 1', 'Go-live', 'NOT_STARTED', 50, 60, 'CRITICAL', true],
      ],
      updates: [[-2, 'GREEN', 'Unit 1 configuration on track; weighbridge integration tested on test system.', 'Finish production config.']],
    },
    {
      code: 'C007', name: 'Deccan Coated Papers', segment: 'Coated / Speciality', stage: 'Implementation Started', owner: priya.id, sales: kavya.id,
      locations: [['Bhadrachalam', 'Telangana']], contacts: [['Srinivas Rao', 'Plant Head', '+91 99490 77889', 'srinivas@deccancoated.example', true]],
      dates: { discussionStarted: -260, approvalPlanned: -220, approvalActual: -215, implStartPlanned: -190, implStartActual: -185, completionPlanned: 10 },
      next: ['Customer to sign off UAT results', null, -4, 'Srinivas Rao (customer)'], remarks: 'UAT sign-off delayed by customer; go-live date at risk.', deal: 4100000, po: ['DCP/IT/2026/09', -215],
      modules: [['Order Management', 'UAT'], ['Production', 'UAT'], ['Quality', 'UAT'], ['Invoicing', 'UAT'], ['HRMS', 'IN_PROGRESS']],
      history: [[null, 'Discussion', -260, 'Demo', kavya.id], ['Discussion', 'Approval Confirmed', -215, 'PO', kavya.id], ['Approval Confirmed', 'Implementation Started', -185, 'Kick-off', priya.id]],
      tasks: [
        ['Requirement sign-off', 'Requirement sign-off', 'DONE', -185, -160, 'HIGH', true], ['Configuration', 'Configuration', 'DONE', -140, -60, 'HIGH'],
        ['UAT all modules', 'UAT', 'IN_PROGRESS', -40, -8, 'CRITICAL'], ['UAT sign-off', 'UAT', 'BLOCKED', -8, -4, 'CRITICAL', true], ['Go-live', 'Go-live', 'NOT_STARTED', 5, 10, 'CRITICAL', true],
      ],
      issues: [
        ['BLOCKER', 'UAT sign-off pending from customer plant head', 'CRITICAL', 'OPEN', -2, 'Escalated to MD'],
        ['RISK', 'Go-live date may slip by 3-4 weeks', 'HIGH', 'OPEN', 10],
        ['ISSUE', 'Quality certificate print format mismatch', 'MEDIUM', 'RESOLVED', null, 'Format updated and re-tested'],
      ],
      updates: [[-1, 'RED', 'UAT sign-off overdue; escalated to customer MD.', 'Meeting with MD on Monday.'], [-8, 'AMBER', 'UAT complete except HRMS; awaiting sign-off.', 'Chase sign-off.']],
    },
    {
      code: 'C008', name: 'Vindhya Packaging Papers', segment: 'Kraft', stage: 'Completed', owner: arjun.id, sales: kavya.id,
      locations: [['Indore', 'Madhya Pradesh']], contacts: [['Neha Joshi', 'CEO', '+91 98260 99001', 'neha@vindhyapack.example', true]],
      dates: { discussionStarted: -330, approvalPlanned: -290, approvalActual: -285, implStartPlanned: -260, implStartActual: -255, completionPlanned: -45, completionActual: -38 },
      remarks: 'Handed over to support.', deal: 2900000, po: ['VPP/2025/301', -285],
      modules: [['Order Management', 'LIVE'], ['Invoicing', 'LIVE'], ['Inventory', 'LIVE'], ['Gate/Security', 'LIVE']],
      history: [[null, 'Discussion', -330, 'Demo', kavya.id], ['Discussion', 'Approval Confirmed', -285, 'PO', kavya.id], ['Approval Confirmed', 'Implementation Started', -255, 'Kick-off', arjun.id], ['Implementation Started', 'Completed', -38, 'Customer sign-off received', arjun.id]],
      updates: [[-38, 'GREEN', 'Sign-off received; support handover done.', 'None.']],
    },
    {
      code: 'C009', name: 'Malabar Fibre Products', segment: 'Moulded Fibre', stage: 'On Hold', owner: priya.id, sales: kavya.id,
      locations: [['Kozhikode', 'Kerala']], contacts: [['Joseph Thomas', 'Owner', '+91 94470 12121', 'joseph@malabarfibre.example', true]],
      dates: { discussionStarted: -120, approvalPlanned: -80, approvalActual: -78, implStartPlanned: -50 },
      next: ['Call owner to confirm restart', priya.id, 18], remarks: 'Plant expansion in progress; customer asked to pause.', deal: 1200000,
      modules: [['Order Management', 'NOT_STARTED'], ['Invoicing', 'NOT_STARTED']],
      history: [[null, 'Discussion', -120, 'Demo', kavya.id], ['Discussion', 'Approval Confirmed', -78, 'Approval', kavya.id], ['Approval Confirmed', 'On Hold', -55, 'Customer requested pause', priya.id]],
      onHold: ['Customer plant expansion; capex freeze until next quarter', 20],
    },
    {
      code: 'C010', name: 'Thar Paper Mills', segment: 'Writing & Printing', stage: 'Dropped', owner: kavya.id, sales: kavya.id,
      locations: [['Bhiwadi', 'Rajasthan']], contacts: [['Manoj Agarwal', 'Director', '+91 98290 34343', 'manoj@tharpaper.example', true]],
      dates: { discussionStarted: -150, approvalPlanned: -100 },
      remarks: 'Chose to continue with existing system.',
      modules: [['Order Management', 'NOT_STARTED']],
      history: [[null, 'Discussion', -150, 'Demo', kavya.id], ['Discussion', 'Dropped', -95, 'Customer declined', kavya.id]],
      dropped: 'Budget not approved; continuing with existing system',
    },
  ];

  for (const s of samples) {
    const dates = Object.fromEntries(Object.entries(s.dates).map(([k, v]) => [k, d(v as number)]));
    const c = await prisma.customer.create({
      data: {
        code: s.code, name: s.name, segment: s.segment, stageId: stage[s.stage], internalOwnerId: s.owner, salesOwnerId: s.sales,
        ...dates,
        nextAction: s.next?.[0] ?? null, nextActionOwnerId: s.next?.[1] ?? null, nextActionOwnerText: s.next?.[3] ?? null,
        nextActionDue: s.next ? d(s.next[2]) : null,
        remarks: s.remarks ?? null, dealValue: s.deal ?? null, poNumber: s.po?.[0] ?? null, poDate: s.po ? d(s.po[1]) : null,
        onHoldReason: s.onHold?.[0] ?? null, restartDate: s.onHold ? d(s.onHold[1]) : null, droppedReason: s.dropped ?? null,
        locations: { create: s.locations.map(([city, state, plantName]) => ({ city, state, plantName: plantName ?? null })) },
        contacts: { create: s.contacts.map(([name, role, phone, email, primary]) => ({ name, role, phone, email, isPrimary: !!primary, isSponsor: !!primary })) },
        modules: { create: s.modules.map(([name, status]) => ({ moduleId: mod[name], status })) },
        members: s.members ? { create: s.members.map((userId) => ({ userId })) } : undefined,
      },
    });
    for (const [from, to, off, note, by] of s.history) {
      await prisma.stageHistory.create({ data: { customerId: c.id, fromStageId: from ? stage[from] : null, toStageId: stage[to], changeDate: d(off), note, reason: to === 'On Hold' || to === 'Dropped' ? (s.onHold?.[0] ?? s.dropped ?? null) : null, changedById: by ?? admin.id } });
    }
    for (const [title, phase, status, start, due, priority, milestone] of s.tasks ?? []) {
      await prisma.task.create({ data: { customerId: c.id, title, phase, status, startDate: d(start), dueDate: d(due), priority, isMilestone: !!milestone, ownerId: s.owner } });
    }
    for (const [type, title, severity, status, due, notes] of s.issues ?? []) {
      await prisma.issue.create({ data: { customerId: c.id, type, title, severity, status, dueDate: due === null ? null : d(due), resolutionNotes: notes ?? null, raisedById: s.owner, ownerId: s.owner } });
    }
    for (const [off, rag, summary, next] of s.updates ?? []) {
      await prisma.statusUpdate.create({ data: { customerId: c.id, updateDate: d(off), rag, summary, nextSteps: next, authorId: s.owner } });
    }
    await prisma.auditLog.create({ data: { userId: admin.id, entityType: 'Customer', entityId: String(c.id), customerId: c.id, action: 'CREATE', newValue: `${c.code} ${c.name} (sample data)` } });
  }
  await prisma.customerFollower.create({ data: { customerId: (await prisma.customer.findUniqueOrThrow({ where: { code: 'C007' } })).id, userId: rahul.id } });
  await prisma.comment.create({
    data: { customerId: (await prisma.customer.findUniqueOrThrow({ where: { code: 'C007' } })).id, authorId: priya.id, body: '@rahul.verma UAT sign-off is still pending. Can you help escalate with their MD?' },
  });
  console.log(`Sample data added: ${samples.length} customers, users priya.raman / arjun.mehta / kavya.nair (Editors), rahul.verma / sneha.iyer (Viewers). Password: ${process.env.SEED_USER_PASSWORD || 'Welcome@123'} (change on first login).`);
}

async function main() {
  await seedMaster();
  await seedAdmin();
  if (process.env.SEED_SAMPLE_DATA !== 'false') await seedSample();
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
