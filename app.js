var tg = window.Telegram ? window.Telegram.WebApp : null;
if (tg) { tg.ready(); tg.expand(); }

var API = 'https://shopped-spb.tecnoakk10.workers.dev';
var DELIVERY_PRICE = 150;
var CART_KEY = 'shopped-cart';

var $ = function(s) { return document.querySelector(s); };
var $$ = function(s) { return [].slice.call(document.querySelectorAll(s)); };

var CATEGORY_NAMES = {
  energy: '⚡ Энергетики',
  liq: '💧 Жидкости',
  pod: '📱 Под-системы',
  disposable: '📦 Одноразки и комплектующие',
};

var productsById = new Map();
var products = [];
var cart = loadCart();
var currentProduct = null;
var deliveryType = 'pickup';
var pickupStation = '';
var selectedDate = '';
var selectedTime = '';

var isAdmin = false;
var adminFilterCategory = 'all';

var pickupStations = ['Комендантский проспект','Удельная','Пионерская'];
var metroStations = [
  'Автово','Адмиралтейская','Академическая','Балтийская','Василеостровская',
  'Владимирская','Горьковская','Комендантский проспект','Купчино','Ладожская',
  'Московская','Невский проспект','Пионерская','Площадь Восстания',
  'Площадь Ленина','Приморская','Петроградская','Пушкинская','Садовая',
  'Спасская','Спортивная','Удельная','Фрунзенская','Черная речка','Чкаловская'
];

var placeholder = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">' +
  '<rect width="100%" height="100%" fill="#888" opacity=".15"/>' +
  '<text x="50%" y="50%" text-anchor="middle" dominant-baseline="middle" ' +
  'fill="#888" font-size="14" font-family="sans-serif" opacity=".7">нет фото</text>' +
  '</svg>'
);

window.__imgFallback = function(img) {
  img.onerror = null;
  img.src = placeholder;
};

// ============ UTILS ============
function uuid() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function(c) {
    var r = Math.random() * 16 | 0, v = c == 'x' ? r : (r & 0x3 | 0x8);
    return v.toString(16);
  });
}

function authHeaders() {
  var h = { 'Content-Type': 'application/json' };
  if (tg && tg.initData) h.Authorization = 'tma ' + tg.initData;
  return h;
}

function withInit(url) {
  if (!tg || !tg.initData) return url;
  var sep = url.indexOf('?') !== -1 ? '&' : '?';
  return url + sep + 'init_data=' + encodeURIComponent(tg.initData);
}

function isSameOrigin() {
  try { return location.origin === new URL(API).origin; }
  catch (e) { return false; }
}

function imageUrl(v) {
  if (!v) return placeholder;
  if (/^https?:\/\//i.test(v)) return v;
  var path = String(v).replace(/^\/+/, '');
  // Если страница открыта не с URL воркера — грузим с воркера
  if (!isSameOrigin()) {
    return API.replace(/\/+$/, '') + '/' + path;
  }
  return '/' + path;
}

function money(v) { return Number(v || 0).toLocaleString('ru-RU') + ' ₽'; }

function escapeHtml(v) {
  return String(v == null ? '' : v).replace(/[&<>"']/g, function(c) {
    return { '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c];
  });
}

function notify(msg) {
  if (tg && tg.showAlert) tg.showAlert(msg);
  else alert(msg);
}

function confirmDialog(msg) {
  return new Promise(function(res) {
    if (tg && tg.showConfirm) tg.showConfirm(msg, res);
    else res(confirm(msg));
  });
}

// ============ API FETCH ============
// Единый фетч с таймаутом, CORS-режимом и понятной ошибкой.
// Для GET init_data добавляется в URL (для worker-а это fallback),
// для POST/PUT init_data идёт в Authorization-заголовке.
async function apiFetch(path, options) {
  options = options || {};
  var method = String(options.method || 'GET').toUpperCase();
  var base = API.replace(/\/+$/, '');
  var url = method === 'GET'
    ? withInit(base + path)
    : base + path;

  var controller = new AbortController();
  var timeout = setTimeout(function() { controller.abort(); }, 15000);

  try {
    return await fetch(url, Object.assign({}, options, {
      cache: 'no-store',
      mode: 'cors',
      credentials: 'omit',
      signal: controller.signal,
    }));
  } catch (e) {
    if (e && e.name === 'AbortError') {
      var te = new Error('timeout 15s: ' + url);
      te.isTimeout = true;
      throw te;
    }
    var ne = new Error((e && e.message || e) + ': ' + url);
    ne.original = e;
    throw ne;
  } finally {
    clearTimeout(timeout);
  }
}

// ============ CART ============
function loadCart() {
  try {
    var v = JSON.parse(localStorage.getItem(CART_KEY));
    if (!v || typeof v !== 'object') return {};
    var res = {};
    for (var id in v) {
      var q = Math.floor(Number(v[id]));
      if (q > 0 && q <= 999) res[id] = q;
    }
    return res;
  } catch (e) { return {}; }
}

function saveCart() { localStorage.setItem(CART_KEY, JSON.stringify(cart)); }

function show(view) {
  var views = ['catalog','category','cart','checkout','success','admin'];
  for (var i = 0; i < views.length; i++) {
    var el = $('#' + views[i] + 'View');
    if (el) el.classList.toggle('hidden', views[i] !== view);
  }
  var showBar = ['catalog','cart','admin'].indexOf(view) !== -1;
  var h = $('#header');
  if (h) h.classList.toggle('hidden', !showBar);
  var t = $('#tabs');
  if (t) t.classList.toggle('hidden', !showBar);
  window.scrollTo(0, 0);
}

function getProduct(id) { return productsById.get(Number(id)); }
function variants(p) { return (p && Array.isArray(p.variants)) ? p.variants : []; }
function makeCartId(pid, vid) { return vid === undefined || vid === '' ? String(pid) : pid + ':' + vid; }

function parseCartId(id) {
  var parts = String(id).split(':');
  var product = getProduct(parts[0]);
  if (!product) return null;
  if (!parts[1]) return { product: product, variant: null };
  var list = variants(product);
  for (var i = 0; i < list.length; i++) {
    if (String(list[i].id) === parts[1]) return { product: product, variant: list[i] };
  }
  return null;
}

function stock(item) {
  return item.variant ? Number(item.variant.stock || 0) : Number(item.product.stock || 0);
}

function cartEntries() {
  var res = [];
  for (var id in cart) {
    var item = parseCartId(id);
    if (!item) continue;
    res.push({
      id: id, qty: cart[id], product: item.product, variant: item.variant,
      title: item.variant ? item.product.title + ' — ' + item.variant.title : item.product.title,
      image: (item.variant && item.variant.image) || item.product.image,
      price: item.product.price,
    });
  }
  return res;
}

function total() {
  var sum = 0;
  var items = cartEntries();
  for (var i = 0; i < items.length; i++) sum += items[i].price * items[i].qty;
  return sum;
}

function updateBadge() {
  var count = 0;
  var items = cartEntries();
  for (var i = 0; i < items.length; i++) count += items[i].qty;
  var el = $('#cartBadge');
  if (el) el.textContent = count ? String(count) : '';
}

// ============ LOAD PRODUCTS ============
async function loadProducts() {
  var response = await apiFetch('/products');

  if (!response.ok) {
    var body = '';
    try { body = await response.text(); } catch (e) {}
    throw new Error('products_' + response.status + ' ' + body.slice(0, 200));
  }

  var data = await response.json();
  if (!Array.isArray(data)) throw new Error('invalid_products: ' + JSON.stringify(data).slice(0, 200));

  products = data.map(function(p) {
    return {
      id: Number(p.id),
      category: p.category,
      title: p.title,
      image: p.image,
      price: Number(p.price || 0),
      desc: p.desc,
      fullDesc: p.fullDesc,
      stock: Math.max(0, Number(p.stock || 0)),
      sortOrder: Number(p.sortOrder || 0),
      purchasePrice: p.purchasePrice != null ? Number(p.purchasePrice) : undefined,
      variants: Array.isArray(p.variants) ? p.variants.map(function(v) {
        return {
          id: Number(v.id),
          title: v.title,
          image: v.image,
          stock: Math.max(0, Number(v.stock || 0)),
          sortOrder: Number(v.sortOrder || 0)
        };
      }) : null
    };
  });

  productsById.clear();
  for (var i = 0; i < products.length; i++) productsById.set(products[i].id, products[i]);

  for (var id in cart) {
    if (!parseCartId(id)) delete cart[id];
  }
  saveCart();
  updateBadge();
}

// ============ ADMIN CHECK ============
async function checkAdmin() {
  var tab = document.getElementById('adminTab');
  if (!tab) return;
  if (!tg || !tg.initData) {
    isAdmin = false;
    tab.classList.add('hidden');
    return;
  }
  try {
    var r = await apiFetch('/me');
    if (r.ok) {
      var d = await r.json();
      isAdmin = d.isAdmin === true;
    }
  } catch (e) {
    console.warn('checkAdmin:', e);
    isAdmin = false;
  }
  tab.classList.toggle('hidden', !isAdmin);
}

// ============ RENDER ============
function renderCatalog() {
  var groups = {};
  for (var i = 0; i < products.length; i++) {
    var p = products[i];
    if (!groups[p.category]) groups[p.category] = [];
    groups[p.category].push(p);
  }

  var html = '<div class="categories">';
  for (var id in groups) {
    var items = groups[id];
    html += '<button data-category="' + escapeHtml(id) + '">' +
            escapeHtml(CATEGORY_NAMES[id] || id) +
            '<small>' + items.length + ' товаров</small></button>';
  }
  html += '</div>';
  $('#catalogView').innerHTML = html;
}

function renderCategory(id) {
  $('#categoryTitle').textContent = CATEGORY_NAMES[id] || id;
  var list = products.filter(function(p) { return p.category === id; });

  var html = '';
  for (var i = 0; i < list.length; i++) {
    var p = list[i];
    var vList = variants(p);
    var q = 0;
    if (vList.length) {
      for (var j = 0; j < vList.length; j++) q += vList[j].stock;
    } else {
      q = p.stock;
    }

    html += '<article class="product" data-product="' + p.id + '">' +
            '<img src="' + imageUrl(p.image) + '" alt="" onerror="__imgFallback(this)">' +
            '<b>' + escapeHtml(p.title) + '</b>' +
            '<small>' + escapeHtml(p.desc || '') + '</small>' +
            '<span>' + (q ? 'В наличии: ' + q : 'Нет в наличии') + '</span>' +
            '<strong>' + money(p.price) + '</strong>' +
            '<button data-add="' + p.id + '" ' + (q ? '' : 'disabled') + '>+</button>' +
            '</article>';
  }
  $('#products').innerHTML = html;
}

function renderCart() {
  var entries = cartEntries();
  $('#cartEmpty').classList.toggle('hidden', entries.length > 0);
  $('#cartFooter').classList.toggle('hidden', entries.length === 0);
  $('#cartTotal').textContent = money(total());

  var html = '';
  for (var i = 0; i < entries.length; i++) {
    var item = entries[i];
    html += '<div class="cart-item">' +
            '<img src="' + imageUrl(item.image) + '" alt="" onerror="__imgFallback(this)">' +
            '<div>' +
            '<b>' + escapeHtml(item.title) + '</b>' +
            '<small>' + money(item.price) + ' × ' + item.qty + '</small>' +
            '<div>' +
            '<button data-minus="' + escapeHtml(item.id) + '">−</button>' +
            item.qty +
            '<button data-plus="' + escapeHtml(item.id) + '" ' + (item.qty >= stock(item) ? 'disabled' : '') + '>+</button>' +
            '</div></div>' +
            '<strong>' + money(item.price * item.qty) + '</strong>' +
            '</div>';
  }
  $('#cartItems').innerHTML = html;
  updateBadge();
}

function addToCart(id) {
  var item = parseCartId(id);
  if (!item) return;
  var cur = cart[id] || 0;
  var avail = stock(item);
  if (!avail) return notify('Товар закончился.');
  if (cur >= avail) return notify('В наличии только ' + avail + ' шт.');
  cart[id] = cur + 1;
  saveCart();
  renderCart();
}

function updateBackdrop() {
  var detail = $('#detailView');
  var adminEdit = $('#adminEditView');
  var adminVar = $('#adminVariantEditView');
  var anyOpen = (detail && !detail.classList.contains('hidden')) ||
                (adminEdit && !adminEdit.classList.contains('hidden')) ||
                (adminVar && !adminVar.classList.contains('hidden'));
  var backdrop = $('#detailBackdrop');
  if (backdrop) backdrop.classList.toggle('hidden', !anyOpen);
}

function openDetail(id) {
  currentProduct = getProduct(id);
  if (!currentProduct) return;
  $('#detailTitle').textContent = currentProduct.title;
  $('#detailPrice').textContent = money(currentProduct.price);
  $('#detailDescription').textContent = currentProduct.fullDesc || currentProduct.desc || '';

  var img = $('#detailImage');
  img.onerror = function() { this.onerror = null; this.src = placeholder; };
  img.src = imageUrl(currentProduct.image);

  var list = variants(currentProduct);
  var html = '';
  var totalStock = 0;
  for (var i = 0; i < list.length; i++) {
    var v = list[i];
    totalStock += v.stock;
    html += '<button class="variant" data-variant="' + v.id + '" ' + (v.stock ? '' : 'disabled') + '>' +
            escapeHtml(v.title) + ' — ' + v.stock + ' шт.' +
            '</button>';
  }

  $('#detailStock').textContent = list.length ? 'В наличии: ' + totalStock : 'В наличии: ' + currentProduct.stock;
  $('#detailVariants').innerHTML = html;

  $('#detailAdd').classList.toggle('hidden', list.length > 0);
  $('#detailAdd').disabled = !list.length && currentProduct.stock <= 0;

  $('#detailView').classList.remove('hidden');
  updateBackdrop();
}

function closeDetail() {
  $('#detailView').classList.add('hidden');
  currentProduct = null;
  updateBackdrop();
}

function initCheckout() {
  deliveryType = 'pickup';
  pickupStation = '';
  selectedDate = new Date().toLocaleDateString('ru-RU').slice(0, 5);
  selectedTime = '';

  $('#phone').value = '';
  $('#comment').value = '';
  $('#promo').value = '';
  $('#metro').value = '';

  var phtml = '';
  for (var i = 0; i < pickupStations.length; i++) {
    phtml += '<button data-pickup="' + escapeHtml(pickupStations[i]) + '">' + escapeHtml(pickupStations[i]) + '</button>';
  }
  $('#pickupStations').innerHTML = phtml;

  var mhtml = '';
  for (var i = 0; i < metroStations.length; i++) {
    mhtml += '<option value="' + escapeHtml(metroStations[i]) + '">';
  }
  $('#metroList').innerHTML = mhtml;

  var dhtml = '';
  for (var i = 0; i < 7; i++) {
    var d = new Date();
    d.setDate(d.getDate() + i);
    var v = d.toLocaleDateString('ru-RU').slice(0, 5);
    dhtml += '<button class="' + (i === 0 ? 'active' : '') + '" data-date="' + v + '">' + v + '</button>';
  }
  $('#dates').innerHTML = dhtml;

  var times = ['16:00 – 16:30','16:30 – 17:00','17:00 – 17:30','17:30 – 18:00','18:00 – 18:30','18:30 – 19:00','19:00 – 19:30','19:30 – 20:00','20:00 – 20:30','20:30 – 21:00'];
  var thtml = '';
  for (var i = 0; i < times.length; i++) {
    thtml += '<button data-time="' + times[i] + '">' + times[i] + '</button>';
  }
  $('#times').innerHTML = thtml;

  $('[data-delivery="pickup"]').classList.add('active');
  $('[data-delivery="delivery"]').classList.remove('active');
  $('#pickupBlock').classList.remove('hidden');
  $('#deliveryBlock').classList.add('hidden');
  updateSummary();
}

function updateSummary() {
  var del = deliveryType === 'delivery' ? DELIVERY_PRICE : 0;
  $('#summaryItems').textContent = money(total());
  $('#summaryDelivery').textContent = del ? money(del) : 'Бесплатно';
  $('#summaryTotal').textContent = money(total() + del);
}

function formatPhone(v) {
  var d = String(v || '').replace(/\D/g, '');
  if (d.indexOf('8') === 0) d = '7' + d.slice(1);
  if (d.indexOf('7') !== 0) d = '7' + d;
  d = d.slice(0, 11);
  var r = '+7';
  if (d.length > 1) r += ' ' + d.slice(1, 4);
  if (d.length > 4) r += ' ' + d.slice(4, 7);
  if (d.length > 7) r += '-' + d.slice(7, 9);
  if (d.length > 9) r += '-' + d.slice(9, 11);
  return r;
}

async function sendOrder() {
  var phone = $('#phone').value.trim();
  var metro = $('#metro').value.trim();

  if (deliveryType === 'pickup' && !pickupStation) return notify('Выберите станцию самовывоза.');
  if (deliveryType === 'delivery' && metroStations.indexOf(metro) === -1) return notify('Выберите станцию метро.');
  if (phone.replace(/\D/g, '').length !== 11) return notify('Введите корректный номер.');
  if (!selectedDate || !selectedTime) return notify('Выберите дату и время.');

  var entries = cartEntries();
  if (!entries.length) return notify('Корзина пуста.');

  var requestId = uuid();
  var button = $('#confirmOrder');
  button.disabled = true;
  button.textContent = 'Отправка…';

  try {
    var response = await apiFetch('/order', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        requestId: requestId,
        items: entries.map(function(i) {
          return { productId: i.product.id, variantId: (i.variant && i.variant.id) || '', qty: i.qty };
        }),
        deliveryType: deliveryType,
        pickupStation: pickupStation,
        metro: metro,
        date: selectedDate,
        time: selectedTime,
        phone: phone,
        comment: $('#comment').value.trim(),
        promo: $('#promo').value.trim()
      })
    });
    var result = await response.json();

    if (!response.ok || !result.ok) {
      if (result.error === 'insufficient_stock') {
        await loadProducts();
        renderCart();
        notify('Остаток товара изменился.');
      } else if (result.error === 'invalid_init_data' || result.error === 'init_data_required') {
        notify('Переоткройте приложение Telegram.');
      } else {
        notify('Не удалось оформить заказ (' + (result.error || response.status) + ').');
      }
      return;
    }

    cart = {};
    saveCart();
    updateBadge();
    $('#successNumber').textContent = result.orderNumber;
    show('success');
  } catch (e) {
    console.error('sendOrder:', e);
    notify('Ошибка соединения: ' + (e.message || e));
  } finally {
    button.disabled = false;
    button.textContent = 'Подтвердить заказ';
  }
}

// ============ ADMIN UI ============
function renderAdmin() {
  var cats = [];
  for (var i = 0; i < products.length; i++) {
    if (cats.indexOf(products[i].category) === -1) cats.push(products[i].category);
  }

  var fhtml = '<button data-admin-filter="all" class="' + (adminFilterCategory === 'all' ? 'active' : '') + '">Все (' + products.length + ')</button>';
  for (var i = 0; i < cats.length; i++) {
    var c = cats[i];
    var count = products.filter(function(p) { return p.category === c; }).length;
    fhtml += '<button data-admin-filter="' + escapeHtml(c) + '" class="' + (adminFilterCategory === c ? 'active' : '') + '">' + escapeHtml(CATEGORY_NAMES[c] || c) + ' (' + count + ')</button>';
  }
  $('#adminFilter').innerHTML = fhtml;

  var list = adminFilterCategory === 'all' ? products : products.filter(function(p) { return p.category === adminFilterCategory; });
  var html = '';
  for (var i = 0; i < list.length; i++) {
    var p = list[i];
    html += '<div class="admin-product" data-admin-product="' + p.id + '">' +
            '<img src="' + imageUrl(p.image) + '" alt="" onerror="__imgFallback(this)">' +
            '<div class="admin-product-info">' +
            '<b>' + escapeHtml(p.title) + '</b>' +
            '<small>' + escapeHtml(p.category) + ' | Остаток: ' + p.stock + (p.variants ? ' | Вариантов: ' + p.variants.length : '') + '</small>' +
            '<small>' + (p.purchasePrice != null ? 'Закупка: ' + money(p.purchasePrice) + ' | ' : '') + 'Продажа: ' + money(p.price) + '</small>' +
            '</div>' +
            '<button data-admin-edit="' + p.id + '" title="Редактировать">✎</button>' +
            '</div>';
  }
  $('#adminProducts').innerHTML = html || '<div class="empty"><p>Нет товаров</p></div>';
}

function openAdminEdit(id) {
  var p = id ? getProduct(id) : null;
  var form = $('#adminEditForm');
  form.reset();
  form.id.value = p ? p.id : '';
  form.category.value = p ? p.category : '';
  form.title.value = p ? p.title : '';
  form.image.value = p ? p.image : '';
  form.purchasePrice.value = p ? (p.purchasePrice != null ? p.purchasePrice : 0) : 0;
  form.price.value = p ? p.price : 0;
  form.desc.value = p ? p.desc : '';
  form.fullDesc.value = p ? p.fullDesc : '';
  form.stock.value = p ? p.stock : 0;
  form.sortOrder.value = p ? p.sortOrder : 0;

  $('#adminEditHeading').textContent = p ? 'Редактирование товара' : 'Новый товар';
  $('#adminDeleteProduct').classList.toggle('hidden', !p);
  $('#adminNewVariant').classList.toggle('hidden', !p);

  renderAdminVariants(p);

  $('#adminEditView').classList.remove('hidden');
  updateBackdrop();
}

function closeAdminEdit() {
  $('#adminEditView').classList.add('hidden');
  updateBackdrop();
}

function renderAdminVariants(product) {
  if (!product) {
    $('#adminVariantList').innerHTML = '<p class="hint">Сначала сохраните товар</p>';
    return;
  }
  var list = variants(product);
  var html = '';
  for (var i = 0; i < list.length; i++) {
    var v = list[i];
    html += '<div class="admin-variant">' +
            '<div><b>' + escapeHtml(v.title) + '</b><small>Остаток: ' + v.stock + '</small></div>' +
            '<button data-admin-edit-variant="' + v.id + '" title="Редактировать">✎</button>' +
            '</div>';
  }
  $('#adminVariantList').innerHTML = html || '<p class="hint">Нет вариантов</p>';
}

function openVariantEdit(productId, variantId) {
  var p = getProduct(productId);
  if (!p) return;
  var v = null;
  if (variantId) {
    var list = variants(p);
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === Number(variantId)) { v = list[i]; break; }
    }
  }
  var form = $('#adminVariantForm');
  form.reset();
  form.id.value = v ? v.id : '';
  form.productId.value = productId;
  form.title.value = v ? v.title : '';
  form.image.value = v ? v.image : '';
  form.stock.value = v ? v.stock : 0;
  form.sortOrder.value = v ? v.sortOrder : 0;
  $('#adminDeleteVariant').classList.toggle('hidden', !v);
  $('#adminVariantEditView').classList.remove('hidden');
  updateBackdrop();
}

function closeVariantEdit() {
  $('#adminVariantEditView').classList.add('hidden');
  updateBackdrop();
}

async function saveAdminProduct(event) {
  event.preventDefault();
  var form = event.target;
  var id = form.id.value ? Number(form.id.value) : null;
  var payload = {
    action: id ? 'update' : 'create',
    id: id,
    category: form.category.value.trim(),
    title: form.title.value.trim(),
    image: form.image.value.trim(),
    purchasePrice: Number(form.purchasePrice.value) || 0,
    price: Number(form.price.value) || 0,
    desc: form.desc.value,
    fullDesc: form.fullDesc.value,
    stock: Number(form.stock.value) || 0,
    sortOrder: Number(form.sortOrder.value) || 0
  };
  var btn = form.querySelector('button[type="submit"]');
  btn.disabled = true;
  try {
    var r = await apiFetch('/admin/product', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload)
    });
    var res = await r.json();
    if (!res.ok) return notify(res.error || 'Ошибка сохранения');
    await loadProducts();
    closeAdminEdit();
    renderAdmin();
    notify('Сохранено');
  } catch (e) {
    notify('Ошибка соединения: ' + (e.message || e));
  } finally {
    btn.disabled = false;
  }
}

async function deleteAdminProduct() {
  var id = Number($('#adminEditForm').id.value);
  if (!id) return;
  if (!await confirmDialog('Удалить товар и все его варианты?')) return;
  try {
    var r = await apiFetch('/admin/product', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ action: 'delete', id: id })
    });
    var res = await r.json();
    if (!res.ok) return notify(res.error || 'Ошибка удаления');
    await loadProducts();
    closeAdminEdit();
    renderAdmin();
  } catch (e) {
    notify('Ошибка соединения: ' + (e.message || e));
  }
}

async function saveAdminVariant(event) {
  event.preventDefault();
  var form = event.target;
  var id = form.id.value ? Number(form.id.value) : null;
  var payload = {
    action: id ? 'update' : 'create',
    id: id,
    productId: Number(form.productId.value),
    title: form.title.value.trim(),
    image: form.image.value.trim(),
    stock: Number(form.stock.value) || 0,
    sortOrder: Number(form.sortOrder.value) || 0
  };
  var btn = form.querySelector('button[type="submit"]');
  btn.disabled = true;
  try {
    var r = await apiFetch('/admin/variant', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload)
    });
    var res = await r.json();
    if (!res.ok) return notify(res.error || 'Ошибка сохранения');
    await loadProducts();
    closeVariantEdit();
    openAdminEdit(payload.productId);
    renderAdmin();
  } catch (e) {
    notify('Ошибка соединения: ' + (e.message || e));
  } finally {
    btn.disabled = false;
  }
}

async function deleteAdminVariant() {
  var form = $('#adminVariantForm');
  var id = Number(form.id.value);
  var productId = Number(form.productId.value);
  if (!id) return;
  if (!await confirmDialog('Удалить вариант?')) return;
  try {
    var r = await apiFetch('/admin/variant', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ action: 'delete', id: id })
    });
    var res = await r.json();
    if (!res.ok) return notify(res.error || 'Ошибка удаления');
    await loadProducts();
    closeVariantEdit();
    openAdminEdit(productId);
    renderAdmin();
  } catch (e) {
    notify('Ошибка соединения: ' + (e.message || e));
  }
}

// ============ EVENTS ============
$('#catalogView').addEventListener('click', function(e) {
  var btn = e.target.closest('[data-category]');
  if (btn) { renderCategory(btn.dataset.category); show('category'); }
});
$('#products').addEventListener('click', function(e) {
  var add = e.target.closest('[data-add]');
  var prod = e.target.closest('[data-product]');
  if (add) {
    var item = getProduct(add.dataset.add);
    if (variants(item).length) openDetail(item.id);
    else addToCart(makeCartId(item.id));
    return;
  }
  if (prod) openDetail(prod.dataset.product);
});
$('#detailAdd').addEventListener('click', function() {
  if (!currentProduct) return;
  addToCart(makeCartId(currentProduct.id));
  closeDetail();
});
$('#detailVariants').addEventListener('click', function(e) {
  var btn = e.target.closest('[data-variant]');
  if (!btn || !currentProduct) return;
  addToCart(makeCartId(currentProduct.id, btn.dataset.variant));
  closeDetail();
});
$('#detailClose').addEventListener('click', closeDetail);
$('#detailBackdrop').addEventListener('click', function() { closeDetail(); closeAdminEdit(); closeVariantEdit(); });

$('#cartItems').addEventListener('click', function(e) {
  var plus = e.target.closest('[data-plus]');
  var minus = e.target.closest('[data-minus]');
  if (plus) addToCart(plus.dataset.plus);
  if (minus) {
    var id = minus.dataset.minus;
    cart[id]--;
    if (cart[id] <= 0) delete cart[id];
    saveCart(); renderCart();
  }
});

$('#catalogTab').addEventListener('click', function() { renderCatalog(); show('catalog'); });
$('#cartTab').addEventListener('click', function() { renderCart(); show('cart'); });
$('#adminTab').addEventListener('click', function() { renderAdmin(); show('admin'); });
$('#categoryBack').addEventListener('click', function() { renderCatalog(); show('catalog'); });

$('#checkoutButton').addEventListener('click', async function() {
  var btn = $('#checkoutButton');
  btn.disabled = true;
  try {
    await loadProducts();
    renderCart();
    if (cartEntries().length) { initCheckout(); show('checkout'); }
  } catch (e) { notify('Не удалось обновить каталог: ' + (e.message || e)); }
  finally { btn.disabled = false; }
});

$('#checkoutBack').addEventListener('click', function() { renderCart(); show('cart'); });
$('#cancelOrder').addEventListener('click', function() { renderCart(); show('cart'); });

$$('[data-delivery]').forEach(function(btn) {
  btn.addEventListener('click', function() {
    deliveryType = btn.dataset.delivery;
    $$('[data-delivery]').forEach(function(b) { b.classList.toggle('active', b === btn); });
    $('#pickupBlock').classList.toggle('hidden', deliveryType !== 'pickup');
    $('#deliveryBlock').classList.toggle('hidden', deliveryType !== 'delivery');
    updateSummary();
  });
});

$('#pickupStations').addEventListener('click', function(e) {
  var btn = e.target.closest('[data-pickup]');
  if (!btn) return;
  pickupStation = btn.dataset.pickup;
  $$('#pickupStations button').forEach(function(b) { b.classList.toggle('active', b === btn); });
});
$('#dates').addEventListener('click', function(e) {
  var btn = e.target.closest('[data-date]');
  if (!btn) return;
  selectedDate = btn.dataset.date;
  $$('#dates button').forEach(function(b) { b.classList.toggle('active', b === btn); });
});
$('#times').addEventListener('click', function(e) {
  var btn = e.target.closest('[data-time]');
  if (!btn) return;
  selectedTime = btn.dataset.time;
  $$('#times button').forEach(function(b) { b.classList.toggle('active', b === btn); });
});

$('#phone').addEventListener('input', function(e) { e.target.value = formatPhone(e.target.value); });
$('#confirmOrder').addEventListener('click', sendOrder);
$('#successClose').addEventListener('click', function() { renderCatalog(); show('catalog'); });

$('#adminFilter').addEventListener('click', function(e) {
  var btn = e.target.closest('[data-admin-filter]');
  if (btn) { adminFilterCategory = btn.dataset.adminFilter; renderAdmin(); }
});
$('#adminProducts').addEventListener('click', function(e) {
  var edit = e.target.closest('[data-admin-edit]');
  if (edit) openAdminEdit(Number(edit.dataset.adminEdit));
});
$('#adminNewProduct').addEventListener('click', function() { openAdminEdit(null); });
$('#adminRefresh').addEventListener('click', async function() {
  try { await loadProducts(); renderAdmin(); } catch (e) { notify('Ошибка обновления: ' + (e.message || e)); }
});
$('#adminEditForm').addEventListener('submit', saveAdminProduct);
$('#adminEditClose').addEventListener('click', closeAdminEdit);
$('#adminEditCancel').addEventListener('click', closeAdminEdit);
$('#adminDeleteProduct').addEventListener('click', deleteAdminProduct);

$('#adminVariantList').addEventListener('click', function(e) {
  var btn = e.target.closest('[data-admin-edit-variant]');
  if (btn) openVariantEdit(Number($('#adminEditForm').id.value), Number(btn.dataset.adminEditVariant));
});
$('#adminNewVariant').addEventListener('click', function() {
  var pid = Number($('#adminEditForm').id.value);
  if (!pid) return notify('Сначала сохраните товар');
  openVariantEdit(pid, null);
});
$('#adminVariantForm').addEventListener('submit', saveAdminVariant);
$('#adminVariantClose').addEventListener('click', closeVariantEdit);
$('#adminVariantCancel').addEventListener('click', closeVariantEdit);
$('#adminDeleteVariant').addEventListener('click', deleteAdminVariant);

// ============ DIAGNOSTIC ============
window.__pingCheck = async function() {
  try {
    var r = await fetch(API.replace(/\/+$/, '') + '/ping', {
      cache: 'no-store',
      mode: 'cors',
    });
    var text = await r.text();
    notify('ping ' + r.status + '\n' + text.slice(0, 500));
  } catch (e) {
    notify('ping error: ' + (e.message || e));
  }
};

// ============ BOOT ============
async function boot() {
  try {
    checkAdmin();
    await loadProducts();

    var user = tg && tg.initDataUnsafe && tg.initDataUnsafe.user;
    var greet = document.getElementById('greeting');
    if (user && greet) greet.textContent = 'Здравствуйте, ' + (user.first_name || '');

    renderCatalog();
    show('catalog');
  } catch (e) {
    console.error('boot failed:', e);
    var el = document.getElementById('catalogView');
    if (el) {
      el.innerHTML = '<div class="empty">' +
        '<p>Не удалось загрузить каталог.</p>' +
        '<p style="font-size:11px;opacity:.6;word-break:break-all;margin:8px 0;text-align:left">' +
        'API: ' + escapeHtml(API) + '<br>' +
        'Origin: ' + escapeHtml(location.origin) + '<br>' +
        'Same-origin: ' + (isSameOrigin() ? 'yes' : 'no') + '<br>' +
        'Error: ' + escapeHtml(String(e.message || e)) +
        '</p>' +
        '<button onclick="location.reload()">Повторить</button>' +
        '<button onclick="__pingCheck()" style="margin-top:8px">Проверить /ping</button>' +
        '</div>';
    }
  }
}

boot();
