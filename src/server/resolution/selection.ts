import { assertEditable } from '../../domain/resolution/cases';
import { randomUUID } from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { DomainError, today } from '../../domain/access';
import type { Actor } from '../../domain/model';
import { compileDocument } from '../../domain/resolution/compile';
import {
  answeredResolutionDate,
  buildForm,
  isResolutionDate,
  validateAnswers,
  type CaseInput,
  type CaseTemplate,
} from '../../domain/resolution/form';
import type {
  AssemblyVersion,
  CaseClauseSelection,
  CaseKind,
  ClauseEntry,
  ClauseTemplate,
  ClauseVersion,
  ResolutionAssembly,
  ResolutionCase,
  ResolutionContext,
} from '../../domain/resolution/model';
import { CANDIDATE_KEY } from '../../domain/resolution/model';
import { maskContext } from '../../domain/resolution/particulars';
import { distinctGaps, formFields } from '../../domain/resolution/gaps';
import { shortNames } from '../../domain/resolution/layouts';
import { answerValueSchema, FIELD_ID, LIMITS, wordingFor } from '../../domain/resolution/schema';
import { errorsOnly, IssuesError } from '../../domain/resolution/validate';
import { db, type Transaction } from '../db';
import { loadResolutionContext } from '../records/context';
import * as s from '../schema';
import { inForce, mutateCase, readCase, requestId, type Lifecycle } from './shared';
export { inForce };
import { listOutputTypes } from './output-types';

type Reader = Transaction | typeof db;
const WRITERS = ['generate_documents', 'prepare_job'];
export function assertPreparer(actor: Actor) {
  if (!actor.capabilities.some((c) => WRITERS.includes(c)))
    throw new DomainError('You do not have permission for this action.', 'FORBIDDEN', 403);
}

type Library = {
  clauses: Map<string, ClauseTemplate>;
  clauseVersions: ClauseVersion[];
  assemblies: Map<string, ResolutionAssembly>;
  assemblyVersions: AssemblyVersion[];
};
async function library(tx: Reader): Promise<Library> {
  const [clauses, clauseVersions, assemblies, assemblyVersions] = await Promise.all([
    tx.select().from(s.clauseTemplates),
    tx.select().from(s.clauseTemplateVersions),
    tx.select().from(s.resolutionAssemblies),
    tx.select().from(s.resolutionAssemblyVersions),
  ]);
  return {
    clauses: new Map(clauses.map((r) => [r.id, r.data])),
    clauseVersions: clauseVersions.map((r) => r.data),
    assemblies: new Map(assemblies.map((r) => [r.id, r.data])),
    assemblyVersions: assemblyVersions.map((r) => r.data),
  };
}

/** Why a version cannot be newly chosen on `asAt` (lifecycle only), or null. */
function lifecycleProblem<V extends Lifecycle>(lineage: V[], version: V, asAt: string) {
  if (version.status !== 'Published' && version.status !== 'Superseded')
    return 'Only a published version can be added.';
  if (!version.effectiveDate || version.effectiveDate > asAt) return 'not effective';
  if (inForce(lineage, asAt)?.id !== version.id)
    return 'Only the version currently in force can be added.';
  return null;
}

/** Why a clause version cannot be newly selected for this case, or null when it can. */
function clauseProblem(
  lib: Library,
  version: ClauseVersion,
  kind: CaseKind,
  outputTypeId: string | null,
  asAt: string,
) {
  const template = lib.clauses.get(version.clauseId);
  if (!template) return 'The clause is unavailable.';
  const lifecycle = lifecycleProblem(
    lib.clauseVersions.filter((v) => v.clauseId === version.clauseId),
    version,
    asAt,
  );
  if (lifecycle === 'not effective') return 'The clause is not effective yet.';
  if (lifecycle) return lifecycle;
  if (template.hidden || template.archived) return 'The clause is hidden from the library.';
  if (!template.usageContexts.includes(kind))
    return 'The clause is not offered for this kind of case.';
  if (outputTypeId && !wordingFor(version.wordings, outputTypeId)?.length)
    return 'This wording has no text for this document type.';
  return null;
}
function assemblyProblem(
  lib: Library,
  version: AssemblyVersion,
  kind: CaseKind,
  outputTypeId: string,
  asAt: string,
) {
  const template = lib.assemblies.get(version.assemblyId);
  if (!template) return 'The assembly is unavailable.';
  const lifecycle = lifecycleProblem(
    lib.assemblyVersions.filter((v) => v.assemblyId === version.assemblyId),
    version,
    asAt,
  );
  if (lifecycle === 'not effective') return 'The assembly is not effective yet.';
  if (lifecycle) return 'Choose the assembly version currently in force.';
  if (template.archived) return 'The assembly is archived.';
  if (!template.usageContexts.includes(kind))
    return 'The assembly is not offered for this kind of case.';
  if (template.outputTypeId !== outputTypeId) return 'The assembly is for a different output type.';
  return null;
}

function available(lib: Library, rc: ResolutionCase, outputTypeId: string | null) {
  const asAt = caseAsAt(rc);
  const clauses = lib.clauseVersions
    .filter((v) => !clauseProblem(lib, v, rc.kind, outputTypeId, asAt))
    .map((v) => {
      const t = lib.clauses.get(v.clauseId)!;
      return {
        clauseId: t.id,
        clauseVersionId: v.id,
        version: v.version,
        name: t.name,
        category: t.category,
        governingAct: t.governingAct,
        displayOrder: t.displayOrder,
        description: t.description,
        usageContexts: t.usageContexts,
        outputTypeIds: Object.entries(v.wordings)
          .filter(([, blocks]) => blocks.length)
          .map(([k]) => k),
      };
    })
    .sort(
      (a, b) =>
        a.category.localeCompare(b.category) ||
        a.displayOrder - b.displayOrder ||
        a.name.localeCompare(b.name),
    );
  const assemblies = lib.assemblyVersions
    .filter((v) => {
      const t = lib.assemblies.get(v.assemblyId);
      // Offer every output type's assemblies so the preparer can switch output type.
      return !assemblyProblem(lib, v, rc.kind, t?.outputTypeId ?? '', asAt);
    })
    .map((v) => {
      const t = lib.assemblies.get(v.assemblyId)!;
      return {
        assemblyId: t.id,
        assemblyVersionId: v.id,
        version: v.version,
        name: t.name,
        outputTypeId: t.outputTypeId,
        defaultFor: t.defaultFor ?? [],
        description: t.description,
        starterClauseIds: v.starterClauseIds,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
  const newerVersions = (rc.selection?.clauses ?? []).flatMap((entry) => {
    const pinned = lib.clauseVersions.find((v) => v.id === entry.clauseVersionId);
    const current = inForce(
      lib.clauseVersions.filter((v) => v.clauseId === entry.clauseId),
      asAt,
    );
    const newer =
      current &&
      current.id !== entry.clauseVersionId &&
      (!pinned || current.version > pinned.version)
        ? current
        : null;
    return newer
      ? [
          {
            key: entry.key,
            clauseId: entry.clauseId,
            pinnedVersionId: entry.clauseVersionId,
            pinnedVersion: pinned?.version ?? null,
            newerVersionId: newer.id,
            newerVersion: newer.version,
            hasWording: !!(
              rc.selection && wordingFor(newer.wordings, rc.selection.outputTypeId)?.length
            ),
          },
        ]
      : [];
  });
  return { clauses, assemblies, newerVersions };
}

/** A case template with the full pinned version records (status, dates) for lifecycle checks. */
export type LoadedCaseTemplate = Omit<CaseTemplate, 'assembly' | 'clauses'> & {
  assembly: { name: string; version: AssemblyVersion };
  clauses: { key: string; name: string; version: ClauseVersion }[];
};

/** The exact pinned template versions of a selection, ready for the form engine and compiler. */
export async function loadCaseTemplate(
  tx: Reader,
  selection: CaseClauseSelection,
): Promise<LoadedCaseTemplate> {
  const types = await listOutputTypes(tx);
  const outputType = types.find((t) => t.id === selection.outputTypeId);
  if (!outputType) throw new DomainError('The document type is unavailable.');
  const [assemblyRow] = await tx
    .select()
    .from(s.resolutionAssemblyVersions)
    .where(inArray(s.resolutionAssemblyVersions.id, [selection.assemblyVersionId]));
  if (!assemblyRow) throw new DomainError('The layout is unavailable.', 'NOT_FOUND', 404);
  const [assembly] = await tx
    .select()
    .from(s.resolutionAssemblies)
    .where(inArray(s.resolutionAssemblies.id, [assemblyRow.assemblyId]));
  const ids = selection.clauses.map((c) => c.clauseVersionId);
  const versions = ids.length
    ? (
        await tx
          .select()
          .from(s.clauseTemplateVersions)
          .where(inArray(s.clauseTemplateVersions.id, ids))
      ).map((r) => r.data)
    : [];
  const templateIds = [...new Set(versions.map((v) => v.clauseId))];
  const templates = templateIds.length
    ? (
        await tx.select().from(s.clauseTemplates).where(inArray(s.clauseTemplates.id, templateIds))
      ).map((r) => r.data)
    : [];
  return {
    outputType: { id: outputType.id, name: outputType.name },
    assembly: { name: assembly.data.name, version: assemblyRow.data },
    clauses: selection.clauses.map((entry) => {
      const version = versions.find((v) => v.id === entry.clauseVersionId);
      if (!version || version.clauseId !== entry.clauseId)
        throw new DomainError('A wording version is unavailable.', 'NOT_FOUND', 404);
      return {
        key: entry.key,
        name: templates.find((t) => t.id === entry.clauseId)?.name ?? 'Clause',
        version,
      };
    }),
  };
}

export const caseAsAt = (rc: ResolutionCase) => rc.resolutionDate ?? today();

/**
 * Context for screens and previews: identity numbers masked, and dates of birth and passport
 * expiry dates removed, for staff without `view_identity`. Generated documents use the full
 * context, so they print the particulars for anyone who may generate.
 */
export const viewable = (actor: Actor, ctx: ResolutionContext) =>
  actor.capabilities.includes('view_identity') ? ctx : maskContext(ctx);

export type DocumentSetItem = {
  assemblyId: string;
  assemblyVersionId: string;
  name: string;
  /** The name as a list of this set shows it. */
  shortName: string;
  outputTypeId: string;
  /** The document whose wording and answers the case currently holds. */
  current: boolean;
  /** Latest generation of this document on the case, if any. */
  latest: { status: string; createdAt: string; familyId: string } | null;
  /** How many things generating this document still needs. */
  missing: number;
};

/** The documents a case prepares together, the kind's default first. A board case has no set. */
function setAssemblies(lib: Library, rc: ResolutionCase) {
  if (rc.kind === 'board') return [];
  const kind = rc.kind;
  const asAt = caseAsAt(rc);
  return lib.assemblyVersions
    .flatMap((version) => {
      const assembly = lib.assemblies.get(version.assemblyId);
      return assembly && !assemblyProblem(lib, version, kind, assembly.outputTypeId, asAt)
        ? [{ assembly, version }]
        : [];
    })
    .sort(
      (a, b) =>
        Number(b.assembly.defaultFor?.includes(kind) ?? false) -
          Number(a.assembly.defaultFor?.includes(kind) ?? false) ||
        a.assembly.name.localeCompare(b.assembly.name),
    );
}

/** One document of the set as it would be generated now, without changing the case. */
export type SetDocument = {
  assemblyId: string;
  name: string;
  shortName: string;
  current: boolean;
  /** The case holding this document's wording and answers; never stored. */
  view: ResolutionCase;
  template: LoadedCaseTemplate;
};

/** Every document of the set with its own wording and the shared answers. */
export async function setDocuments(
  rc: ResolutionCase,
  tx: Reader,
  lib?: Library,
): Promise<SetDocument[]> {
  const known = lib ?? (await library(tx));
  const outputTypes = await listOutputTypes(tx);
  const items = setAssemblies(known, rc).filter(({ assembly }) =>
    outputTypes.some((t) => t.id === assembly.outputTypeId && t.active),
  );
  const names = shortNames(items.map((i) => i.assembly.name));
  const currentVersion = rc.selection?.assemblyVersionId;
  const currentAssembly = known.assemblyVersions.find((v) => v.id === currentVersion)?.assemblyId;
  return items.map(({ assembly, version }, i) => {
    const current = assembly.id === currentAssembly;
    const view = current
      ? rc
      : selectWording(
          structuredClone(rc),
          { outputTypeId: assembly.outputTypeId, assemblyVersionId: version.id, clauses: [] },
          known,
          outputTypes,
          true,
        ).next;
    return {
      assemblyId: assembly.id,
      name: assembly.name,
      shortName: names[i],
      current,
      view,
      template: templateFrom(known, outputTypes, view.selection!),
    };
  });
}

function templateFrom(
  lib: Library,
  outputTypes: Awaited<ReturnType<typeof listOutputTypes>>,
  selection: CaseClauseSelection,
): LoadedCaseTemplate {
  const outputType = outputTypes.find((t) => t.id === selection.outputTypeId);
  const version = lib.assemblyVersions.find((v) => v.id === selection.assemblyVersionId);
  const assembly = version && lib.assemblies.get(version.assemblyId);
  if (!outputType || !version || !assembly) throw new DomainError('The layout is unavailable.');
  return {
    outputType: { id: outputType.id, name: outputType.name },
    assembly: { name: assembly.name, version },
    clauses: selection.clauses.map((entry) => {
      const clause = lib.clauseVersions.find((v) => v.id === entry.clauseVersionId);
      if (!clause) throw new DomainError('A wording version is unavailable.', 'NOT_FOUND', 404);
      return {
        key: entry.key,
        name: lib.clauses.get(entry.clauseId)?.name ?? 'Clause',
        version: clause,
      };
    }),
  };
}

/** How many things generating this document would refuse, counted as the page counts them. */
export function gapCount(input: CaseInput, issues = compileDocument(input, 'final').issues) {
  return distinctGaps(errorsOnly(issues), formFields(buildForm(input))).length;
}

/** A document that cannot be compiled at all still lists, as one thing to fix. */
function missingCount(input: CaseInput) {
  try {
    return gapCount(input);
  } catch (error) {
    if (error instanceof DomainError) return 1;
    throw error;
  }
}

/**
 * The documents a director-change case prepares, with the latest generation of each and how much
 * each still needs.
 */
async function documentSet(
  lib: Library,
  rc: ResolutionCase,
  ctx: ResolutionContext,
): Promise<DocumentSetItem[]> {
  if (rc.kind === 'board') return [];
  const rows = (
    await db
      .select({ data: s.documentGenerations.data })
      .from(s.documentGenerations)
      .where(eq(s.documentGenerations.caseId, rc.id))
  ).map((r) => r.data);
  return (await setDocuments(rc, db, lib)).map((doc) => {
    const versionIds = new Set(
      lib.assemblyVersions.filter((x) => x.assemblyId === doc.assemblyId).map((x) => x.id),
    );
    const latest = rows
      .filter((g) => versionIds.has(g.assemblyVersionId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
    return {
      assemblyId: doc.assemblyId,
      assemblyVersionId: doc.template.assembly.version.id,
      name: doc.name,
      shortName: doc.shortName,
      outputTypeId: doc.template.outputType.id,
      current: doc.current,
      latest: latest
        ? { status: latest.status, createdAt: latest.createdAt, familyId: latest.familyId }
        : null,
      missing: missingCount({
        ...doc.template,
        ctx,
        answers: doc.view.answers,
        signers: doc.view.signers,
      }),
    };
  });
}

/** Keeps editable resolution-date questions aligned when Details changes the same date. */
export async function syncResolutionDateAnswers(
  actor: Actor,
  current: ResolutionCase,
  date: string | null,
  tx: Transaction,
) {
  if (!current.selection) return;
  const template = await loadCaseTemplate(tx, current.selection);
  const ctx = await loadResolutionContext(actor, current.id, caseAsAt(current), tx);
  const form = buildForm({ ...template, ctx, answers: current.answers, signers: current.signers });
  const update = (fields: typeof form.shared, answers: typeof current.answers.shared) => {
    for (const field of fields)
      if (!field.readOnly && !field.repeatScope && isResolutionDate(field))
        answers[field.id] = date;
  };
  update(form.shared, current.answers.shared);
  for (const clause of form.clauses) {
    const answers = current.answers.clauses[clause.key] ?? {};
    update(clause.fields, answers);
    if (Object.keys(answers).length) current.answers.clauses[clause.key] = answers;
  }
}

export async function getCaseClauses(actor: Actor, caseId: string) {
  const rc = await readCase(actor, caseId);
  const lib = await library(db);
  const outputTypes = (await listOutputTypes()).filter((t) => t.active);
  const ctx = viewable(actor, await loadResolutionContext(actor, caseId, caseAsAt(rc)));
  if (!rc.selection)
    return {
      selection: null,
      outputTypes,
      available: available(lib, rc, null),
      documentSet: await documentSet(lib, rc, ctx),
      form: null,
      formInput: null,
    };
  const template = await loadCaseTemplate(db, rc.selection);
  const input: CaseInput = { ...template, ctx, answers: rc.answers, signers: rc.signers };
  return {
    selection: rc.selection,
    answers: rc.answers,
    signers: rc.signers,
    outputTypes,
    available: available(lib, rc, rc.selection.outputTypeId),
    documentSet: await documentSet(lib, rc, ctx),
    form: buildForm(input),
    formInput: input,
    issues: validateAnswers(input, true),
  };
}

const entryKey = z.string().regex(/^[a-z0-9_-]{2,40}$/);
const answersSchema = z
  .record(
    z.string().regex(FIELD_ID),
    z.union([answerValueSchema, z.record(z.string().min(1).max(100), answerValueSchema)]),
  )
  .refine((a) => Object.keys(a).length <= 200, 'Too many answers.');
const ids = z.array(z.string().min(1).max(100)).max(LIMITS.repeatItems);
const clauseInput = z.discriminatedUnion('action', [
  z.strictObject({
    action: z.literal('set_selection'),
    expectedRevision: z.number().int().positive(),
    requestId,
    outputTypeId: z.string().min(1).max(64),
    assemblyVersionId: z.string().min(1).max(36),
    clauses: z
      .array(
        z.strictObject({
          key: entryKey.optional(),
          clauseId: z.string().min(1).max(36),
          clauseVersionId: z.string().min(1).max(36),
        }),
      )
      .max(LIMITS.clauses),
  }),
  z.strictObject({
    action: z.literal('save_answers'),
    expectedRevision: z.number().int().positive(),
    requestId,
    selectionRevision: z.number().int().positive(),
    shared: answersSchema,
    clauses: z
      .record(entryKey, answersSchema)
      .refine((c) => Object.keys(c).length <= LIMITS.clauses),
    signers: z.strictObject({
      directors: ids.default([]),
      members: ids.default([]),
      certifiers: ids.default([]),
      subject: ids.max(1).optional(),
    }),
  }),
  z.strictObject({
    action: z.literal('switch_document'),
    expectedRevision: z.number().int().positive(),
    requestId,
    assemblyVersionId: z.string().min(1).max(36),
  }),
  z.strictObject({
    action: z.literal('accept_version'),
    expectedRevision: z.number().int().positive(),
    requestId,
    key: entryKey,
    clauseVersionId: z.string().min(1).max(36),
  }),
]);

/** The clause the firm adds by default for a director-change case, if one is published. */
function defaultDirectorClause(lib: Library, kind: CaseKind, outputTypeId: string, asAt: string) {
  if (kind === 'board') return null;
  return (
    lib.clauseVersions
      .filter((v) => {
        const t = lib.clauses.get(v.clauseId);
        return t?.category === 'Director' && !clauseProblem(lib, v, kind, outputTypeId, asAt);
      })
      .sort(
        (a, b) =>
          lib.clauses.get(a.clauseId)!.displayOrder - lib.clauses.get(b.clauseId)!.displayOrder ||
          lib.clauses.get(a.clauseId)!.name.localeCompare(lib.clauses.get(b.clauseId)!.name),
      )[0] ?? null
  );
}

export async function applyClauseAction(actor: Actor, caseId: string, input: unknown) {
  assertPreparer(actor);
  const action = clauseInput.parse(input);
  return mutateCase(
    actor,
    caseId,
    action.expectedRevision,
    action.requestId,
    action.action,
    async (current, tx) => {
      if (current.state !== 'Open') throw new DomainError('This case is closed.', 'CONFLICT', 409);
      assertEditable(current);
      if (action.action === 'set_selection') return setSelection(current, action, tx);
      if (action.action === 'switch_document') {
        const lib = await library(tx);
        const version = lib.assemblyVersions.find((v) => v.id === action.assemblyVersionId);
        const assembly = version && lib.assemblies.get(version.assemblyId);
        if (!version || !assembly)
          throw new DomainError('The document is unavailable.', 'NOT_FOUND', 404);
        if (current.selection?.assemblyVersionId === version.id)
          throw new DomainError('This document is already being prepared.', 'CONFLICT', 409);
        const result = await setSelection(
          current,
          { outputTypeId: assembly.outputTypeId, assemblyVersionId: version.id, clauses: [] },
          tx,
          true,
        );
        return { ...result, detail: `Switched to preparing "${assembly.name}".` };
      }
      if (!current.selection) throw new DomainError('Choose the layout and wording first.');
      if (action.action === 'accept_version') {
        const lib = await library(tx);
        const entry = current.selection.clauses.find((c) => c.key === action.key);
        if (!entry)
          throw new DomainError('That wording is not in this resolution.', 'NOT_FOUND', 404);
        const pinned = lib.clauseVersions.find((v) => v.id === entry.clauseVersionId);
        const newer = lib.clauseVersions.find((v) => v.id === action.clauseVersionId);
        if (
          !newer ||
          newer.clauseId !== entry.clauseId ||
          (pinned && newer.version <= pinned.version)
        )
          throw new DomainError('Choose a newer version of the same wording.');
        const problem = clauseProblem(
          lib,
          newer,
          current.kind,
          current.selection.outputTypeId,
          caseAsAt(current),
        );
        if (problem) throw new DomainError(problem);
        const revision = current.selection.revision + 1;
        current.selection = {
          ...current.selection,
          revision,
          clauses: current.selection.clauses.map((c) =>
            c.key === entry.key ? { ...c, clauseVersionId: newer.id } : c,
          ),
        };
        current.answers = { ...current.answers, selectionRevision: revision };
        return {
          next: current,
          detail: `Accepted version ${newer.version} of "${lib.clauses.get(newer.clauseId)!.name}".`,
        };
      }
      // save_answers
      if (action.selectionRevision !== current.selection.revision)
        throw new DomainError('The wording changed. Refresh before saving answers.', 'STALE', 409);
      const keys = new Set(current.selection.clauses.map((c) => c.key));
      for (const key of Object.keys(action.clauses))
        if (!keys.has(key))
          throw new DomainError('Answers refer to wording that is not in this resolution.');
      const template = await loadCaseTemplate(tx, current.selection);
      let ctx = await loadResolutionContext(actor, current.id, caseAsAt(current), tx);
      const answers = {
        selectionRevision: current.selection.revision,
        shared: action.shared,
        clauses: action.clauses,
      };
      // Details and the resolution date question show one date: an answer moves Details too,
      // and the answers are then checked as at that date.
      const dated = answeredResolutionDate(
        buildForm({ ...template, ctx, answers, signers: action.signers }),
      );
      const moved = Boolean(dated && dated !== current.resolutionDate);
      if (dated && moved) {
        current.resolutionDate = dated;
        ctx = await loadResolutionContext(actor, current.id, dated, tx);
      }
      const issues = errorsOnly(
        validateAnswers({ ...template, ctx, answers, signers: action.signers }, false),
      );
      if (issues.length) throw new IssuesError('Some answers cannot be saved:', issues);
      current.answers = answers;
      current.signers = action.signers;
      return {
        next: current,
        detail: moved
          ? `Saved answers and set the resolution date to ${new Date(`${dated}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}.`
          : 'Saved answers.',
      };
    },
  );
}

/**
 * `starters`: start from the assembly's starter clauses (and the default director clause) even
 * though a selection exists — used when the preparer switches to another document of the set.
 */
async function setSelection(
  current: ResolutionCase,
  action: Pick<
    Extract<z.infer<typeof clauseInput>, { action: 'set_selection' }>,
    'outputTypeId' | 'assemblyVersionId' | 'clauses'
  >,
  tx: Transaction,
  starters = false,
) {
  return selectWording(current, action, await library(tx), await listOutputTypes(tx), starters);
}

function selectWording(
  current: ResolutionCase,
  action: Pick<
    Extract<z.infer<typeof clauseInput>, { action: 'set_selection' }>,
    'outputTypeId' | 'assemblyVersionId' | 'clauses'
  >,
  lib: Library,
  outputTypes: Awaited<ReturnType<typeof listOutputTypes>>,
  starters: boolean,
) {
  const outputType = outputTypes.find((t) => t.id === action.outputTypeId);
  if (!outputType?.active) throw new DomainError('Choose an active document type.');
  const previous = current.selection;
  const assemblyVersion = lib.assemblyVersions.find((v) => v.id === action.assemblyVersionId);
  if (!assemblyVersion) throw new DomainError('The layout is unavailable.', 'NOT_FOUND', 404);
  const assembly = lib.assemblies.get(assemblyVersion.assemblyId);
  const keptAssembly =
    previous?.assemblyVersionId === assemblyVersion.id &&
    previous.outputTypeId === action.outputTypeId;
  const asAt = caseAsAt(current);
  const assemblyIssue = assemblyProblem(
    lib,
    assemblyVersion,
    current.kind,
    action.outputTypeId,
    asAt,
  );
  if (assemblyIssue && !(keptAssembly && assembly?.outputTypeId === action.outputTypeId))
    throw new DomainError(assemblyIssue);
  let requested: { key?: string; clauseId: string; clauseVersionId: string }[] = action.clauses;
  const firstSelection = !previous?.clauses.length;
  // Coming back to a document of the set restores the wording it was left with, on the versions
  // now in force.
  const eligible = (clauseId: string, versionId?: string) => {
    const usable = lib.clauseVersions.filter(
      (x) =>
        x.clauseId === clauseId && !clauseProblem(lib, x, current.kind, action.outputTypeId, asAt),
    );
    return usable.find((x) => x.id === versionId) ?? usable[0];
  };
  const left = starters ? previous?.parked?.[assemblyVersion.assemblyId] : undefined;
  if (left)
    requested = left.flatMap((entry) => {
      const version = eligible(entry.clauseId, entry.clauseVersionId);
      return version ? [{ clauseId: entry.clauseId, clauseVersionId: version.id }] : [];
    });
  else if ((firstSelection || starters) && !requested.length)
    requested = assemblyVersion.starterClauseIds.flatMap((clauseId) => {
      const v = eligible(clauseId);
      return v ? [{ clauseId, clauseVersionId: v.id }] : [];
    });
  if (!left && (!previous || starters)) {
    const director = defaultDirectorClause(lib, current.kind, action.outputTypeId, asAt);
    if (director && !requested.some((c) => c.clauseId === director.clauseId))
      requested = [{ clauseId: director.clauseId, clauseVersionId: director.id }, ...requested];
  }
  if (requested.length > LIMITS.clauses)
    throw new DomainError(`Choose at most ${LIMITS.clauses} wording items.`);
  const used = new Set<string>();
  const entries: ClauseEntry[] = requested.map((item) => {
    const template = lib.clauses.get(item.clauseId);
    const version = lib.clauseVersions.find((v) => v.id === item.clauseVersionId);
    const name = template?.name ?? 'Clause';
    if (!version || version.clauseId !== item.clauseId)
      throw new DomainError(`"${name}": the wording version is unavailable.`, 'NOT_FOUND', 404);
    // Keys keep clause answers across reordering; without a key, the next unused entry of the clause.
    const existing = previous?.clauses.find(
      (c) =>
        c.clauseId === item.clauseId && !used.has(c.key) && (item.key ? c.key === item.key : true),
    );
    const pinnedAlready = existing?.clauseVersionId === version.id;
    // A version already pinned stays usable (even if hidden or superseded since); new pins must be eligible.
    const problem = pinnedAlready
      ? wordingFor(version.wordings, action.outputTypeId)?.length
        ? null
        : 'This wording has no text for this document type.'
      : clauseProblem(lib, version, current.kind, action.outputTypeId, asAt);
    if (problem) throw new DomainError(`"${name}": ${problem}`);
    const key = existing?.key ?? `c${randomUUID().replaceAll('-', '').slice(0, 10)}`;
    used.add(key);
    return { key, clauseId: item.clauseId, clauseVersionId: version.id };
  });
  const revision = (previous?.revision ?? 0) + 1;
  const kept = new Set(entries.map((e) => e.key));
  // Clause answers survive switching between documents of a set: answers of a clause that leaves
  // are parked by clause template, and return when that clause comes back under a new key.
  const parked = { ...(current.answers.parked ?? {}) };
  for (const entry of previous?.clauses ?? []) {
    const answers = current.answers.clauses[entry.key];
    if (!kept.has(entry.key) && answers && Object.keys(answers).length)
      parked[entry.clauseId] = answers;
  }
  const clauses = Object.fromEntries(
    Object.entries(current.answers.clauses).filter(([key]) => kept.has(key)),
  );
  for (const entry of entries)
    if (!clauses[entry.key] && parked[entry.clauseId]) {
      clauses[entry.key] = parked[entry.clauseId];
      delete parked[entry.clauseId];
    }
  const parkedWording = { ...(previous?.parked ?? {}) };
  const previousAssembly = lib.assemblyVersions.find(
    (v) => v.id === previous?.assemblyVersionId,
  )?.assemblyId;
  if (starters && previous && previousAssembly)
    parkedWording[previousAssembly] = previous.clauses.map(({ clauseId, clauseVersionId }) => ({
      clauseId,
      clauseVersionId,
    }));
  delete parkedWording[assemblyVersion.assemblyId];
  current.selection = {
    revision,
    outputTypeId: action.outputTypeId,
    assemblyVersionId: assemblyVersion.id,
    clauses: entries,
    removals: previous?.removals ?? [],
    ...(Object.keys(parkedWording).length ? { parked: parkedWording } : {}),
  };
  current.answers = {
    selectionRevision: revision,
    shared: current.answers.shared,
    clauses,
    ...(Object.keys(parked).length ? { parked } : {}),
  };
  return {
    next: current,
    detail: `Selected ${entries.length} clause${entries.length === 1 ? '' : 's'} for ${outputType.name} (${assembly?.name ?? 'assembly'}).`,
  };
}

/** Live preview from the saved draft and current records; no side effects. */
export async function previewCase(actor: Actor, caseId: string, candidateVersionId?: string) {
  const rc = await readCase(actor, caseId);
  if (!rc.selection) throw new DomainError('Choose the layout and wording first.');
  let selection = rc.selection;
  if (candidateVersionId) {
    // Only wording this resolution could really add can be tried out; nothing is stored.
    const lib = await library(db);
    const candidate = available(lib, rc, rc.selection.outputTypeId).clauses.find(
      (c) => c.clauseVersionId === candidateVersionId,
    );
    if (!candidate) throw new DomainError('This wording is unavailable.', 'NOT_FOUND', 404);
    selection = {
      ...selection,
      clauses: [
        ...selection.clauses,
        {
          key: CANDIDATE_KEY,
          clauseId: candidate.clauseId,
          clauseVersionId: candidate.clauseVersionId,
        },
      ],
    };
  }
  const template = await loadCaseTemplate(db, selection);
  const ctx = viewable(actor, await loadResolutionContext(actor, caseId, caseAsAt(rc)));
  const result = compileDocument(
    { ...template, ctx, answers: rc.answers, signers: rc.signers },
    'preview',
  );
  return {
    resolved: result.resolved,
    issues: result.issues,
    values: result.values,
    placeholders: result.placeholders,
    notice: result.placeholders
      ? 'Preview only: values in [brackets] are placeholders for missing answers. Word decides final pagination.'
      : 'Preview only: Word decides final pagination.',
  };
}
