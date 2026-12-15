import { expect, test, type Locator, type Page } from '@playwright/test';

const grid = (page: Page) => page.getByRole('grid', { name: 'Orders' });
const header = (page: Page, name: string) =>
  grid(page).getByRole('columnheader', { name, exact: true });
const cell = (page: Page, row: number, col: number) =>
  grid(page).locator(`[data-rs-row="${row}"][data-rs-col="${col}"]`);
const focused = (locator: Locator) => expect(locator).toHaveAttribute('data-focused', 'true');

test.beforeEach(async ({ page }) => {
  await page.goto('./');
  await expect(grid(page)).toBeVisible();
});

test('renders 100k rows but only a viewport of DOM rows', async ({ page }) => {
  await expect(grid(page)).toHaveAttribute('aria-rowcount', String(100_000 + 2));
  const domRows = await grid(page).locator('.rs-body > [role="row"]').count();
  expect(domRows).toBeGreaterThan(10);
  expect(domRows).toBeLessThan(60);
});

test('scrolls to the end of 100k rows', async ({ page }) => {
  await grid(page).evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
  await expect(grid(page).getByText('ORD-0100000')).toBeVisible();
});

test('sorts by clicking a header and shows aria-sort', async ({ page }) => {
  await header(page, 'Qty').getByRole('button').click();
  await expect(header(page, 'Qty')).toHaveAttribute('aria-sort', 'ascending');
  await expect(cell(page, 0, 8)).toHaveText('1');
  await header(page, 'Qty').getByRole('button').click();
  await expect(header(page, 'Qty')).toHaveAttribute('aria-sort', 'descending');
  await expect(cell(page, 0, 8)).toHaveText('20');
});

test('filters with number expressions and option lists', async ({ page }) => {
  await page.getByLabel('Filter Qty').fill('>19');
  await page.getByLabel('Filter Status').selectOption('Refunded');
  const rowcount = Number(await grid(page).getAttribute('aria-rowcount'));
  expect(rowcount).toBeGreaterThan(2);
  expect(rowcount).toBeLessThan(3_000);
  for (let r = 0; r < 5; r++) {
    await expect(cell(page, r, 8)).toHaveText('20');
    await expect(cell(page, r, 7)).toHaveText('Refunded');
  }
});

test('flags an invalid filter instead of hiding every row', async ({ page }) => {
  await page.getByLabel('Filter Qty').fill('>>');
  await expect(page.getByLabel('Filter Qty')).toHaveAttribute('aria-invalid', 'true');
  await expect(grid(page)).toHaveAttribute('aria-rowcount', String(100_002));
});

test('navigates with the keyboard and keeps the focused cell visible', async ({ page }) => {
  await cell(page, 0, 2).click();
  await focused(cell(page, 0, 2));
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  await focused(cell(page, 1, 3));
  await expect(cell(page, 1, 3)).toBeFocused();

  await page.keyboard.press('Control+End');
  await expect(grid(page).getByText('ORD-0100000')).toBeVisible();
  await page.keyboard.press('Control+Home');
  await expect(cell(page, 0, 0)).toBeFocused();
});

test('selects rows with click, Shift+click and the header checkbox', async ({ page }) => {
  await cell(page, 0, 2).click();
  await cell(page, 4, 2).click({ modifiers: ['Shift'] });
  await expect(grid(page).locator('[role="row"][aria-selected="true"]')).toHaveCount(5);

  await page.getByRole('checkbox', { name: 'Select all rows' }).check();
  await expect(page.getByText('100,000 selected')).toBeVisible();
  await page.getByRole('button', { name: 'Clear selection' }).click();
  await expect(grid(page).locator('[role="row"][aria-selected="true"]')).toHaveCount(0);
});

test('edits a cell with validation, then saves', async ({ page }) => {
  const qty = cell(page, 0, 8);
  await qty.dblclick();
  const editor = grid(page).getByRole('textbox', { name: 'Edit Qty' });
  await editor.fill('5000');
  await editor.press('Enter');
  await expect(grid(page).getByRole('alert')).toHaveText('Whole number from 1 to 1000');

  await editor.fill('42');
  await editor.press('Enter');
  await expect(editor).toBeHidden();
  await expect(qty).toHaveText('42');
  await focused(cell(page, 1, 8));
});

test('starts editing by typing and cancels with Escape', async ({ page }) => {
  const customer = cell(page, 0, 2);
  const original = await customer.innerText();
  await customer.click();
  await page.keyboard.type('Z');
  await expect(grid(page).getByRole('textbox', { name: 'Edit Customer' })).toHaveValue('Z');
  await page.keyboard.press('Escape');
  await expect(customer).toHaveText(original);
});

test('groups rows with aggregates and expands/collapses them', async ({ page }) => {
  await page.getByLabel('Group by').selectOption('Region');
  const groupRows = grid(page).locator('.rs-group-row');
  await expect(groupRows.first()).toContainText('Africa');
  await expect(grid(page).getByRole('columnheader', { name: 'Region' }).first()).toBeVisible();

  await page.getByRole('button', { name: 'Collapse all' }).click();
  await expect(groupRows).toHaveCount(5);
  await page.getByRole('button', { name: 'Expand Europe' }).click();
  await expect(page.getByRole('button', { name: 'Collapse Europe' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
});

test('keeps pinned columns in place while scrolling horizontally', async ({ page }) => {
  const pinnedLeft = await header(page, 'Order').boundingBox();
  await grid(page).evaluate((el) => el.scrollTo({ left: 2000 }));
  await expect(header(page, 'Sales rep')).toBeVisible();
  expect((await header(page, 'Order').boundingBox())?.x).toBe(pinnedLeft?.x);
  await expect(header(page, 'Orders')).toBeVisible(); // pinned right
});

test('resizes a column by dragging its header edge', async ({ page }) => {
  const before = (await header(page, 'Customer').boundingBox())!;
  const handle = header(page, 'Customer').locator('[data-rs-action="resize"]');
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 80, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  const after = (await header(page, 'Customer').boundingBox())!;
  expect(after.width).toBeGreaterThan(before.width + 60);
});

test('scrolling stays smooth: no long frames while flinging through 100k rows', async ({
  page,
}) => {
  const frames = await grid(page).evaluate(async (el) => {
    const durations: number[] = [];
    let last = performance.now();
    for (let i = 0; i < 120; i++) {
      el.scrollTop += 900;
      await new Promise(requestAnimationFrame);
      const now = performance.now();
      durations.push(now - last);
      last = now;
    }
    return durations.sort((a, b) => a - b);
  });
  const p95 = frames[Math.floor(frames.length * 0.95)]!;
  console.log(`scroll frame p95: ${p95.toFixed(1)} ms`);
  expect(p95).toBeLessThan(50);
});
