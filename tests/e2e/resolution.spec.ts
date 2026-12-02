import { signIn as authenticate } from './sign-in';
import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { answerPrompt } from './prompt';
import { choose, chosen, chosenValue } from './dropdown';

// Fictional data only. Records created here are prefixed "E2E" so they can be identified;
// published template versions are immutable and cannot be removed afterwards.
test.describe.configure({ mode: 'serial' });

const stamp = Date.now().toString(36);
const clauseName = `E2E Fee approval ${stamp}`;
const caseTitle = `E2E Board resolution ${stamp}`;
const today = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kuala_Lumpur',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());
let clauseUrl = '';
let companyId = '';

async function as(page: Page, key: string) {
  const accounts = JSON.parse(await readFile('.local/accounts.json', 'utf8')) as {
    key: string;
    email: string;
    password: string;
  }[];
  await authenticate(
    page,
    accounts.find((account) => account.key === key)!,
  );
}

async function noOverflow(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 });
  await page.waitForTimeout(300);
  const size = await page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
  }));
  expect(size.scroll, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(size.viewport);
}

async function createQuestion(page: Page, label: string, type?: string) {
  // "New field" is a fold at the top of the field inspector.
  const newField = page.locator('.template-inspector .tb-new-field');
  await newField.evaluate((el) => el.setAttribute('open', ''));
  if (type)
    await choose(newField.getByRole('combobox', { name: 'Answer type', exact: true }), type);
  await newField.getByLabel('Question', { exact: true }).fill(label);
  await newField.getByRole('button', { name: 'Create and insert' }).click();
  await expect(
    page.locator('.template-canvas .field-chip', { hasText: label }).first(),
  ).toBeVisible();
}

async function insertExisting(page: Page, label: string) {
  const inspector = page.locator('.template-inspector');
  // The search shows only once the list is long enough to need it.
  const search = inspector.getByLabel('Find a field', { exact: true });
  if (await search.count()) await search.fill(label);
  await inspector.getByRole('button', { name: `Insert ${label}`, exact: true }).click();
}

// TODO(design-migration): /resolutions/companies/:id now redirects to the company's "Resolution
// settings" tab (src/components/company/resolution-settings.tsx), which has no `.citation-list`.
// The steps below need rewriting against that tab.
test('preparer company has the constitution citations the assemblies cite', async ({ page }) => {
  await as(page, 'executive');
  const workspace = await (await page.request.get('/api/workspace')).json();
  companyId = workspace.companies[0].id;
  await as(page, 'owner');
  await page.goto('/resolutions/companies/' + companyId);
  for (const label of ["Directors' authority", "Members' authority"]) {
    const entry = page.locator('.citation-list > li', { hasText: label }).first();
    await expect(entry.locator('h3')).toBeVisible();
    if (!(await entry.getByText('Not recorded').count())) continue;
    await entry.getByRole('button', { name: `Record ${label}` }).click();
    await entry.getByLabel('Citation').fill(`Fictional E2E article for ${label.toLowerCase()}`);
    await entry.getByLabel('Applies from').fill('2020-01-01');
    await entry.getByLabel('Reason and source').fill('Fictional E2E constitution');
    await entry.getByRole('button', { name: `Record ${label.toLowerCase()}` }).click();
    await expect(entry.getByText('Not recorded')).toHaveCount(0);
  }
});

test('author writes a clause with a bound value, reused question and two wordings', async ({
  page,
}) => {
  test.setTimeout(180000);
  await as(page, 'owner');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/templates');
  await page.getByRole('button', { name: 'New wording', exact: true }).click();
  const form = page.getByRole('dialog', { name: 'New wording', exact: true });
  await form.getByLabel('Name', { exact: true }).fill(clauseName);
  await choose(form.getByRole('combobox', { name: 'Category', exact: true }), 'Dividend');
  await form.getByRole('button', { name: 'Create wording', exact: true }).click();
  await page.waitForURL(/\/templates\/clauses\//);
  clauseUrl = new URL(page.url()).pathname;
  await expect(page.getByRole('heading', { name: clauseName })).toBeVisible();

  // Directors' written wording: one bound company name and two questions, one used twice.
  await page.getByRole('tab', { name: /Directors' written resolution/ }).click();
  const canvas = page.locator('.template-canvas .tiptap');
  await canvas.click();
  await page.keyboard.type('RESOLVED that ');
  await createQuestion(page, 'Company name');
  await page.keyboard.type(' approves a fee of ');
  await createQuestion(page, 'Fee amount', 'number');
  await page.keyboard.type(' with the note ');
  await createQuestion(page, 'Approval note', 'text');
  await page.keyboard.type('. The fee of ');
  await insertExisting(page, 'Fee amount');
  await page.keyboard.type(' is final. Payable: ');
  await createQuestion(page, 'Fees payable', 'boolean');
  await expect(canvas.locator('.field-chip', { hasText: 'Fee amount' })).toHaveCount(2);

  // Bind the company name to the company record instead of asking for it.
  await page.getByRole('button', { name: 'Edit Company name' }).click();
  const fieldEditor = page.locator('.field-editor');
  await choose(
    fieldEditor.getByRole('combobox', { name: 'Value comes from', exact: true }),
    'binding',
  );
  await expect
    .poll(() =>
      chosenValue(fieldEditor.getByRole('combobox', { name: 'Record value', exact: true })),
    )
    .toBe('company.name');

  // Members' written wording reuses the same question; it is still one field.
  await page.getByRole('tab', { name: /Members' written resolution/ }).click();
  await page.locator('.template-canvas .tiptap').click();
  await page.keyboard.type('The members note a fee of ');
  await insertExisting(page, 'Fee amount');
  await expect(page.locator('.template-inspector .tb-field-list > li')).toHaveCount(4);

  await page.getByLabel('Source or basis of wording').fill('Fictional E2E wording, not approved');
  await page.getByLabel('Effective date').fill(today);
  // TODO(design-migration): wording drafts now autosave (useDraftAutosave in template-page.tsx);
  // there is no "Save draft" button. Replace these two lines with a wait for the autosave to
  // finish (its saved status, or the draft on the server) before the reload below.
  await page.getByRole('button', { name: 'Save draft' }).click();
  await expect(page.locator('.save-bar [role=status]')).toHaveText('Draft saved');

  // Reopen: nothing is lost.
  await page.reload();
  await page.getByRole('tab', { name: /Directors' written resolution/ }).click();
  await expect(page.locator('.template-canvas .field-chip', { hasText: 'Fee amount' })).toHaveCount(
    2,
  );
  await expect(
    page.locator('.template-canvas .field-chip', { hasText: 'Company name' }),
  ).toHaveCount(1);
  await page.getByRole('tab', { name: /Members' written resolution/ }).click();
  await expect(page.locator('.template-canvas')).toContainText('The members note a fee of');
  await page.getByRole('button', { name: 'Edit Company name', exact: true }).click();
  await page.locator('.field-editor').getByText('Field references', { exact: true }).click();
  await expect(page.getByText(/From records: company\.name/)).toBeVisible();

  await noOverflow(page, 1440);
  await noOverflow(page, 1280);
  await page.setViewportSize({ width: 1440, height: 1000 });

  await page.getByRole('button', { name: 'Submit version 1 for review' }).click();
  await expect(page.locator('.lifecycle-state')).toContainText('Version 1, In review');
  await expect(page.getByText('Waiting for review by a different person.')).toBeVisible();
});

test('a different admin publishes the clause', async ({ page }) => {
  test.skip(!clauseUrl, 'Clause not created');
  // Templates are Admin-only; the second admin account publishes the owner's draft.
  await as(page, 'admin');
  await page.goto(clauseUrl);
  await page.getByRole('button', { name: 'Publish version 1' }).click();
  await expect(page.locator('.diff-summary')).toContainText('First version');
  await page.getByLabel('I have reviewed these changes and the sample preview').check();
  await page.getByRole('button', { name: 'Publish version 1' }).click();
  await expect(page.locator('.lifecycle-state')).toContainText('Version 1, Published');
});

test('preparer assembles, answers, previews and generates a Word document', async ({ page }) => {
  test.skip(!clauseUrl, 'Clause not published');
  test.setTimeout(180000);
  await as(page, 'executive');
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto('/resolutions');
  await page.getByRole('button', { name: 'New resolution' }).first().click();
  // New resolution is one drawer: company, kind, document type, layout and title together.
  const form = page.getByRole('dialog', { name: 'New resolution', exact: true });
  await choose(form.getByRole('combobox', { name: 'Company', exact: true }), companyId);
  await choose(form.getByRole('combobox', { name: 'Document type', exact: true }), {
    label: "Directors' written resolution",
  });
  const layout = form.getByRole('combobox', { name: 'Layout', exact: true });
  if (!/^Directors' written resolution, version /.test(await chosen(layout))) {
    // TODO(design-migration): pick the "Directors' written resolution" layout by its words
    // ("<name>, version <n>"); the version number is not known here.
    await choose(layout, { index: 0 });
  }
  await form.getByLabel('Title', { exact: true }).fill(caseTitle);
  await form.getByRole('button', { name: 'Create and start writing', exact: true }).click();
  await page.waitForURL(/\/resolutions\/[^/?]+(\?.*)?$/);
  await expect(page.getByRole('heading', { name: caseTitle })).toBeVisible();

  // The resolution is prepared in steps: Details, Wording, Answers, Signers, Finish.
  const steps = page.getByRole('list', { name: 'Steps', exact: true });
  const step = (name: string) => steps.getByRole('button', { name: new RegExp(`^${name}`) });
  await step('Wording').click();
  const selected = page.locator('.selected-clause-list > li');
  await page.getByRole('button', { name: 'Add wording', exact: true }).click();
  for (const name of [clauseName, 'Appointment of auditors', 'General business']) {
    // The search shows only once the library is long enough to need it.
    const search = page.getByLabel('Search wording', { exact: true });
    if (await search.count()) await search.fill(name);
    await page.getByRole('button', { name: `Add ${name}`, exact: true }).click();
    await expect(page.getByRole('button', { name: `${name} added`, exact: true })).toBeVisible();
  }
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  const names = () => selected.locator('.clause-meta .clause-name').allTextContents();
  const order = await names();
  expect(order.slice(-3)).toEqual([clauseName, 'Appointment of auditors', 'General business']);
  await page.getByRole('button', { name: 'Move General business up' }).click();
  await expect
    .poll(async () => (await names()).slice(-3))
    .toEqual([clauseName, 'General business', 'Appointment of auditors']);

  // Answers: the reused fee question is asked once; the bound company name is read only.
  await step('Answers').click();
  const questions = page.locator('.question-form');
  const ours = questions.locator('.question-section', { hasText: clauseName });
  await expect(ours.getByLabel(/Fee amount/)).toHaveCount(1);
  await expect(ours.locator('.bound-value', { hasText: 'Company name' })).toBeVisible();
  await expect(ours.getByLabel(/Fee amount/)).toHaveAttribute('inputmode', 'decimal');
  for (const input of await questions.locator('input:not([type]), input[type=text]').all())
    if (await input.isEditable())
      await input.fill(
        (await input.getAttribute('inputmode')) === 'decimal' ? '1500.00' : 'E2E answer',
      );
  for (const input of await questions.locator('input[type=date]').all())
    if (await input.isEditable()) await input.fill(today);
  for (const area of await questions.locator('textarea').all())
    if (await area.isEditable()) await area.fill('Fictional E2E business text.');
  // Choosing in "Add a person to …" adds that person at once; there is no Add button.
  for (const add of await questions.getByRole('combobox', { name: /^Add a person to / }).all())
    if (await add.isEnabled()) await choose(add, { index: 0 });
  await choose(questions.getByRole('combobox', { name: /Fees payable/ }), 'false');
  // TODO(design-migration): answers now autosave (no "Save answers" button). If the steps below
  // race the save, wait for the case's answers on the server here.

  // The preview is live now (no "Refresh preview" button).
  await expect(page.locator('.document-page')).toContainText('approves a fee of');
  await expect(page.locator('.document-page')).toContainText('Payable: No');
  await page.getByText('Preview details', { exact: true }).click();
  await expect(
    page.getByRole('definition').filter({ hasText: 'Final page breaks are set by Word' }),
  ).toBeVisible();

  // Word documents are on the Finish step; each version's link reads "Version 1".
  await step('Finish').click();
  await page.getByRole('button', { name: 'Generate Word document' }).click();
  const link = page.getByRole('link', { name: 'Version 1', exact: true });
  await expect(link).toBeVisible({ timeout: 45000 });
  const response = await page.request.get((await link.getAttribute('href'))!);
  expect(response.ok()).toBe(true);
  expect(response.headers()['content-type']).toContain(
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  );
  expect((await response.body()).length).toBeGreaterThan(1000);

  // Switch document type: each paragraph now uses its members' wording.
  // Once a layout is chosen, document type and layout sit in a fold on the Wording step.
  await step('Wording').click();
  const layoutChoice = page.locator('details.case-layout-choice');
  if (!(await layoutChoice.evaluate((element) => (element as HTMLDetailsElement).open)))
    await layoutChoice.locator('summary').click();
  await choose(page.getByRole('combobox', { name: 'Document type', exact: true }), {
    label: "Members' written resolution",
  });
  await page.getByRole('button', { name: 'Apply document type and layout' }).click();
  await expect(page.getByRole('button', { name: 'Apply document type and layout' })).toHaveCount(0);
  await expect(
    page.getByRole('region', { name: 'Wording', exact: true }).getByRole('alert'),
  ).toHaveCount(0);
  await expect(page.locator('.document-page')).toContainText('The members note a fee of');

  for (const name of ['Wording', 'Finish']) {
    await step(name).click();
    await noOverflow(page, 1440);
    await noOverflow(page, 1280);
    await page.setViewportSize({ width: 1440, height: 1000 });
  }

  // Hand-off: drafting pauses with the reviewer, who approves it.
  await step('Finish').click();
  await choose(page.getByRole('combobox', { name: 'Reviewer', exact: true }), {
    label: 'Daniel Tan',
  });
  await page.getByRole('button', { name: 'Send for review', exact: true }).click();
  await expect(page.getByText(/With Daniel Tan for review/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send for review', exact: true })).toHaveCount(0);
  // Without the ?section= part, so the reviewer's visit is a full page load.
  const url = page.url().split(/[?#]/)[0];
  await as(page, 'reviewer');
  await page.goto(url);
  // TODO(design-migration): the reviewer's view is now "Your review" (case-workspace.tsx
  // YourReview / case-documents.tsx); check the Approve control and the approved wording there.
  await page.getByRole('button', { name: 'Approve', exact: true }).click();
  await expect(page.getByText(/Approved by Daniel Tan/).first()).toBeVisible();
});

test('version-history links preserve a dirty draft when discard is cancelled', async ({ page }) => {
  test.skip(!clauseUrl, 'Clause not created');
  await as(page, 'owner');
  await page.goto(clauseUrl);
  await page.getByRole('button', { name: 'Create new version', exact: true }).click();
  await expect(page.locator('.lifecycle-state')).toContainText('Version 2, Draft');
  await page.getByRole('tab', { name: /Directors' written resolution/ }).click();
  const canvas = page.locator('.template-canvas .tiptap');
  await canvas.click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type(' Unsaved version-history regression.');
  await page.getByRole('link', { name: 'v1', exact: true }).click();
  await answerPrompt(page, false);
  await expect(page.locator('.lifecycle-state')).toContainText('Version 2, Draft');
  await expect(canvas).toContainText('Unsaved version-history regression.');
  await page.getByRole('link', { name: 'v1', exact: true }).click();
  await answerPrompt(page, true);
  await expect(page.locator('.lifecycle-state')).toContainText('Version 1, Published');
  await page.getByRole('link', { name: 'v2', exact: true }).click();
  await expect(page.locator('.lifecycle-state')).toContainText('Version 2, Draft');
  await expect(canvas).not.toContainText('Unsaved version-history regression.');
});
