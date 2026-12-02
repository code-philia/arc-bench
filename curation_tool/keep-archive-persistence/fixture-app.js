let { route, mode, data } = window.initial;
let view = route === '/archived' ? 'archived' : 'notes', undoState;
const main = document.getElementById('main'), overlay = document.getElementById('overlay'), notice = document.getElementById('notice');
const escape = value => String(value).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const action = async input => (await fetch('/action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) })).json();
function render() {
  const archived = view === 'archived';
  main.innerHTML = `<section aria-label="${archived ? 'Archived notes' : 'Other notes'}"><h1>${archived ? 'Archived notes' : 'Other notes'}</h1>`
    + Object.entries(data).filter(([,note]) => note.archived === archived).map(([id,note]) =>
      `<article><h2>${escape(note.title)}</h2><p>${escape(note.body)}</p><button aria-label="${archived ? 'Unarchive' : 'Archive'} ${escape(note.title)}" onclick="transition('${id}','${archived ? 'unarchive' : 'archive'}')">${archived ? 'Unarchive' : 'Archive'}</button></article>`).join('') + '</section>';
}
function navigate(destination) { view = destination; history.pushState({}, '', '/'+destination); render(); }
function editor() {
  overlay.innerHTML = '<form><label>Title<input name="title"></label><label>Content<textarea name="body"></textarea></label><button type="button" id="close">Close</button></form>';
  document.getElementById('close').onclick = async () => {
    const note = Object.fromEntries(new FormData(overlay.querySelector('form')));
    const saved = await action({ action: 'create', note });
    data[saved.id] = { ...note, archived: false };
    overlay.innerHTML = ''; render();
  };
}
async function transition(id, operation) {
  const note = structuredClone(data[id]);
  await action({ action: operation, id, note });
  if (operation === 'archive') {
    undoState = { id, note };
    if (mode !== 'visible-bad-archive') data[id].archived = true;
    notice.innerHTML = '<div role="status"><span>Note archived</span><button onclick="undo()">Undo</button></div>';
  } else data[id].archived = false;
  render();
}
async function undo() {
  await action({ action: 'undo', ...undoState });
  data[undoState.id] = { ...undoState.note, archived: false };
  notice.innerHTML = '<div role="status"><span>Action undone</span></div>';
  render();
}
render();
