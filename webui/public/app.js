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
  const status = tag('p', { class: 'reset-status muted', role: 'status' });
  const reset = button('Reset demo', 'secondary', async () => {
    reset.disabled = true;
    status.textContent = 'Resetting…';
    try {
      await api('/api/reset-demo', {});
      for (const key of Object.keys(sessionStorage)) {
        if (key.startsWith('target:')) sessionStorage.removeItem(key);
      }
      status.textContent = 'Ready for a new demo. Run history and saved URLs cleared.';
    } catch (error) {
      status.textContent = error.message;
    } finally {
      reset.disabled = false;
    }
  });
  reset.title = 'Archive all WebUI run history and clear saved application URLs in this tab';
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
      tag('div', { class: 'catalog-heading' },
        tag('h2', { id: 'apps-heading', class: 'section-title' }, 'Choose an application'), reset),
      status, grid));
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
  view.pinnedTest = null;
  view.timelineMode = false;
  view.selected = view.nodes.get(id) ?? view.app.root;
  for (let node = view.selected; view.parents.has(node.id);) {
    node = view.parents.get(node.id);
    view.expanded.add(node.id);
  }
  view.focusTest = null;
  renderTree(view);
  if (!view.tree.querySelector('.selected') && view.search.value) {
    view.search.value = '';
    renderTree(view);
  }
  const current = view.tree.querySelector('.selected');
  if (current) {
    const bounds = view.tree.getBoundingClientRect();
    const item = current.getBoundingClientRect();
    if (item.top < bounds.top || item.bottom > bounds.bottom) {
      view.tree.scrollTop += item.top - bounds.top - (bounds.height - item.height) / 2;
    }
  }
  renderDetail(view);
  renderControls(view);
}

function requirementPath(view) {
  const path = [];
  for (let node = view.selected; node; node = view.parents.get(node.id)) path.unshift(node);
  const previous = history.state?.fromRequirement;
  const parent = view.parents.get(view.selected.id);
  const back = previous && view.nodes.has(previous)
    ? button('← Back', 'path-back', () => history.back())
    : tag('a', { class: 'path-back', href: parent ? appHash(view.app.id, parent.id) : '#catalog' },
      parent ? '← Back' : '← All apps');
  back.title = view.nodes.get(previous)?.name ?? parent?.name ?? 'All applications';
  return tag('nav', { class: 'requirement-path', 'aria-label': 'Requirement path' }, back,
    tag('div', {}, ...path.map(node => {
      const name = node === view.app.root ? 'Overview' : node.id;
      return node === view.selected
        ? tag('strong', { 'aria-current': 'page' }, name)
        : tag('a', { href: appHash(view.app.id, node.id), title: node.name }, name);
    })));
}

function visitRequirement(view, hash, up = false) {
  history.replaceState({ ...history.state, detailTop: view.detail.scrollTop }, '', location.href);
  history.pushState(up ? {} : { fromRequirement: view.selected.id }, '', hash);
  void navigate();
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
  const totals = new Map();
  const counts = new Map();
  for (const test of view.tests ?? []) {
    totals.set(test.requirementId, (totals.get(test.requirementId) ?? 0) + 1);
  }
  for (const test of view.run?.tests ?? []) {
    const id = test.requirementId;
    if (!counts.has(id)) counts.set(id, []);
    counts.get(id).push(test);
  }
  const query = view.search.value.trim().toLowerCase();
  const matching = new Map();
  function row(node, depth = 0) {
    const children = node.children.map(child => row(child, depth + 1)).filter(Boolean);
    if (query && !`${node.id} ${node.name}`.toLowerCase().includes(query) && !children.length) return null;
    const selected = node.id === view.selected.id;
    const ids = scopedIds(node);
    const results = ids.flatMap(id => counts.get(id) ?? []);
    const total = ids.reduce((sum, id) => sum + (totals.get(id) ?? 0), 0);
    const failed = results.some(test => test.status === 'failed');
    const passed = results.filter(test => test.status === 'passed').length;
    const partial = view.tests && results.length < total;
    const allPassed = results.length && !partial && passed === results.length;
    const symbol = failed ? '✕ ' : allPassed ? '✓ ' : results.some(t => t.status === 'running') ? '◌ ' : '';
    const title = results.length
      ? `${passed} passed out of ${results.length} selected${partial ? ' · ' + total + ' linked in total' : ''}`
      : total ? (view.run ? 'Outside this run' : 'Not run') : 'No linked tests';
    const mark = results.length || view.tests ? tag('span', {
      class: `tree-result ${failed ? 'failed' : allPassed ? 'passed' : ''}`,
      title, 'aria-label': title,
    }, results.length ? `${symbol}${passed}/${results.length}${partial ? ' partial' : ''}` : total ? '○' : '—') : null;
    const label = tag('a', {
      class: `tree-link${selected ? ' selected' : ''}`,
      href: appHash(view.app.id, node.id),
      'aria-current': selected ? 'page' : null,
    }, tag('span', { class: 'tree-meta' },
      tag('span', { class: 'tree-id' }, depth ? node.id : 'Overview'), mark),
      depth ? tag('span', { class: 'tree-name' }, node.name) : null);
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
    const level = depth === 0 ? 'tree-root' : depth === 1 ? 'tree-section' : children.length ? 'tree-group' : 'tree-leaf';
    return tag('li', { class: level }, tag('div', { class: 'tree-row' }, toggle, label), branch);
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

function assessment(view) {
  const ids = new Set(scopedIds(view.selected));
  const nodes = [...ids].map(id => view.nodes.get(id));
  const scenarios = nodes.flatMap(node => node.scenarios);
  const tests = view.tests?.filter(test => ids.has(test.requirementId));
  const images = new Set(nodes.flatMap(node => node.references.map(image => image.id)));
  const results = view.run?.tests.filter(test => ids.has(test.requirementId));
  const metric = (value, label) => tag('div', {}, tag('strong', {}, String(value)), tag('span', {}, label));
  const linked = new Set(tests?.map(test => test.scenarioId).filter(Boolean));
  const missing = scenarios.filter(s => !linked.has(s.id)).length;
  const topics = [...view.selected.scenarios, ...view.selected.children].map(item => item.name);
  const focus = topics.length ? topics : (tests ?? []).map(test => test.title);
  const stats = results?.length
    ? [results.length + ' selected', ...['passed', 'failed', 'skipped', 'running', 'pending', 'interrupted']
      .map(status => {
        const n = results.filter(test => test.status === status).length;
        return n ? n + ' ' + statusLabel(status).toLowerCase() : null;
      }).filter(Boolean)].join(' · ')
    : 'No linked tests selected in this run.';
  return tag('section', { class: 'assessment', 'aria-label': 'Assessment overview' },
    tag('h3', {}, 'Assessment overview'),
    tag('div', { class: 'metrics' },
      nodes.length > 1 ? metric(nodes.length - 1, 'Subrequirements') : null,
      metric(scenarios.length, 'Scenarios'), metric(tests?.length ?? '…', 'Linked tests'),
      metric(images.size, 'Reference images')),
    focus.length ? tag('p', {}, tag('strong', {}, 'What is tested? '),
      focus.slice(0, 3).join(' · '), focus.length > 3 ? ' · +' + (focus.length - 3) + ' more' : '') : null,
    tag('p', {}, tag('strong', {}, 'Pass criteria '), tests?.length === 0
      ? 'No automated tests are linked to this requirement.'
      : 'The tree shows ✓ when every linked test passes. Skipped tests do not count as passes.'),
    tests && missing ? text('muted', missing + ' of ' + scenarios.length + ' scenarios have no unique test match.') : null,
    results ? text('assessment-results', stats) : null);
}

function openTimeline(view, testId) {
  view.timelineMode = true;
  view.pinnedTest = testId;
  renderDetail(view);
  view.detail.scrollTop = 0;
}

function stepRow(step, index) {
  const kind = { 'pw:api': 'Action', expect: 'Assertion', 'test.step': 'Group', browser: 'Browser' }[step.category];
  const completed = step.status === 'passed' && step.category !== 'expect';
  const source = step.source;
  const duration = step.duration >= 0 ? step.duration + ' ms' : '';
  const code = source.code ? tag('pre', { class: 'cli-code', tabindex: '0' }, source.code) : null;
  const copy = button('Copy snippet', 'quiet', async () => {
    try {
      await navigator.clipboard.writeText(source.code);
      copy.textContent = 'Copied';
    } catch {
      window.getSelection().selectAllChildren(code);
      copy.textContent = 'Press Ctrl+C or ⌘C';
    }
  });
  return tag('details', { class: 'event ' + step.status, open: step.status === 'failed' },
    tag('summary', {},
      tag('span', { class: 'event-number' }, String(index + 1).padStart(2, '0')),
      tag('span', { class: 'event-name' }, tag('small', {}, kind,
        step.parent != null ? ' · inside step ' + (step.parent + 1) : ''), tag('strong', {}, step.title)),
      tag('span', { class: 'event-duration' }, duration),
      completed ? tag('span', { class: 'status' }, 'Completed') : badge(step.status)),
    tag('div', { class: 'event-body' },
      source.method ? tag('div', {}, tag('strong', {}, 'Playwright call '),
        tag('code', { class: 'mono' }, source.method + '()')) : null,
      source.file ? tag('div', { class: 'mono' }, source.file + ':' + source.line + ':' + source.column) : null,
      code ?? text('muted', 'Playwright did not provide a matching source call.'),
      code ? tag('div', { class: 'snippet-actions' }, text('muted', '… marks omitted values or code.'), copy) : null));
}

async function refreshSteps(view) {
  const panel = view.timelinePanel;
  const run = view.run;
  if (!view.timelineMode || !panel?.testId || !run?.timeline) return;
  const revision = run.timeline.revision;
  if (panel.revision === revision || panel.loading) return;
  panel.loading = true;
  try {
    const steps = await api('/api/runs/' + run.id + '/steps?test=' + encodeURIComponent(panel.testId));
    if (view.timelinePanel !== panel || view.run?.id !== run.id) return;
    panel.revision = revision;
    const failed = steps.filter(step => step.status === 'failed').length;
    const running = steps.filter(step => step.status === 'running').length;
    panel.summary.textContent = steps.length
      ? [steps.length + ' recorded steps', running && running + ' running', failed && failed + ' failed',
        panel.failed && !failed && 'No recorded step reported the test failure.'].filter(Boolean).join(' · ')
      : view.run.currentTestId === panel.testId ? 'Waiting for Playwright steps…' : 'No steps were recorded for this test.';
    const follow = panel.list.scrollHeight - panel.list.scrollTop - panel.list.clientHeight < 20 &&
      !panel.list.querySelector('[open]');
    steps.forEach((step, index) => {
      const old = panel.list.children[index];
      if (old?.classList.contains(step.status)) return;
      const row = stepRow(step, index);
      if (old?.open) row.open = true;
      if (old) old.replaceWith(row);
      else panel.list.append(row);
    });
    if (follow && active(view.run)) panel.list.scrollTop = panel.list.scrollHeight;
  } catch (error) {
    panel.summary.textContent = 'Could not load steps. ' + error.message;
  } finally {
    panel.loading = false;
    if (view.timelinePanel === panel && view.run?.timeline?.revision !== revision) void refreshSteps(view);
  }
}

function timeline(view) {
  const run = view.run;
  const ids = new Set(scopedIds(view.selected));
  const tests = run?.tests.filter(test => view.selected === view.app.root || ids.has(test.requirementId)) ?? [];
  const current = tests.find(t => t.id === view.pinnedTest) ?? tests.find(t => t.id === run.currentTestId)
    ?? tests.find(t => t.status === 'failed') ?? tests.find(t => t.status === 'passed') ?? tests[0];
  const section = tag('section', { class: 'timeline', 'aria-label': 'Execution timeline' });
  const reason = !run ? 'Run tests to see browser actions, assertions and source snippets.'
    : !run.timeline ? 'This run predates step recording. Run the tests again to see steps.'
    : !current ? 'This run did not include tests for this requirement. Select Overview to see the whole run.' : null;
  if (reason) {
    view.timelinePanel = null;
    section.append(text('empty', reason));
    return section;
  }
  const select = tag('select', { 'aria-label': 'Timeline test', onchange: () => openTimeline(view, select.value) },
    ...tests.map(test => tag('option', { value: test.id, selected: test === current },
      statusLabel(test.status) + ' · ' + test.title)));
  const pinned = view.pinnedTest && active(run);
  const note = current.timelineError ?? (current.status === 'pending' ? 'This test has not started.' : '');
  const key = JSON.stringify([run.id, current.id, current.status, note]);
  if (view.timelinePanel?.key !== key) {
    view.timelinePanel = { key, testId: note ? null : current.id, failed: current.status === 'failed',
      summary: text('muted', note || 'Loading steps…'), list: tag('div', { class: 'event-list' }) };
  }
  const panel = view.timelinePanel;
  const passed = tests.filter(test => test.status === 'passed').length;
  const outcome = tag('div', { class: 'timeline-outcome' },
    tag('div', { class: 'test-heading' },
      tag('strong', {}, (view.selected === view.app.root ? 'Run' : view.selected.id) +
        ' · ' + passed + '/' + tests.length + ' tests passed'),
      tag('span', {}, 'Selected test ', badge(current.status))),
    current.status === 'failed' ? tag('pre', { class: 'test-error' },
      current.errors?.join('\n') || 'Test failed. See the Playwright report for details.') : null,
    panel.summary);
  section.append(tag('div', { class: 'timeline-picker' }, select,
    pinned ? button('Follow live', 'quiet', () => openTimeline(view)) : null),
    text('muted', 'Completed means the call returned. The test can still fail in the surrounding code. Expand a step for its source.'),
    outcome, panel.list);
  void refreshSteps(view);
  return section;
}

function testDetail(view, test) {
  const links = [external(`${test.file}:${test.line}`,
    `/source/${encodeURIComponent(view.app.id)}/${fileUrl(test.file)}`, 'chip mono')];
  if (test.status && view.run?.timeline && test.requirementId) {
    links.push(button('View steps', 'secondary', () => openTimeline(view, test.id)));
  }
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
  const mode = button('Requirement', 'quiet', () => {
    view.timelineMode = false;
    renderDetail(view);
  });
  const execution = button('Execution timeline', 'quiet', () => openTimeline(view));
  mode.setAttribute('aria-pressed', String(!view.timelineMode));
  execution.setAttribute('aria-pressed', String(Boolean(view.timelineMode)));
  view.detail.replaceChildren(
    requirementPath(view),
    tag('h2', { class: 'requirement-title' }, node.name),
    tag('div', { class: 'detail-switch', role: 'group', 'aria-label': 'Requirement view' }, mode, execution));
  view.referenceHeading.hidden = !node.references.length;
  view.referenceGrid.replaceChildren(...node.references.map(image => imgButton(image, true)));
  if (view.timelineMode) {
    view.detail.append(timeline(view));
    return;
  }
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
          ? [tag('dt', {}, label, tag('small', {}, {
              Given: 'Starting conditions', When: 'Actions', Then: 'Expected results',
            }[label])), tag('dd', {}, String(step[label]))] : [])),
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
  view.detail.append(tag('div', {}, assessment(view),
    node.description ? tag('section', { class: 'scenarios' },
      tag('h3', {}, 'Description'), text('requirement-text', node.description)) : null,
    scenarios.length ? tag('section', { class: 'scenarios', 'aria-label': 'Scenarios' },
      tag('h3', {}, 'Scenarios'), ...scenarios) : null,
    remaining.length ? tag('section', { class: 'scenarios', 'aria-label': 'Requirement tests' },
      tag('h3', {}, 'Requirement tests'), ...remaining.map(test => testDetail(view, test))) : null,
    node.children.length ? tag('section', { class: 'scenarios', 'aria-label': 'Subrequirements' },
      tag('h3', {}, 'Subrequirements (' + node.children.length + ')'),
      tag('div', { class: 'subrequirements' }, ...node.children.map(child =>
        tag('a', { href: appHash(view.app.id, child.id) },
          tag('span', { class: 'mono' }, child.id), tag('strong', {}, child.name),
          tag('span', { 'aria-hidden': 'true' }, '›'))))) : null));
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

function watchPreview(view, id) {
  const tests = new Map(view.run.tests.map(test => [test.id, test.title]));
  const stream = new EventSource(`/api/runs/${id}/preview`);
  view.stream = stream;
  const canvas = view.canvas;
  const ctx = canvas.getContext('2d');
  let testId;
  let pending;
  let decoding = false;
  let displayed = false;

  // Decode one frame at a time and drop superseded frames instead of building
  // up playback delay. Keep the previous pixels visible during navigation.
  async function paint() {
    decoding = true;
    while (pending && view.stream === stream) {
      const frame = pending;
      const sourceTest = testId;
      pending = null;
      try {
        const bytes = Uint8Array.fromBase64 ? Uint8Array.fromBase64(frame)
          : Uint8Array.from(atob(frame), char => char.charCodeAt(0));
        const image = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
        if (view.stream === stream && sourceTest === testId) {
          if (canvas.width !== image.width) canvas.width = image.width;
          if (canvas.height !== image.height) canvas.height = image.height;
          ctx.drawImage(image, 0, 0);
          displayed = true;
          if (view.liveHint.textContent) view.liveHint.textContent = '';
        }
        image.close();
      } catch {
        view.liveHint.textContent = 'Waiting for the next frame…';
      }
    }
    decoding = false;
  }

  stream.onmessage = event => {
    const preview = JSON.parse(event.data);
    if (preview.testId !== testId) {
      testId = preview.testId;
      pending = null;
      view.liveTitle.textContent = tests.get(testId) ?? '';
    }
    const step = preview.step ?? '';
    if (view.liveStep.textContent !== step) view.liveStep.textContent = step;
    if (preview.unavailable) view.liveHint.textContent = 'Live preview unavailable.';
    else if (!displayed) view.liveHint.textContent = 'Waiting for Playwright…';
    if (preview.frame) {
      pending = preview.frame;
      if (!decoding) void paint();
    }
  };
}

function elapsed(run) {
  const seconds = Math.max(0, Math.floor(((run.finishedAt ? Date.parse(run.finishedAt) : Date.now()) -
    Date.parse(run.startedAt)) / 1000));
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`;
}

function scopeLabel(node) {
  if (!node) return 'Entire application';
  return (node.id === 'ROOT' ? 'Overview' : node.id) + (node.children.length ? ' + all subrequirements' : ' only');
}

function showCommand(view) {
  const tests = scopedTests(view);
  const node = view.scope.value === 'app' ? null : view.selected;
  const url = targetUrl(view.target.value.trim());
  if (!url || !tests?.length) return;
  const filename = `selection-${view.app.id}-${node?.id.replace(/[^a-z0-9.-]/gi, '_')}.txt`;
  // Invoke Node directly so npm does not pass the URL through another shell.
  const command = `node run-tests.cjs ./arc-bench/${view.app.id}/tests '${url.replaceAll("'", '%27')}'` +
    (node ? ` --test-list ./${filename}` : '');
  const code = tag('pre', { class: 'cli-code', tabindex: '0' }, command);
  const feedback = tag('span', { role: 'status', class: 'muted' });
  const copy = button('Copy command', 'primary', async () => {
    try {
      await navigator.clipboard.writeText(command);
      feedback.textContent = 'Copied';
    } catch {
      window.getSelection().selectAllChildren(code);
      feedback.textContent = 'Press Ctrl+C or ⌘C to copy.';
    }
  });
  let download;
  if (node) {
    const list = tests.map(test => [test.file, ...test.titlePath].join(' › ')).join('\n');
    download = tag('a', { class: 'button secondary', download: filename,
      href: URL.createObjectURL(new Blob([list], { type: 'text/plain;charset=utf-8' })) }, 'Download test list');
  }
  const dialog = tag('dialog', { class: 'cli-dialog', 'aria-labelledby': 'cli-title' },
    tag('div', { class: 'dialog-heading' }, tag('h2', { id: 'cli-title' }, 'Terminal command'),
      button('Close', 'secondary', () => dialog.close())),
    tag('div', { class: 'cli-body' },
      tag('strong', {}, view.app.name + ' · ' + view.selection.textContent),
      node ? text('', 'Save the test list in the repository root with the filename shown below. Replace any older copy.') : null,
      download, text('', 'Run from the repository root in PowerShell or Bash.'),
      code, tag('div', { class: 'run-actions' }, copy, feedback)));
  dialog.addEventListener('close', () => {
    if (download) URL.revokeObjectURL(download.href);
    dialog.remove();
  });
  document.body.append(dialog);
  dialog.showModal();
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
  view.command.disabled = view.runButton.disabled;
  view.command.hidden = running;
  const scope = scopeLabel(view.scope.value === 'app' ? null : view.selected);
  const summary = count === undefined ? 'Discovering tests…' : count ? `${count} selected` : 'No tests in scope';
  view.selection.textContent = scope + ' · ' + summary;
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
  const liveLabel = `${run.requirementId ?? 'Entire application'} · ${statusLabel(run.status)} · ${summary}`;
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
    view.timelineMode = false;
    const destination = appHash(view.app.id, test.requirementId);
    if (location.hash !== destination) {
      visitRequirement(view, destination);
    }
    view.focusTest = test.id;
    renderDetail(view);
  }
  document.querySelector(`[data-test="${CSS.escape(test.id)}"]`)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

function updateRun(view, run) {
  if (run.id !== view.run?.id) view.pinnedTest = null;
  const detailsChanged = run.id !== view.run?.id || run.status !== view.run?.status ||
    JSON.stringify(run.tests) !== JSON.stringify(view.run?.tests) ||
    run.reportUrl !== view.run?.reportUrl;
  const startPreview = active(run) && (!active(view.run) || run.id !== view.run.id);
  view.run = run;
  view.manualPreview.hidden = active(run);
  view.livePreview.hidden = !active(run);
  view.columns.classList.toggle('live-open', active(run));
  if (startPreview) {
    view.stream?.close();
    view.livePreview.parentElement.scrollTop = 0;
    watchPreview(view, run.id);
  } else if (!active(run)) {
    view.stream?.close();
    view.stream = null;
    view.canvas.width = 0;
    view.liveTitle.textContent = '';
    view.liveStep.textContent = '';
    view.liveHint.textContent = '';
  }
  renderRun(view);
  if (detailsChanged) {
    renderTree(view);
    renderDetail(view);
  } else void refreshSteps(view);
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
  view.manualPreview = tag('div', {},
    tag('h2', { class: 'panel-title' }, 'Target application'),
    tag('label', { for: 'target-url' }, 'Application URL'), view.target, view.targetHint,
    tag('div', { class: 'target-actions' }, view.openTarget, view.previewToggle),
    view.frame, view.previewHint);
  view.liveTitle = tag('strong');
  view.liveStep = tag('p', { class: 'muted' });
  view.canvas = tag('canvas', { width: 0, height: 0, 'aria-label': 'Live Playwright browser' });
  view.liveHint = tag('p', { class: 'muted' });
  view.liveImage = tag('div', { class: 'live-image' }, view.canvas, view.liveHint);
  view.livePreview = tag('section', { class: 'live-preview', hidden: true },
    tag('h2', { class: 'panel-title' }, 'Live Playwright preview'),
    view.liveImage, view.liveTitle, view.liveStep);
  view.referenceHeading = tag('h2', { class: 'panel-title' }, 'Reference images');
  view.referenceGrid = tag('div', { class: 'reference-grid' });
  view.columns = tag('div', { class: 'workspace-columns' },
    tag('aside', { class: 'panel requirements', 'aria-label': 'Requirements' },
      tag('h2', { class: 'panel-title' }, 'Requirements'), view.search,
      view.tree,
      tag('details', { class: 'tree-key muted' }, tag('summary', {}, 'How to read results'),
        text('', 'Passed / selected includes subrequirements. Partial means only some linked tests were selected. ○ Not run or outside this run. — No linked tests.'))),
    view.detail,
    tag('aside', { class: 'panel target-panel', 'aria-label': 'Target application' },
      view.manualPreview, view.livePreview, view.referenceHeading, view.referenceGrid));
  view.columns.addEventListener('click', event => {
    const link = event.target.closest('a');
    if (!link || event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey ||
        event.altKey || event.shiftKey || !link.hash.startsWith(appHash(app.id) + '/')) return;
    event.preventDefault();
    if (link.hash !== location.hash) visitRequirement(view, link.hash, link.classList.contains('path-back'));
    if (matchMedia('(max-width: 980px)').matches) view.detail.scrollIntoView({ block: 'start' });
  });

  view.scope = tag('select', { id: 'run-scope', onchange: () => renderControls(view) },
    tag('option', { value: 'app' }, 'Entire application'), tag('option', { value: 'requirement' }, 'Selected requirement'));
  view.past = tag('select', { 'aria-label': 'Past runs', class: 'past-runs', hidden: true,
    onchange: () => { if (view.past.value) void watchRun(view, view.past.value); } });
  view.selection = tag('span', { class: 'muted', role: 'status' });
  view.command = button('View command', 'secondary', () => showCommand(view));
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
    tag('div', { class: 'run-actions' }, view.resultsShortcut, view.command, view.runButton, view.stopButton));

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
    renderTree(view);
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
        workspace.detail.scrollTop = history.state?.detailTop ?? 0;
        return;
      }
      workspace?.stream?.close();
      workspace = null;
      page.setAttribute('aria-busy', 'true');
      page.replaceChildren(text('empty', 'Loading application…'));
      const app = await api(appApi(id));
      if (current !== routeVersion) return;
      catalogLink.hidden = false;
      loadWorkspace(app, node);
    } else {
      workspace?.stream?.close();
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
