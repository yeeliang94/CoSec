import type { Locator } from '@playwright/test';

/**
 * Chooses an option in the app's shared Dropdown (a `combobox` button with a popover listbox), or
 * in a native `select` where one remains. `pick` is an option value, `{ label }` for its words, or
 * `{ index }` for the nth choice (0 is the first real choice; a Dropdown has no blank row).
 */
export async function choose(
  box: Locator,
  pick: string | { label: string } | { index: number },
): Promise<void> {
  const tag = await box.evaluate((element) => element.tagName);
  if (tag === 'SELECT') {
    if (typeof pick === 'string') await box.selectOption(pick);
    else if ('label' in pick) await box.selectOption({ label: pick.label });
    else {
      // A native select usually starts with a blank "Select…" row; skip it like a Dropdown does.
      const blank = await box.evaluate((element) =>
        (element as HTMLSelectElement).options[0]?.value === '' ? 1 : 0,
      );
      await box.selectOption({ index: pick.index + blank });
    }
    return;
  }
  await box.click();
  const listId = await box.getAttribute('aria-controls');
  const list = box.page().locator(`[id="${listId}"]`);
  const option =
    typeof pick === 'string'
      ? list.locator(`[role="option"][data-value="${pick}"]`)
      : 'label' in pick
        ? list.getByRole('option').filter({
            // The label alone: a muted note (an email beside a repeated name) is not part of it.
            has: box.page().locator('.dd-opt-label').getByText(pick.label, { exact: true }),
          })
        : list.getByRole('option').nth(pick.index);
  await option.click();
}

/** The words of a Dropdown's current choice (or a native select's chosen option). */
export async function chosen(box: Locator): Promise<string> {
  return box.evaluate((element) =>
    element instanceof HTMLSelectElement
      ? (element.selectedOptions[0]?.text ?? '')
      : (element.querySelector('.dd-label:not(.dd-placeholder)')?.textContent ?? ''),
  );
}

/** The value of a Dropdown's current choice (its option's `data-value`), or a native select's value. */
export async function chosenValue(box: Locator): Promise<string> {
  return box.evaluate((element) => {
    if (element instanceof HTMLSelectElement) return element.value;
    const list = document.getElementById(element.getAttribute('aria-controls') ?? '');
    return (
      list?.querySelector<HTMLElement>('[role="option"][aria-selected="true"]')?.dataset.value ?? ''
    );
  });
}
