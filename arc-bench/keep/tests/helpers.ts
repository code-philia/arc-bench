import { expect, test, type Locator, type Page } from '@playwright/test';
export { test, expect };
import { expectLightGreenSurface } from './visual';
type Scope = Page | Locator;
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function action(scope: Scope, name: string) {
  const named = { name, exact: true };
  return scope.getByRole('button', named).or(scope.getByRole('link', named))
    .or(scope.getByRole('menuitem', named)).or(scope.getByRole('tab', named))
    .or(scope.locator('a:not([href])[onclick]').filter({ hasText: new RegExp('^' + escape(name) + '$') }))
    .filter({ visible: true });
}

function innermost(candidates: Locator) {
  const visible = candidates.filter({ visible: true });
  return visible.filter({ hasNot: visible });
}

export function note(scope: Scope, title: string): Locator {
  if ('page' in scope) return note(scope.page(), title).and(scope.locator('*'));
  const named = { name: title, exact: true };
  return innermost(scope.getByRole('region', named).or(scope.getByRole('group', named))
    .or(scope.locator('article, li, tr, [role="article"], [role="listitem"], [role="row"]')
      .filter({ has: scope.getByText(title, { exact: true }).filter({ visible: true }) })));
}

export function section(page: Page, name: string) {
  const title = page.getByRole('heading', { name, exact: true })
    .or(page.getByText(name, { exact: true }).and(page.locator(':not(a,button,input,label,nav *,[role="navigation"] *)')));
  const ordinary = page.locator('section, aside, main, div, fieldset').filter({ has: title })
    .filter({ hasNot: page.locator('header,footer,nav,[role="navigation"]') });
  return innermost(page.getByRole('region', { name, exact: true })
    .or(page.getByRole('group', { name, exact: true }))
    .or(ordinary));
}

export function sidebar(page: Page) {
  const controls = (scope: Locator) => scope.filter({ has: action(page, 'Notes') }).filter({ has: action(page, 'Edit Labels') });
  const ordinary = controls(page.locator('aside, section, div, [role="complementary"]'))
    .filter({ has: action(page, 'Trash') })
    .filter({ hasNot: page.locator('main,article,header,footer,dialog,[role="main"],[role="dialog"]') })
    .filter({ hasNot: action(page, 'Take a note') });
  return innermost(page.getByRole('navigation', { name: 'Sidebar', exact: true })
    .or(controls(page.getByRole('navigation')))
    .or(ordinary));
}

export function sidebarAction(sidebar: Locator, name: string) {
  const item = action(sidebar, name);
  return name === 'Archived' ? item.or(action(sidebar, 'Archive')) : item;
}

export async function sidebarItemText(sidebar: Locator, name: string) {
  if (name !== 'Archived') return sidebar.getByText(name, { exact: true }).filter({ visible: true });
  const item = sidebarAction(sidebar, name);
  let owner = item.or(item.locator('*'));
  const labels = (await item.getAttribute('aria-labelledby'))?.trim().split(/\s+/).filter(Boolean) ?? [];
  for (const id of labels) {
    const label = sidebar.locator('[id=' + JSON.stringify(id) + ']');
    owner = owner.or(label).or(label.locator('*'));
  }
  return sidebar.getByText(/^(?:Archive|Archived)$/).and(owner).filter({ visible: true });
}

export function sidebarControl(page: Page) {
  return action(page, 'Toggle sidebar').or(action(page, 'Expand sidebar')).or(action(page, 'Collapse sidebar'));
}

export async function expectSidebarExpanded(page: Page, expanded: boolean) {
  const control = sidebarControl(page);
  await expect(control).toBeVisible();
  const expected = action(page, expanded ? 'Collapse sidebar' : 'Expand sidebar');
  const opposite = action(page, expanded ? 'Expand sidebar' : 'Collapse sidebar');
  await expect.poll(async () => {
    const values = await control.evaluateAll(elements => elements.map(el => el.getAttribute('aria-expanded')));
    if (values.length !== 1 || await opposite.count()) return false;
    return values[0] === String(expanded) || values[0] === null && await expected.count() === 1;
  }, { message: 'sidebar control must indicate its current expanded or collapsed state' }).toBe(true);
}

export function field(scope: Scope, name: string) {
  return scope.getByRole('textbox', { name, exact: true }).or(scope.getByLabel(name, { exact: true }))
    .or(scope.getByPlaceholder(name, { exact: true })).and(scope.locator('input, textarea, [contenteditable="true"]'))
    .filter({ visible: true });
}

export const searchField = (page: Page) => page.getByRole('searchbox', { name: 'Search', exact: true })
  .filter({ visible: true }).or(field(page, 'Search'));
export const toggle = (scope: Scope, name: string) => scope.getByRole('checkbox', { name, exact: true })
  .or(scope.getByRole('switch', { name, exact: true })).filter({ visible: true });

export function editor(page: Page) {
  const complete = (surface: Locator) => surface.filter({ has: field(page, 'Title') })
    .filter({ has: field(page, 'Content').or(page.getByPlaceholder('Take a note...', { exact: true }).and(page.locator('textarea')).filter({ visible: true })) })
    .filter({ has: action(page, 'Close') });
  const boundaries = 'form, dialog, [role="dialog"]';
  const semantic = complete(page.getByRole('dialog').or(page.locator('form:not(:is(dialog, [role="dialog"]) *)')));
  // Inline fallback cannot assemble an editor from controls in separate form or dialog boundaries.
  const inline = complete(page.locator(`:is(section, div, fieldset):not(${boundaries}):not(:is(${boundaries}) *)`)
    .filter({ hasNot: page.locator(boundaries + ', nav, header, footer, main').filter({ visible: true }) }));
  return semantic.filter({ visible: true }).or(innermost(inline));
}

export function panel(page: Page, name: string) {
  const names = name === 'Note labels' ? /^(?:Note labels|Labels|Select labels|Choose labels)$/i : name;
  return innermost(page.getByRole('dialog', { name: names, exact: true })
    .or(page.getByRole('form', { name: names, exact: true }))
    .or(page.locator('section, form, dialog, [role="dialog"]').filter({ has: page.getByRole('heading', { name: names, exact: true }) })));
}

export function notice(page: Page, name: string) {
  const surfaces = page.getByRole('status').or(page.getByRole('alert')).or(page.locator('[aria-live="polite"], [aria-live="assertive"]'));
  return innermost(surfaces.filter({ has: page.getByText(name, { exact: true }).filter({ visible: true }) })
    .or(surfaces.filter({ hasText: new RegExp('^' + escape(name) + '(?:\\s*(?:Undo|Dismiss notification))*$') })
      .filter({ hasNot: page.getByText(name, { exact: true }).filter({ visible: false }) })));
}

export function noteAction(page: Page, title: string, name: string) {
  const owner = note(page, title);
  const command = action(owner, name + ' ' + title).or(action(owner, name));
  if (name !== 'Pin' && name !== 'Unpin') return command;
  return command.or(owner.getByRole('checkbox', { name: /^Pin(?: note)?$/, checked: name === 'Unpin' }));
}

export async function expectPinAction(page: Page, title: string, pinned: boolean) {
  const command = noteAction(page, title, pinned ? 'Unpin' : 'Pin');
  await expect(command).toBeVisible();
  await expect(noteAction(page, title, pinned ? 'Pin' : 'Unpin')).toHaveCount(0);
  // The complementary command conveys the state; reject an explicit contradictory state.
  await expect.poll(async () => {
    const value = await command.getAttribute('aria-pressed');
    return value === null || value === String(pinned);
  }, { message: 'pin state disagrees with the note action' }).toBe(true);
}

export async function expectCurrent(page: Page, name: string) {
  const entry = action(sidebar(page), name);
  await expect(entry).toBeVisible();
  await expect.poll(() => entry.evaluate(el => ['page', 'true'].includes(el.getAttribute('aria-current') ?? '')
    || el.getAttribute('aria-selected') === 'true' || el.getAttribute('aria-pressed') === 'true')).toBe(true);
}

export async function openHome(page: Page) {
  await page.goto('/');
  await expect(action(page, 'Take a note')).toBeVisible();
}
export async function navigate(page: Page, name: string) {
  await sidebarAction(sidebar(page), name).click();
}
export async function beginNote(page: Page) {
  await action(page, 'Take a note').click();
  await expect(editor(page)).toBeVisible();
}
export async function createNote(page: Page, title: string, content: string,
  options: { pinned?: boolean; labels?: string[]; green?: boolean } = {}) {
  await beginNote(page);
  await field(editor(page), 'Title').fill(title);
  await noteContent(page).fill(content);
  if (options.pinned) {
    const pin = toggle(editor(page), 'Pin note');
    if (await pin.count()) await pin.check();
    else await action(editor(page), 'Pin note').click();
  }
  if (options.green) {
    await action(editor(page), 'Background color').click();
    await chooseGreen(page);
  }
  if (options.labels) {
    await action(editor(page), 'Change labels').click();
    await chooseLabels(page, options.labels);
  }
  await closeEditor(page);
  await expectNote(page, title, content);
}
export function noteContent(page: Page) {
  const surface = editor(page);
  return field(surface, 'Content').or(surface.getByPlaceholder('Take a note...', { exact: true })
    .and(surface.locator('textarea')).filter({ visible: true }));
}

export async function closeEditor(page: Page) {
  const original = await editor(page).elementHandle();
  if (!original) throw new Error('The note editor disappeared before closing');
  try {
    await action(editor(page), 'Close').click();
    await expect.poll(() => original.isVisible()).toBe(false);
    await expect(editor(page)).toHaveCount(0);
  } finally {
    await original.dispose();
  }
}

export async function expectFieldValue(control: Locator, value: string) {
  await expect.poll(() => control.evaluate(el => el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement
    ? el.value : (el as HTMLElement).innerText)).toBe(value);
}

export async function expectNote(scope: Scope, title: string, content?: string) {
  const record = note(scope, title);
  await expect(record).toHaveCount(1);
  await expect(record).toBeVisible();
  await expect.poll(() => record.getByText(title, { exact: true }).filter({ visible: true }).count()).toBeGreaterThan(0);
  if (content !== undefined) {
    await expect.poll(() => record.getByText(content, { exact: true }).filter({ visible: true }).count()).toBeGreaterThan(0);
    if (content.includes('\n')) await expect.poll(() => record.innerText()).toContain(content);
  }
}

export async function openNote(page: Page, title: string) {
  const record = note(page, title);
  await expect(record).toHaveCount(1);
  await record.hover();
  const opening = noteAction(page, title, 'Open').or(action(record, title));
  if (await opening.count()) await opening.click();
  else await record.click();
  await expect(editor(page)).toBeVisible();
}

export async function chooseGreen(page: Page) {
  await action(page, 'Light green').or(page.getByRole('radio', { name: 'Light green', exact: true }))
    .or(page.getByRole('option', { name: 'Light green', exact: true })).filter({ visible: true }).click();
}

async function descriptions(scope: Locator): Promise<string> {
  return scope.evaluateAll(elements => elements.filter(el => el.checkVisibility()).map(el =>
    [el.getAttribute('aria-description'), ...(el.getAttribute('aria-describedby') ?? '').split(/\s+/)
      .filter(Boolean).map(id => document.getElementById(id)?.textContent)].filter(Boolean).join(' ')).join('\n'));
}

// Accept state exposed on a control, an associated description, or selected palette option.
export async function expectGreen(page: Page, title: string) {
  const record = note(page, title);
  await expectLightGreenSurface(record);
  await record.hover();
  const control = record.getByRole('button', { name: /Background color/i })
    .or(record.getByRole('link', { name: /Background color/i }))
    .or(record.getByRole('menuitem', { name: /Background color/i })).filter({ visible: true });
  await expect(control).toHaveCount(1);
  const identifiesGreen = async () => /Light green/i.test((await control.ariaSnapshot()) + ' ' + await descriptions(control));
  if (await identifiesGreen()) return;
  await control.click();
  const choice = action(page, 'Light green').or(page.getByRole('radio', { name: 'Light green', exact: true }))
    .or(page.getByRole('option', { name: 'Light green', exact: true })).filter({ visible: true });
  await expect(choice).toHaveCount(1);
  await expect.poll(async () => /Light green/i.test((await control.ariaSnapshot()) + ' ' + await descriptions(control))
    || await choice.evaluate(el => ['aria-checked', 'aria-selected', 'aria-pressed'].some(attr => el.getAttribute(attr) === 'true')
      || el instanceof HTMLInputElement && el.checked
      || el instanceof HTMLOptionElement && el.selected)
    || /(?:selected|checked|current)/i.test((await choice.innerText()) + ' ' + await descriptions(choice)),
  { message: 'the color control or its palette identifies Light green as selected' }).toBe(true);
  await page.keyboard.press('Escape');
}

export async function expectLayout(page: Page, layout: 'Grid view' | 'List view') {
  // The state need not live in the Notes region's description. Read the accessible
  // tree so status text, pressed buttons, labels and descriptions are all accepted.
  await expect.poll(async () => {
    const snapshot = await page.locator('body').ariaSnapshot() + '\n' + await descriptions(page.locator('[aria-description],[aria-describedby]'));
    const current = layout.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const opposite = layout === 'Grid view' ? 'List view' : 'Grid view';
    return snapshot.split('\n').some(line => {
      if (!new RegExp(current, 'i').test(line)) return false;
      if (/\[(?:pressed|selected|checked)(?:=true)?\]/i.test(line)) return true;
      if (new RegExp(`(?:button|link|menuitem|tab).*${current}`, 'i').test(line)) return false;
      return !new RegExp(opposite, 'i').test(line);
    });
  }, { message: `the current ${layout} is exposed to assistive technology` }).toBe(true);
}

export async function expectHighlighted(page: Page, title: string, text: string, keyword: string) {
  const host = note(page, title).getByText(text, { exact: true }).filter({ visible: true });
  await expect(host).toHaveCount(1);
  await expect.poll(() => host.evaluate((root, { text, keyword }) => {
    // Compare painted text styles at character positions rather than prescribing
    // wrapper tags. CSS Custom Highlight ranges are checked in the same offsets.
    const renderedStyle = (element: Element) => {
      const style = getComputedStyle(element);
      let background = style.backgroundColor, ancestor = element.parentElement;
      while ((background === 'rgba(0, 0, 0, 0)' || background === 'transparent') && ancestor) {
        background = getComputedStyle(ancestor).backgroundColor; ancestor = ancestor.parentElement;
      }
      return [style.color, background, style.fontWeight, style.fontStyle,
        style.textDecorationLine, style.textDecorationColor, style.textShadow].join('|');
    };
    const baseline = renderedStyle(root);
    const nodes: { node: Text; start: number; end: number }[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node: Node | null, length = 0;
    while ((node = walker.nextNode())) {
      nodes.push({ node: node as Text, start: length, end: length + node.textContent!.length });
      length += node.textContent!.length;
    }
    const actualText = nodes.map(item => item.node.data).join('');
    if (actualText !== text) return false;
    const expected = new Array(length).fill(false), painted = new Array(length).fill(false);
    const lower = text.toLowerCase(), query = keyword.toLowerCase();
    for (let start = lower.indexOf(query); start >= 0; start = lower.indexOf(query, start + query.length))
      expected.fill(true, start, start + query.length);
    for (const item of nodes) {
      let element = item.node.parentElement;
      while (element && element !== root) {
        if (element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
          && renderedStyle(element) !== baseline) {
          painted.fill(true, item.start, item.end); break;
        }
        element = element.parentElement;
      }
    }
    const registry = (CSS as unknown as { highlights?: Map<string, Iterable<Range>> }).highlights;
    if (registry) for (const [name, ranges] of registry) {
      for (const range of ranges) for (const item of nodes) for (let offset = 0; offset < item.node.length; offset++) {
        if (range.comparePoint(item.node, offset) !== 0 || range.comparePoint(item.node, offset + 1) !== 0) continue;
        const probe = document.createRange();
        probe.setStart(item.node, offset); probe.setEnd(item.node, offset + 1);
        if (probe.compareBoundaryPoints(Range.START_TO_START, range) < 0
          || probe.compareBoundaryPoints(Range.END_TO_END, range) > 0) continue;
        const style = getComputedStyle(item.node.parentElement!, `::highlight(${name})`);
        const parent = getComputedStyle(item.node.parentElement!);
        const distinct = ['color', 'backgroundColor', 'textDecorationLine', 'textShadow'].some(key => {
          const value = style[key as keyof CSSStyleDeclaration];
          return typeof value === 'string' && value !== '' && value !== 'none'
            && value !== 'transparent' && value !== 'rgba(0, 0, 0, 0)'
            && value !== parent[key as keyof CSSStyleDeclaration];
        });
        if (distinct) painted[item.start + offset] = true;
      }
    }
    return expected.some(Boolean) && expected.every((value, index) => value === painted[index]);
  }, { text, keyword }), { message: 'only matching text is visibly highlighted, independent of markup' }).toBe(true);
}

// Capture business identities while Trash is populated; empty-state wrappers are
// not notes, and an empty collection is allowed to disappear completely.
export async function deletedNoteTitles(page: Page): Promise<string[]> {
  const collection = section(page, 'Deleted notes');
  const candidates = collection.locator('article, li, tr:has(td), [role="region"], [role="group"], [role="listitem"], [role="row"]')
    .filter({ visible: true });
  const titles = await candidates.evaluateAll(elements => elements.flatMap(el => {
    const name = el.getAttribute('aria-label');
    const heading = el.querySelector('h1,h2,h3,h4,h5,h6,[role="heading"]');
    const open = Array.from(el.querySelectorAll('button,[role="button"]')).find(button => /^Open /i.test(button.getAttribute('aria-label') ?? ''));
    const firstText = Array.from(el.childNodes).map(node => node.textContent?.trim()).find(Boolean);
    const title = name || heading?.textContent?.trim() || open?.getAttribute('aria-label')?.replace(/^Open /i, '') || firstText;
    return title ? [title] : [];
  }));
  const result: string[] = [];
  for (const title of new Set(titles)) if (await note(page, title).count()) result.push(title);
  return result;
}

export async function expectNotesAbsent(page: Page, titles: string[]) {
  for (const title of titles) await expect(note(page, title)).toBeHidden();
}
export async function more(page: Page, title: string) {
  await note(page, title).hover();
  const button = noteAction(page, title, 'More options');
  await button.focus();
  await expect(button).toBeFocused();
  await button.press('Enter');
}
export async function deleteNote(page: Page, title: string) {
  await more(page, title);
  await action(page, 'Delete Note').click();
  await expect(note(page, title)).toBeHidden();
  await expect(notice(page, 'Note deleted')).toBeVisible();
}
export async function archiveNote(page: Page, title: string) {
  await note(page, title).hover();
  await noteAction(page, title, 'Archive').click();
  await expect(note(page, title)).toBeHidden();
  await expect(notice(page, 'Note archived')).toBeVisible();
}
export async function labelManager(page: Page) {
  await navigate(page, 'Edit Labels');
  const dialog = panel(page, 'Edit Labels');
  await expect(dialog).toBeVisible();
  return dialog;
}
export async function createLabel(page: Page, label: string) {
  const dialog = await labelManager(page);
  await field(dialog, 'New label').fill(label);
  await action(dialog, 'Create label').click();
  await labelField(dialog, label);
  await action(dialog, 'Done').click();
  await expect(dialog).toBeHidden();
  await expect(action(sidebar(page), label)).toBeVisible();
}

export async function labelField(dialog: Locator, value: string, previousName = value) {
  const candidates = field(dialog, 'Label name').or(field(dialog, 'Label name ' + value))
    .or(field(dialog, 'Label name ' + previousName)).and(dialog.locator('input, textarea'));
  let positions: number[] = [];
  await expect.poll(async () => {
    positions = await candidates.evaluateAll((elements, name) => elements.flatMap((el, i) =>
      (el as HTMLInputElement).value === name ? [i] : []), value);
    return positions.length;
  }, { message: 'one editable row carries the exact saved label name' }).toBe(1);
  const match = candidates.nth(positions[0]);
  await expect(match).toHaveValue(value);
  return match;
}

export async function labelCommand(dialog: Locator, command: 'Save label' | 'Delete label', original: string, value = original) {
  const field = await labelField(dialog, value, original);
  const named = action(dialog, command + ' ' + original).or(action(dialog, command + ' ' + value));
  if (await named.count()) return named;
  // Walk outward from the identified field, accepting any container tag. A
  // generic action is safe only while that owner contains a single label field.
  const owners = field.locator('xpath=ancestor::*').and(dialog.locator('*'));
  for (let index = await owners.count() - 1; index >= 0; index--) {
    const owner = owners.nth(index);
    if (await owner.locator('input,textarea').filter({ visible: true }).count() !== 1) continue;
    const generic = action(owner, command);
    if (await generic.count() === 1) return generic;
  }
  return named;
}
export async function chooseLabels(page: Page, labels: string[], checked = true) {
  const dialog = panel(page, 'Note labels');
  await expect(dialog).toBeVisible();
  for (const label of labels) {
    const control = toggle(dialog, label).or(dialog.getByRole('option', { name: label, exact: true }))
      .or(dialog.getByRole('button', { name: label, exact: true }).and(dialog.locator('[aria-pressed]'))).filter({ visible: true });
    await expect(control).toHaveCount(1);
    const selected = async () => control.evaluate(element => {
      if (element instanceof HTMLInputElement) return element.checked;
      const value = element.getAttribute('aria-checked') ?? element.getAttribute('aria-selected') ?? element.getAttribute('aria-pressed');
      return value === 'true' ? true : value === 'false' ? false : null;
    });
    expect(await selected(), 'The label option exposes its selected state').not.toBeNull();
    if (await selected() !== checked) await control.click();
    await expect.poll(selected).toBe(checked);
  }
  await action(dialog, 'Done').click();
  await expect(dialog).toBeHidden();
}
export async function assignLabels(page: Page, title: string, labels: string[], checked = true) {
  await more(page, title);
  await action(page, 'Change labels').click();
  await chooseLabels(page, labels, checked);
}
export async function settingsDialog(page: Page) {
  await action(page, 'Settings menu').click();
  await action(page, 'Settings').click();
  const dialog = panel(page, 'Settings');
  await expect(dialog).toBeVisible();
  return dialog;
}

export async function bounds(surface: Locator) {
  await expect(surface).toBeVisible();
  const box = await surface.boundingBox();
  if (!box) throw new Error('Visible note has no rendered bounds');
  return box;
}
