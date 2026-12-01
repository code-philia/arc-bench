'use strict';

const page = document.querySelector('#page');
const breadcrumbs = document.querySelector('#breadcrumbs');
const catalogLink = document.querySelector('#catalog-link');
const counts = new Map();
let catalog;
let workspace;
let routeVersion = 0;

function tag(name, attributes = {}, ...children) {
  const element = document.createElement(name);
  for (const [key, value] of Object.entries(attributes)) {
    if (value === undefined || value === null || value === false) continue;
    if (key.startsWith('on')) element.addEventListener(key.slice(2), value);
    else element.setAttribute(key, value === true ? '' : value);
  }
  element.append(...children.filter(child => child !== undefined && child !== null));
  return element;
}

function button(label, className, onClick) {
  return tag('button', { type: 'button', class: `button ${className}`, onclick: onClick }, label);
}

function external(label, href, className = '') {
  return tag('a', { href, class: className, target: '_blank', rel: 'noopener noreferrer' }, label);
}

function text(className, value) {
  return tag('p', { class: className }, value);
}

function appHash(appId, requirementId) {
  return `#app/${encodeURIComponent(appId)}${requirementId ? `/${encodeURIComponent(requirementId)}` : ''}`;
}

function appApi(appId, suffix = '') {
  return `/api/apps/${encodeURIComponent(appId)}${suffix}`;
}

async function api(url, payload) {
  const response = await fetch(url, payload === undefined ? {} : {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}

function discover(appId) {
  if (!counts.has(appId)) {
    const pending = api(appApi(appId, '/tests')).catch(error => {
      counts.delete(appId);
      throw error;
    });
    counts.set(appId, pending);
  }
  return counts.get(appId);
}

function renderCatalog() {
  document.title = 'ARC-Bench · Applications';
  const metrics = tag('dl', { class: 'catalog-metrics' },
    ...[
      [catalog.apps.length, 'Applications'],
      [catalog.apps.reduce((total, app) => total + app.scenarios, 0), 'Scenarios'],
    ].map(([value, label]) => tag('div', {}, tag('dt', {}, label), tag('dd', {}, String(value)))));
  const testLabels = new Map();
  const grid = tag('div', { class: 'catalog-grid' }, ...catalog.apps.map(app => {
    const testCount = tag('span', {}, 'Counting tests…');
    testLabels.set(app.id, testCount);
    return tag('a', { class: 'app-card', href: appHash(app.id) },
      tag('div', { class: 'card-image' },
        app.coverUrl ? tag('img', { src: app.coverUrl, alt: '', loading: 'lazy' }) : null,
        tag('span', { class: 'image-label' }, app.coverUrl ? 'Reference image' : 'Requirements')),
      tag('div', { class: 'card-body' },
        tag('h3', {}, app.name), text('card-title', app.title),
        tag('div', { class: 'card-stats' }, tag('span', {}, `${app.scenarios} scenarios`), testCount)));
  }));
  page.replaceChildren(
    tag('section', { class: 'catalog-intro' },
      tag('div', {},
        tag('h1', {}, 'Application benchmarks'),
        text('lede', external('https://github.com/code-philia/arc-bench.git', 'https://github.com/code-philia/arc-bench.git'))),
      metrics),
    ...catalog.errors.map(error => text('notice error', error)),
    tag('section', { 'aria-labelledby': 'apps-heading' },
      tag('h2', { id: 'apps-heading', class: 'section-title' }, 'Choose an application'), grid));
  page.className = 'page catalog';

  async function fillCounts() {
    for (const [appId, label] of testLabels) {
      if (!label.isConnected) return;
      try {
        const tests = await discover(appId);
        label.textContent = `${tests.length} tests`;
      } catch {
        label.textContent = 'Test discovery failed';
      }
    }
  }
  void fillCounts();
}

function targetUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function active(run) {
  return run?.status === 'running' || run?.status === 'stopping';
}

function statusLabel(status) {
  return {
    running: 'Running', stopping: 'Stopping', passed: 'Passed', failed: 'Failed', skipped: 'Skipped',
    pending: 'Not run', interrupted: 'Interrupted', cancelled: 'Stopped', error: 'Setup error',
  }[status] ?? status;
}

function badge(status) {
  return tag('span', { class: `status status-${status}` }, statusLabel(status));
}

function setNode(view, id) {
  view.selected = view.nodes.get(id) ?? view.app.root;
  for (let node = view.selected; view.parents.has(node.id);) {
    node = view.parents.get(node.id);
    view.expanded.add(node.id);
  }
  view.focusTest = null;
  renderTree(view);
  renderDetail(view);
  renderControls(view);
}

function scopedIds(node) {
  return [node.id, ...node.children.flatMap(scopedIds)];
}

function scopedTests(view) {
  if (view.scope.value === 'app') return view.tests;
  const ids = new Set(scopedIds(view.selected));
  return view.tests?.filter(test => ids.has(test.requirementId));
}

function renderTree(view) {
  const query = view.search.value.trim().toLowerCase();
  const matching = new Map();
  function row(node) {
    const children = node.children.map(row).filter(Boolean);
    if (query && !`${node.id} ${node.name}`.toLowerCase().includes(query) && !children.length) return null;
    const selected = node.id === view.selected.id;
    const results = view.run?.tests.filter(test => test.requirementId === node.id) ?? [];
    const executed = results.filter(test => ['passed', 'failed', 'skipped'].includes(test.status));
    const failed = executed.some(test => test.status === 'failed');
    const passed = executed.filter(test => test.status === 'passed').length;
    const allPassed = passed === results.length;
    const mark = executed.length ? tag('span', {
      class: `tree-result ${failed ? 'failed' : allPassed ? 'passed' : ''}`,
      title: `${passed} passed out of ${results.length} selected`,
    }, `${failed ? '✕ ' : allPassed ? '✓ ' : ''}${passed}/${results.length}`) : null;
    const label = tag('a', {
      class: `tree-link${selected ? ' selected' : ''}`,
      href: appHash(view.app.id, node.id),
      'aria-current': selected ? 'page' : null,
    }, tag('span', { class: 'tree-name' },
      tag('span', { class: 'tree-id' }, node.id === 'ROOT' ? 'Overview' : node.id),
      tag('span', {}, node.name)), mark);
    const open = Boolean(query) || view.expanded.has(node.id);
    const toggle = children.length ? tag('button', {
      type: 'button', class: 'tree-toggle', 'aria-expanded': String(open),
      'aria-label': `Toggle ${node.name}`, onclick: () => {
        const branch = matching.get(node.id);
        const hidden = !branch.hidden;
        branch.hidden = hidden;
        toggle.setAttribute('aria-expanded', String(!hidden));
        toggle.textContent = hidden ? '▸' : '▾';
        if (hidden) view.expanded.delete(node.id);
        else view.expanded.add(node.id);
      },
    }, open ? '▾' : '▸') : tag('span', { class: 'tree-spacer' });
    const branch = children.length ? tag('ul', { class: 'tree-list', hidden: !open }, ...children) : null;
    matching.set(node.id, branch);
    return tag('li', {}, tag('div', { class: 'tree-row' }, toggle, label), branch);
  }
  const root = row(view.app.root);
  view.tree.replaceChildren(root ? tag('ul', { class: 'tree-list root-list' }, root) : text('empty', 'No matching requirements.'));
}

function imageLabel(image) {
  const words = image.id.replace(/^IMG[-_]/i, '').replace(/[-_]+/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function openImage(image) {
  const title = imageLabel(image);
  const full = document.querySelector('#full-image');
  full.src = image.url;
  full.alt = title;
  document.querySelector('#image-title').textContent = title;
  document.querySelector('#image-dialog').showModal();
}

function imgButton(image, thumbnail = false) {
  const label = imageLabel(image);
  return tag('button', {
    type: 'button', class: thumbnail ? 'thumbnail' : 'chip', onclick: () => openImage(image),
  }, thumbnail ? tag('img', { src: image.url, alt: '', loading: 'lazy' }) : null, tag('span', {}, label));
}

function stepReferences(view, step) {
  return (step.references ?? []).flatMap(reference => {
    const match = /^\\ref\[(image|requirement)\]\(([^)]+)\)$/.exec(reference);
    if (match?.[1] === 'image' && view.app.images[match[2]]) return [imgButton(view.app.images[match[2]])];
    if (match?.[1] === 'requirement' && view.nodes.has(match[2])) {
      return [tag('a', { class: 'chip', href: appHash(view.app.id, match[2]) }, match[2])];
    }
    return [tag('span', { class: 'muted' }, String(reference))];
  });
}

function fileUrl(file) {
  return file.split('/').map(encodeURIComponent).join('/');
}

function testDetail(view, test) {
  const links = [external(`${test.file}:${test.line}`,
    `/source/${encodeURIComponent(view.app.id)}/${fileUrl(test.file)}`, 'chip mono')];
  if (test.status && view.run?.reportUrl) {
    links.push(external('Test report', `${view.run.reportUrl}#?testId=${encodeURIComponent(test.id)}`, 'chip'));
  }
  for (const attachment of test.attachments ?? []) {
    if (!attachment.path.startsWith('artifacts/')) continue;
    const label = { screenshot: 'Screenshot', video: 'Video', trace: 'Download trace' }[attachment.name] ?? attachment.name;
    links.push(external(label, `/runs/${view.run.id}/${fileUrl(attachment.path)}`, 'chip'));
  }
  return tag('div', { class: 'test-detail', 'data-test': test.id },
    tag('div', { class: 'test-heading' }, tag('strong', {}, test.title),
      test.status ? badge(test.status) : null),
    ...(test.errors ?? []).map(error => tag('pre', { class: 'test-error' }, error)),
    tag('div', { class: 'chips' }, ...links));
}

function renderDetail(view) {
  const node = view.selected;
  const runResults = new Map(view.run?.tests.map(test => [test.id, test]));
  const tests = (view.tests ?? view.run?.tests ?? [])
    .filter(test => test.requirementId === node.id)
    .map(test => runResults.get(test.id) ?? test);
  const associated = new Set();
  const scenarios = node.scenarios.map((scenario, index) => {
    const test = tests.find(item => item.scenarioId === scenario.id);
    if (test) associated.add(test.id);
    const steps = (scenario.steps ?? []).map(step => {
      const references = stepReferences(view, step);
      return tag('div', { class: 'scenario-step' },
        tag('dl', { class: 'steps' }, ...['Given', 'When', 'Then'].flatMap(label => step[label]
          ? [tag('dt', {}, label), tag('dd', {}, String(step[label]))] : [])),
        references.length ? tag('div', { class: 'chips' }, ...references) : null);
    });
    const previous = view.scenarioOpen.get(scenario.id);
    const open = view.focusTest === test?.id && Boolean(test) || (previous ?? (index === 0 || test?.status === 'failed'));
    return tag('details', {
      class: 'scenario', open, ontoggle: event => {
        if (event.currentTarget.isConnected) view.scenarioOpen.set(scenario.id, event.currentTarget.open);
      },
    }, tag('summary', {},
      tag('span', {}, tag('span', { class: 'scenario-id mono' }, scenario.id), tag('strong', {}, scenario.name)),
      test?.status ? badge(test.status) : null),
    tag('div', { class: 'scenario-content' }, ...steps, test ? testDetail(view, test) : null));
  });
  const remaining = tests.filter(test => !associated.has(test.id));
  view.detail.replaceChildren(
    tag('div', { class: 'requirement-meta mono' }, node.id === 'ROOT' ? 'Overview' : node.id),
    tag('h2', { class: 'requirement-title' }, node.name),
    node.description ? text('requirement-text', node.description) : null,
    scenarios.length ? tag('section', { class: 'scenarios', 'aria-label': 'Scenarios' },
      tag('h3', {}, 'Scenarios'), ...scenarios) : null,
    remaining.length ? tag('section', { class: 'scenarios', 'aria-label': 'Requirement tests' },
      tag('h3', {}, 'Requirement tests'), ...remaining.map(test => testDetail(view, test))) : null,
    node.children.length ? tag('section', { class: 'scenarios', 'aria-label': 'Subrequirements' },
      tag('h3', {}, 'Subrequirements'),
      tag('div', { class: 'subrequirements' }, ...node.children.map(child =>
        tag('a', { href: appHash(view.app.id, child.id) },
          tag('span', { class: 'mono' }, child.id), tag('span', {}, child.name))))) : null);
  view.referenceHeading.hidden = !node.references.length;
  view.referenceGrid.replaceChildren(...node.references.map(image => imgButton(image, true)));
}

function renderTarget(view) {
  const url = targetUrl(view.target.value.trim());
  view.openTarget.hidden = !url;
  view.openTarget.href = url ?? '';
  view.previewToggle.hidden = !url;
  view.targetHint.textContent = !view.target.value.trim() ? 'Start your application and enter its address.'
    : !url ? 'Enter a valid HTTP(S) URL.' : '';
  view.target.setAttribute('aria-invalid', String(Boolean(view.target.value.trim() && !url)));
  view.previewToggle.textContent = view.frame.hidden ? 'Preview alongside' : 'Close preview';
  view.previewToggle.setAttribute('aria-expanded', String(!view.frame.hidden));
}

function togglePreview(view, open) {
  const url = targetUrl(view.target.value.trim());
  view.frame.hidden = !(open && url);
  view.previewHint.hidden = view.frame.hidden;
  view.columns.classList.toggle('preview-open', !view.frame.hidden);
  if (view.frame.hidden) view.frame.removeAttribute('src');
  else view.frame.src = url;
  renderTarget(view);
}

function elapsed(run) {
  const seconds = Math.max(0, Math.floor(((run.finishedAt ? Date.parse(run.finishedAt) : Date.now()) -
    Date.parse(run.startedAt)) / 1000));
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;
}

function renderControls(view) {
  const count = scopedTests(view)?.length;
  const running = active(view.run);
  view.scope.disabled = running;
  view.target.readOnly = running;
  view.runButton.disabled = view.sending || running || !count || !targetUrl(view.target.value.trim());
  view.runButton.hidden = running;
  view.runButton.textContent = view.sending ? 'Starting…' : count ? `Run ${count} ${count === 1 ? 'test' : 'tests'}` : 'Run tests';
  view.stopButton.hidden = !running;
  view.stopButton.disabled = view.run?.status === 'stopping' || view.stopping;
  view.stopButton.textContent = view.run?.status === 'stopping' ? 'Stopping…' : 'Stop run';
  view.selection.textContent = count === undefined ? 'Discovering tests…' : `${count} selected`;
}

function renderRun(view) {
  renderControls(view);
  const run = view.run;
  view.results.hidden = !run;
  if (!run) return;
  const running = active(run);
  view.runInputs.hidden = running;
  view.past.disabled = running;
  view.liveRun.hidden = !running;
  view.resultsShortcut.hidden = running;
  const current = run.tests.find(test => test.id === run.currentTestId);
  const passed = run.tests.filter(test => test.status === 'passed').length;
  const failed = run.tests.filter(test => test.status === 'failed').length;
  const skipped = run.tests.filter(test => test.status === 'skipped').length;
  const done = passed + failed + skipped;
  const firstFailure = run.tests.find(test => test.status === 'failed');
  view.progress.max = run.tests.length;
  view.progress.value = done;
  view.liveProgress.max = run.tests.length;
  view.liveProgress.value = done;
  const summary = running ? `${done}/${run.tests.length} completed`
    : `${passed} passed · ${failed} failed · ${skipped} skipped · ${run.tests.length - done} unfinished`;
  const liveLabel = `${statusLabel(run.status)} · ${summary}`;
  if (view.liveLabel.textContent !== liveLabel) view.liveLabel.textContent = liveLabel;
  view.liveElapsed.textContent = elapsed(run);
  view.resultSummary.replaceChildren(badge(run.status), tag('strong', {}, summary),
    tag('span', { class: 'mono' }, elapsed(run)));
  view.resultContext.textContent = current
    ? current.title
    : `${run.requirementId ?? 'Entire application'} · ${run.target}`;
  view.resultLinks.replaceChildren(
    ...(firstFailure ? [button('View first failure', 'secondary', () => showFailure(view, firstFailure))] : []),
    ...(run.reportUrl ? [external('Full report', run.reportUrl, 'button secondary')] : []));
  view.runErrors.replaceChildren(...run.errors.map(error => text('notice error', error)));
  view.log.textContent = run.logs || 'Waiting for Playwright output…';
  const unlinked = run.tests.filter(test => !test.requirementId && test.status === 'failed');
  view.unlinked.hidden = !unlinked.length;
  view.unlinked.replaceChildren(tag('h3', {}, 'Failures without a linked requirement'),
    ...unlinked.map(test => testDetail(view, test)));
}

function showFailure(view, test) {
  if (test.requirementId) {
    const destination = appHash(view.app.id, test.requirementId);
    if (location.hash !== destination) {
      window.history.pushState(null, '', destination);
      setNode(view, test.requirementId);
    }
    view.focusTest = test.id;
    renderDetail(view);
  }
  document.querySelector(`[data-test="${CSS.escape(test.id)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function updateRun(view, run) {
  const detailsChanged = JSON.stringify(run.tests) !== JSON.stringify(view.run?.tests) ||
    run.reportUrl !== view.run?.reportUrl;
  view.run = run;
  renderRun(view);
  if (detailsChanged) {
    renderTree(view);
    renderDetail(view);
  }
}

async function refreshHistory(view) {
  const records = await api(appApi(view.app.id, '/runs'));
  if (workspace !== view) return [];
  view.past.replaceChildren(
    tag('option', { value: '' }, 'Past runs'),
    ...records.map(record => tag('option', { value: record.id },
      `${new Date(record.startedAt).toLocaleString()} · ${statusLabel(record.status)} · ${record.requirementId ?? 'All'}`)));
  view.past.hidden = !records.length;
  view.past.value = view.run?.id ?? '';
  return records;
}

async function watchRun(view, id) {
  const token = ++view.watchToken;
  while (workspace === view && token === view.watchToken) {
    try {
      const run = await api(`/api/runs/${id}`);
      if (workspace !== view || token !== view.watchToken) return;
      updateRun(view, run);
      if (!active(run)) {
        await refreshHistory(view);
        return;
      }
    } catch (error) {
      if (workspace === view) view.message.textContent = error.message;
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 650));
  }
}

async function startRun(view) {
  view.sending = true;
  view.message.textContent = '';
  renderControls(view);
  try {
    const run = await api('/api/runs', {
      appId: view.app.id,
      target: view.target.value.trim(),
      requirementId: view.scope.value === 'app' ? null : view.selected.id,
    });
    if (workspace !== view) return;
    updateRun(view, run);
    void watchRun(view, run.id);
  } catch (error) {
    view.message.textContent = error.message;
  } finally {
    view.sending = false;
    renderControls(view);
  }
}

async function stopRun(view) {
  if (!active(view.run)) return;
  view.stopping = true;
  renderControls(view);
  try {
    await api(`/api/runs/${view.run.id}/stop`, {});
  } catch (error) {
    view.message.textContent = error.message;
  } finally {
    view.stopping = false;
    renderControls(view);
  }
}

function loadWorkspace(app, id) {
  document.title = `${app.name} · ARC-Bench`;
  breadcrumbs.replaceChildren(tag('span', {}, 'Applications'), tag('span', { 'aria-hidden': 'true' }, '/'),
    tag('strong', {}, app.name));
  const view = {
    app, nodes: new Map(), parents: new Map(), expanded: new Set(['ROOT']),
    scenarioOpen: new Map(), watchToken: 0,
  };
  function index(node, parent) {
    view.nodes.set(node.id, node);
    if (parent) view.parents.set(node.id, parent);
    node.children.forEach(child => index(child, node));
  }
  index(app.root);
  workspace = view;

  view.search = tag('input', {
    type: 'search', placeholder: 'Search requirements', 'aria-label': 'Search requirements',
    oninput: () => renderTree(view),
  });
  view.tree = tag('div', { class: 'tree' });
  view.detail = tag('article', { class: 'panel detail' });
  view.target = tag('input', {
    id: 'target-url', type: 'url', placeholder: 'http://127.0.0.1:3000', 'aria-describedby': 'target-hint',
    oninput: () => {
      const url = targetUrl(view.target.value.trim());
      if (url) sessionStorage.setItem(`target:${app.id}`, url);
      else sessionStorage.removeItem(`target:${app.id}`);
      togglePreview(view, false);
      renderControls(view);
    },
  });
  view.target.value = sessionStorage.getItem(`target:${app.id}`) ?? '';
  view.targetHint = tag('p', { id: 'target-hint', class: 'muted target-hint' });
  view.openTarget = external('Open in new tab', '', 'button secondary');
  view.frame = tag('iframe', {
    class: 'target-frame', id: 'target-preview', title: 'Application preview',
    sandbox: 'allow-scripts allow-forms', referrerpolicy: 'no-referrer', hidden: true,
  });
  view.previewToggle = button('Preview alongside', 'quiet preview-toggle', () => togglePreview(view, view.frame.hidden));
  view.previewToggle.setAttribute('aria-controls', 'target-preview');
  view.previewHint = tag('p', { class: 'muted', hidden: true },
    'If the preview is blank or sign-in fails, open the app in a new tab.');
  view.referenceHeading = tag('h2', { class: 'panel-title' }, 'Reference images');
  view.referenceGrid = tag('div', { class: 'reference-grid' });
  view.columns = tag('div', { class: 'workspace-columns' },
    tag('aside', { class: 'panel requirements', 'aria-label': 'Requirements' },
      tag('h2', { class: 'panel-title' }, 'Requirements'), view.search, view.tree),
    view.detail,
    tag('aside', { class: 'panel target-panel', 'aria-label': 'Target application' },
      tag('h2', { class: 'panel-title' }, 'Target application'),
      tag('label', { for: 'target-url' }, 'Application URL'), view.target, view.targetHint,
      tag('div', { class: 'target-actions' }, view.openTarget, view.previewToggle),
      view.frame, view.previewHint, view.referenceHeading, view.referenceGrid));

  view.scope = tag('select', { id: 'run-scope', onchange: () => renderControls(view) },
    tag('option', { value: 'app' }, 'Entire application'), tag('option', { value: 'requirement' }, 'Selected requirement'));
  view.past = tag('select', { 'aria-label': 'Past runs', class: 'past-runs', hidden: true,
    onchange: () => { if (view.past.value) void watchRun(view, view.past.value); } });
  view.selection = tag('span', { class: 'muted' });
  view.runButton = button('Run tests', 'primary', () => startRun(view));
  view.stopButton = button('Stop run', 'stop', () => stopRun(view));
  view.resultsShortcut = button('View results', 'secondary', () => {
    view.results.scrollIntoView({ block: 'nearest' });
    view.results.focus({ preventScroll: true });
  });
  view.resultsShortcut.hidden = true;
  view.liveLabel = tag('strong', { role: 'status' });
  view.liveElapsed = tag('span', { class: 'mono muted' });
  view.liveProgress = tag('progress', { 'aria-label': 'Live test progress', value: '0' });
  view.liveRun = tag('div', { class: 'live-run', hidden: true },
    tag('div', { class: 'live-summary' }, view.liveLabel, view.liveElapsed), view.liveProgress);
  view.message = tag('p', { class: 'run-message', role: 'status' });
  view.progress = tag('progress', { 'aria-label': 'Tests completed', value: '0' });
  view.resultSummary = tag('div', { class: 'result-summary' });
  view.resultContext = tag('p', { class: 'muted result-context' });
  view.resultLinks = tag('div', { class: 'result-links' });
  view.runErrors = tag('div');
  view.log = tag('pre', { class: 'log' });
  view.unlinked = tag('section', { class: 'unlinked', hidden: true });
  view.results = tag('section', { class: 'panel run-results', 'aria-label': 'Run results', tabindex: '-1', hidden: true },
    tag('div', { class: 'result-top' }, view.resultSummary, view.resultLinks),
    view.progress, view.resultContext, view.runErrors,
    tag('details', { class: 'run-log' }, tag('summary', {}, 'Playwright log'), view.log), view.unlinked);
  view.runInputs = tag('div', { class: 'run-inputs' },
    tag('label', { for: 'run-scope' }, 'Run scope'), view.scope, view.selection);
  const controls = tag('section', { class: 'run-bar', 'aria-label': 'Run controls' },
    view.runInputs, view.liveRun,
    tag('div', { class: 'run-actions' }, view.resultsShortcut, view.runButton, view.stopButton));

  page.className = 'page workspace';
  page.replaceChildren(
    tag('div', { class: 'workspace-heading' }, tag('div', {}, tag('h1', {}, app.name),
      text('muted', `${app.requirements} requirements · ${app.scenarios} scenarios`)), view.past),
    view.columns, view.results, view.message, controls);
  renderTarget(view);
  setNode(view, id);
  void discover(app.id).then(tests => {
    if (workspace !== view) return;
    view.tests = tests;
    renderDetail(view);
    renderControls(view);
  }).catch(error => {
    view.selection.textContent = 'Test discovery failed';
    view.message.textContent = error.message;
  });
  void refreshHistory(view).then(records => {
    if (records.length && workspace === view && !view.run) {
      void watchRun(view, (records.find(active) ?? records[0]).id);
    }
  }).catch(error => { view.message.textContent = error.message; });
}

async function navigate() {
  const current = ++routeVersion;
  const [route, encodedApp, encodedNode] = location.hash.slice(1).split('/');
  try {
    if (route === 'app' && encodedApp) {
      const id = decodeURIComponent(encodedApp);
      const node = encodedNode ? decodeURIComponent(encodedNode) : 'ROOT';
      if (workspace?.app.id === id) {
        setNode(workspace, node);
        workspace.detail.scrollTop = 0;
        return;
      }
      workspace = null;
      page.setAttribute('aria-busy', 'true');
      page.replaceChildren(text('empty', 'Loading application…'));
      const app = await api(appApi(id));
      if (current !== routeVersion) return;
      catalogLink.hidden = false;
      loadWorkspace(app, node);
    } else {
      workspace = null;
      breadcrumbs.replaceChildren();
      catalogLink.hidden = true;
      catalog ??= await api('/api/apps');
      if (current === routeVersion) renderCatalog();
    }
  } catch (error) {
    if (current === routeVersion) page.replaceChildren(text('notice error', error.message),
      tag('a', { href: '#catalog' }, 'Back to applications'));
  } finally {
    if (current === routeVersion) page.setAttribute('aria-busy', 'false');
  }
}

window.addEventListener('hashchange', navigate);
void navigate();
