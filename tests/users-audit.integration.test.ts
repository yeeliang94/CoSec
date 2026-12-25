import 'dotenv/config';
import { afterAll, describe, expect, it } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { closeDatabase, db, writerDb } from '../src/server/db';
import * as s from '../src/server/schema';
import { changeUser, readUsers } from '../src/server/users';
import { changeTeam } from '../src/server/teams';
import { auth, DEACTIVATED_SIGN_IN } from '../src/server/auth';
import { queryAudit } from '../src/server/records/audit';
import {
  ACCESS_CAPABILITIES,
  accessSummary,
  capabilitiesOf,
  CAPABILITY_LEVEL,
  defaultPreferences,
  levelOf,
  type AccessLevel,
  type Actor,
} from '../src/domain/model';

const tag = randomBytes(4).toString('hex');
const actorAt = (level: AccessLevel, name: string): Actor => ({
  id: randomUUID(),
  name: `${name} ${tag}`,
  email: `ua-${level}-${tag}@example.invalid`,
  capabilities: ACCESS_CAPABILITIES[level],
  companyIds: [],
  preferences: defaultPreferences,
});
const system = actorAt('system_admin', 'System admin');
const userAdmin = actorAt('user_admin', 'User admin');
const member = actorAt('member', 'Member');
const password = () => randomBytes(12).toString('hex');
const read = async (id: string) => (await db.select().from(s.user).where(eq(s.user.id, id)))[0];
const teamsOf = async (id: string) =>
  (await db.select().from(s.teamMembers).where(eq(s.teamMembers.userId, id)))
    .map((m) => m.teamId)
    .sort();
const teamStamp = async (id: string) =>
  new Date((await db.select().from(s.teams).where(eq(s.teams.id, id)))[0].updatedAt).toISOString();
const stamp = async (id: string) => new Date((await read(id)).updatedAt).toISOString();
let n = 0;
const create = (actor: Actor, fields: Record<string, unknown> = {}) =>
  changeUser(actor, {
    action: 'create',
    name: `Person ${tag} ${++n}`,
    email: `ua-person-${tag}-${n}@example.invalid`,
    password: password(),
    access: 'member',
    ...fields,
  });
const update = async (actor: Actor, id: string, fields: Record<string, unknown>) => {
  const row = await read(id);
  return changeUser(actor, {
    action: 'update',
    id,
    expectedUpdatedAt: await stamp(id),
    name: row.name,
    title: row.title,
    teamIds: await teamsOf(id),
    reportsTo: row.reportsTo,
    access: row.access,
    ...fields,
  });
};
afterAll(() => closeDatabase());

describe('access levels', () => {
  it('give each level everything the level below has, and say so per area', () => {
    for (const level of ['member', 'user_admin', 'system_admin'] as const) {
      expect(levelOf(capabilitiesOf(level))).toBe(level);
      for (const c of capabilitiesOf(level)) expect(Object.keys(CAPABILITY_LEVEL)).toContain(c);
    }
    expect(capabilitiesOf('member')).not.toContain('manage_users');
    expect(capabilitiesOf('user_admin')).toContain('manage_users');
    expect(capabilitiesOf('user_admin')).not.toContain('manage_catalogue');
    const summary = Object.fromEntries(
      accessSummary(capabilitiesOf('member')).map((row) => [row.area, row.access]),
    );
    expect(summary['Users and teams']).toBe('None');
    expect(summary['Audit log']).toBe('See');
    expect(summary['Templates']).toBe('Use');
    expect(capabilitiesOf('member')).not.toContain('manage_templates');
    expect(capabilitiesOf('user_admin')).toContain('manage_templates');
  });
});

describe('user accounts', () => {
  it('records title, team and manager by name, and keeps the list to admins', async () => {
    const { id: teamId } = await changeTeam(system, { action: 'create', name: `Team ${tag} A` });
    const { id: managerId } = await create(system, { title: 'Director' });
    const { id } = await create(userAdmin, {
      title: 'Executive',
      teamIds: [teamId],
      reportsTo: managerId,
    });
    const [created] = (await queryAudit(system, { entityId: id, action: 'user.created' })).entries;
    expect(JSON.stringify(created.changes)).toContain(`Team ${tag} A`);
    expect(JSON.stringify(created.changes)).toContain('Member');
    expect(created.subjectName).toMatch(/^Person /);
    const found = await queryAudit(system, { q: created.subjectName!, entityType: 'user' });
    expect(found.entries.map((e) => e.entityId)).toContain(id);
    const listed = (await readUsers(userAdmin)).users.find((u) => u.id === id)!;
    expect(listed).toMatchObject({
      title: 'Executive',
      teamIds: [teamId],
      reportsTo: managerId,
    });
    await expect(readUsers(member)).rejects.toMatchObject({ status: 403 });
    await expect(create(member)).rejects.toMatchObject({ status: 403 });
  });

  it('lets only a System admin make or change a System admin', async () => {
    await expect(create(userAdmin, { access: 'system_admin' })).rejects.toMatchObject({
      status: 403,
    });
    const { id } = await create(system, { access: 'system_admin' });
    await expect(update(userAdmin, id, { title: 'Changed' })).rejects.toMatchObject({
      status: 403,
    });
    await expect(changeUser(userAdmin, { action: 'deactivate', id })).rejects.toMatchObject({
      status: 403,
    });
    await update(system, id, { title: 'Changed' });
    expect((await read(id)).title).toBe('Changed');
  });

  it('stops anyone changing their own access or deactivating themselves', async () => {
    const { id } = await create(system, { access: 'user_admin' });
    const self = { ...userAdmin, id };
    await expect(update(self, id, { access: 'member' })).rejects.toMatchObject({ status: 403 });
    await expect(changeUser(self, { action: 'deactivate', id })).rejects.toMatchObject({
      status: 403,
    });
    await update(self, id, { title: 'Office manager' });
    expect((await read(id)).title).toBe('Office manager');
  });

  it('keeps a link to a manager or lead who was since deactivated', async () => {
    const { id: manager } = await create(system);
    const { id: report } = await create(system, { reportsTo: manager });
    const { id: teamId } = await changeTeam(system, {
      action: 'create',
      name: `Team ${tag} kept`,
      leadId: manager,
    });
    await changeUser(system, { action: 'deactivate', id: manager });
    await update(system, report, { title: 'Renamed title' });
    expect((await read(report)).reportsTo).toBe(manager);
    const [team] = await db.select().from(s.teams).where(eq(s.teams.id, teamId));
    await changeTeam(system, {
      action: 'update',
      id: teamId,
      expectedUpdatedAt: new Date(team.updatedAt).toISOString(),
      name: `Team ${tag} kept renamed`,
      leadId: manager,
    });
    // Choosing them afresh is still refused.
    const { id: other } = await create(system);
    await expect(update(system, other, { reportsTo: manager })).rejects.toThrow(/active person/);
  });

  it('shows a User admin user and team changes, but not firm settings', async () => {
    const visible = (await queryAudit(userAdmin, { entityType: 'team' })).entries;
    expect(visible.length).toBeGreaterThan(0);
    const settings = (await queryAudit(userAdmin, {})).entries.filter((e) =>
      e.action.startsWith('settings.'),
    );
    expect(settings).toHaveLength(0);
  });

  it("keeps one person's whole activity to admins", async () => {
    await expect(queryAudit(member, { actorId: system.id })).rejects.toMatchObject({
      status: 403,
    });
    await expect(queryAudit(member, { actorId: member.id })).resolves.toBeTruthy();
    // Searching for someone's name does not list what they did either.
    const { id: doerId } = await create(system, { access: 'user_admin' });
    const doer = { ...userAdmin, id: doerId, name: (await read(doerId)).name };
    const { id: teamId } = await changeTeam(doer, { action: 'create', name: `Team ${tag} S` });
    const byName = await queryAudit(member, { q: doer.name });
    expect(byName.entries.some((e) => e.entityId === teamId)).toBe(false);
    const asAdmin = await queryAudit(userAdmin, { q: doer.name });
    expect(asAdmin.entries.some((e) => e.entityId === teamId)).toBe(true);
    await expect(queryAudit(userAdmin, { actorId: system.id })).resolves.toBeTruthy();
  });

  it('refuses a reporting loop and an out-of-date save', async () => {
    const { id: top } = await create(system);
    const { id: middle } = await create(system, { reportsTo: top });
    const { id: bottom } = await create(system, { reportsTo: middle });
    await expect(update(system, top, { reportsTo: bottom })).rejects.toThrow(/does not report to/);
    await expect(update(system, top, { reportsTo: top })).rejects.toThrow(/themselves/);
    await expect(
      changeUser(system, {
        action: 'update',
        id: top,
        expectedUpdatedAt: new Date(0).toISOString(),
        name: 'Stale',
        access: 'member',
      }),
    ).rejects.toMatchObject({ status: 409 });
  });

  it('signs a deactivated person out and shows their latest action as last active', async () => {
    const { id } = await create(system);
    const now = new Date();
    await writerDb.insert(s.session).values({
      id: randomUUID(),
      userId: id,
      token: randomUUID(),
      expiresAt: new Date(now.getTime() + 3_600_000),
      createdAt: now,
      updatedAt: now,
    });
    await writerDb.update(s.user).set({ lastSeenAt: now }).where(eq(s.user.id, id));
    await changeUser(system, { action: 'deactivate', id });
    expect(await db.select().from(s.session).where(eq(s.session.userId, id))).toHaveLength(0);
    // Last active outlives the session.
    const gone = (await readUsers(system)).users.find((u) => u.id === id)!;
    expect(new Date(gone.lastActive!).getTime()).toBeGreaterThanOrEqual(now.getTime());
    expect((await read(id)).active).toBe(false);
    const { id: other } = await create(system);
    await expect(update(system, other, { reportsTo: id })).rejects.toThrow(/active person/);
    await changeUser(system, { action: 'reactivate', id });
    expect((await read(id)).active).toBe(true);

    // The person's own latest action is what the list shows as last active.
    const later = new Date(Date.now() + 60_000);
    await writerDb.insert(s.auditEvents).values({
      id: randomUUID(),
      actorId: id,
      companyId: null,
      entityType: 'user',
      subjectId: id,
      action: 'user.updated',
      detail: {},
      createdAt: later,
    });
    const listed = (await readUsers(system)).users.find((u) => u.id === id)!;
    expect(listed.lastActive).toBe(later.toISOString());
  });
});

describe('teams', () => {
  it('adds, renames and deletes a team, but not one with people in it', async () => {
    const { id } = await changeTeam(userAdmin, { action: 'create', name: `Team ${tag} B` });
    await expect(
      changeTeam(userAdmin, { action: 'create', name: `team ${tag} b` }),
    ).rejects.toMatchObject({ status: 409 });
    const { id: personId } = await create(system, { teamIds: [id] });
    await changeTeam(userAdmin, {
      action: 'update',
      id,
      expectedUpdatedAt: await teamStamp(id),
      name: `Team ${tag} B renamed`,
      leadId: personId,
    });
    await expect(changeTeam(userAdmin, { action: 'delete', id })).rejects.toThrow(
      /Remove its people/,
    );
    await changeTeam(userAdmin, {
      action: 'update',
      id,
      expectedUpdatedAt: await teamStamp(id),
      name: `Team ${tag} B renamed`,
      leadId: null,
    });
    await update(system, personId, { teamIds: [] });
    await changeTeam(userAdmin, { action: 'delete', id });
    expect(await db.select().from(s.teams).where(eq(s.teams.id, id))).toHaveLength(0);
    const entries = (await queryAudit(system, { entityId: id })).entries;
    expect(entries.map((e) => e.action).sort()).toEqual([
      'team.created',
      'team.deleted',
      'team.updated',
      'team.updated',
    ]);
    // Each row names the team, even once it is deleted.
    expect(entries.every((e) => e.subjectName?.startsWith(`Team ${tag} B`))).toBe(true);
    await expect(changeTeam(member, { action: 'create', name: 'No' })).rejects.toMatchObject({
      status: 403,
    });
  });

  it('lets a person belong to several teams and keeps each lead in the team they lead', async () => {
    const { id: first } = await changeTeam(system, { action: 'create', name: `Team ${tag} C1` });
    const { id: second } = await changeTeam(system, { action: 'create', name: `Team ${tag} C2` });
    const { id: person } = await create(system, { teamIds: [first, second, first] });
    expect(await teamsOf(person)).toEqual([first, second].sort());
    const listed = (await readUsers(system)).users.find((u) => u.id === person)!;
    expect([...listed.teamIds].sort()).toEqual([first, second].sort());
    const [created] = (await queryAudit(system, { entityId: person, action: 'user.created' }))
      .entries;
    expect(JSON.stringify(created.changes)).toContain(`Team ${tag} C1, Team ${tag} C2`);

    // Choosing a lead adds them to the team, without touching their other teams.
    const { id: lead } = await create(system, { teamIds: [first] });
    const { id: third } = await changeTeam(system, {
      action: 'create',
      name: `Team ${tag} C3`,
      leadId: lead,
    });
    await changeTeam(system, {
      action: 'update',
      id: second,
      expectedUpdatedAt: await teamStamp(second),
      name: `Team ${tag} C2`,
      leadId: lead,
    });
    expect(await teamsOf(lead)).toEqual([first, second, third].sort());
    // Joining as lead counts as a change to the person, so an older edit form is refused as stale.
    const joined = (await queryAudit(system, { entityId: lead, action: 'user.updated' })).entries;
    expect(JSON.stringify(joined.map((e) => e.changes))).toContain(`Team ${tag} C3`);
    await expect(
      changeUser(system, {
        action: 'update',
        id: lead,
        expectedUpdatedAt: new Date(0).toISOString(),
        name: 'Stale form',
        access: 'member',
        teamIds: [first],
      }),
    ).rejects.toMatchObject({ status: 409 });

    // A lead cannot be taken out of a team they lead; other teams can change.
    await expect(update(system, lead, { teamIds: [first, second] })).rejects.toThrow(
      `leads Team ${tag} C3. Choose another lead for it first.`,
    );
    await expect(update(system, lead, { teamIds: [] })).rejects.toThrow(/leads Team/);
    await update(system, lead, { teamIds: [second, third] });
    expect(await teamsOf(lead)).toEqual([second, third].sort());
    await expect(create(system, { teamIds: [randomUUID()] })).rejects.toThrow(
      'Choose existing teams.',
    );
  });

  it('names the field a refused save is about, so the form can show it there', async () => {
    const { id } = await create(system);
    const [row] = await db.select().from(s.user).where(eq(s.user.id, id));
    await expect(create(system, { email: row.email })).rejects.toMatchObject({
      status: 409,
      field: 'email',
    });
    await expect(update(system, id, { reportsTo: id })).rejects.toMatchObject({
      field: 'reportsTo',
    });
    const { id: teamId } = await changeTeam(system, { action: 'create', name: `Team ${tag} F` });
    await expect(
      changeTeam(system, { action: 'create', name: `Team ${tag} F` }),
    ).rejects.toMatchObject({ field: 'name' });
    await changeTeam(system, {
      action: 'update',
      id: teamId,
      expectedUpdatedAt: await teamStamp(teamId),
      name: `Team ${tag} F`,
      leadId: id,
    });
    await expect(update(system, id, { teamIds: [] })).rejects.toMatchObject({ field: 'teamIds' });
  });
});

describe('signing in', () => {
  it('turns a deactivated account away with a reason, and does not mark it as seen', async () => {
    const secret = password();
    const { id } = await create(system, { password: secret });
    const [row] = await db.select().from(s.user).where(eq(s.user.id, id));
    const signIn = () => auth.api.signInEmail({ body: { email: row.email, password: secret } });
    await signIn();
    await changeUser(system, { action: 'deactivate', id });
    const seenBefore = (await read(id)).lastSeenAt;
    await expect(signIn()).rejects.toMatchObject({ message: DEACTIVATED_SIGN_IN });
    expect(await db.select().from(s.session).where(eq(s.session.userId, id))).toHaveLength(0);
    expect((await read(id)).lastSeenAt).toEqual(seenBefore);
  });
});
