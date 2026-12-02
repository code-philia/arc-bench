// Minimal UI for four official scenarios; only the cart badge varies between modes.
const http = require('node:http');
const detail = 'Hummingbird detail t-shirt';
const cart = 'Hummingbird cart t-shirt';
module.exports = () => http.createServer((req, res) => {
  const mode = req.headers['x-audit-mode'] || 'correct';
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><html lang="en"><meta charset="utf-8"><title>Cart count audit</title>
  <style>body{font:16px sans-serif;margin:24px}section{margin:12px 0}button,a{margin:4px;padding:6px}</style>
  <nav aria-label="Global navigation"><a href="#" onclick="showHome()">Logo</a><button>CLOTHES</button><button onclick="showMen()">Men</button>
    <label>Search <input type="search"></label><label>Language <select><option>English</option></select></label><button>Sign in</button><button id="cart" onclick="showCart()"></button></nav>
  <main id="main"></main><div id="overlay"></div><footer>Store footer</footer>
  <script>
  const mode=${JSON.stringify(mode)}, detail=${JSON.stringify(detail)}, cart=${JSON.stringify(cart)};
  let units=0;
  function badge(){
    const value=mode==='ten'?'10':mode==='hundred'?'100':mode==='decimal'?units+'.5':mode==='wrong'?'9':String(units);
    const button=document.getElementById('cart');
    button.innerHTML=mode==='hidden'?'Cart 9<span hidden>'+units+'</span>':mode==='parentheses'?'Cart ('+value+')':'Cart '+value;
    if(mode==='hidden'||mode==='decimal')button.setAttribute('aria-label','Cart');
  }
  function product(name){return '<section aria-label="Product '+name+'"><button onclick="showProduct()">'+name+'</button><section aria-label="Sale price">$25.00</section></section>';}
  function showHome(){
    document.getElementById('main').innerHTML='<section aria-label="Carousel">Carousel</section><section aria-label="Popular Products"><h1>Popular Products</h1><section aria-label="Product '+detail+'"><button>'+detail+'</button><button onclick="preview()">Quick view</button></section></section><section aria-label="Promotions">Promotions</section><section aria-label="Newsletter">Newsletter</section>';
    badge();
  }
  function preview(){document.getElementById('overlay').innerHTML='<section role="dialog" aria-label="Quick view '+detail+'"><p>'+detail+'</p><section aria-label="Sale price">$24.00</section><button onclick="closeOverlay()">Close</button></section>';}
  function closeOverlay(){document.getElementById('overlay').innerHTML='';}
  function showMen(){closeOverlay();document.getElementById('main').innerHTML='<h1>Men</h1><section aria-label="Product list">'+product(detail)+product(cart)+'</section>';badge();}
  function showProduct(){document.getElementById('main').innerHTML='<h1>'+cart+'</h1><label>Quantity <input type="number" value="1"></label><button onclick="add()">Add to cart</button>';}
  function add(){units=1;badge();document.getElementById('overlay').innerHTML='<section role="dialog" aria-label="Product successfully added to your shopping cart"><p>'+cart+'</p><button onclick="closeOverlay()">Continue shopping</button><button onclick="showCart()">Proceed to checkout</button></section>';}
  function showCart(){closeOverlay();document.getElementById('main').innerHTML='<h1>Shopping cart</h1><section aria-label="Shopping cart"><table aria-label="Cart items"><tr aria-label="'+cart+'"><td>'+cart+'</td><td><label>Quantity <input type="number" value="1"></label></td><td><section aria-label="Subtotal">$25</section></td><td><button>Delete</button></td></tr></table><button onclick="showMen()">Continue shopping</button><button>Proceed to checkout</button></section>';badge();}
  showHome();
  </script></html>`);
});
