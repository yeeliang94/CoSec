import 'dotenv/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { and, eq, inArray, like, or } from 'drizzle-orm';
import { closeDatabase, connections, db, transaction, writerDb } from '../src/server/db';
import * as s from '../src/server/schema';
import {
  defaultPreferences,
  type Actor,
  type Company,
  type OfficerEvent,
} from '../src/domain/model';
import type {
  CompanyProfile,
  DocumentGeneration,
  ResolutionAssembly,
  ResolutionCase,
} from '../src/domain/resolution/model';
import { changeCase, createCase } from '../src/server/records/cases';
import { mutateCase, readCase } from '../src/server/resolution/shared';
import {
  applyVersionAction,
  getVersion,
  listTemplates,
  templateAction,
  type Kind,
} from '../src/server/resolution/templates';
import { applyOutputTypeAction } from '../src/server/resolution/output-types';
import { previewTemplate } from '../src/server/resolution/template-preview';
import { applyClauseAction, getCaseClauses, previewCase } from '../src/server/resolution/selection';
import {
  generateDocument,
  generateSet,
  reconcilePendingGenerations,
} from '../src/server/resolution/generation';
import {
  applyGenerationAction,
  downloadGeneration,
  getGeneration,
} from '../src/server/resolution/generation-records';
import { readZip } from '../src/server/resolution/render-docx';
import { canonical, sha256 } from '../src/server/resolution/templates';
import { changeRelationship, listCompanyRelationships } from '../src/server/records/relationships';
import { applyCaseToRegister, caseRegisterStatus } from '../src/server/resolution/register';
import { generationView, pruneSnapshot } from '../src/server/resolution/generation';
import { loadResolutionContext } from '../src/server/records/context';
import { insertDocument } from '../src/server/repository';
import { DOCX_MIME, safeStoragePath, validateFile } from '../src/server/storage';
import { STARTER_ASSEMBLIES, STARTER_CLAUSES } from '../src/server/resolution/samples';

const tag = randomBytes(4).toString('hex');
const X = randomUUID();
const Y = randomUUID();
const actor = (name: string, capabilities: Actor['capabilities'], companyIds = [X]): Actor => ({
  id: randomUUID(),
  name,
  email: `tt-${name.toLowerCase()}-${tag}@example.invalid`,
  capabilities,
  companyIds,
  preferences: defaultPreferences,
});
const author = actor('Author', [
  'manage_templates',
  'generate_documents',
  'prepare_job',
  'review_pack',
]);
const reviewer = actor('Reviewer', ['manage_templates', 'review_pack', 'generate_documents']);
const outsider = actor(
  'Outsider',
  ['manage_templates', 'generate_documents', 'prepare_job', 'review_pack'],
  [Y],
);
// Preparer with access to both companies: generating for X must not leak Y's people.
const both = actor('Both', ['generate_documents', 'prepare_job'], [X, Y]);
const users = [author, reviewer, outsider, both];
const yPersonId = `tt-y-only-${tag}`;
const directors = [
  { id: `tt-d1-${tag}`, name: 'Nur Aisyah binti Abdullah Rahman (fictional)' },
  { id: `tt-d2-${tag}`, name: 'Tan Wei Ming 陈伟明 (fictional)' },
  { id: `tt-d3-${tag}`, name: 'Ravichandran a/l Subramaniam Pillai (fictional)' },
];
const outputTypeId = `tt_${tag}`;
const extraPeople: string[] = [];
const templateIds: { kind: Kind; id: string }[] = [];
let storageDirectory = '';
const previousStorage = process.env.STORAGE_DIR;

const company = (id: string): Company => ({
  id,
  name: `Template test ${tag} Sdn. Bhd. (fictional)`,
  registrationNumber: `TT-${tag}`,
  incorporationDate: '2019-01-01',
  financialYearEnd: '2026-12-31',
  legalStatus: 'Existing',
  engagementStatus: 'Active',
  address: 'Fictional address',
  activity: 'Fictional',
  verification: 'Unverified',
  sourceEvidenceId: null,
  revision: 1,
});
const event = (personId: string, personName: string): OfficerEvent => ({
  id: randomUUID(),
  companyId: X,
  jobId: 'template-test-fixture',
  personId,
  personName,
  route: 'appointment',
  effectiveDate: '2020-01-01',
  recordedAt: '2020-01-02T00:00:00.000Z',
  evidenceIds: [],
  basis: 'Fictional test fixture',
  reviewerId: author.id,
  predecessorId: null,
});
const citation = (value: string, effectiveDate = '2020-01-01') => ({
  value,
  effectiveDate,
  recordedAt: new Date().toISOString(),
  actorId: author.id,
  reason: 'Fictional fixture',
});
const profile: CompanyProfile = {
  companyId: X,
  revision: 1,
  citations: {
    directorAuthority: [citation('Clause 11 of the Constitution (fictional)')],
    memberAuthority: [citation('Clause 12 of the Constitution (fictional)')],
  },
  customValues: {},
};
const rid = () => randomUUID();
const starter = (key: string) => STARTER_CLAUSES.find((c) => c.key === key)!;
const errorOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return error as {
      code: string;
      status: number;
      message: string;
      issues?: { location: string; message: string }[];
    };
  }
  throw new Error('Expected a failure');
};

async function publish(
  kind: Kind,
  create: Record<string, unknown>,
  content: Record<string, unknown>,
  effectiveDate = '2026-10-01',
) {
  const template = await templateAction(author, kind, {
    action: 'create',
    requestId: rid(),
    ...create,
  });
  templateIds.push({ kind, id: template.id });
  let version = template.versions[0];
  version = (
    await applyVersionAction(author, kind, template.id, version.id, {
      action: 'save_draft',
      requestId: rid(),
      expectedRevision: version.revision,
      ...content,
      source: 'Fictional test wording',
      effectiveDate,
    })
  ).version;
  version = (
    await applyVersionAction(author, kind, template.id, version.id, {
      action: 'submit',
      requestId: rid(),
      expectedRevision: version.revision,
    })
  ).version;
  version = (
    await applyVersionAction(reviewer, kind, template.id, version.id, {
      action: 'publish',
      requestId: rid(),
      expectedRevision: version.revision,
      confirm: true,
    })
  ).version;
  return { templateId: template.id, versionId: version.id, version };
}
const clauseMeta = (key: string, extra: Record<string, unknown> = {}) => {
  const c = starter(key);
  return {
    name: `${c.name} (${tag})`,
    category: c.category,
    usageContexts: c.usageContexts,
    governingAct: 'Companies Act 2016',
    displayOrder: c.displayOrder,
    description: 'Template integration fixture',
    ...extra,
  };
};
const assemblyContent = (key: string, starterClauseIds: string[] = []) => ({
  ...STARTER_ASSEMBLIES.find((a) => a.key === key)!.content,
  starterClauseIds,
});

let lib: Record<string, { templateId: string; versionId: string }> = {};
let directorsAssembly: { templateId: string; versionId: string };
let boardCase: ResolutionCase;

async function newCase(
  kind: ResolutionCase['kind'] = 'board',
  extra: Record<string, unknown> = {},
) {
  return createCase(author, {
    requestId: rid(),
    companyId: X,
    kind,
    title: `Template test case ${tag}`,
    resolutionDate: '2026-10-26',
    ...extra,
  } as Parameters<typeof createCase>[1]);
}
async function select(
  rc: ResolutionCase,
  clauses: { key?: string; clauseId: string; clauseVersionId: string }[],
  assemblyVersionId = directorsAssembly.versionId,
  output = 'directors_written',
  extra: Record<string, unknown> = {},
) {
  return applyClauseAction(author, rc.id, {
    action: 'set_selection',
    expectedRevision: rc.revision,
    requestId: rid(),
    outputTypeId: output,
    assemblyVersionId,
    clauses,
    ...extra,
  });
}
const pin = (key: string) => ({
  clauseId: lib[key].templateId,
  clauseVersionId: lib[key].versionId,
});
async function answer(
  rc: ResolutionCase,
  byClause: Record<string, Record<string, unknown>>,
  signers = directors.map((d) => d.id),
) {
  const clauses: Record<string, Record<string, unknown>> = {};
  for (const entry of rc.selection!.clauses) {
    const name = Object.entries(lib).find(([, v]) => v.templateId === entry.clauseId)?.[0];
    if (name && byClause[name]) clauses[entry.key] = byClause[name];
  }
  return applyClauseAction(author, rc.id, {
    action: 'save_answers',
    expectedRevision: rc.revision,
    requestId: rid(),
    selectionRevision: rc.selection!.revision,
    shared: { resolution_date: '2026-10-26' },
    clauses,
    signers: { directors: signers, members: [], certifiers: [] },
  });
}
const generate = (
  rc: ResolutionCase,
  extra: Record<string, unknown> = {},
  deps?: Parameters<typeof generateDocument>[2],
) =>
  generateDocument(
    author,
    {
      requestId: rid(),
      caseId: rc.id,
      expectedCaseRevision: rc.revision,
      selectionRevision: rc.selection!.revision,
      ...extra,
    },
    deps,
  );
const documentXml = (bytes: Buffer) => readZip(bytes).get('word/document.xml')!.toString('utf8');
const plain = (xml: string) =>
  [...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join('');
const answers = {
  auditors: { auditor_firm: 'Example & Co (fictional)', audit_year_end: '2026-12-31' },
  authority: { authorised_director: directors[0].id, documents_to_sign: 'the bank mandate' },
  general: {
    business_title: 'Bank account',
    business_text: 'Open an account with a fictional bank.',
  },
};

describe('resolution templates, selection and generation against SQLite', () => {
  beforeAll(async () => {
    storageDirectory = await mkdtemp(path.join(os.tmpdir(), 'cosec-template-db-'));
    process.env.STORAGE_DIR = storageDirectory;
    for (const id of [X, Y]) await writerDb.insert(s.companies).values({ id, data: company(id) });
    for (const u of users)
      await writerDb.insert(s.user).values({
        id: u.id,
        name: u.name,
        email: u.email,
        emailVerified: true,
        createdAt: new Date(),
        updatedAt: new Date(),
        capabilities: u.capabilities,
        companyIds: u.companyIds,
        preferences: u.preferences,
        active: true,
      });
    for (const d of directors) {
      const e = event(d.id, d.name);
      await writerDb.insert(s.officerEvents).values({ id: e.id, companyId: X, data: e });
    }
    await writerDb.insert(s.companyProfiles).values({ companyId: X, revision: 1, data: profile });
    const created = new Date().toISOString();
    await writerDb.insert(s.people).values({
      id: yPersonId,
      fullName: `Y-only person ${tag} (fictional)`,
      revision: 1,
      data: {
        id: yPersonId,
        fullName: `Y-only person ${tag} (fictional)`,
        nameHistory: [],
        email: null,
        notes: '',
        customValues: {},
        createdBy: author.id,
        createdAt: created,
        updatedAt: created,
        revision: 1,
      },
    });
    const relationshipId = randomUUID();
    await writerDb.insert(s.companyRelationships).values({
      id: relationshipId,
      companyId: Y,
      personId: yPersonId,
      role: 'member',
      revision: 1,
      data: {
        id: relationshipId,
        companyId: Y,
        personId: yPersonId,
        role: 'member',
        capacity: '',
        startDate: '2020-01-01',
        endDate: null,
        projectedFrom: null,
        evidenceIds: [],
        createdBy: author.id,
        createdAt: created,
        revision: 1,
      },
    });
    for (const key of ['auditors', 'authority', 'general', 'fees'])
      lib[key] = await publish('clause', clauseMeta(key), starter(key).content);
    lib.appointment = await publish(
      'clause',
      clauseMeta('appointment', { displayOrder: 0 }),
      starter('appointment').content,
    );
    directorsAssembly = await publish(
      'assembly',
      {
        name: `Directors assembly (${tag})`,
        outputTypeId: 'directors_written',
        usageContexts: ['board', 'director_appointment'],
      },
      assemblyContent('directors'),
    );
    lib.membersAssembly = await publish(
      'assembly',
      {
        name: `Members assembly (${tag})`,
        outputTypeId: 'members_written',
        usageContexts: ['board'],
      },
      assemblyContent('members'),
    );
    lib.appointmentAssembly = await publish(
      'assembly',
      {
        name: `Appointment starter (${tag})`,
        outputTypeId: 'directors_written',
        usageContexts: ['director_appointment'],
      },
      assemblyContent('appointment', [lib.appointment.templateId, lib.authority.templateId]),
    );
    boardCase = await newCase();
  });

  afterAll(async () => {
    const ids = users.map((u) => u.id);
    const generations = (
      await db
        .select({ id: s.documentGenerations.id })
        .from(s.documentGenerations)
        .where(eq(s.documentGenerations.companyId, X))
    ).map((r) => r.id);
    if (generations.length)
      await writerDb
        .delete(s.generationRecords)
        .where(inArray(s.generationRecords.generationId, generations));
    await writerDb.delete(s.documentGenerations).where(eq(s.documentGenerations.companyId, X));
    await writerDb.delete(s.documents).where(inArray(s.documents.companyId, [X, Y]));
    await writerDb.delete(s.resolutionCases).where(inArray(s.resolutionCases.companyId, [X, Y]));
    for (const { kind, id } of templateIds)
      if (kind === 'clause') {
        await writerDb
          .delete(s.clauseTemplateVersions)
          .where(eq(s.clauseTemplateVersions.clauseId, id));
        await writerDb.delete(s.clauseTemplates).where(eq(s.clauseTemplates.id, id));
      } else {
        await writerDb
          .delete(s.resolutionAssemblyVersions)
          .where(eq(s.resolutionAssemblyVersions.assemblyId, id));
        await writerDb.delete(s.resolutionAssemblies).where(eq(s.resolutionAssemblies.id, id));
      }
    await writerDb.delete(s.outputTypes).where(eq(s.outputTypes.id, outputTypeId));
    await writerDb.delete(s.auditEvents).where(
      or(
        inArray(s.auditEvents.actorId, ids),
        inArray(s.auditEvents.companyId, [X, Y]),
        and(
          eq(s.auditEvents.actorId, 'system'),
          inArray(
            s.auditEvents.subjectId,
            directors.map((d) => d.id),
          ),
        ),
      ),
    );
    for (const id of ids) await writerDb.delete(s.requests).where(like(s.requests.id, `${id}:%`));
    await writerDb
      .delete(s.companyRelationships)
      .where(inArray(s.companyRelationships.companyId, [X, Y]));
    await writerDb
      .delete(s.people)
      .where(inArray(s.people.id, [...directors.map((d) => d.id), yPersonId, ...extraPeople]));
    await writerDb.delete(s.companyProfiles).where(eq(s.companyProfiles.companyId, X));
    await writerDb.delete(s.officerEvents).where(eq(s.officerEvents.companyId, X));
    await writerDb.delete(s.companies).where(inArray(s.companies.id, [X, Y]));
    await writerDb.delete(s.user).where(inArray(s.user.id, ids));
    if (storageDirectory) await rm(storageDirectory, { recursive: true, force: true });
    if (previousStorage === undefined) delete process.env.STORAGE_DIR;
    else process.env.STORAGE_DIR = previousStorage;
    closeDatabase();
  });

  it('A08 requires an independent publisher, keeps returned drafts and blocks incomplete publication with locations', async () => {
    const created = await templateAction(author, 'clause', {
      action: 'create',
      requestId: rid(),
      ...clauseMeta('general', { name: `Lifecycle ${tag}` }),
    });
    templateIds.push({ kind: 'clause', id: created.id });
    let v = created.versions[0];
    const saved = await applyVersionAction(author, 'clause', created.id, v.id, {
      action: 'save_draft',
      requestId: rid(),
      expectedRevision: v.revision,
      ...starter('general').content,
      wordings: {
        directors_written: [{ type: 'paragraph', content: [{ type: 'field', fieldId: 'nope' }] }],
      },
      source: '',
      effectiveDate: null,
    });
    // A13: the draft is saved with its issues; submission is blocked with the location.
    expect(saved.issues.some((i) => i.location.endsWith('paragraph 1 › field "nope"'))).toBe(true);
    // What review will ask for is listed while drafting, not first on submitting.
    expect(saved.issues.map((i) => i.location.split(' › ').at(-1))).toEqual(
      expect.arrayContaining(['source', 'effective date']),
    );
    v = saved.version;
    const blocked = await errorOf(
      applyVersionAction(author, 'clause', created.id, v.id, {
        action: 'submit',
        requestId: rid(),
        expectedRevision: v.revision,
      }),
    );
    expect(blocked.code).toBe('INCOMPLETE');
    expect(blocked.issues!.map((i) => i.location)).toEqual(
      expect.arrayContaining([
        `wording "Lifecycle ${tag}" › document type "Directors' written resolution" › paragraph 1 › field "nope"`,
        `wording "Lifecycle ${tag}" › source`,
        `wording "Lifecycle ${tag}" › effective date`,
      ]),
    );
    v = (
      await applyVersionAction(author, 'clause', created.id, v.id, {
        action: 'save_draft',
        requestId: rid(),
        expectedRevision: v.revision,
        ...starter('general').content,
        source: 'Fictional test wording',
        effectiveDate: '2026-10-01',
      })
    ).version;
    v = (
      await applyVersionAction(author, 'clause', created.id, v.id, {
        action: 'submit',
        requestId: rid(),
        expectedRevision: v.revision,
      })
    ).version;
    expect(v.contentHash).toMatch(/^[0-9a-f]{64}$/);
    const self = await errorOf(
      applyVersionAction(author, 'clause', created.id, v.id, {
        action: 'publish',
        requestId: rid(),
        expectedRevision: v.revision,
        confirm: true,
      }),
    );
    expect(self).toMatchObject({ code: 'SELF_APPROVAL', status: 403 });
    v = (
      await applyVersionAction(reviewer, 'clause', created.id, v.id, {
        action: 'return',
        requestId: rid(),
        expectedRevision: v.revision,
        reason: 'Tighten the heading.',
      })
    ).version;
    expect(v).toMatchObject({ status: 'Returned', returnReason: 'Tighten the heading.' });
    expect(v.wordings).toEqual(starter('general').content.wordings);
    v = (
      await applyVersionAction(author, 'clause', created.id, v.id, {
        action: 'submit',
        requestId: rid(),
        expectedRevision: v.revision,
      })
    ).version;
    v = (
      await applyVersionAction(reviewer, 'clause', created.id, v.id, {
        action: 'publish',
        requestId: rid(),
        expectedRevision: v.revision,
        confirm: true,
      })
    ).version;
    expect(v).toMatchObject({ status: 'Published', reviewedBy: reviewer.id, createdBy: author.id });
    const immutable = await errorOf(
      applyVersionAction(author, 'clause', created.id, v.id, {
        action: 'save_draft',
        requestId: rid(),
        expectedRevision: v.revision,
        ...starter('general').content,
        source: 'x',
        effectiveDate: '2026-10-01',
      }),
    );
    expect(immutable.status).toBe(409);
    const audit = await db.select().from(s.auditEvents).where(eq(s.auditEvents.subjectId, v.id));
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining([
        'clause_version.draft_saved',
        'clause_version.submitted',
        'clause_version.returned',
        'clause_version.published',
      ]),
    );
  });

  it('A10 rejects a stale draft save and replays a repeated request', async () => {
    const created = await templateAction(author, 'clause', {
      action: 'create',
      requestId: rid(),
      ...clauseMeta('general', { name: `Stale ${tag}` }),
    });
    templateIds.push({ kind: 'clause', id: created.id });
    const v = created.versions[0];
    const body = {
      action: 'save_draft',
      expectedRevision: v.revision,
      ...starter('general').content,
      source: '',
      effectiveDate: null,
    };
    const requestId = rid();
    const first = await applyVersionAction(author, 'clause', created.id, v.id, {
      ...body,
      requestId,
    });
    const replay = await applyVersionAction(author, 'clause', created.id, v.id, {
      ...body,
      requestId,
    });
    expect(replay.version.revision).toBe(first.version.revision);
    const stale = await errorOf(
      applyVersionAction(reviewer, 'clause', created.id, v.id, { ...body, requestId: rid() }),
    );
    expect(stale).toMatchObject({ code: 'STALE', status: 409 });
  });

  it('A02 keeps field references through a rename and leaves the published version unchanged', async () => {
    const original = await getVersion(
      author,
      'clause',
      lib.auditors.templateId,
      lib.auditors.versionId,
    );
    const successor = (
      await applyVersionAction(author, 'clause', lib.auditors.templateId, lib.auditors.versionId, {
        action: 'new_version',
        requestId: rid(),
      })
    ).version;
    expect(successor).toMatchObject({
      status: 'Draft',
      version: 2,
      predecessorId: lib.auditors.versionId,
    });
    const fields = original.version.fields.map((f) =>
      f.id === 'auditor_firm' ? { ...f, label: 'Name of audit firm' } : f,
    );
    const saved = await applyVersionAction(
      author,
      'clause',
      lib.auditors.templateId,
      successor.id,
      {
        action: 'save_draft',
        requestId: rid(),
        expectedRevision: successor.revision,
        wordings: (original.version as unknown as { wordings: unknown }).wordings,
        fields,
        source: 'Fictional test wording',
        effectiveDate: '2026-10-01',
      },
    );
    expect(saved.issues.filter((i) => i.severity !== 'warning')).toEqual([]);
    const after = await getVersion(
      author,
      'clause',
      lib.auditors.templateId,
      lib.auditors.versionId,
    );
    expect(after.version).toEqual(original.version);
    expect(after.version.fields.find((f) => f.id === 'auditor_firm')?.label).toBe('Audit firm');
    const draft = await getVersion(author, 'clause', lib.auditors.templateId, successor.id);
    expect(
      draft.changes.some((c) => c.path.endsWith('label') && c.after === 'Name of audit firm'),
    ).toBe(true);
    const twice = await errorOf(
      applyVersionAction(author, 'clause', lib.auditors.templateId, lib.auditors.versionId, {
        action: 'new_version',
        requestId: rid(),
      }),
    );
    expect(twice.status).toBe(409);
  });

  it('keeps the resolution date from Details when Answers is opened and saved again', async () => {
    let rc = await select(await newCase(), []);
    rc = await answer(rc, {});
    rc = await changeCase(author, rc.id, {
      action: 'update_details',
      expectedRevision: rc.revision,
      requestId: rid(),
      resolutionDate: '2026-10-30',
    });
    const form = (await getCaseClauses(author, rc.id)).form!;
    expect(form.shared.find((f) => f.id === 'resolution_date')?.value).toBe('2026-10-30');
    rc = await applyClauseAction(author, rc.id, {
      action: 'save_answers',
      expectedRevision: rc.revision,
      requestId: rid(),
      selectionRevision: rc.selection!.revision,
      shared: Object.fromEntries(
        form.shared.filter((f) => !f.readOnly).map((f) => [f.id, f.value]),
      ),
      clauses: {},
      signers: rc.signers,
    });
    expect(rc.resolutionDate).toBe('2026-10-30');
    rc = await changeCase(author, rc.id, {
      action: 'update_details',
      expectedRevision: rc.revision,
      requestId: rid(),
      resolutionDate: null,
    });
    expect(rc.answers.shared.resolution_date).toBeNull();
  });

  it('A27/A28/A09/A11/A22: generates numbered clauses, is idempotent and keeps stored bytes', async () => {
    let rc = await select(boardCase, [pin('auditors'), pin('authority'), pin('general')]);
    expect(rc.selection!.clauses.map((c) => c.clauseId)).toEqual([
      lib.auditors.templateId,
      lib.authority.templateId,
      lib.general.templateId,
    ]);
    const view = await getCaseClauses(author, rc.id);
    expect(view.available.clauses.some((c) => c.clauseId === lib.auditors.templateId)).toBe(true);
    expect(view.form!.shared.filter((f) => !f.readOnly).map((f) => f.id)).toEqual([
      'resolution_date',
    ]);
    rc = await answer(rc, answers);
    const preview = await previewCase(author, rc.id);
    expect(preview.placeholders).toBe(false);

    const requestId = rid();
    const body = {
      requestId,
      caseId: rc.id,
      expectedCaseRevision: rc.revision,
      selectionRevision: rc.selection!.revision,
    };
    const first = await generateDocument(author, body);
    expect(first).toMatchObject({ status: 'Ready', predecessorId: null });
    const again = await generateDocument(author, body);
    // The filled-in wording can print identity numbers, so it stays on the server.
    for (const view of [first, again]) {
      expect(view.resolvedValues).toEqual({});
      expect(view.resolved?.blocks).toEqual([]);
    }
    expect(again.id).toBe(first.id);
    const conflict = await errorOf(
      generateDocument(author, { ...body, expectedCaseRevision: rc.revision + 1 }),
    );
    expect(conflict).toMatchObject({ code: 'CONFLICT', status: 409 });
    expect(
      (await db.select().from(s.documentGenerations).where(eq(s.documentGenerations.caseId, rc.id)))
        .length,
    ).toBe(1);

    const download = await downloadGeneration(author, first.id);
    expect(download.document.mimeType).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    );
    expect(download.document.originalName).toMatch(/\.docx$/);
    const text = plain(documentXml(download.bytes));
    expect(text).toContain(`TEMPLATE TEST ${tag.toUpperCase()} SDN. BHD. (FICTIONAL)`);
    expect(text).toContain('Clause 11 of the Constitution (fictional)');
    const order = [
      '1.',
      `Appointment of auditors`,
      '2.',
      'Authority to sign documents',
      '3.',
      'Bank account',
    ].map((t) => text.indexOf(t));
    expect(order.every((n, i) => n >= 0 && (i === 0 || n > order[i - 1]))).toBe(true);
    expect(text).toContain(directors[1].name);
    // A07: three signers → three signature labels in order.
    const signerAt = directors.map((d) => text.lastIndexOf(`${d.name}Director`));
    expect(signerAt.every((n, i) => n > 0 && (i === 0 || n > signerAt[i - 1]))).toBe(true);
    expect((await downloadGeneration(author, first.id)).bytes.equals(download.bytes)).toBe(true);

    // A09: a later citation change leaves the stored document untouched; a new generation differs.
    const updated: CompanyProfile = {
      ...profile,
      revision: 2,
      citations: {
        ...profile.citations,
        directorAuthority: [
          ...profile.citations.directorAuthority!,
          citation('Clause 21 (amended, fictional)', '2026-10-20'),
        ],
      },
    };
    await writerDb
      .update(s.companyProfiles)
      .set({ revision: 2, data: updated })
      .where(eq(s.companyProfiles.companyId, X));
    rc = await readCase(author, rc.id);
    // A27: reordering affects only the new generation.
    rc = await select(rc, [...rc.selection!.clauses].reverse());
    const second = await generate(rc, { familyId: first.familyId });
    expect(second).toMatchObject({
      status: 'Ready',
      predecessorId: first.id,
      familyId: first.familyId,
    });
    expect(second.snapshotHash).not.toBe(first.snapshotHash);
    const secondText = plain(documentXml((await downloadGeneration(author, second.id)).bytes));
    expect(secondText).toContain('Clause 21 (amended, fictional)');
    expect(secondText.indexOf('1.')).toBeLessThan(secondText.indexOf('Bank account'));
    expect(secondText.indexOf('Bank account')).toBeLessThan(
      secondText.indexOf('Appointment of auditors'),
    );
    const firstAgain = await downloadGeneration(author, first.id);
    expect(firstAgain.bytes.equals(download.bytes)).toBe(true);
    expect((await getGeneration(author, first.id)).sha256).toBe(first.sha256);

    // A28: switching to the members' output uses the members' wording and header.
    rc = await readCase(author, rc.id);
    rc = await select(rc, rc.selection!.clauses, lib.membersAssembly.versionId, 'members_written');
    rc = await applyClauseAction(author, rc.id, {
      action: 'save_answers',
      expectedRevision: rc.revision,
      requestId: rid(),
      selectionRevision: rc.selection!.revision,
      shared: { resolution_date: '2026-10-26' },
      clauses: rc.answers.clauses,
      signers: { directors: [], members: [], certifiers: [] },
    });
    const members = await previewCase(author, rc.id);
    const membersText = JSON.stringify(members.resolved);
    expect(membersText).toContain("MEMBERS' WRITTEN RESOLUTION");
    expect(membersText).toContain('authorised to fix their remuneration');
    expect(members.issues.some((i) => i.location.includes('Members signing'))).toBe(false);
    const blocked = await errorOf(generate(rc));
    expect(blocked.code).toBe('INCOMPLETE');
    expect(blocked.issues!.map((i) => i.location)).toContain('signers › Members signing');
    expect(
      (await db.select().from(s.documentGenerations).where(eq(s.documentGenerations.caseId, rc.id)))
        .length,
    ).toBe(2);

    // Outsiders cannot read the case, generations or downloads.
    expect(await errorOf(getGeneration(outsider, first.id))).toMatchObject({ status: 404 });
    expect(await errorOf(downloadGeneration(outsider, first.id))).toMatchObject({ status: 404 });
    expect(await errorOf(getCaseClauses(outsider, rc.id))).toMatchObject({ status: 404 });

    // Review is independent and bound to the exact bytes; execution needs company evidence.
    expect(
      await errorOf(
        applyGenerationAction(author, first.id, {
          action: 'review',
          requestId: rid(),
          decision: 'Approved',
        }),
      ),
    ).toMatchObject({
      code: 'SELF_APPROVAL',
    });
    const reviewed = await applyGenerationAction(reviewer, first.id, {
      action: 'review',
      requestId: rid(),
      decision: 'Approved',
      reason: 'Checked.',
    });
    expect(reviewed.records[0]).toMatchObject({
      kind: 'review',
      sha256: first.sha256,
      decision: 'Approved',
      actorId: reviewer.id,
    });
    const evidenceId = randomUUID();
    await insertDocument(author, {
      id: evidenceId,
      companyId: X,
      title: 'Signed copy (fictional)',
      originalName: 'signed.txt',
      mimeType: 'text/plain',
      size: 1,
      sha256: '0'.repeat(64),
      storageKey: `${randomUUID()}.txt`,
      createdBy: author.id,
      createdAt: new Date().toISOString(),
      classification: 'General',
    });
    const executed = await applyGenerationAction(author, first.id, {
      action: 'record_execution',
      requestId: rid(),
      signerPersonId: directors[0].id,
      signerRole: 'directors',
      capacity: 'Director',
      signedDate: '2026-10-26',
      evidenceId,
    });
    expect(executed.records.map((r) => r.kind)).toEqual(['review', 'execution']);
    expect(executed.status).toBe('Ready');
    expect(
      (
        await errorOf(
          applyGenerationAction(author, first.id, {
            action: 'record_execution',
            requestId: rid(),
            signerPersonId: 'stranger',
            signerRole: 'directors',
            capacity: 'Director',
            signedDate: '2026-10-26',
            evidenceId,
          }),
        )
      ).message,
    ).toMatch(/signer named/);
  });

  it('reads committed profile changes after generation and answer mutations wait for the company lock', async () => {
    const rc = await answer(await select(await newCase(), [pin('authority')]), answers);
    const [original] = await db
      .select()
      .from(s.companyProfiles)
      .where(eq(s.companyProfiles.companyId, X));
    const changed: CompanyProfile = {
      ...original.data,
      revision: original.revision + 1,
      citations: {
        ...original.data.citations,
        directorAuthority: [citation('Updated authority after lock wait (fictional)')],
      },
    };
    // Hold a write transaction open while the reader starts. The reader must queue behind it and
    // then see the committed change, not a state read before the writer finished.
    async function duringUpdate<T>(read: () => Promise<T>) {
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      let updated!: () => void;
      const ready = new Promise<void>((resolve) => (updated = resolve));
      const writing = transaction(async (tx) => {
        await tx
          .update(s.companyProfiles)
          .set({ revision: changed.revision, data: changed })
          .where(eq(s.companyProfiles.companyId, X));
        updated();
        await held;
      });
      let reading: Promise<T> | undefined;
      try {
        await ready;
        reading = read();
        // Attach a rejection handler immediately while the writer is still open.
        void reading.catch(() => undefined);
        let settled = false;
        void reading.then(
          () => (settled = true),
          () => (settled = true),
        );
        await new Promise((resolve) => setTimeout(resolve, 50));
        expect(settled, 'reader waited for the open write before committing').toBe(false);
        release();
        await writing;
        return await reading;
      } finally {
        release();
        await writing.catch(() => undefined);
        if (reading) await reading.catch(() => undefined);
        await writerDb
          .update(s.companyProfiles)
          .set({ revision: original.revision, data: original.data })
          .where(eq(s.companyProfiles.companyId, X));
      }
    }
    const generation = await duringUpdate(() =>
      generateDocument(author, {
        requestId: rid(),
        caseId: rc.id,
        expectedCaseRevision: rc.revision,
        selectionRevision: rc.selection!.revision,
      }),
    );
    expect(generation.snapshot.company).toMatchObject({
      profileRevision: changed.revision,
      citations: { directorAuthority: 'Updated authority after lock wait (fictional)' },
    });
    const current = await readCase(author, rc.id);
    let observedRevision: number | undefined;
    await duringUpdate(() =>
      mutateCase(author, rc.id, current.revision, rid(), 'save_answers', async (next, tx) => {
        observedRevision = (await loadResolutionContext(author, next.id, '2026-10-26', tx)).company
          .profileRevision;
        return { next, detail: 'Test current source records' };
      }),
    );
    expect(observedRevision).toBe(changed.revision);
  });

  it('reads relationships and resolution context while a save holds the write lock', async () => {
    const rc = await newCase();
    let release!: () => void;
    let started!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const ready = new Promise<void>((resolve) => (started = resolve));
    const saving = transaction(async () => {
      started();
      await gate;
    });
    await ready;
    const reads = Promise.all([
      listCompanyRelationships(author, X, '2026-10-26'),
      loadResolutionContext(author, rc.id, '2026-10-26'),
    ]);
    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        reads.then(() => 'read completed'),
        new Promise<string>((resolve) => {
          timeout = setTimeout(() => resolve('reader waited for save'), 500);
        }),
      ]);
      expect(result).toBe('read completed');
    } finally {
      clearTimeout(timeout);
      release();
      await saving;
      await reads;
    }
  });

  it('lets an unrelated save finish while generated bytes are being stored', async () => {
    let rc = await newCase();
    rc = await select(rc, [pin('general')]);
    rc = await answer(rc, { general: answers.general });
    const { stageGenerated } = await import('../src/server/storage');
    let saved = false;
    const result = await generate(
      rc,
      {},
      {
        render: async (doc) =>
          (await import('../src/server/resolution/render-docx')).renderDocx(doc),
        stage: async (...args) => {
          const document = await stageGenerated(...args);
          await transaction(async (tx) => {
            await tx.update(s.user).set({ name: author.name }).where(eq(s.user.id, author.id));
            saved = true;
          });
          return document;
        },
      },
    );
    expect(result.status).toBe('Ready');
    expect(saved).toBe(true);
  });

  it('removes staged bytes if reconciliation finishes the generation before commit', async () => {
    let rc = await newCase();
    rc = await select(rc, [pin('general')]);
    rc = await answer(rc, { general: answers.general });
    const { stageGenerated } = await import('../src/server/storage');
    const before = (await readdir(storageDirectory)).sort();
    const result = await generate(
      rc,
      {},
      {
        render: async (doc) =>
          (await import('../src/server/resolution/render-docx')).renderDocx(doc),
        stage: async (...args) => {
          const document = await stageGenerated(...args);
          await transaction((tx) =>
            tx
              .update(s.documentGenerations)
              .set({ createdAt: new Date(Date.now() - 11 * 60_000) })
              .where(eq(s.documentGenerations.id, document.generationId!)),
          );
          await reconcilePendingGenerations();
          return document;
        },
      },
    );
    expect(result.status).toBe('Failed');
    expect((await readdir(storageDirectory)).sort()).toEqual(before);
    const documents = await db.select().from(s.documents).where(eq(s.documents.companyId, X));
    expect(documents.some((d) => d.data.generationId === result.id)).toBe(false);
    const audit = await db
      .select()
      .from(s.auditEvents)
      .where(eq(s.auditEvents.subjectId, result.id));
    expect(audit.map((a) => a.action)).not.toContain('document_generation.ready');
  });

  it('rolls back staged document metadata and audit together when finalisation fails', async () => {
    let rc = await newCase();
    rc = await select(rc, [pin('general')]);
    rc = await answer(rc, { general: answers.general });
    const before = (await readdir(storageDirectory)).sort();
    connections.writer.exec(`CREATE TEMP TRIGGER fail_generation_ready
      BEFORE INSERT ON audit_events WHEN NEW.action = 'document_generation.ready'
      BEGIN SELECT RAISE(ABORT, 'fictional finalisation failure'); END`);
    try {
      const result = await generate(rc);
      expect(result.status).toBe('Failed');
      expect((await readdir(storageDirectory)).sort()).toEqual(before);
      const documents = await db.select().from(s.documents).where(eq(s.documents.companyId, X));
      expect(documents.some((d) => d.data.generationId === result.id)).toBe(false);
      const audit = await db
        .select()
        .from(s.auditEvents)
        .where(eq(s.auditEvents.action, 'document.stored'));
      expect(audit.map((a) => a.detail)).not.toContainEqual(
        expect.objectContaining({ generationId: result.id }),
      );
    } finally {
      connections.writer.exec('DROP TRIGGER fail_generation_ready');
    }
  });

  it('A12 records render and storage failures without a downloadable artifact or orphan file', async () => {
    let rc = await newCase();
    rc = await select(rc, [pin('general')]);
    rc = await answer(rc, { general: answers.general });
    const failed = await generate(
      rc,
      {},
      {
        render: async () => {
          throw new Error('renderer crashed');
        },
        stage: (await import('../src/server/storage')).stageGenerated,
      },
    );
    expect(failed).toMatchObject({ status: 'Failed', documentId: null, sha256: null });
    expect(failed.failure).toMatch(/could not be produced/);
    expect(failed.failure).not.toMatch(/renderer crashed/);
    expect(await errorOf(downloadGeneration(author, failed.id))).toMatchObject({
      code: 'NOT_READY',
    });
    const { stageGenerated } = await import('../src/server/storage');
    const before = (await readdir(storageDirectory)).length;
    rc = await readCase(author, rc.id);
    const storeFailed = await generate(
      rc,
      {},
      {
        render: async (doc) =>
          (await import('../src/server/resolution/render-docx')).renderDocx(doc),
        stage: async (...args) => {
          await stageGenerated(...args);
          throw new Error('disk full');
        },
      },
    );
    expect(storeFailed.status).toBe('Failed');
    expect((await readdir(storageDirectory)).length).toBe(before);
    expect(
      (await db.select().from(s.documents).where(eq(s.documents.companyId, X))).some(
        (d) => d.data.generationId === storeFailed.id,
      ),
    ).toBe(false);
    const audit = await db
      .select()
      .from(s.auditEvents)
      .where(eq(s.auditEvents.subjectId, failed.id));
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining(['document_generation.created', 'document_generation.failed']),
    );
  });

  it('reconciles stale pending generations and removes orphan files', async () => {
    let rc = await newCase();
    rc = await select(rc, [pin('general')]);
    const pending = await getGeneration(
      author,
      (await generate(await answer(rc, { general: answers.general }))).id,
    );
    const stale: DocumentGeneration = {
      ...pending,
      id: randomUUID(),
      status: 'Pending',
      documentId: null,
      sha256: null,
      finalisedAt: null,
    };
    await writerDb.insert(s.documentGenerations).values({
      id: stale.id,
      familyId: stale.familyId,
      caseId: stale.caseId,
      companyId: X,
      status: 'Pending',
      requestKey: `${author.id}:generate:stale-${tag}`,
      data: stale,
      createdAt: new Date(Date.now() - 11 * 60_000),
    });
    const orphan = path.join(storageDirectory, `${randomUUID()}.docx`);
    await writeFile(orphan, 'PK');
    const old = new Date(Date.now() - 11 * 60_000);
    await utimes(orphan, old, old);
    const result = await reconcilePendingGenerations();
    expect(result.failed).toBeGreaterThanOrEqual(1);
    expect(result.removedFiles).toBeGreaterThanOrEqual(1);
    expect((await getGeneration(author, stale.id)).status).toBe('Failed');
    expect((await readdir(storageDirectory)).includes(path.basename(orphan))).toBe(false);
    expect((await getGeneration(author, pending.id)).status).toBe('Ready');
  });

  it('A06/fees: conditional variant, exact per-director total and guessed ids rejected', async () => {
    let rc = await newCase();
    rc = await select(rc, [pin('fees')], lib.membersAssembly.versionId, 'members_written');
    const key = rc.selection!.clauses[0].key;
    const save = (fees: Record<string, unknown>, selectionRevision = rc.selection!.revision) =>
      applyClauseAction(author, rc.id, {
        action: 'save_answers',
        expectedRevision: rc.revision,
        requestId: rid(),
        selectionRevision,
        shared: { resolution_date: '2026-10-26' },
        clauses: { [key]: fees },
        signers: { directors: [], members: [], certifiers: [] },
      });
    const guessed = await errorOf(
      save({ fees_payable: true, fee_directors: [directors[0].id, 'someone-else'] }),
    );
    expect(guessed.code).toBe('INCOMPLETE');
    expect(await errorOf(save({ fees_payable: true }, rc.selection!.revision + 5))).toMatchObject({
      code: 'STALE',
      status: 409,
    });
    rc = await save({
      fees_payable: true,
      fee_year_end: '2026-12-31',
      fee_directors: [directors[0].id, directors[1].id],
      fee_amount: { [directors[0].id]: '1000.10', [directors[1].id]: '2000.25' },
    });
    const paid = await previewCase(author, rc.id);
    expect(paid.values[`${key}.fee_total`]).toBe('RM 3,000.35');
    expect(paid.values.lapse_date).toBe('23 November 2026');
    expect(paid.resolved.containsSamples).toBe(true);
    rc = await save({ fees_payable: false, fee_year_end: '2026-12-31' });
    const none = JSON.stringify((await previewCase(author, rc.id)).resolved);
    expect(none).toContain("THAT no directors' fees be paid");
    expect(none).not.toContain('RM ');
  });

  it('A30/A31: newer versions are offered not applied; hidden clauses leave the library but stay readable', async () => {
    let rc = await newCase();
    rc = await select(rc, [pin('authority')]);
    const pinned = rc.selection!.clauses[0].clauseVersionId;
    const successor = (
      await applyVersionAction(author, 'clause', lib.authority.templateId, pinned, {
        action: 'new_version',
        requestId: rid(),
      })
    ).version;
    let v = (
      await applyVersionAction(author, 'clause', lib.authority.templateId, successor.id, {
        action: 'save_draft',
        requestId: rid(),
        expectedRevision: successor.revision,
        ...starter('authority').content,
        source: 'Fictional test wording v2',
        effectiveDate: '2026-10-01',
      })
    ).version;
    v = (
      await applyVersionAction(author, 'clause', lib.authority.templateId, v.id, {
        action: 'submit',
        requestId: rid(),
        expectedRevision: v.revision,
      })
    ).version;
    v = (
      await applyVersionAction(reviewer, 'clause', lib.authority.templateId, v.id, {
        action: 'publish',
        requestId: rid(),
        expectedRevision: v.revision,
        confirm: true,
      })
    ).version;
    expect(
      (await getVersion(author, 'clause', lib.authority.templateId, pinned)).version.status,
    ).toBe('Superseded');
    rc = await readCase(author, rc.id);
    expect(rc.selection!.clauses[0].clauseVersionId).toBe(pinned);
    const view = await getCaseClauses(author, rc.id);
    expect(view.available.newerVersions).toEqual([
      expect.objectContaining({
        key: rc.selection!.clauses[0].key,
        pinnedVersionId: pinned,
        newerVersionId: v.id,
        newerVersion: 2,
      }),
    ]);
    // A superseded pin is still usable when the selection is saved again.
    rc = await select(rc, rc.selection!.clauses);
    rc = await applyClauseAction(author, rc.id, {
      action: 'accept_version',
      expectedRevision: rc.revision,
      requestId: rid(),
      key: rc.selection!.clauses[0].key,
      clauseVersionId: v.id,
    });
    expect(rc.selection!.clauses[0].clauseVersionId).toBe(v.id);
    lib.authority.versionId = v.id;

    const template = (await listTemplates(author, 'clause', { includeHidden: true })).find(
      (t) => t.id === lib.general.templateId,
    )!;
    await templateAction(author, 'clause', {
      action: 'update',
      requestId: rid(),
      id: template.id,
      expectedRevision: template.revision,
      hidden: true,
      reason: 'Retired (test)',
    });
    const fresh = await newCase();
    const available = await getCaseClauses(author, fresh.id);
    expect(available.available.clauses.some((c) => c.clauseId === lib.general.templateId)).toBe(
      false,
    );
    expect(
      (await listTemplates(author, 'clause')).some((t) => t.id === lib.general.templateId),
    ).toBe(false);
    expect(
      (await listTemplates(author, 'clause', { includeHidden: true })).some(
        (t) => t.id === lib.general.templateId,
      ),
    ).toBe(true);
    expect(
      (await getVersion(author, 'clause', lib.general.templateId, lib.general.versionId)).version
        .status,
    ).toBe('Published');
    expect(await errorOf(select(fresh, [pin('general')]))).toMatchObject({
      message: expect.stringMatching(/hidden/),
    });
    expect(
      (await listTemplates(author, 'clause', { category: 'Auditor' })).every(
        (t) => 'category' in t && t.category === 'Auditor',
      ),
    ).toBe(true);
    const updatedTemplate = (await listTemplates(author, 'clause', { includeHidden: true })).find(
      (t) => t.id === lib.general.templateId,
    )!;
    await templateAction(author, 'clause', {
      action: 'update',
      requestId: rid(),
      id: updatedTemplate.id,
      expectedRevision: updatedTemplate.revision,
      hidden: false,
    });
  });

  it('starts a director-change case from the starter assembly and removes its director clause without a reason', async () => {
    let rc = await newCase('director_appointment');
    rc = await select(rc, [], lib.appointmentAssembly.versionId);
    expect(rc.selection!.clauses.map((c) => c.clauseId)).toEqual([
      lib.appointment.templateId,
      lib.authority.templateId,
    ]);
    const kept = rc.selection!.clauses[1];
    rc = await select(rc, [kept], lib.appointmentAssembly.versionId);
    expect(rc.selection!.removals).toEqual([]);
    expect(rc.selection!.clauses.map((c) => c.key)).toEqual([kept.key]);
  });

  it('switches between the documents of a director-change case and keeps answers per clause', async () => {
    let rc = await newCase('director_appointment');
    rc = await select(rc, [], lib.appointmentAssembly.versionId);
    rc = await answer(rc, { authority: answers.authority });
    const authorityKey = rc.selection!.clauses.find(
      (c) => c.clauseId === lib.authority.templateId,
    )!.key;
    const appointmentKey = rc.selection!.clauses.find(
      (c) => c.clauseId === lib.appointment.templateId,
    )!.key;

    let model = await getCaseClauses(author, rc.id);
    const set = model.documentSet!;
    expect(
      set.find((d) => d.assemblyVersionId === lib.appointmentAssembly.versionId),
    ).toMatchObject({ current: true, latest: null });
    expect(set.some((d) => d.assemblyVersionId === directorsAssembly.versionId)).toBe(true);

    // The generic layout has no starter clauses: only the default director clause comes along.
    rc = await applyClauseAction(author, rc.id, {
      action: 'switch_document',
      expectedRevision: rc.revision,
      requestId: rid(),
      assemblyVersionId: directorsAssembly.versionId,
    });
    expect(rc.selection!.assemblyVersionId).toBe(directorsAssembly.versionId);
    expect(rc.selection!.clauses.map((c) => c.key)).toEqual([appointmentKey]);
    expect(rc.answers.parked?.[lib.authority.templateId]).toEqual(answers.authority);
    expect(rc.answers.shared.resolution_date).toBe('2026-10-26');

    rc = await applyClauseAction(author, rc.id, {
      action: 'switch_document',
      expectedRevision: rc.revision,
      requestId: rid(),
      assemblyVersionId: lib.appointmentAssembly.versionId,
    });
    const back = rc.selection!.clauses.find((c) => c.clauseId === lib.authority.templateId)!;
    expect(back.key).not.toBe(authorityKey);
    expect(rc.answers.clauses[back.key]).toEqual(answers.authority);
    expect(rc.answers.parked).toBeUndefined();

    expect(
      (
        await errorOf(
          applyClauseAction(author, rc.id, {
            action: 'switch_document',
            expectedRevision: rc.revision,
            requestId: rid(),
            assemblyVersionId: lib.appointmentAssembly.versionId,
          }),
        )
      ).code,
    ).toBe('CONFLICT');
    model = await getCaseClauses(author, rc.id);
    expect(
      model.documentSet!.find((d) => d.assemblyVersionId === lib.appointmentAssembly.versionId)!
        .current,
    ).toBe(true);
  });

  it('restores the wording a document was left with, and generates the whole set at once', async () => {
    const generateAll = (
      current: ResolutionCase,
      requestId = rid(),
      deps?: Parameters<typeof generateSet>[2],
    ) =>
      generateSet(
        author,
        {
          requestId,
          caseId: current.id,
          expectedCaseRevision: current.revision,
          selectionRevision: current.selection!.revision,
          set: true,
        },
        deps,
      );
    const switchTo = async (current: ResolutionCase, assemblyVersionId: string) =>
      applyClauseAction(author, current.id, {
        action: 'switch_document',
        expectedRevision: current.revision,
        requestId: rid(),
        assemblyVersionId,
      });
    let rc = await newCase('director_appointment');
    rc = await select(rc, [], lib.appointmentAssembly.versionId);
    // The preparer drops the director wording from this document only.
    rc = await select(
      rc,
      rc.selection!.clauses.filter((c) => c.clauseId === lib.authority.templateId),
      lib.appointmentAssembly.versionId,
    );
    rc = await answer(rc, { authority: answers.authority });

    const listed = (await getCaseClauses(author, rc.id)).documentSet!;
    const appointment = listed.find((d) => d.current)!;
    const plainLayout = listed.find((d) => d.assemblyVersionId === directorsAssembly.versionId)!;
    expect(appointment.missing).toBe(0);
    expect(plainLayout.missing).toBeGreaterThan(0);

    const requestId = rid();
    const before = rc;
    const first = await generateAll(before, requestId);
    const status = (result: typeof first, id: string) =>
      result.documents.find((d) => d.assemblyId === id)!;
    expect(status(first, appointment.assemblyId).status).toBe('Ready');
    expect(status(first, plainLayout.assemblyId)).toMatchObject({
      status: 'Needs answers',
      missing: plainLayout.missing,
    });
    // The same request again makes nothing new; a new one built on the old revision is refused.
    const again = await generateAll(before, requestId);
    expect(status(again, appointment.assemblyId).status).toBe('Ready');
    expect((await errorOf(generateAll(before))).code).toBe('STALE');
    rc = await readCase(author, rc.id);
    expect(rc.families.map((f) => f.assemblyId)).toEqual([appointment.assemblyId]);

    // Leaving and coming back keeps the wording as it was, without the starter wording again.
    rc = await switchTo(rc, directorsAssembly.versionId);
    rc = await select(rc, [pin('authority')], directorsAssembly.versionId);
    rc = await switchTo(rc, lib.appointmentAssembly.versionId);
    expect(rc.selection!.clauses.map((c) => c.clauseId)).toEqual([lib.authority.templateId]);
    expect(rc.answers.clauses[rc.selection!.clauses[0].key]).toEqual(answers.authority);

    // The other document is ready now; the one already made has not changed.
    const second = await generateAll(rc);
    expect(status(second, appointment.assemblyId).status).toBe('Up to date');
    expect(status(second, plainLayout.assemblyId).status).toBe('Ready');

    // The same print for another signer (someone of the same name) is not the same document.
    rc = await readCase(author, rc.id);
    const familyId = rc.families.find((f) => f.assemblyId === appointment.assemblyId)!.id;
    const [made] = await db
      .select()
      .from(s.documentGenerations)
      .where(eq(s.documentGenerations.familyId, familyId));
    await writerDb
      .update(s.documentGenerations)
      .set({
        data: {
          ...made.data,
          executionRequirements: [{ personId: randomUUID(), role: 'directors' }],
        },
      })
      .where(eq(s.documentGenerations.id, made.id));
    const third = await generateAll(rc);
    expect(status(third, appointment.assemblyId).status).toBe('Ready');
    expect(status(third, plainLayout.assemblyId).status).toBe('Up to date');

    // A board resolution is one document.
    const board = await select(await newCase(), [pin('authority')]);
    expect((await errorOf(generateAll(board))).message).toMatch(/no set/);
  });

  it('keeps one default layout for each kind of resolution', async () => {
    const layouts = async () =>
      (await listTemplates(author, 'assembly')).filter(
        (t): t is ResolutionAssembly & { versions: never[] } => 'outputTypeId' in t,
      );
    const mark = async (id: string, defaultFor: string[]) => {
      const current = (await layouts()).find((l) => l.id === id)!;
      return templateAction(author, 'assembly', {
        action: 'update',
        requestId: rid(),
        id,
        expectedRevision: current.revision,
        defaultFor,
      });
    };
    await mark(directorsAssembly.templateId, ['board', 'director_appointment']);
    await mark(lib.appointmentAssembly.templateId, ['director_appointment', 'board']);
    const now = await layouts();
    const defaults = (id: string) => now.find((l) => l.id === id)!.defaultFor;
    expect(defaults(directorsAssembly.templateId)).toEqual(['board']);
    // Not offered for board resolutions, so it cannot be their default.
    expect(defaults(lib.appointmentAssembly.templateId)).toEqual(['director_appointment']);
    const set = (await getCaseClauses(author, (await newCase('director_appointment')).id))
      .documentSet!;
    expect(set[0].assemblyId).toBe(lib.appointmentAssembly.templateId);
    await mark(directorsAssembly.templateId, []);
    await mark(lib.appointmentAssembly.templateId, []);
  });

  it('lists templates without their wording when only names are needed', async () => {
    for (const kind of ['clause', 'assembly'] as const) {
      const [full, summary] = await Promise.all([
        listTemplates(author, kind),
        listTemplates(author, kind, { summary: true }),
      ]);
      expect(summary.map((t) => t.id)).toEqual(full.map((t) => t.id));
      const version = summary.find((t) => t.versions.length)!.versions[0];
      expect(version).toMatchObject({ id: expect.any(String), status: expect.any(String) });
      expect(version).not.toHaveProperty('wordings');
      expect(version).not.toHaveProperty('header');
    }
  });

  it('execution follows rendered roles, requires each capacity, and handles legacy generations safely', async () => {
    const base = assemblyContent('directors');
    const dual = await publish(
      'assembly',
      {
        name: `Two signing roles (${tag})`,
        outputTypeId: 'directors_written',
        usageContexts: ['board'],
      },
      { ...base, closing: [...base.closing, { type: 'signatureBlock', role: 'certifiers' }] },
    );
    for (const twoRoles of [false, true]) {
      let rc = await select(
        await newCase(),
        [pin('general')],
        twoRoles ? dual.versionId : directorsAssembly.versionId,
      );
      rc = await applyClauseAction(author, rc.id, {
        action: 'save_answers',
        requestId: rid(),
        expectedRevision: rc.revision,
        selectionRevision: rc.selection!.revision,
        shared: { resolution_date: '2026-10-26' },
        clauses: { [rc.selection!.clauses[0].key]: answers.general },
        signers: {
          directors: [directors[0].id],
          members: [],
          certifiers: [directors[twoRoles ? 0 : 1].id],
        },
      });
      const generation = await generate(rc);
      const downloaded = await downloadGeneration(author, generation.id);
      const signedCopy = {
        ...downloaded.document,
        id: rid(),
        generationId: undefined,
        title: 'Signed roles (fictional)',
      };
      await insertDocument(author, signedCopy);
      const executions = async () =>
        (await getGeneration(author, generation.id)).records.filter((r) => r.kind === 'execution')
          .length;
      const record = (signerRole: 'directors' | 'certifiers') =>
        applyGenerationAction(author, generation.id, {
          action: 'record_execution',
          requestId: rid(),
          signerPersonId: directors[0].id,
          signerRole,
          capacity: signerRole === 'directors' ? 'Director' : 'Certified true copy signer',
          signedDate: '2026-10-26',
          evidenceId: signedCopy.id,
        });
      await record('directors');
      expect(await executions()).toBe(1);
      if (!twoRoles) await expect(record('certifiers')).rejects.toMatchObject({ status: 400 });
      // Existing immutable rows have no frozen requirements or explicit role on old evidence.
      const legacy = { ...generation };
      delete legacy.executionRequirements;
      await writerDb
        .update(s.documentGenerations)
        .set({ data: legacy })
        .where(eq(s.documentGenerations.id, generation.id));
      const [row] = await db
        .select()
        .from(s.generationRecords)
        .where(eq(s.generationRecords.generationId, generation.id));
      if (row.data.kind !== 'execution') throw new Error('Expected execution fixture');
      const oldRecord = { ...row.data };
      delete oldRecord.signerRole;
      await writerDb
        .update(s.generationRecords)
        .set({ data: oldRecord })
        .where(eq(s.generationRecords.id, row.id));
      expect((await getGeneration(author, generation.id)).executionRequirements).toHaveLength(
        twoRoles ? 2 : 1,
      );
      if (twoRoles) {
        await record('directors');
        await record('certifiers');
        expect(await executions()).toBe(3);
      }
    }
  });

  it("stores and returns only the people a generation uses, never the preparer's other companies", async () => {
    let rc = await newCase();
    rc = await select(rc, [pin('authority')]);
    rc = await answer(rc, { authority: answers.authority });
    const wide = await loadResolutionContext(both, rc.id, '2026-10-26');
    expect(wide.proposedPeople.some((p) => p.id === yPersonId)).toBe(true);

    const generation = await generateDocument(both, {
      requestId: rid(),
      caseId: rc.id,
      expectedCaseRevision: rc.revision,
      selectionRevision: rc.selection!.revision,
    });
    expect(generation.status).toBe('Ready');
    const [stored] = await db
      .select()
      .from(s.documentGenerations)
      .where(eq(s.documentGenerations.id, generation.id));
    for (const view of [stored.data, generation, await getGeneration(both, generation.id)])
      expect(JSON.stringify(view)).not.toContain(yPersonId);
    const snapshot = stored.data.snapshot;
    expect(snapshot.company.id).toBe(X);
    expect(snapshot.directors.map((d) => d.id).sort()).toEqual(directors.map((d) => d.id).sort());
    expect(snapshot.proposedPeople.every((p) => directors.some((d) => d.id === p.id))).toBe(true);
    expect(stored.data.snapshotHash).toBe(sha256(canonical(snapshot)));
  });

  it('offers only individuals as proposed directors, and keeps people a resolution already names', async () => {
    const created = new Date().toISOString();
    const addPerson = async (name: string, by: Actor, kind?: 'organisation') => {
      const id = `tt-p-${randomBytes(4).toString('hex')}`;
      extraPeople.push(id);
      await writerDb.insert(s.people).values({
        id,
        fullName: name,
        revision: 1,
        data: {
          id,
          fullName: name,
          ...(kind ? { kind } : {}),
          nameHistory: [],
          email: null,
          notes: '',
          customValues: {},
          createdBy: by.id,
          createdAt: created,
          updatedAt: created,
          revision: 1,
        },
      });
      return id;
    };
    const organisation = await addPerson(
      `Holdings ${tag} Sdn. Bhd. (fictional)`,
      author,
      'organisation',
    );
    const newcomer = await addPerson(`Newcomer ${tag} (fictional)`, author);
    // The extract contributes its resolution date before the appointment wording's date.
    const extract = await publish(
      'assembly',
      {
        name: `Register extract (${tag})`,
        outputTypeId: 'directors_written',
        usageContexts: ['director_appointment'],
      },
      {
        ...STARTER_ASSEMBLIES.find((a) => a.key === 'certified_extract')!.content,
        starterClauseIds: [],
      },
    );
    let rc = await select(
      await newCase('director_appointment'),
      [pin('appointment')],
      extract.versionId,
    );
    const own = await loadResolutionContext(author, rc.id, '2026-10-26');
    expect(own.proposedPeople.some((p) => p.id === newcomer)).toBe(true);
    expect(own.proposedPeople.some((p) => p.id === organisation)).toBe(false);
    // Only the creator sees a new unlinked person, until a resolution of the company names them.
    expect(
      (await loadResolutionContext(both, rc.id, '2026-10-26')).proposedPeople.some(
        (p) => p.id === newcomer,
      ),
    ).toBe(false);
    rc = await applyClauseAction(author, rc.id, {
      action: 'save_answers',
      expectedRevision: rc.revision,
      requestId: rid(),
      selectionRevision: rc.selection!.revision,
      shared: {
        resolution_date: '2026-10-26',
        appointee: newcomer,
        appointment_date: '2026-11-01',
      },
      clauses: {},
      signers: { directors: directors.map((d) => d.id), members: [], certifiers: [] },
    });
    expect(
      (await loadResolutionContext(both, rc.id, '2026-10-26')).proposedPeople.some(
        (p) => p.id === newcomer,
      ),
    ).toBe(true);
    expect(
      (await getCaseClauses(both, rc.id)).form!.shared.find((f) => f.id === 'appointee'),
    ).toMatchObject({
      value: newcomer,
    });

    // Updating the director list: one action on the completed resolution, never twice.
    const manager: Actor = { ...author, capabilities: [...author.capabilities, 'manage_people'] };
    expect(await caseRegisterStatus(manager, rc.id)).toEqual({ change: null, matches: true });
    await expect(applyCaseToRegister(manager, rc.id, { requestId: rid() })).rejects.toMatchObject({
      status: 400,
    });
    rc = await mutateCase(author, rc.id, rc.revision, rid(), 'complete', async (current) => ({
      next: { ...current, state: 'Complete' },
      detail: 'Completed (test)',
    }));
    expect(await caseRegisterStatus(manager, rc.id)).toEqual({
      change: {
        kind: 'appointment',
        personId: newcomer,
        personName: `Newcomer ${tag} (fictional)`,
        date: '2026-11-01',
      },
      matches: false,
    });
    await expect(applyCaseToRegister(author, rc.id, { requestId: rid() })).rejects.toMatchObject({
      status: 403,
    });
    const requestId = rid();
    const once = await applyCaseToRegister(manager, rc.id, { requestId, date: '2026-11-15' });
    expect(once.change?.date).toBe('2026-11-15');
    expect((await caseRegisterStatus(manager, rc.id)).matches).toBe(true);
    expect((await applyCaseToRegister(manager, rc.id, { requestId })).matches).toBe(true);
    expect(once.matches).toBe(true);
    const twice = await applyCaseToRegister(manager, rc.id, { requestId: rid() });
    expect(twice.matches).toBe(true);
    const rows = (await listCompanyRelationships(manager, X, '2026-12-01')).relationships.filter(
      (r) => r.personId === newcomer && r.role === 'director',
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].startDate).toBe('2026-11-15');
    const [officerEvent] = (
      await db.select().from(s.officerEvents).where(eq(s.officerEvents.companyId, X))
    )
      .map((r) => r.data)
      .filter((e) => e.personId === newcomer);
    expect(officerEvent.basis).toBe(`Resolution: ${rc.title}`);
    const savedCase = await readCase(manager, rc.id);
    expect(savedCase.answers.shared.appointment_date).toBe('2026-11-01');
    expect(savedCase.registerUpdate).toMatchObject({
      sourceDate: '2026-11-01',
      date: '2026-11-15',
    });
    // A changed resolution date must not inherit an earlier register confirmation.
    let revised = await mutateCase(
      author,
      rc.id,
      savedCase.revision,
      rid(),
      'reopen',
      async (current) => ({
        next: { ...current, state: 'Open' },
        detail: 'Reopened (test)',
      }),
    );
    revised = await saveAs(author, revised, {
      appointee: newcomer,
      appointment_date: '2026-11-02',
    });
    revised = await completeCase(revised);
    expect(await caseRegisterStatus(manager, rc.id)).toMatchObject({
      change: { date: '2026-11-02' },
      matches: false,
    });
    // Explicitly confirming the existing term clears the warning without another officer event.
    expect(
      (await applyCaseToRegister(manager, rc.id, { requestId: rid(), date: '2026-11-15' })).matches,
    ).toBe(true);
    expect((await caseRegisterStatus(manager, rc.id)).matches).toBe(true);
    expect(
      (await listCompanyRelationships(manager, X, '2026-12-01')).relationships.filter(
        (r) => r.personId === newcomer && r.role === 'director',
      ),
    ).toHaveLength(1);
  });

  // Saves answers as `who`, mapping clause answers by library name to the case's entry keys.
  const saveAs = (
    who: Actor,
    rc: ResolutionCase,
    shared: Record<string, unknown>,
    byClause: Record<string, Record<string, unknown>> = {},
  ) => {
    const clauses: Record<string, Record<string, unknown>> = {};
    for (const entry of rc.selection!.clauses) {
      const name = Object.entries(lib).find(([, v]) => v.templateId === entry.clauseId)?.[0];
      if (name && byClause[name]) clauses[entry.key] = byClause[name];
    }
    return applyClauseAction(who, rc.id, {
      action: 'save_answers',
      expectedRevision: rc.revision,
      requestId: rid(),
      selectionRevision: rc.selection!.revision,
      shared: { resolution_date: '2026-10-26', ...shared },
      clauses,
      signers: { directors: directors.map((d) => d.id), members: [], certifiers: [] },
    });
  };
  const completeCase = (rc: ResolutionCase) =>
    mutateCase(author, rc.id, rc.revision, rid(), 'complete', async (current) => ({
      next: { ...current, state: 'Complete' },
      detail: 'Completed (test)',
    }));
  const manager = (): Actor => ({
    ...author,
    capabilities: [...author.capabilities, 'manage_people'],
  });

  it('reads proposed people only from person questions and shows people reached through the case by name only', async () => {
    await writerDb
      .update(s.people)
      .set({
        data: {
          id: yPersonId,
          fullName: `Y-only person ${tag} (fictional)`,
          nameHistory: [],
          email: 'y-only@example.invalid',
          notes: '',
          customValues: {},
          createdBy: author.id,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          revision: 1,
        },
      })
      .where(eq(s.people.id, yPersonId));
    let rc = await select(
      await newCase('director_appointment'),
      [],
      lib.appointmentAssembly.versionId,
    );
    // Free text naming another company's person, in a question or an unknown answer, is never an id.
    rc = await saveAs(
      author,
      rc,
      { appointment_date: '2026-11-01', [`note_${tag}`]: yPersonId },
      { authority: { authorised_director: directors[0].id, documents_to_sign: yPersonId } },
    );
    const ctx = await loadResolutionContext(author, rc.id, '2026-10-26');
    expect(ctx.proposedPeople.some((p) => p.id === yPersonId)).toBe(false);
    expect(JSON.stringify(ctx)).not.toContain('y-only@example.invalid');
    // Nor can the id then be chosen: a save checks it against the saver's offered list.
    const refused = await errorOf(saveAs(author, rc, { appointee: yPersonId }));
    expect(refused.message).toMatch(/Choose a person from the list offered/);

    // A participant who may see the person chooses them; others see the name and nothing else.
    rc = await saveAs(both, rc, { appointee: yPersonId, appointment_date: '2026-11-01' });
    const forBoth = (await loadResolutionContext(both, rc.id, '2026-10-26')).proposedPeople.find(
      (p) => p.id === yPersonId,
    );
    expect(forBoth?.email).toBe('y-only@example.invalid');
    const forAuthor = (
      await loadResolutionContext(author, rc.id, '2026-10-26')
    ).proposedPeople.find((p) => p.id === yPersonId);
    expect(forAuthor).toEqual({
      id: yPersonId,
      name: `Y-only person ${tag} (fictional)`,
      capacity: '',
      appointedOn: null,
      ceasedOn: null,
    });
    // The director list will not appoint someone the actor may not see.
    rc = await completeCase(rc);
    const blocked = await errorOf(applyCaseToRegister(manager(), rc.id, { requestId: rid() }));
    expect(blocked.message).toMatch(/Only someone who can open this person/);
    const rows = (await listCompanyRelationships(manager(), X, '2026-12-01')).relationships;
    expect(rows.some((r) => r.personId === yPersonId)).toBe(false);
  });

  it('records a resignation on a corrected date once, and accepts one the register already shows', async () => {
    lib.resignation = await publish(
      'clause',
      clauseMeta('resignation', { displayOrder: 0 }),
      starter('resignation').content,
    );
    lib.resignationAssembly = await publish(
      'assembly',
      {
        name: `Resignation starter (${tag})`,
        outputTypeId: 'directors_written',
        usageContexts: ['director_resignation'],
      },
      assemblyContent('directors', [lib.resignation.templateId]),
    );
    const addDirector = async (name: string) => {
      const id = `tt-r-${randomBytes(4).toString('hex')}`;
      extraPeople.push(id);
      const at = new Date().toISOString();
      await writerDb.insert(s.people).values({
        id,
        fullName: name,
        revision: 1,
        data: {
          id,
          fullName: name,
          nameHistory: [],
          email: null,
          notes: '',
          customValues: {},
          createdBy: author.id,
          createdAt: at,
          updatedAt: at,
          revision: 1,
        },
      });
      return changeRelationship(manager(), X, {
        action: 'add',
        requestId: rid(),
        personId: id,
        role: 'director',
        capacity: '',
        startDate: '2020-01-01',
        evidenceIds: [],
      });
    };
    const resignationCase = async (personId: string) => {
      let rc = await select(
        await newCase('director_resignation'),
        [],
        lib.resignationAssembly.versionId,
      );
      rc = await saveAs(
        author,
        rc,
        {},
        {
          resignation: { resigning_director: personId, resignation_date: '2026-11-01' },
        },
      );
      return completeCase(rc);
    };
    const cessations = async (personId: string) =>
      (await db.select().from(s.officerEvents).where(eq(s.officerEvents.companyId, X)))
        .map((r) => r.data)
        .filter((e) => e.personId === personId && e.route !== 'appointment');

    // Recorded on a corrected, later date: the warning clears and a second update adds nothing.
    const leaving = await addDirector(`Leaving ${tag} (fictional)`);
    let rc = await resignationCase(leaving.personId);
    expect(await caseRegisterStatus(manager(), rc.id)).toMatchObject({
      change: { kind: 'resignation', personId: leaving.personId, date: '2026-11-01' },
      matches: false,
    });
    const applied = await applyCaseToRegister(manager(), rc.id, {
      requestId: rid(),
      date: '2026-11-15',
    });
    expect(applied.matches).toBe(true);
    expect((await caseRegisterStatus(manager(), rc.id)).matches).toBe(true);
    expect(
      (await applyCaseToRegister(manager(), rc.id, { requestId: rid(), date: '2026-11-15' }))
        .matches,
    ).toBe(true);
    expect((await applyCaseToRegister(manager(), rc.id, { requestId: rid() })).matches).toBe(true);
    expect(await cessations(leaving.personId)).toHaveLength(1);
    expect((await cessations(leaving.personId))[0].effectiveDate).toBe('2026-11-15');

    // Already ended on the register on another date: it matches, and nothing more is recorded.
    const ended = await addDirector(`Already ended ${tag} (fictional)`);
    rc = await resignationCase(ended.personId);
    await changeRelationship(manager(), X, {
      action: 'end',
      id: ended.id,
      expectedRevision: ended.revision,
      requestId: rid(),
      endDate: '2026-10-30',
      reason: 'Entered on the company record (test)',
      cessation: 'resignation',
    });
    expect((await caseRegisterStatus(manager(), rc.id)).matches).toBe(true);
    expect((await applyCaseToRegister(manager(), rc.id, { requestId: rid() })).matches).toBe(true);
    expect(await cessations(ended.personId)).toHaveLength(1);
  });

  it('never stores or returns a People record email in a generation snapshot', async () => {
    const rc = await select(await newCase(), [pin('authority')]);
    const ctx = await loadResolutionContext(author, rc.id, '2026-10-26');
    const withEmail = {
      ...ctx,
      directors: ctx.directors.map((d) => ({ ...d, email: 'same-name@example.invalid' })),
    };
    const signers = { directors: directors.map((d) => d.id), members: [], certifiers: [] };
    const answers = { shared: {}, clauses: {} };
    const stored = pruneSnapshot(withEmail, answers, signers);
    expect(stored.directors).toHaveLength(directors.length);
    expect(JSON.stringify(stored)).not.toContain('same-name@example.invalid');
    const older = { snapshot: withEmail, answers, signers } as unknown as DocumentGeneration;
    expect(JSON.stringify(generationView(older))).not.toContain('same-name@example.invalid');
  });

  it('a reviewer who edited a draft cannot publish it', async () => {
    const created = await templateAction(author, 'clause', {
      action: 'create',
      requestId: rid(),
      ...clauseMeta('general', { name: `Editors ${tag}` }),
    });
    templateIds.push({ kind: 'clause', id: created.id });
    const step = async (who: Actor, body: Record<string, unknown>, revision: number) =>
      (
        await applyVersionAction(who, 'clause', created.id, created.versions[0].id, {
          requestId: rid(),
          expectedRevision: revision,
          ...body,
        })
      ).version;
    const content = {
      action: 'save_draft',
      ...starter('general').content,
      source: 'Fictional test wording',
      effectiveDate: '2026-10-01',
    };
    let v = await step(author, content, created.versions[0].revision);
    v = await step(author, { action: 'submit' }, v.revision);
    v = await step(reviewer, { action: 'return', reason: 'I will tidy it.' }, v.revision);
    v = await step(reviewer, content, v.revision);
    expect(v.editors).toEqual([author.id, reviewer.id]);
    v = await step(author, { action: 'submit' }, v.revision);
    const own = await errorOf(step(reviewer, { action: 'publish', confirm: true }, v.revision));
    expect(own).toMatchObject({ code: 'SELF_APPROVAL', status: 403 });
    const independent = { ...outsider, id: randomUUID() };
    v = await step(independent, { action: 'publish', confirm: true }, v.revision);
    expect(v.status).toBe('Published');
  });

  it('a future-dated successor keeps the version in force selectable until its effective date', async () => {
    const lineage = await publish(
      'clause',
      clauseMeta('general', { name: `Future ${tag}` }),
      starter('general').content,
    );
    const draft = (
      await applyVersionAction(author, 'clause', lineage.templateId, lineage.versionId, {
        action: 'new_version',
        requestId: rid(),
      })
    ).version;
    let v = (
      await applyVersionAction(author, 'clause', lineage.templateId, draft.id, {
        action: 'save_draft',
        requestId: rid(),
        expectedRevision: draft.revision,
        ...starter('general').content,
        source: 'Fictional future wording',
        effectiveDate: '2099-01-01',
      })
    ).version;
    v = (
      await applyVersionAction(author, 'clause', lineage.templateId, v.id, {
        action: 'submit',
        requestId: rid(),
        expectedRevision: v.revision,
      })
    ).version;
    v = (
      await applyVersionAction(reviewer, 'clause', lineage.templateId, v.id, {
        action: 'publish',
        requestId: rid(),
        expectedRevision: v.revision,
        confirm: true,
      })
    ).version;
    expect(v.status).toBe('Published');
    const fresh = await newCase();
    const view = await getCaseClauses(author, fresh.id);
    const offered = view.available.clauses.filter((c) => c.clauseId === lineage.templateId);
    expect(offered.map((c) => c.clauseVersionId)).toEqual([lineage.versionId]);
    const rc = await select(fresh, [
      { clauseId: lineage.templateId, clauseVersionId: lineage.versionId },
    ]);
    expect(rc.selection!.clauses[0].clauseVersionId).toBe(lineage.versionId);
    expect((await getCaseClauses(author, rc.id)).available.newerVersions).toEqual([]);
    const early = await errorOf(
      select(rc, [{ clauseId: lineage.templateId, clauseVersionId: v.id }]),
    );
    expect(early.message).toMatch(/not effective yet/);
  });

  it('previews starters and generates only with wording in force on the case date', async () => {
    const lineage = await publish(
      'clause',
      clauseMeta('general', { name: `In force ${tag}` }),
      starter('general').content,
    );
    const futureContent = structuredClone(starter('general').content);
    futureContent.wordings.directors_written = [
      { type: 'paragraph', content: [{ type: 'text', text: `Future wording ${tag}` }] },
      ...futureContent.wordings.directors_written!,
    ];
    const draft = (
      await applyVersionAction(author, 'clause', lineage.templateId, lineage.versionId, {
        action: 'new_version',
        requestId: rid(),
      })
    ).version;
    let v = (
      await applyVersionAction(author, 'clause', lineage.templateId, draft.id, {
        action: 'save_draft',
        requestId: rid(),
        expectedRevision: draft.revision,
        ...futureContent,
        source: 'Fictional future wording',
        effectiveDate: '2099-01-01',
      })
    ).version;
    v = (
      await applyVersionAction(author, 'clause', lineage.templateId, v.id, {
        action: 'submit',
        requestId: rid(),
        expectedRevision: v.revision,
      })
    ).version;
    await applyVersionAction(reviewer, 'clause', lineage.templateId, v.id, {
      action: 'publish',
      requestId: rid(),
      expectedRevision: v.revision,
      confirm: true,
    });
    // The predecessor is now Superseded but still in force, so the preview keeps its wording.
    const preview = await previewTemplate(author, {
      kind: 'assembly',
      versionId: directorsAssembly.versionId,
      draft: assemblyContent('directors', [lineage.templateId]),
    });
    const previewText = JSON.stringify(preview.resolved);
    expect(previewText).not.toContain('The wording chosen for the resolution appears here.');
    expect(previewText).not.toContain(`Future wording ${tag}`);

    // A case dated after the version took effect is moved back before it.
    let rc = await select(await newCase(), [pin('general')]);
    rc = await changeCase(author, rc.id, {
      action: 'update_details',
      requestId: rid(),
      expectedRevision: rc.revision,
      resolutionDate: '2026-09-01',
    });
    const blocked = await errorOf(generate(rc));
    expect(blocked.message).toMatch(/takes effect after the resolution date \(2026-09-01\)/);
  });

  it('copies a template into a new lineage keeping field ids, and uploads still reject Word files', async () => {
    const copy = await templateAction(author, 'clause', {
      action: 'copy',
      requestId: rid(),
      sourceId: lib.fees.templateId,
      name: `Fees copy ${tag}`,
    });
    templateIds.push({ kind: 'clause', id: copy.id });
    expect(copy.id).not.toBe(lib.fees.templateId);
    expect(copy.versions).toHaveLength(1);
    const [v] = copy.versions as {
      status: string;
      version: number;
      predecessorId: string | null;
      fields: { id: string }[];
    }[];
    expect(v).toMatchObject({ status: 'Draft', version: 1, predecessorId: null });
    expect(v.fields.map((f) => f.id)).toEqual(starter('fees').content.fields.map((f) => f.id));
    const docx = Buffer.from('PK\u0003\u0004fake');
    expect(() => validateFile('resolution.docx', DOCX_MIME, docx)).toThrow(
      /PDF, PNG, JPEG or plain text/,
    );
    expect(safeStoragePath(`${randomUUID()}.docx`)).toMatch(/\.docx$/);
    expect(() => safeStoragePath('../escape.docx')).toThrow();
  });

  it('previews templates with fictional values only and manages output types', async () => {
    const preview = await previewTemplate(author, {
      kind: 'assembly',
      versionId: lib.appointmentAssembly.versionId,
    });
    const text = JSON.stringify(preview.resolved);
    expect(text).toContain('SAMPLE: fictional values');
    expect(text).toContain('EXAMPLE HOLDINGS SDN. BHD. (FICTIONAL)');
    expect(text).not.toContain(`Template test ${tag}`);
    expect(preview.resolved.containsSamples).toBe(true);
    const draft = await previewTemplate(author, {
      kind: 'clause',
      versionId: lib.auditors.versionId,
      outputTypeId: 'members_written',
      draft: {
        wordings: {
          members_written: [{ type: 'paragraph', content: [{ type: 'text', text: 'Draft only' }] }],
        },
        fields: [],
      },
    });
    expect(JSON.stringify(draft.resolved)).toContain('Draft only');
    const types = await applyOutputTypeAction(author, {
      action: 'create',
      requestId: rid(),
      id: outputTypeId,
      name: 'Extract (test)',
      body: 'directors',
    });
    expect(types.some((t) => t.id === outputTypeId && t.active)).toBe(true);
    expect(
      await errorOf(
        applyOutputTypeAction(outsider, {
          action: 'create',
          requestId: rid(),
          id: outputTypeId,
          name: 'x',
          body: 'members',
        }),
      ),
    ).toMatchObject({
      status: 409,
    });
    const noRights = { ...outsider, capabilities: ['generate_documents' as const] };
    expect(
      await errorOf(
        applyOutputTypeAction(noRights, {
          action: 'update',
          requestId: rid(),
          id: outputTypeId,
          active: false,
        }),
      ),
    ).toMatchObject({ status: 403 });
  });
});
