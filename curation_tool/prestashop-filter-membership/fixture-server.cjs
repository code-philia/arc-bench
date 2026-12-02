// Controlled catalog UI for assertion checks, not a complete reference store.
const http = require('node:http');
const products = [
  ['Hummingbird detail t-shirt', 24, 'M', 'Cotton', 'Hummingbird', true],
  ['Hummingbird cart t-shirt', 25, 'M', 'Polyester', 'Hummingbird', false],
  ['Hummingbird checkout-step t-shirt', 26, 'M', 'Polyester', 'Hummingbird', false],
  ['Hummingbird order-confirmation t-shirt', 27, 'M', 'Polyester', 'Hummingbird', false],
  ['Hummingbird order-complete t-shirt', 28, 'M', 'Polyester', 'Hummingbird', false],
  ['Hummingbird order-history t-shirt', 29, 'M', 'Polyester', 'Hummingbird', false],
  ['Hummingbird wishlist t-shirt', 23, 'M', 'Polyester', 'Hummingbird', false],
  ['White t-shirt', 22, 'M', 'Cotton', 'Benchmark Basics', false],
  ['Black mug', 12, 'One size', 'Ceramic', 'Benchmark Basics', false],
  ...[1, 2, 3, 4].map(i => [`Catalog item ${i}`, 10 + i, 'One size', 'Ceramic', 'Benchmark Basics', false]),
];
module.exports = () => http.createServer((req, res) => {
  const mode = req.headers['x-audit-mode'] || 'correct';
  const isMen = new URL(req.url, 'http://localhost').pathname === '/men';
  const navigation = '<nav aria-label="Global navigation"><a href="/men">CLOTHES</a> <a href="/men">Men</a></nav>';
  const content = isMen ? `<h1>Men</h1><fieldset aria-label="Filters"><legend>Filters</legend>${['On sale', 'M', 'Cotton', 'Hummingbird'].map(label => `<label><input type="checkbox" value="${label}" onchange="applyFilter(this.value)">${label}</label>`).join('')}</fieldset><p role="status" aria-label="Product count"></p><section aria-label="Product list"></section>` : '<h1>Store</h1>';
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Catalog assertion audit</title><style>body{font:16px sans-serif;margin:24px}label{margin-right:16px}article,section[aria-label^="Product "]:not([aria-label="Product list"]){padding:5px;margin:5px;border:1px solid #aaa}a{padding:5px}</style>${navigation}${content}<script>
  const products = ${JSON.stringify(products)}, mode = ${JSON.stringify(mode)};
  function render(rows, total) {
    document.querySelector('[aria-label="Product count"]').textContent = mode === 'correct-reordered' ? 'Showing 1-'+rows.length+' of '+total+' items' : total+' products';
    document.querySelector('[aria-label="Product list"]').innerHTML = rows.map(p => mode === 'correct-reordered'
      ? '<article><a href="/product">'+p[0]+'</a><p>$'+p[1]+'.00</p></article>'
      : '<section aria-label="Product '+p[0]+'"><a href="/product">'+p[0]+'</a><p aria-label="Sale price">$'+p[1]+'.00</p></section>').join('');
  }
  function applyFilter(label) {
    let rows = products.filter(p => label === 'On sale' ? p[5] : label === 'M' ? p[2] === 'M' : label === 'Cotton' ? p[3] === 'Cotton' : p[4] === 'Hummingbird');
    if (mode === 'wrong-membership') {
      if (label === 'On sale') rows.push(products[1]);
      else if (label === 'Cotton') rows = rows.map(p => p[0] === 'Hummingbird detail t-shirt' ? products[1] : p);
      else rows = rows.map(p => p[0] === 'Hummingbird cart t-shirt' ? products[9] : p);
    }
    if (mode === 'extra-product') rows.push(products[9]);
    if (mode === 'missing-witness') rows = rows.filter(p => p[0] !== (label === 'M' || label === 'Cotton' ? 'White t-shirt' : 'Hummingbird detail t-shirt'));
    if (mode === 'correct-reordered') rows.reverse();
    render(rows, mode === 'wrong-count' ? 999 : rows.length);
  }
  if (${isMen}) render(products.slice(0, 12), products.length);
  </script></html>`);
});
