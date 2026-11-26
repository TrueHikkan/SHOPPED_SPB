const tg = window.Telegram?.WebApp;
tg?.ready();
tg?.expand();

const API = 'https://shopped-spb.tecnoakk10.workers.dev';
const DELIVERY_PRICE = 150;
const CART_KEY = 'shopped-cart';

const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];

const productsById = new Map();
let products = [];
let cart = loadCart();
let currentProduct = null;
let deliveryType = 'pickup';
let pickupStation = '';
let selectedDate = '';
let selectedTime = '';

const pickupStations = [
  'Комендантский проспект',
  'Удельная',
  'Пионерская',
];

const metroStations = [
  'Автово',
  'Адмиралтейская',
  'Академическая',
  'Балтийская',
  'Василеостровская',
  'Владимирская',
  'Горьковская',
  'Комендантский проспект',
  'Купчино',
  'Ладожская',
  'Московская',
  'Невский проспект',
  'Пионерская',
  'Площадь Восстания',
  'Площадь Ленина',
  'Приморская',
  'Петроградская',
  'Пушкинская',
  'Садовая',
  'Спасская',
  'Спортивная',
  'Удельная',
  'Фрунзенская',
  'Черная речка',
  'Чкаловская',
];

const placeholder =
  'data:image/svg+xml;charset=utf-8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg">' +
    '<rect width="100%" height="100%" fill="#888" opacity=".15"/>' +
    '</svg>'
  );

function money(value) {
  return `${Number(value || 0).toLocaleString('ru-RU')} ₽`;
}

function imageUrl(value) {
  if (!value) return placeholder;

  if (/^https?:\/\//i.test(value)) {
    return value;
  }

  return '/' + String(value).replace(/^\/+/, '');
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }[char]));
}

function notify(message) {
  tg?.showAlert?.(message) || alert(message);
}

function loadCart() {
  try {
    const value = JSON.parse(localStorage.getItem(CART_KEY));

    if (!value || typeof value !== 'object') {
      return {};
    }

    return Object.fromEntries(
      Object.entries(value)
        .map(([id, qty]) => [id, Math.floor(Number(qty))])
        .filter(([, qty]) => qty > 0 && qty <= 999)
    );
  } catch {
    return {};
  }
}

function saveCart() {
  localStorage.setItem(CART_KEY, JSON.stringify(cart));
}

function show(view) {
  const views = [
    '#catalogView',
    '#categoryView',
    '#cartView',
    '#checkoutView',
    '#successView',
  ];

  for (const selector of views) {
    $(selector).classList.toggle(
      'hidden',
      selector !== `#${view}View`
    );
  }

  $('#header').classList.toggle(
    'hidden',
    !['catalog', 'cart'].includes(view)
  );

  $('#tabs').classList.toggle(
    'hidden',
    !['catalog', 'cart'].includes(view)
  );

  window.scrollTo(0, 0);
}

function getProduct(id) {
  return productsById.get(Number(id));
}

function variants(product) {
  return Array.isArray(product?.variants)
    ? product.variants
    : [];
}

function makeCartId(productId, variantId = '') {
  return variantId === ''
    ? String(productId)
    : `${productId}:${variantId}`;
}

function parseCartId(id) {
  const [productId, variantId] = String(id).split(':');
  const product = getProduct(productId);

  if (!product) return null;

  if (!variantId) {
    return { product, variant: null };
  }

  const variant = variants(product)
    .find(item => String(item.id) === variantId);

  return variant ? { product, variant } : null;
}

function stock(item) {
  return item.variant
    ? Number(item.variant.stock || 0)
    : Number(item.product.stock || 0);
}

function cartEntries() {
  return Object.entries(cart)
    .map(([id, qty]) => {
      const item = parseCartId(id);

      if (!item) return null;

      return {
        id,
        qty,
        ...item,
        title: item.variant
          ? `${item.product.title} — ${item.variant.title}`
          : item.product.title,
        image: item.variant?.image || item.product.image,
        price: item.product.price,
      };
    })
    .filter(Boolean);
}

function total() {
  return cartEntries()
    .reduce((sum, item) => sum + item.price * item.qty, 0);
}

function updateBadge() {
  const count = cartEntries()
    .reduce((sum, item) => sum + item.qty, 0);

  $('#cartBadge').textContent = count ? String(count) : '';
}

async function loadProducts() {
  const response = await fetch(`${API}/products`, {
    cache: 'no-store',
  });

  if (!response.ok) {
    throw new Error(`products_${response.status}`);
  }

  const data = await response.json();

  if (!Array.isArray(data)) {
    throw new Error('invalid_products');
  }

  products = data.map(product => ({
    ...product,
    id: Number(product.id),
    price: Number(product.price || 0),
    stock: Math.max(0, Number(product.stock || 0)),
    variants: Array.isArray(product.variants)
      ? product.variants.map(variant => ({
          ...variant,
          id: Number(variant.id),
          stock: Math.max(0, Number(variant.stock || 0)),
        }))
      : null,
  }));

  productsById.clear();

  for (const product of products) {
    productsById.set(product.id, product);
  }

  for (const id of Object.keys(cart)) {
    if (!parseCartId(id)) {
      delete cart[id];
    }
  }

  saveCart();
  updateBadge();
}

function renderCatalog() {
  const groups = {};

  for (const product of products) {
    (groups[product.category] ||= []).push(product);
  }

  $('#catalogView').innerHTML = `
    <div class="categories">
      ${Object.entries(groups).map(([id, items]) => `
        <button data-category="${escapeHtml(id)}">
          ${escapeHtml(id)}
          <small>${items.length} товаров</small>
        </button>
      `).join('')}
    </div>
  `;
}

function renderCategory(id) {
  $('#categoryTitle').textContent = id;

  $('#products').innerHTML = products
    .filter(product => product.category === id)
    .map(product => {
      const list = variants(product);
      const quantity = list.length
        ? list.reduce((sum, item) => sum + item.stock, 0)
        : product.stock;

      return `
        <article class="product" data-product="${product.id}">
          <img src="${imageUrl(product.image)}" alt="">
          <b>${escapeHtml(product.title)}</b>
          <small>${escapeHtml(product.desc || '')}</small>
          <span>${quantity ? `В наличии: ${quantity}` : 'Нет в наличии'}</span>
          <strong>${money(product.price)}</strong>
          <button
            data-add="${product.id}"
            ${quantity ? '' : 'disabled'}
          >+</button>
        </article>
      `;
    }).join('');
}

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
          <button
            data-plus="${escapeHtml(item.id)}"
            ${item.qty >= stock(item) ? 'disabled' : ''}
          >+</button>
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

  const current = cart[id] || 0;
  const available = stock(item);

  if (!available) {
    notify('Товар закончился.');
    return;
  }

  if (current >= available) {
    notify(`В наличии только ${available} шт.`);
    return;
  }

  cart[id] = current + 1;
  saveCart();
  renderCart();
}

function openDetail(id) {
  currentProduct = getProduct(id);

  if (!currentProduct) return;

  $('#detailTitle').textContent = currentProduct.title;
  $('#detailPrice').textContent = money(currentProduct.price);
  $('#detailDescription').textContent =
    currentProduct.fullDesc || currentProduct.desc || '';
  $('#detailImage').src = imageUrl(currentProduct.image);

  const list = variants(currentProduct);

  $('#detailStock').textContent = list.length
    ? `В наличии: ${list.reduce((s, v) => s + v.stock, 0)}`
    : `В наличии: ${currentProduct.stock}`;

  $('#detailVariants').innerHTML = list.map(variant => `
    <button
      class="variant"
      data-variant="${variant.id}"
      ${variant.stock ? '' : 'disabled'}
    >
      ${escapeHtml(variant.title)}
      — ${variant.stock} шт.
    </button>
  `).join('');

  $('#detailAdd').classList.toggle('hidden', list.length > 0);
  $('#detailAdd').disabled =
    !list.length && currentProduct.stock <= 0;

  $('#detailBackdrop').classList.remove('hidden');
  $('#detailView').classList.remove('hidden');
}

function closeDetail() {
  $('#detailBackdrop').classList.add('hidden');
  $('#detailView').classList.add('hidden');
  currentProduct = null;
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

  $('#pickupStations').innerHTML =
    pickupStations.map(item => `
      <button data-pickup="${escapeHtml(item)}">
        ${escapeHtml(item)}
      </button>
    `).join('');

  $('#metroList').innerHTML =
    metroStations.map(item =>
      `<option value="${escapeHtml(item)}">`
    ).join('');

  $('#dates').innerHTML = [0, 1, 2, 3, 4, 5, 6]
    .map(offset => {
      const date = new Date();
      date.setDate(date.getDate() + offset);

      const value = date.toLocaleDateString('ru-RU')
        .slice(0, 5);

      return `
        <button
          class="${offset === 0 ? 'active' : ''}"
          data-date="${value}"
        >
          ${value}
        </button>
      `;
    }).join('');

  $('#times').innerHTML = [
    '16:00 – 16:30',
    '16:30 – 17:00',
    '17:00 – 17:30',
    '17:30 – 18:00',
    '18:00 – 18:30',
    '18:30 – 19:00',
    '19:00 – 19:30',
    '19:30 – 20:00',
    '20:00 – 20:30',
    '20:30 – 21:00',
  ].map(value => `
    <button data-time="${value}">
      ${value}
    </button>
  `).join('');

  $('[data-delivery="pickup"]').classList.add('active');
  $('[data-delivery="delivery"]').classList.remove('active');

  $('#pickupBlock').classList.remove('hidden');
  $('#deliveryBlock').classList.add('hidden');

  updateSummary();
}

function updateSummary() {
  const delivery =
    deliveryType === 'delivery' ? DELIVERY_PRICE : 0;

  $('#summaryItems').textContent = money(total());
  $('#summaryDelivery').textContent =
    delivery ? money(delivery) : 'Бесплатно';
  $('#summaryTotal').textContent = money(total() + delivery);
}

function formatPhone(value) {
  let digits = String(value || '').replace(/\D/g, '');

  if (digits.startsWith('8')) {
    digits = '7' + digits.slice(1);
  }

  if (!digits.startsWith('7')) {
    digits = '7' + digits;
  }

  digits = digits.slice(0, 11);

  let result = '+7';

  if (digits.length > 1) result += ` ${digits.slice(1, 4)}`;
  if (digits.length > 4) result += ` ${digits.slice(4, 7)}`;
  if (digits.length > 7) result += `-${digits.slice(7, 9)}`;
  if (digits.length > 9) result += `-${digits.slice(9, 11)}`;

  return result;
}

async function sendOrder() {
  const phone = $('#phone').value.trim();
  const metro = $('#metro').value.trim();

  if (deliveryType === 'pickup' && !pickupStation) {
    notify('Выберите станцию самовывоза.');
    return;
  }

  if (deliveryType === 'delivery' &&
      !metroStations.includes(metro)) {
    notify('Выберите станцию метро.');
    return;
  }

  if (phone.replace(/\D/g, '').length !== 11) {
    notify('Введите корректный номер телефона.');
    return;
  }

  if (!selectedDate || !selectedTime) {
    notify('Выберите дату и время.');
    return;
  }

  const entries = cartEntries();

  if (!entries.length) {
    notify('Корзина пуста.');
    return;
  }

  const requestId = crypto.randomUUID();
  const button = $('#confirmOrder');

  button.disabled = true;
  button.textContent = 'Отправка…';

  try {
    const response = await fetch(`${API}/order`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        requestId,
        initData: tg?.initData || '',
        items: entries.map(item => ({
          productId: item.product.id,
          variantId: item.variant?.id || '',
          qty: item.qty,
        })),
        deliveryType,
        pickupStation,
        metro,
        date: selectedDate,
        time: selectedTime,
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
      } else if (
        result.error === 'invalid_init_data' ||
        result.error === 'init_data_required'
      ) {
        notify('Переоткройте приложение Telegram.');
      } else {
        notify('Не удалось оформить заказ.');
      }

      return;
    }

    cart = {};
    saveCart();
    updateBadge();

    $('#successNumber').textContent = result.orderNumber;
    show('success');
  } catch (error) {
    console.error(error);
    notify('Ошибка соединения с сервером.');
  } finally {
    button.disabled = false;
    button.textContent = 'Подтвердить заказ';
  }
}

$('#catalogView').addEventListener('click', event => {
  const button = event.target.closest('[data-category]');

  if (!button) return;

  renderCategory(button.dataset.category);
  show('category');
});

$('#products').addEventListener('click', event => {
  const add = event.target.closest('[data-add]');
  const product = event.target.closest('[data-product]');

  if (add) {
    const item = getProduct(add.dataset.add);

    if (variants(item).length) {
      openDetail(item.id);
    } else {
      addToCart(makeCartId(item.id));
    }

    return;
  }

  if (product) {
    openDetail(product.dataset.product);
  }
});

$('#detailAdd').addEventListener('click', () => {
  if (!currentProduct) return;

  addToCart(makeCartId(currentProduct.id));
  closeDetail();
});

$('#detailVariants').addEventListener('click', event => {
  const button = event.target.closest('[data-variant]');

  if (!button || !currentProduct) return;

  addToCart(
    makeCartId(currentProduct.id, button.dataset.variant)
  );

  closeDetail();
});

$('#detailClose').addEventListener('click', closeDetail);
$('#detailBackdrop').addEventListener('click', closeDetail);

$('#cartItems').addEventListener('click', event => {
  const plus = event.target.closest('[data-plus]');
  const minus = event.target.closest('[data-minus]');

  if (plus) addToCart(plus.dataset.plus);

  if (minus) {
    const id = minus.dataset.minus;

    cart[id]--;

    if (cart[id] <= 0) {
      delete cart[id];
    }

    saveCart();
    renderCart();
  }
});

$('#catalogTab').addEventListener('click', () => {
  renderCatalog();
  show('catalog');
});

$('#cartTab').addEventListener('click', () => {
  renderCart();
  show('cart');
});

$('#categoryBack').addEventListener('click', () => {
  renderCatalog();
  show('catalog');
});

$('#checkoutButton').addEventListener('click', async () => {
  const button = $('#checkoutButton');

  button.disabled = true;

  try {
    await loadProducts();
    renderCart();

    if (cartEntries().length) {
      initCheckout();
      show('checkout');
    }
  } catch {
    notify('Не удалось обновить каталог.');
  } finally {
    button.disabled = false;
  }
});

$('#checkoutBack').addEventListener('click', () => {
  renderCart();
  show('cart');
});

$('#cancelOrder').addEventListener('click', () => {
  renderCart();
  show('cart');
});

$$('[data-delivery]').forEach(button => {
  button.addEventListener('click', () => {
    deliveryType = button.dataset.delivery;

    $$('[data-delivery]').forEach(item => {
      item.classList.toggle('active', item === button);
    });

    $('#pickupBlock').classList.toggle(
      'hidden',
      deliveryType !== 'pickup'
    );

    $('#deliveryBlock').classList.toggle(
      'hidden',
      deliveryType !== 'delivery'
    );

    updateSummary();
  });
});

$('#pickupStations').addEventListener('click', event => {
  const button = event.target.closest('[data-pickup]');

  if (!button) return;

  pickupStation = button.dataset.pickup;

  $$('#pickupStations button').forEach(item => {
    item.classList.toggle('active', item === button);
  });
});

$('#dates').addEventListener('click', event => {
  const button = event.target.closest('[data-date]');

  if (!button) return;

  selectedDate = button.dataset.date;

  $$('#dates button').forEach(item => {
    item.classList.toggle('active', item === button);
  });
});

$('#times').addEventListener('click', event => {
  const button = event.target.closest('[data-time]');

  if (!button) return;

  selectedTime = button.dataset.time;

  $$('#times button').forEach(item => {
    item.classList.toggle('active', item === button);
  });
});

$('#phone').addEventListener('input', event => {
  event.target.value = formatPhone(event.target.value);
});

$('#confirmOrder').addEventListener('click', sendOrder);

$('#successClose').addEventListener('click', () => {
  renderCatalog();
  show('catalog');
});

async function boot() {
  try {
    await loadProducts();

    const user = tg?.initDataUnsafe?.user;

    if (user) {
      $('#greeting').textContent =
        `Здравствуйте, ${user.first_name || ''}`;
    }

    renderCatalog();
    show('catalog');
  } catch (error) {
    console.error(error);

    $('#catalogView').innerHTML = `
      <div class="empty">
        <p>Не удалось загрузить каталог.</p>
        <button onclick="location.reload()">
          Повторить
        </button>
      </div>
    `;
  }
}

boot();
