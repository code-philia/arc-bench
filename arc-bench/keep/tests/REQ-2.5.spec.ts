// requirement: REQ-2.5
import { test, expect, action, note, section, panel, openHome, navigate, createNote, deleteNote, expectNote, deletedNoteTitles, expectNotesAbsent } from './helpers';
import { noteInput } from './fixtures/data';

test('REQ-2.5: Keep a deleted note in Trash after reload', async ({ page }) => {
  const input = noteInput();
  await openHome(page);
  const title = input.name('Trash persistence');
  await createNote(page, title, input.body('Deleted content survives reload'));
  await deleteNote(page, title);
  await navigate(page, 'Trash');
  await page.reload();
  await expectNote(section(page, 'Deleted notes'), title, input.body('Deleted content survives reload'));
  await navigate(page, 'Notes');
  await expect(note(page, title)).toBeHidden();
});

test('REQ-2.5: Show deleted notes separately', async ({ page }) => {
  const input = noteInput();
  await openHome(page);
  const deleted = input.name('Delete me 2.3.3');
  const active = input.name('Movie list');
  await createNote(page, deleted, input.body('Recently deleted content'));
  await createNote(page, active, input.body('Active control content'));
  await deleteNote(page, deleted);
  await navigate(page, 'Trash');
  await expectNote(section(page, 'Deleted notes'), deleted, input.body('Recently deleted content'));
  await expect(note(page, active)).toBeHidden();
});

test('REQ-2.5: Empty Trash without deleting active notes', async ({ page }) => {
  const input = noteInput();
  await openHome(page);
  const deletedA = input.name('Empty trash A');
  const deletedB = input.name('Empty trash B');
  const active = input.name('Active control');
  await createNote(page, deletedA, input.body('Discard A'));
  await createNote(page, deletedB, input.body('Discard B'));
  await createNote(page, active, input.body('Keep active content'));
  await deleteNote(page, deletedA);
  await deleteNote(page, deletedB);
  await navigate(page, 'Trash');
  await expectNote(page, deletedA, input.body('Discard A'));
  await expectNote(page, deletedB, input.body('Discard B'));
  const deletedTitles = [...new Set([deletedA, deletedB, ...await deletedNoteTitles(page)])];
  await action(page, 'Empty Trash').click();
  // Confirmation is explicitly optional; observe either public outcome.
  const confirmation = panel(page, 'Empty Trash');
  await expect.poll(async () => await confirmation.isVisible()
    || (await Promise.all(deletedTitles.map(title => note(page, title).isVisible()))).every(visible => !visible)).toBe(true);
  if (await confirmation.isVisible()) await action(confirmation, 'Empty Trash').click();
  await expectNotesAbsent(page, deletedTitles);
  await page.reload();
  await expectNotesAbsent(page, deletedTitles);
  await navigate(page, 'Notes');
  await expectNote(page, active, input.body('Keep active content'));
  await expect(note(page, deletedA)).toBeHidden();
  await expect(note(page, deletedB)).toBeHidden();
});
