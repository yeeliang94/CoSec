import 'dotenv/config';
import { randomBytes, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { mkdir, writeFile } from 'node:fs/promises';
import { hashPassword } from 'better-auth/crypto';
import { closeDatabase, db, transaction, writerDb } from '../src/server/db';
import * as s from '../src/server/schema';
import {
  defaultPreferences,
  defaultSettings,
  type AccessLevel,
  type Company,
  type Actor,
} from '../src/domain/model';
import { storeUpload } from '../src/server/storage';
import { syncDirectorProjection } from '../src/server/records/relationships';
import { lockCompany } from '../src/server/records/scope';
import { accountsMarkdown, localAccountFiles } from '../src/server/local-accounts';
const existing = await db.select({ id: s.user.id }).from(s.user).limit(1);
if (existing.length) {
  console.log('Existing data retained; seed skipped.');
  closeDatabase();
  process.exit(0);
}
const companyIds = Array.from({ length: 6 }, () => randomUUID());
const now = new Date();
// Sample teams and people: one of each access level, with titles and a reporting line.
const teamIds = { management: randomUUID(), corporate: randomUUID(), compliance: randomUUID() };
for (const [key, name] of [
  ['management', 'Management'],
  ['corporate', 'Corporate team'],
  ['compliance', 'Compliance team'],
] as const)
  await writerDb.insert(s.teams).values({ id: teamIds[key], name, createdAt: now, updatedAt: now });
const definitions: {
  key: string;
  name: string;
  access: AccessLevel;
  title: string;
  team: keyof typeof teamIds;
  reportsTo?: string;
}[] = [
  {
    key: 'owner',
    name: 'Owner administrator',
    access: 'system_admin',
    title: 'Systems administrator',
    team: 'management',
  },
  { key: 'reviewer', name: 'Daniel Tan', access: 'member', title: 'Director', team: 'management' },
  {
    key: 'admin',
    name: 'Account administrator',
    access: 'user_admin',
    title: 'Office manager',
    team: 'management',
    reportsTo: 'reviewer',
  },
  {
    key: 'executive',
    name: 'Aina Rahman',
    access: 'member',
    title: 'Senior executive',
    team: 'corporate',
    reportsTo: 'reviewer',
  },
  {
    key: 'lodger',
    name: 'Mei Lim',
    access: 'member',
    title: 'Assistant',
    team: 'compliance',
    reportsTo: 'executive',
  },
];
const credentials: { key: string; email: string; password: string; id: string }[] = [];
for (const def of definitions) {
  const id = randomUUID(),
    email = `${def.key}@cosec.local`,
    password = randomBytes(16).toString('base64url');
  await writerDb.insert(s.user).values({
    id,
    name: def.name,
    email,
    emailVerified: true,
    createdAt: now,
    updatedAt: now,
    access: def.access,
    title: def.title,
    reportsTo: credentials.find((c) => c.key === def.reportsTo)?.id ?? null,
    preferences: defaultPreferences,
    active: true,
  });
  await writerDb.insert(s.teamMembers).values({ teamId: teamIds[def.team], userId: id });
  await writerDb.insert(s.account).values({
    id: randomUUID(),
    userId: id,
    accountId: id,
    providerId: 'credential',
    password: await hashPassword(password),
    createdAt: now,
    updatedAt: now,
  });
  credentials.push({ key: def.key, email, password, id });
}
const idOf = (key: string) => credentials.find((c) => c.key === key)!.id;
await writerDb
  .update(s.teams)
  .set({ leadId: idOf('reviewer') })
  .where(eq(s.teams.id, teamIds.management));
await writerDb
  .update(s.teams)
  .set({ leadId: idOf('executive') })
  .where(eq(s.teams.id, teamIds.corporate));
await writerDb.insert(s.settings).values({
  id: 'firm',
  revision: 1,
  data: defaultSettings,
});
const names = [
  'Aster Advisory Sdn. Bhd.',
  'Meranti Trading Sdn. Bhd.',
  'Linden Ventures Sdn. Bhd.',
  'Cedar Field Sdn. Bhd.',
  'Ruang Studio Sdn. Bhd.',
  'Bayu Services Sdn. Bhd.',
];
const companies: Company[] = names.map((name, i) => ({
  id: companyIds[i],
  name,
  registrationNumber: `2020${String(i + 1).padStart(8, '0')}`,
  incorporationDate: `2020-${String(9 + (i % 3)).padStart(2, '0')}-15`,
  financialYearEnd: '12-31',
  legalStatus: 'Existing',
  engagementStatus: 'Active',
  address: `${12 + i} Jalan Contoh, Kuala Lumpur`,
  industry: 'M',
  activity: 'Fictional evaluation company',
  verification: 'Unverified',
  sourceEvidenceId: null,
  revision: 1,
}));
for (const company of companies)
  await writerDb.insert(s.companies).values({ id: company.id, data: company });
const executive = credentials.find((c) => c.key === 'executive')!;
const actor: Actor = {
  id: executive.id,
  name: 'Aina Rahman',
  email: executive.email,
  capabilities: ['prepare_job'],
  companyIds,
  preferences: defaultPreferences,
};
for (let i = 0; i < companies.length; i++) {
  const company = companies[i];
  const document = await storeUpload(actor, {
    companyId: company.id,
    title: 'Fictional opening source',
    file: new File(
      [
        `FICTIONAL EVALUATION EVIDENCE ONLY\n${company.name}\nNo statutory or professional approval implied.\n`,
      ],
      `opening-${i + 1}.txt`,
      { type: 'text/plain' },
    ),
  });
  const openingId = randomUUID();
  await writerDb.insert(s.officerEvents).values({
    id: openingId,
    companyId: company.id,
    data: {
      id: openingId,
      companyId: company.id,
      jobId: 'opening-fixture',
      personId: `person-${i + 1}`,
      personName: [
        'Adrian Lee',
        'Siti Noor',
        'Chong Wei',
        'Nadia Aziz',
        'Ravi Kumar',
        'Farah Hassan',
      ][i],
      route: 'appointment',
      effectiveDate: company.incorporationDate,
      recordedAt: now.toISOString(),
      evidenceIds: [document.id],
      basis: 'Fictional reviewed opening fixture for evaluation; not a live appointment.',
      reviewerId: credentials.find((c) => c.key === 'reviewer')!.id,
      predecessorId: null,
    },
  });
  // Reads no longer project lazily; posting and seeding refresh director relationships.
  await transaction(async (tx) => {
    await lockCompany(company.id, tx);
    await syncDirectorProjection(company.id, tx);
  });
}
// Sign-in details go next to the database they belong to. Only the default database writes
// .local/ACCOUNTS.md, so seeding a throwaway database never replaces the main sign-in list.
const accountFiles = localAccountFiles();
await mkdir(accountFiles.dir, { recursive: true });
await writeFile(accountFiles.json, JSON.stringify(credentials, null, 2), { mode: 0o600 });
await writeFile(accountFiles.markdown, accountsMarkdown(credentials), { mode: 0o600 });
console.log(
  `Seeded six fictional companies. Credentials saved privately in ${accountFiles.markdown}.`,
);
closeDatabase();
