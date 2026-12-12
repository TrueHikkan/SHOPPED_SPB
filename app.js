const tg = window.Telegram?.WebApp;
tg?.ready();
tg?.expand();

const API = 'https://shopped-spb.tecnoakk10.workers.dev';
const DELIVERY_PRICE = 150;
const CART_KEY = 'shopped-cart';

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];

const CATEGORY_NAMES = {
  energy: '⚡ Энергетики',
  liq: '💧 Жидкости',
  pod: '📱 Под-системы',
};

const productsById = new Map();
let products = [];
let cart = loadCart();
let currentProduct = null;
let deliveryType = 'pickup';
let pickupStation = '';
let selectedDate = '';
let selectedTime = '';

let isAdmin = false;
let adminFilterCategory = 'all';

const pickupStations = ['Комендантский проспект','Удельная','Пионерская'];
const metroStations = [
  'Автово','Адмиралтейская','Академическая','Балтийская','Василеостровская',
  'Владимирская','Горьковская','Комендантский проспект','Купчино','Ладожская',
  'Московская','Невский проспект','Пионерская','Площадь Восстания',
  'Площадь Ленина','Приморская','Петроградская','Пушкинская','Садовая',
  'Спасская','Спортивная','Удельная','Фрунзенская','Черная речка','Чкаловская',
];

const placeholder =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg">' +
    '<rect width="100%" height="100%" fill="#888" opacity=".15"/></svg>'
  );

/* Для POST-запросов — Authorization header.
   Для GET-запросов используем ?init_data=... (не вызывает preflight). */
const authHeaders = () => {
  const h = { 'Content-Type': 'application/json' };
  if (tg?.initData) h.Authorization = `tma ${tg.initData}`;
  return h;
};

const withInit = url => {
  if (!tg?.initData) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}init_data=${encodeURIComponent(tg.initData)}`;
};

function money(v) { return `${Number(v || 0).toLocaleString('ru-RU')} ₽`; }

function imageUrl(v) {
  if (!v) return placeholder;
  if (/^https?:\/\//i.test(v)) return v;
  return '/' + String(v).replace(/^\/+/, '');
}

function escapeHtml(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;',
  }[c]));
}

function notify(msg) { tg?.showAlert?.(msg) || alert(msg); }

function confirmDialog(msg) {
  return new Promise(res => {
    if (tg?.showConfirm) tg.showConfirm(msg, res);
    else res(confirm(msg));
  });
}

function loadCart() {
  try {
    const v = JSON.parse(localStorage.getItem(CART_KEY));
    if (!v || typeof v !== 'object') return {};
    return Object.fromEntries(
      Object.entries(v)
        .map(([id, q]) => [id, Math.floor(Number(q))])
        .filter(([, q]) => q > 0 && q <= 999)
    );
  } catch { return {}; }
}
function saveCart() { localStorage.setItem(CART_KEY, JSON.stringify(cart)); }

function show(view) {
  const views = ['catalog','category','cart','checkout','success','admin'];
  for (const v of views) {
    const el = $(`#${v}View`);
    if (el) el.classList.toggle('hidden', v !== view);
  }
  const showBar = ['catalog','cart','admin'].includes(view);
  $('#header')?.classList.toggle('hidden', !showBar);
  $('#tabs')?.classList.toggle('hidden', !showBar);
  window.scrollTo(0, 0);
}

function getProduct(id) { return productsById.get(Number(id)); }
function variants(p) { return Array.isArray(p?.variants) ? p.variants : []; }
function makeCartId(pid, vid = '') {
  return vid === '' ? String(pid) : `${pid}:${vid}`;
}
function parseCartId(id) {
  const [pid, vid] = String(id).split(':');
  const product = getProduct(pid);
  if (!product) return null;
  if (!vid) return { product, variant: null };
  const variant = variants(product).find(v => String(v.id) === vid);
  return variant ? { product, variant } : null;
}
function stock(item) {
  return item.variant ? Number(item.variant.stock || 0) : Number(item.product.stock || 0);
}
function cartEntries() {
  return Object.entries(cart).map(([id, qty]) => {
    const item = parseCartId(id);
    if (!item) return null;
    return {
      id, qty, ...item,
      title: item.variant ? `${item.product.title} — ${item.variant.title}` : item.product.title,
      image: item.variant?.image || item.product.image,
      price: item.product.price,
    };
  }).filter(Boolean);
}
function total() {
  return cartEntries().reduce((s, i) => s + i.price * i.qty, 0);
}
function updateBadge() {
  const n = cartEntries().reduce((s, i) => s + i.qty, 0);
  const el = $('#cartBadge');
  if (el) el.textContent = n ? String(n) : '';
}

async function loadProducts() {
  const url = withInit(`${API}/products`);

  let response;
  try {
    response = await fetch(url, { cache: 'no-store' });
  } catch (e) {
    // fetch() сам упал → сеть / CORS / неверный URL
    throw new Error(
      `network_error [${e.message}] → проверьте CORS-заголовки на worker`
    );
  }

  if (!response.ok) {
    let body = '';
    try { body = await response.text(); } catch {}
    throw new Error(
      `products_${response.status} ${body.slice(0, 300)}`
    );
  }

  const data = await response.json();
  if (!Array.isArray(data)) throw new Error('invalid_products');

  products = data.map(p => ({
    ...p,
    id: Number(p.id),
    price: Number(p.price || 0),
    stock: Math.max(0, Number(p.stock || 0)),
    sortOrder: Number(p.sortOrder || 0),
    purchasePrice: p.purchasePrice != null ? Number(p.purchasePrice) : undefined,
    variants: Array.isArray(p.variants)
      ? p.variants.map(v => ({
          ...v,
          id: Number(v.id),
          stock: Math.max(0, Number(v.stock || 0)),
          sortOrder: Number(v.sortOrder || 0),
        }))
      : null,
  }));

  productsById.clear();
  for (const p of products) productsById.set(p.id, p);

  for (const id of Object.keys(cart)) {
    if (!parseCartId(id)) delete cart[id];
  }
  saveCart();
  updateBadge();
}

  productsById.clear();
  for (const p of products) productsById.set(p.id, p);

  for (const id of Object.keys(cart)) {
    if (!parseCartId(id)) delete cart[id];
  }
  saveCart();
  updateBadge();
}

async function checkAdmin() {
  const tab = document.getElementById('adminTab');
  if (!tab) return; // не падаем, если HTML старый

  if (!tg?.initData) {
    isAdmin = false;
    tab.classList.add('hidden');
    return;
  }

  try {
    const r = await fetch(withInit(`${API}/me`));
    if (!r.ok) throw new Error(`me_${r.status}`);
    const d = await r.json();
    isAdmin = d.isAdmin === true;
  } catch (e) {
    console.warn('checkAdmin:', e);
    isAdmin = false;
  }

  tab.classList.toggle('hidden', !isAdmin);
}

/* ====== CATALOG ====== */
function renderCatalog() {
  const groups = {};
  for (const p of products) (groups[p.category] ||= []).push(p);

  $('#catalogView').innerHTML = `
    <div class="categories">
      ${Object.entries(groups).map(([id, items]) => `
        <button data-category="${escapeHtml(id)}">
          ${escapeHtml(CATEGORY_NAMES[id] || id)}
          <small>${items.length} товаров</small>
        </button>
      `).join('')}
    </div>
  `;
}

function renderCategory(id) {
  $('#categoryTitle').textContent = CATEGORY_NAMES[id] || id;
  $('#products').innerHTML = products
    .filter(p => p.category === id)
    .map(p => {
      const list = variants(p);
      const q = list.length ? list.reduce((s, v) => s + v.stock, 0) : p.stock;
      return `
        <article class="product" data-product="${p.id}">
          <img src="${imageUrl(p.image)}" alt="">
          <b>${escapeHtml(p.title)}</b>
          <small>${escapeHtml(p.desc || '')}</small>
          <span>${q ? `В наличии: ${q}` : 'Нет в наличии'}</span>
          <strong>${money(p.price)}</strong>
          <button data-add="${p.id}" ${q ? '' : 'disabled'}>+</button>
        </article>`;
    }).join('');
}

/* ====== CART ====== */
function renderCart() {
  const entries = cartEntries();
  $('#cartEmpty').classList.toggle('hidden', entries.length > 0);
  $('#cartFooter').classList.toggle('hidden', entries.length === 0);
  $('#cartTotal').textContent = money(total());

  $('#cartItems').innerHTML = entries.map(item => `
    <div class="cart-item">
      <img src="${imageUrl(item.image)}" alt="">
      <div>
        <b>${escapeHtml(item.title)}</b>
        <small>${money(item.price)} × ${item.qty}</small>
        <div>
          <button data-minus="${escapeHtml(item.id)}">−</button>
          ${item.qty}
          <button data-plus="${escapeHtml(item.id)}" ${item.qty >= stock(item) ? 'disabled' : ''}>+</button>
        </div>
      </div>
      <strong>${money(item.price * item.qty)}</strong>
    </div>
  `).join('');
  updateBadge();
}

function addToCart(id) {
  const item = parseCartId(id);
  if (!item) return;
  const cur = cart[id] || 0;
  const avail = stock(item);
  if (!avail) return notify('Товар закончился.');
  if (cur >= avail) return notify(`В наличии только ${avail} шт.`);
  cart[id] = cur + 1;
  saveCart();
  renderCart();
}

/* ====== DETAIL ====== */
function updateBackdrop() {
  const anyOpen =
    !$('#detailView')?.classList.contains('hidden') ||
    !$('#adminEditView')?.classList.contains('hidden') ||
    !$('#adminVariantEditView')?.classList.contains('hidden');
  $('#detailBackdrop')?.classList.toggle('hidden', !anyOpen);
}

function openDetail(id) {
  currentProduct = getProduct(id);
  if (!currentProduct) return;
  $('#detailTitle').textContent = currentProduct.title;
  $('#detailPrice').textContent = money(currentProduct.price);
  $('#detailDescription').textContent = currentProduct.fullDesc || currentProduct.desc || '';
  $('#detailImage').src = imageUrl(currentProduct.image);

  const list = variants(currentProduct);
  $('#detailStock').textContent = list.length
    ? `В наличии: ${list.reduce((s, v) => s + v.stock, 0)}`
    : `В наличии: ${currentProduct.stock}`;

  $('#detailVariants').innerHTML = list.map(v => `
    <button class="variant" data-variant="${v.id}" ${v.stock ? '' : 'disabled'}>
      ${escapeHtml(v.title)} — ${v.stock} шт.
    </button>
  `).join('');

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

/* ====== CHECKOUT ====== */
function initCheckout() {
  deliveryType = 'pickup';
  pickupStation = '';
  selectedDate = new Date().toLocaleDateString('ru-RU').slice(0, 5);
  selectedTime = '';

  $('#phone').value = '';
  $('#comment').value = '';
  $('#promo').value = '';
  $('#metro').value = '';

  $('#pickupStations').innerHTML = pickupStations.map(s =>
    `<button data-pickup="${escapeHtml(s)}">${escapeHtml(s)}</button>`
  ).join('');
  $('#metroList').innerHTML = metroStations.map(s =>
    `<option value="${escapeHtml(s)}">`
  ).join('');

  $('#dates').innerHTML = [0,1,2,3,4,5,6].map(off => {
    const d = new Date();
    d.setDate(d.getDate() + off);
    const v = d.toLocaleDateString('ru-RU').slice(0, 5);
    return `<button class="${off === 0 ? 'active' : ''}" data-date="${v}">${v}</button>`;
  }).join('');

  $('#times').innerHTML = [
    '16:00 – 16:30','16:30 – 17:00','17:00 – 17:30','17:30 – 18:00',
    '18:00 – 18:30','18:30 – 19:00','19:00 – 19:30','19:30 – 20:00',
    '20:00 – 20:30','20:30 – 21:00',
  ].map(t => `<button data-time="${t}">${t}</button>`).join('');

  $('[data-delivery="pickup"]').classList.add('active');
  $('[data-delivery="delivery"]').classList.remove('active');
  $('#pickupBlock').classList.remove('hidden');
  $('#deliveryBlock').classList.add('hidden');
  updateSummary();
}

function updateSummary() {
  const del = deliveryType === 'delivery' ? DELIVERY_PRICE : 0;
  $('#summaryItems').textContent = money(total());
  $('#summaryDelivery').textContent = del ? money(del) : 'Бесплатно';
  $('#summaryTotal').textContent = money(total() + del);
}

function formatPhone(v) {
  let d = String(v || '').replace(/\D/g, '');
  if (d.startsWith('8')) d = '7' + d.slice(1);
  if (!d.startsWith('7')) d = '7' + d;
  d = d.slice(0, 11);
  let r = '+7';
  if (d.length > 1) r += ` ${d.slice(1, 4)}`;
  if (d.length > 4) r += ` ${d.slice(4, 7)}`;
  if (d.length > 7) r += `-${d.slice(7, 9)}`;
  if (d.length > 9) r += `-${d.slice(9, 11)}`;
  return r;
}

async function sendOrder() {
  const phone = $('#phone').value.trim();
  const metro = $('#metro').value.trim();

  if (deliveryType === 'pickup' && !pickupStation) return notify('Выберите станцию самовывоза.');
  if (deliveryType === 'delivery' && !metroStations.includes(metro)) return notify('Выберите станцию метро.');
  if (phone.replace(/\D/g, '').length !== 11) return notify('Введите корректный номер.');
  if (!selectedDate || !selectedTime) return notify('Выберите дату и время.');

  const entries = cartEntries();
  if (!entries.length) return notify('Корзина пуста.');

  const requestId = crypto.randomUUID();
  const button = $('#confirmOrder');
  button.disabled = true;
  button.textContent = 'Отправка…';

  try {
    const response = await fetch(`${API}/order`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        requestId,
        items: entries.map(i => ({
          productId: i.product.id,
          variantId: i.variant?.id || '',
          qty: i.qty,
        })),
        deliveryType, pickupStation, metro,
        date: selectedDate, time: selectedTime,
        phone,
        comment: $('#comment').value.trim(),
        promo: $('#promo').value.trim(),
      }),
    });
    const result = await response.json();

    if (!response.ok || !result.ok) {
      if (result.error === 'insufficient_stock') {
        await loadProducts();
        renderCart();
        notify('Остаток товара изменился.');
      } else if (result.error === 'invalid_init_data' || result.error === 'init_data_required') {
        notify('Переоткройте приложение Telegram.');
      } else {
        notify(`Не удалось оформить заказ (${result.error || response.status}).`);
      }
      return;
    }

    cart = {};
    saveCart();
    updateBadge();
    $('#successNumber').textContent = result.orderNumber;
    show('success');
  } catch (e) {
    console.error(e);
    notify('Ошибка соединения с сервером.');
  } finally {
    button.disabled = false;
    button.textContent = 'Подтвердить заказ';
  }
}

/* ====== ADMIN ====== */
function renderAdmin() {
  const categories = [...new Set(products.map(p => p.category))];
  $('#adminFilter').innerHTML = [
    `<button data-admin-filter="all" class="${adminFilterCategory === 'all' ? 'active' : ''}">Все (${products.length})</button>`,
    ...categories.map(cat => {
      const count = products.filter(p => p.category === cat).length;
      return `<button data-admin-filter="${escapeHtml(cat)}" class="${adminFilterCategory === cat ? 'active' : ''}">${escapeHtml(CATEGORY_NAMES[cat] || cat)} (${count})</button>`;
    }),
  ].join('');

  const list = adminFilterCategory === 'all'
    ? products
    : products.filter(p => p.category === adminFilterCategory);

  $('#adminProducts').innerHTML = list.length
    ? list.map(p => `
        <div class="admin-product" data-admin-product="${p.id}">
          <img src="${imageUrl(p.image)}" alt="">
          <div class="admin-product-info">
            <b>${escapeHtml(p.title)}</b>
            <small>${escapeHtml(p.category)} | Остаток: ${p.stock}${p.variants ? ` | Вариантов: ${p.variants.length}` : ''}</small>
            <small>${p.purchasePrice != null ? `Закупка: ${money(p.purchasePrice)} | ` : ''}Продажа: ${money(p.price)}</small>
          </div>
          <button data-admin-edit="${p.id}" title="Редактировать">✎</button>
        </div>`).join('')
    : '<div class="empty"><p>Нет товаров</p></div>';
}

function openAdminEdit(id) {
  const p = id ? getProduct(id) : null;
  const form = $('#adminEditForm');
  form.reset();
  form.id.value = p?.id || '';
  form.category.value = p?.category || '';
  form.title.value = p?.title || '';
  form.image.value = p?.image || '';
  form.purchasePrice.value = p?.purchasePrice ?? 0;
  form.price.value = p?.price ?? 0;
  form.desc.value = p?.desc || '';
  form.fullDesc.value = p?.fullDesc || '';
  form.stock.value = p?.stock ?? 0;
  form.sortOrder.value = p?.sortOrder ?? 0;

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
  const list = variants(product);
  $('#adminVariantList').innerHTML = list.length
    ? list.map(v => `
        <div class="admin-variant">
          <div>
            <b>${escapeHtml(v.title)}</b>
            <small>Остаток: ${v.stock}</small>
          </div>
          <button data-admin-edit-variant="${v.id}" title="Редактировать">✎</button>
        </div>`).join('')
    : '<p class="hint">Нет вариантов</p>';
}

function openVariantEdit(productId, variantId) {
  const p = getProduct(productId);
  if (!p) return;
  const v = variantId ? variants(p).find(x => x.id === Number(variantId)) : null;
  const form = $('#adminVariantForm');
  form.reset();
  form.id.value = v?.id || '';
  form.productId.value = productId;
  form.title.value = v?.title || '';
  form.image.value = v?.image || '';
  form.stock.value = v?.stock ?? 0;
  form.sortOrder.value = v?.sortOrder ?? 0;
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
  const form = event.target;
  const id = form.id.value ? Number(form.id.value) : null;
  const payload = {
    action: id ? 'update' : 'create',
    id,
    category: form.category.value.trim(),
    title: form.title.value.trim(),
    image: form.image.value.trim(),
    purchasePrice: Number(form.purchasePrice.value) || 0,
    price: Number(form.price.value) || 0,
    desc: form.desc.value,
    fullDesc: form.fullDesc.value,
    stock: Number(form.stock.value) || 0,
    sortOrder: Number(form.sortOrder.value) || 0,
  };

  const btn = form.querySelector('button[type="submit"]');
  btn.disabled = true;
  try {
    const r = await fetch(`${API}/admin/product`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const res = await r.json();
    if (!res.ok) return notify(res.error || 'Ошибка сохранения');
    await loadProducts();
    closeAdminEdit();
    renderAdmin();
    notify('Сохранено');
  } catch (e) {
    console.error(e);
    notify('Ошибка соединения');
  } finally {
    btn.disabled = false;
  }
}

async function deleteAdminProduct() {
  const id = Number($('#adminEditForm').id.value);
  if (!id) return;
  if (!await confirmDialog('Удалить товар и все его варианты?')) return;
  try {
    const r = await fetch(`${API}/admin/product`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ action: 'delete', id }),
    });
    const res = await r.json();
    if (!res.ok) return notify(res.error || 'Ошибка удаления');
    await loadProducts();
    closeAdminEdit();
    renderAdmin();
  } catch (e) {
    console.error(e);
    notify('Ошибка соединения');
  }
}

async function saveAdminVariant(event) {
  event.preventDefault();
  const form = event.target;
  const id = form.id.value ? Number(form.id.value) : null;
  const payload = {
    action: id ? 'update' : 'create',
    id,
    productId: Number(form.productId.value),
    title: form.title.value.trim(),
    image: form.image.value.trim(),
    stock: Number(form.stock.value) || 0,
    sortOrder: Number(form.sortOrder.value) || 0,
  };
  const btn = form.querySelector('button[type="submit"]');
  btn.disabled = true;
  try {
    const r = await fetch(`${API}/admin/variant`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify(payload),
    });
    const res = await r.json();
    if (!res.ok) return notify(res.error || 'Ошибка сохранения');
    await loadProducts();
    closeVariantEdit();
    openAdminEdit(payload.productId);
    renderAdmin();
  } catch (e) {
    console.error(e);
    notify('Ошибка соединения');
  } finally {
    btn.disabled = false;
  }
}

async function deleteAdminVariant() {
  const form = $('#adminVariantForm');
  const id = Number(form.id.value);
  const productId = Number(form.productId.value);
  if (!id) return;
  if (!await confirmDialog('Удалить вариант?')) return;
  try {
    const r = await fetch(`${API}/admin/variant`, {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ action: 'delete', id }),
    });
    const res = await r.json();
    if (!res.ok) return notify(res.error || 'Ошибка удаления');
    await loadProducts();
    closeVariantEdit();
    openAdminEdit(productId);
    renderAdmin();
  } catch (e) {
    console.error(e);
    notify('Ошибка соединения');
  }
}

/* ====== EVENTS ====== */
$('#catalogView').addEventListener('click', e => {
  const btn = e.target.closest('[data-category]');
  if (!btn) return;
  renderCategory(btn.dataset.category);
  show('category');
});

$('#products').addEventListener('click', e => {
  const add = e.target.closest('[data-add]');
  const prod = e.target.closest('[data-product]');
  if (add) {
    const item = getProduct(add.dataset.add);
    if (variants(item).length) openDetail(item.id);
    else addToCart(makeCartId(item.id));
    return;
  }
  if (prod) openDetail(prod.dataset.product);
});

$('#detailAdd').addEventListener('click', () => {
  if (!currentProduct) return;
  addToCart(makeCartId(currentProduct.id));
  closeDetail();
});
$('#detailVariants').addEventListener('click', e => {
  const btn = e.target.closest('[data-variant]');
  if (!btn || !currentProduct) return;
  addToCart(makeCartId(currentProduct.id, btn.dataset.variant));
  closeDetail();
});
$('#detailClose').addEventListener('click', closeDetail);
$('#detailBackdrop').addEventListener('click', () => {
  closeDetail();
  closeAdminEdit();
  closeVariantEdit();
});

$('#cartItems').addEventListener('click', e => {
  const plus = e.target.closest('[data-plus]');
  const minus = e.target.closest('[data-minus]');
  if (plus) addToCart(plus.dataset.plus);
  if (minus) {
    const id = minus.dataset.minus;
    cart[id]--;
    if (cart[id] <= 0) delete cart[id];
    saveCart();
    renderCart();
  }
});

$('#catalogTab').addEventListener('click', () => { renderCatalog(); show('catalog'); });
$('#cartTab').addEventListener('click', () => { renderCart(); show('cart'); });
$('#adminTab')?.addEventListener('click', () => { renderAdmin(); show('admin'); });
$('#categoryBack').addEventListener('click', () => { renderCatalog(); show('catalog'); });

$('#checkoutButton').addEventListener('click', async () => {
  const btn = $('#checkoutButton');
  btn.disabled = true;
  try {
    await loadProducts();
    renderCart();
    if (cartEntries().length) {
      initCheckout();
      show('checkout');
    }
  } catch { notify('Не удалось обновить каталог.'); }
  finally { btn.disabled = false; }
});

$('#checkoutBack').addEventListener('click', () => { renderCart(); show('cart'); });
$('#cancelOrder').addEventListener('click', () => { renderCart(); show('cart'); });

$$('[data-delivery]').forEach(btn => {
  btn.addEventListener('click', () => {
    deliveryType = btn.dataset.delivery;
    $$('[data-delivery]').forEach(b => b.classList.toggle('active', b === btn));
    $('#pickupBlock').classList.toggle('hidden', deliveryType !== 'pickup');
    $('#deliveryBlock').classList.toggle('hidden', deliveryType !== 'delivery');
    updateSummary();
  });
});

$('#pickupStations').addEventListener('click', e => {
  const btn = e.target.closest('[data-pickup]');
  if (!btn) return;
  pickupStation = btn.dataset.pickup;
  $$('#pickupStations button').forEach(b => b.classList.toggle('active', b === btn));
});

$('#dates').addEventListener('click', e => {
  const btn = e.target.closest('[data-date]');
  if (!btn) return;
  selectedDate = btn.dataset.date;
  $$('#dates button').forEach(b => b.classList.toggle('active', b === btn));
});

$('#times').addEventListener('click', e => {
  const btn = e.target.closest('[data-time]');
  if (!btn) return;
  selectedTime = btn.dataset.time;
  $$('#times button').forEach(b => b.classList.toggle('active', b === btn));
});

$('#phone').addEventListener('input', e => {
  e.target.value = formatPhone(e.target.value);
});

$('#confirmOrder').addEventListener('click', sendOrder);
$('#successClose').addEventListener('click', () => { renderCatalog(); show('catalog'); });

/* Admin events */
$('#adminFilter')?.addEventListener('click', e => {
  const btn = e.target.closest('[data-admin-filter]');
  if (!btn) return;
  adminFilterCategory = btn.dataset.adminFilter;
  renderAdmin();
});
$('#adminProducts')?.addEventListener('click', e => {
  const edit = e.target.closest('[data-admin-edit]');
  if (edit) openAdminEdit(Number(edit.dataset.adminEdit));
});
$('#adminNewProduct')?.addEventListener('click', () => openAdminEdit(null));
$('#adminRefresh')?.addEventListener('click', async () => {
  try { await loadProducts(); renderAdmin(); }
  catch { notify('Ошибка обновления'); }
});
$('#adminEditForm')?.addEventListener('submit', saveAdminProduct);
$('#adminEditClose')?.addEventListener('click', closeAdminEdit);
$('#adminEditCancel')?.addEventListener('click', closeAdminEdit);
$('#adminDeleteProduct')?.addEventListener('click', deleteAdminProduct);

$('#adminVariantList')?.addEventListener('click', e => {
  const btn = e.target.closest('[data-admin-edit-variant]');
  if (!btn) return;
  const pid = Number($('#adminEditForm').id.value);
  openVariantEdit(pid, Number(btn.dataset.adminEditVariant));
});
$('#adminNewVariant')?.addEventListener('click', () => {
  const pid = Number($('#adminEditForm').id.value);
  if (!pid) return notify('Сначала сохраните товар');
  openVariantEdit(pid, null);
});
$('#adminVariantForm')?.addEventListener('submit', saveAdminVariant);
$('#adminVariantClose')?.addEventListener('click', closeVariantEdit);
$('#adminVariantCancel')?.addEventListener('click', closeVariantEdit);
$('#adminDeleteVariant')?.addEventListener('click', deleteAdminVariant);

/* ====== BOOT ====== */
async function boot() {
  try {
    try { await checkAdmin(); } catch (e) { console.warn('checkAdmin:', e); }

    await loadProducts();

    try {
      const user = tg?.initDataUnsafe?.user;
      const el = document.getElementById('greeting');
      if (user && el) el.textContent = `Здравствуйте, ${user.first_name || ''}`;
    } catch (e) { console.warn('greeting:', e); }

    renderCatalog();
    show('catalog');
  } catch (e) {
    console.error('boot failed:', e);
    const el = document.getElementById('catalogView');
    if (el) {
      el.innerHTML = `
        <div class="empty">
          <p>Не удалось загрузить каталог.</p>
          <p style="font-size:11px;opacity:.6;word-break:break-all;margin:8px 0">
            ${escapeHtml(String(e?.message || e))}
          </p>
          <button onclick="location.reload()">Повторить</button>
        </div>`;
    }
  }
}

boot();
