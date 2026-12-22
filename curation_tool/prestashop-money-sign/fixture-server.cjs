// Controlled product-detail page for the official REQ-3.1 test.
const http = require('node:http');
const name = 'Hummingbird detail t-shirt';
module.exports = () => http.createServer((req, res) => {
  const mode = req.headers['x-audit-mode'] || 'dollar';
  const route = new URL(req.url, 'http://localhost').pathname;
  if (route === '/shirt.svg') {
    res.setHeader('Content-Type', 'image/svg+xml');
    res.end('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"><rect width="100" height="100" fill="lightblue"/></svg>');
    return;
  }
  const format = value => ({
    dollar: `$${value}.00`,
    usd: `USD ${value}.00`,
    suffix: `${value}.00 USD`,
    bare: `${value}.00`,
    'negative-dollar': `-$${value}.00`,
    'negative-usd': `-USD ${value}.00`,
    'unicode-minus': `−${value}.00 USD`,
    'spaced-minus': `$- ${value}.00`,
    'ascii-negative-control': `$-${value}.00`,
    'multiple-values-control': `$${value}.00 / $99.00`,
  })[mode];
  const nav = '<nav aria-label="Global navigation"><a href="/men">CLOTHES</a> <a href="/men">Men</a></nav>';
  let content = '<h1>Store</h1>';
  if (route === '/men') content = `<h1>Men</h1><section aria-label="Product list"><section aria-label="Product ${name}"><a href="/product">${name}</a><p aria-label="Sale price">$24.00</p></section></section>`;
  if (route === '/product') content = `<h1>${name}</h1><section aria-label="Product images"><img src="/shirt.svg" alt="${name}"><button>Zoom</button></section>
    <section aria-label="Product information"><p>${name}</p><section aria-label="Sale price">${format(24)}</section><section aria-label="Regular price">${format(30)}</section><p>20% off. Tax included. Regular fit.</p><button>Add to cart</button></section>`;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Money sign audit</title><style>body{font:16px sans-serif;margin:24px}section{margin:12px 0}a{padding:4px}</style>${nav}<main>${content}</main></html>`);
});
