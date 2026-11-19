const fs = require('node:fs');
const path = require('node:path');
const { parse } = require('yaml');

const repository = path.resolve(__dirname, '..');
const benchmark = path.join(repository, 'arc-bench');
const covers = {
  '12306': 'homepage.png',
  bookstack: 'index_after_login.png',
  ctrip: 'index.png',
  github: 'github-repository-overview.png',
  keep: 'home_page.png',
  prestashop: 'homepage.png',
  sheet: 'workbook-home.png',
  stackoverflow: 'homepage.jpeg',
};
const names = {
  bookstack: 'BookStack',
  ctrip: 'Ctrip',
  github: 'GitHub',
  keep: 'Keep',
  prestashop: 'PrestaShop',
  sheet: 'Sheet',
  stackoverflow: 'Stack Overflow',
};

function descendants(node) {
  return [node, ...node.children.flatMap(descendants)];
}

function readApp(id) {
  const directory = path.join(benchmark, id);
  const requirements = path.join(directory, 'requirements');
  const referenceDirectory = path.join(requirements, 'reference');
  const testDirectory = path.join(directory, 'tests');
  const yaml = path.join(requirements, 'requirements.yaml');
  if (!fs.existsSync(yaml) || !fs.existsSync(testDirectory)) return;

  const images = new Map();
  function readNode(raw) {
    const description = raw.description ?? {};
    const references = (description.image ?? []).flatMap(image => {
      if (!image.reference?.startsWith('reference/')) return [];
      const file = image.reference.slice('reference/'.length);
      const url = `/reference/${id}/${file.split('/').map(encodeURIComponent).join('/')}`;
      const reference = { id: image.id, page: image.page, url };
      images.set(image.id, reference);
      return [reference];
    });
    return {
      id: raw.id,
      name: raw.name,
      description: typeof description === 'string' ? description : description.text,
      references,
      scenarios: raw.scenarios ?? [],
      children: (raw.children ?? []).map(readNode),
    };
  }

  const root = readNode(parse(fs.readFileSync(yaml, 'utf8'), { maxAliasCount: 100 }));
  const nodes = new Map(descendants(root).map(node => [node.id, node]));
  const coverUrl = covers[id] && fs.existsSync(path.join(referenceDirectory, covers[id]))
    ? `/reference/${id}/${covers[id]}`
    : images.values().next().value?.url;
  return {
    summary: {
      id, name: names[id] ?? id, title: root.name, coverUrl,
      requirements: nodes.size,
      scenarios: [...nodes.values()].reduce((total, node) => total + node.scenarios.length, 0),
    },
    root, nodes, images, referenceDirectory, testDirectory,
  };
}

function readCatalog() {
  const apps = new Map();
  const errors = [];
  for (const entry of fs.readdirSync(benchmark, { withFileTypes: true })) {
    if (!entry.isDirectory() || !/^[a-z0-9_-]+$/i.test(entry.name)) continue;
    try {
      const app = readApp(entry.name);
      if (app) apps.set(entry.name, app);
    } catch (error) {
      errors.push(`${entry.name}: ${error.message}`);
    }
  }
  return { apps, errors };
}

function normalizeTitle(title) {
  return title.normalize('NFKC')
    .replace(/^REQ-[\d.]+\s*[:-]\s*/i, '')
    .replace(/\s+/g, ' ').trim().toLowerCase();
}

function linkTests(app, tests) {
  const linked = tests.map(test => {
    const fromFile = /^((?:REQ-[\d.]+))\.spec\.[^.]+$/i.exec(path.basename(test.file))?.[1];
    const fromTitle = /^(REQ-[\d.]+)\s*[:-]/i.exec(test.title)?.[1];
    const requirementId = fromFile && fromTitle && fromFile !== fromTitle
      ? null
      : fromFile ?? fromTitle;
    const node = app.nodes.get(requirementId);
    if (!node) return test;

    const matches = node.scenarios.filter(scenario => {
      return scenario.id === test.title || normalizeTitle(scenario.name) === normalizeTitle(test.title);
    });
    return { ...test, requirementId, scenarioId: matches.length === 1 ? matches[0].id : null };
  });
  // Duplicate titles or scenario names cannot identify an individual test.
  const counts = new Map();
  for (const test of linked) {
    if (test.scenarioId) counts.set(test.scenarioId, (counts.get(test.scenarioId) ?? 0) + 1);
  }
  return linked.map(test => counts.get(test.scenarioId) > 1 ? { ...test, scenarioId: null } : test);
}

module.exports = { repository, readCatalog, descendants, linkTests };
