'use client';
import { Suspense, use, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import type { ReturnSection } from '@/domain/ar1/build';
import { formatDate, useDocumentTitle, useWorkspace } from '@/components/workspace';
import { ApiError, getJson } from '@/components/resolution/api';
import { useLoad } from '@/components/resolution/use-load';
import { canLeaveEditing } from '@/components/edit-guard';
import { PageHeader, RecordUnavailable, StepList, LoadLine } from '@/components/ui';
import { StepIssues, type FixTarget, type ReturnView } from '@/components/returns/step-parts';
import { FixPanel } from '@/components/returns/fix-panel';
import { replaceParams } from '@/components/returns/address';
import { FilingStep } from '@/components/returns/steps/filing';
import { SectionA } from '@/components/returns/steps/section-a';
import { SectionB } from '@/components/returns/steps/section-b';
import { SectionC } from '@/components/returns/steps/section-c';
import { SectionD } from '@/components/returns/steps/section-d';
import { SectionE } from '@/components/returns/steps/section-e';
import { SectionF } from '@/components/returns/steps/section-f';
import { SectionG } from '@/components/returns/steps/section-g';
import { CheckStep } from '@/components/returns/steps/check';

const STEPS: [ReturnSection | 'Check', string][] = [
  ['Filing', 'Filing information'],
  ['A', 'A Company'],
  ['B', 'B Share capital'],
  ['C', 'C Charges'],
  ['D', 'D Officers'],
  ['E', 'E Members'],
  ['F', 'F Shareholding analysis'],
  ['G', 'G Certificate'],
  ['Check', 'Check and download'],
];
type Step = (typeof STEPS)[number][0];
/** The step as the address names it ("?step=b"), so reload and Back return to it (QA3 C4). */
const stepParam = (step: Step) => step.toLowerCase();
const stepFrom = (param: string | null): Step =>
  STEPS.find(([key]) => stepParam(key) === param?.toLowerCase())?.[0] ?? 'Filing';
const ANSWER_STEP: Record<string, Step> = {
  sharesQuoted: 'Filing',
  rectificationDeclaration: 'Filing',
  courtOrderReference: 'Filing',
};
/** A return that does not exist or is not shared with the reader loads as this, not an error. */
const UNAVAILABLE = { unavailable: true } as const;

export default function AnnualReturnPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <Suspense
      fallback={
        <div className="ar-work">
          <div className="ar-head">
            <PageHeader
              back={{ href: '/annual-returns', label: 'Annual returns' }}
              title="Annual return"
            />
          </div>
        </div>
      }
    >
      <ReturnWorkspace id={id} />
    </Suspense>
  );
}

function ReturnWorkspace({ id }: { id: string }) {
  const { data: workspace } = useWorkspace();
  const params = useSearchParams();
  const from = params.get('from');
  const load = useLoad(
    () =>
      getJson<ReturnView>(`/api/annual-returns/${id}`).catch((e: unknown) => {
        if (e instanceof ApiError && (e.status === 404 || e.status === 403)) return UNAVAILABLE;
        throw e;
      }),
    [id],
  );
  const [step, setStep] = useState<Step>(() => stepFrom(params.get('step')));
  const [fix, setFix] = useState<FixTarget | null>(null);
  // An answer a fix link points at: focused once its step is on screen (QA3 C6).
  const [answer, setAnswer] = useState<string | null>(null);
  useEffect(() => {
    if (!answer) return;
    // The step's fields may take a moment to appear (a Dropdown mounts after its step): try a
    // few times, then give up quietly.
    let tries = 0;
    let timer = 0;
    const attempt = () => {
      const field = document.getElementById(`ar-answer-${answer}`);
      if (field) {
        // Reached by a click, but the person still needs to see which field it chose: the focus
        // ring shows as it would from the keyboard, until the field is left (QA4 F9).
        field.focus({ focusVisible: true } as FocusOptions);
        if (!field.matches(':focus-visible')) {
          field.dataset.focusShown = 'true';
          field.addEventListener('blur', () => delete field.dataset.focusShown, { once: true });
        }
        field.scrollIntoView({ block: 'center' });
        setAnswer(null);
      } else if (++tries < 20) timer = window.setTimeout(attempt, 50);
      else setAnswer(null);
    };
    timer = window.setTimeout(attempt, 0);
    return () => window.clearTimeout(timer);
  }, [answer, step, load.data]);
  const view = load.data && !('unavailable' in load.data) ? load.data : null;
  useDocumentTitle(view ? `Annual return ${view.record.calendarYear}, ${view.company.name}` : null);
  if (load.data && 'unavailable' in load.data)
    return (
      <div className="ar-work ar-unavailable">
        <RecordUnavailable kind="return" listHref="/annual-returns" listLabel="Annual returns" />
      </div>
    );
  // The page context lives in the back link; the header holds the title only.
  const fromCompany = from === 'company' && view;
  const back = fromCompany
    ? {
        href: `/companies/${view.company.id}?tab=returns`,
        label: `${view.company.name} annual returns`,
      }
    : { href: '/annual-returns', label: 'Annual returns' };
  const issues = view?.issues ?? [];
  const missingIn = (s: Step) => issues.some((i) => i.section === s);
  const index = STEPS.findIndex(([key]) => key === step);
  const go = async (next: Step) => {
    if (next === step) return true;
    if (!(await canLeaveEditing())) return false;
    setStep(next);
    replaceParams({ step: next === 'Filing' ? null : stepParam(next) });
    document.querySelector('.ar-content')?.scrollTo({ top: 0 });
    return true;
  };
  const openFix = async (target: FixTarget) => {
    if (target.kind !== 'answer') return setFix(target);
    const next = target.field.startsWith('joint:') ? 'E' : (ANSWER_STEP[target.field] ?? 'G');
    if (await go(next)) setAnswer(target.field);
  };
  return (
    <div className="ar-work">
      {view && workspace ? (
        <>
          <div className="ar-head">
            <PageHeader
              back={back}
              title={
                fromCompany
                  ? `Annual return ${view.record.calendarYear}`
                  : `Annual return ${view.record.calendarYear}, ${view.company.name}`
              }
              actions={
                <span className="muted">
                  {view.record.status}, saved {formatDate(view.record.updatedAt)}
                </span>
              }
            />
          </div>
          <div className="ar-body">
            <StepList
              ariaLabel="Steps"
              current={step}
              onSelect={(next) => void go(next as Step)}
              steps={STEPS.map(([key, label]) => ({
                id: key,
                label,
                missing: key !== 'Check' && missingIn(key),
              }))}
            />
            <section className="ar-content" aria-labelledby="ar-step-title">
              <h2 id="ar-step-title" className="ar-stephead">
                {STEPS[index][1]}
              </h2>
              {step === 'Check' ? null : (
                <StepIssues
                  issues={issues.filter((i) => i.section === step)}
                  companyId={view.company.id}
                  onFix={(target) => void openFix(target)}
                />
              )}
              <div className="ar-step">
                {step === 'Filing' ? (
                  <FilingStep view={view} onSaved={load.reload} />
                ) : step === 'A' ? (
                  <SectionA view={view} onChange={() => setFix({ kind: 'company', keys: [] })} />
                ) : step === 'B' ? (
                  <SectionB key={view.record.revision} view={view} onSaved={load.reload} />
                ) : step === 'C' ? (
                  <SectionC view={view} onSaved={load.reload} />
                ) : step === 'D' ? (
                  <SectionD view={view} />
                ) : step === 'E' ? (
                  <SectionE view={view} onSaved={load.reload} />
                ) : step === 'F' ? (
                  <SectionF view={view} />
                ) : step === 'G' ? (
                  <SectionG view={view} onSaved={load.reload} />
                ) : (
                  <CheckStep
                    view={view}
                    onFix={(target) => void openFix(target)}
                    onChanged={load.reload}
                  />
                )}
              </div>
            </section>
          </div>
          <div className="ar-bar">
            {index > 0 ? (
              <button type="button" onClick={() => void go(STEPS[index - 1][0])}>
                Back
              </button>
            ) : null}
            {index < STEPS.length - 1 ? (
              <button
                type="button"
                className="primary"
                onClick={() => void go(STEPS[index + 1][0])}
              >
                Continue
              </button>
            ) : null}
          </div>
          {fix ? (
            <FixPanel view={view} target={fix} onClose={() => setFix(null)} onSaved={load.reload} />
          ) : null}
        </>
      ) : (
        <div className="ar-head">
          <PageHeader back={back} title="Annual return" />
          <LoadLine
            className="ar-loading"
            loading={load.loading || !workspace}
            error={load.error}
            reload={() => void load.reload()}
            label="annual return"
          />
        </div>
      )}
    </div>
  );
}
