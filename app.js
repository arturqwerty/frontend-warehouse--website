const store = window.WarehouseLocal.createClient();
const state = { warehouses: [], warehouseId: '', search: '', page: 1, limit: 20, total: 0 };
const productList = document.querySelector('#product-list');
const options = document.querySelector('#warehouse-options');
const trigger = document.querySelector('#warehouse-trigger');
const selection = document.querySelector('#warehouse-selection');
const previous = document.querySelector('#previous-page');
const next = document.querySelector('#next-page');
const searchInput = document.querySelector('#product-search');
const table = document.querySelector('#catalog-table');
const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 });
let productsRequest = 0;
let metricsRequest = 0;
let warehousesLoading = false;
let sessionEpoch = 0;
let productsLoading = false;
let productsFailed = false;
let searchTimer;

function textCell(value, className) {
  const cell = document.createElement('td');
  cell.className = className;
  cell.textContent = value ?? '—';
  return cell;
}
function safeImageUrl(value) {
  if (!value) return null;
  try {
    const url = new URL(value, document.baseURI);
    return ['http:', 'https:'].includes(url.protocol) ? url.href : null;
  } catch { return null; }
}
function renderProducts(items) {
  productList.replaceChildren();
  if (!items.length) {
    const row = document.createElement('tr');
    const cell = textCell(state.search ? 'По вашему запросу товары не найдены.' : 'На выбранных складах пока нет товаров.', 'empty-row');
    cell.colSpan = 5;
    row.append(cell);
    productList.append(row);
    return;
  }
  items.forEach((product) => {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    const name = document.createElement('div');
    name.className = 'product-name';
    const thumb = document.createElement('span');
    thumb.className = 'product-thumb';
    thumb.setAttribute('aria-hidden', 'true');
    thumb.textContent = '▣';
    const url = safeImageUrl(product.image_url);
    if (url) {
      const image = document.createElement('img');
      image.alt = '';
      image.loading = 'lazy';
      image.addEventListener('error', () => { thumb.textContent = '▣'; }, { once: true });
      image.src = url;
      thumb.replaceChildren(image);
    }
    const label = document.createElement('span');
    label.textContent = product.name ?? 'Без названия';
    name.append(thumb, label);
    cell.append(name);
    const quantity = textCell('', '');
    const badge = document.createElement('span');
    badge.className = 'quantity';
    badge.textContent = Number.isFinite(product.count) ? `${number.format(product.count)} шт.` : '—';
    quantity.append(badge);
    row.append(cell, textCell(product.sku, 'sku'), textCell(Number.isFinite(product.price) ? `${number.format(product.price)} ₽` : '—', 'price'), quantity, textCell(product.warehouse_name, 'warehouse'));
    productList.append(row);
  });
}
function updatePagination() {
  const pages = Math.max(1, Math.ceil(state.total / state.limit));
  previous.disabled = productsLoading || productsFailed || state.page <= 1;
  next.disabled = productsLoading || productsFailed || state.page >= pages;
  document.querySelector('#page-label').textContent = `Страница ${state.page} из ${pages}`;
}
function renderWarehouses() {
  options.replaceChildren();
  [{ id: '', name: 'Все склады' }, ...state.warehouses].forEach((warehouse) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'warehouse-option';
    button.setAttribute('role', 'option');
    button.setAttribute('aria-selected', String(warehouse.id === state.warehouseId));
    button.dataset.warehouseId = warehouse.id;
    button.textContent = warehouse.name;
    options.append(button);
  });
  selection.textContent = state.warehouses.find((item) => item.id === state.warehouseId)?.name ?? 'Все склады';
}
function closeWarehouseMenu() {
  options.hidden = true;
  trigger.setAttribute('aria-expanded', 'false');
}
async function loadWarehouses() {
  if (warehousesLoading) return;
  warehousesLoading = true;
  const epoch = sessionEpoch;
  trigger.disabled = true;
  try {
    const warehouses = await store.getWarehouses();
    if (epoch !== sessionEpoch) return;
    state.warehouses = warehouses;
    renderWarehouses();
    trigger.title = '';
    document.querySelector('#warehouse-message').textContent = state.warehouses.length ? '' : 'У вас пока нет складов.';
  } catch {
    if (epoch !== sessionEpoch) return;
    document.querySelector('#warehouse-message').textContent = 'Не удалось загрузить список складов. Попробуйте обновить данные.';
  } finally {
    if (epoch === sessionEpoch) { warehousesLoading = false; trigger.disabled = false; }
  }
}
async function loadProducts() {
  const request = ++productsRequest;
  productsLoading = true;
  productsFailed = false;
  table.setAttribute('aria-busy', 'true');
  productList.replaceChildren();
  document.querySelector('#product-count').textContent = '';
  document.querySelector('#catalog-message').textContent = 'Загрузка товаров…';
  updatePagination();
  try {
    const data = await store.getProducts(state);
    if (request !== productsRequest) return;
    state.total = data.total_items;
    const lastPage = Math.max(1, Math.ceil(state.total / state.limit));
    if (state.page > lastPage) { state.page = lastPage; return loadProducts(); }
    renderProducts(data.items);
    document.querySelector('#catalog-message').textContent = '';
    const first = data.items.length ? (state.page - 1) * state.limit + 1 : 0;
    const last = data.items.length ? first + data.items.length - 1 : 0;
    document.querySelector('#product-count').textContent = `${first}–${last} из ${number.format(data.total_items)}`;
  } catch (error) {
    if (request !== productsRequest) return;
    productsFailed = true;
    state.total = 0;
    document.querySelector('#catalog-message').textContent = `Не удалось загрузить товары. ${error.message} Нажмите «Обновить данные».`;
  } finally {
    if (request === productsRequest) {
      productsLoading = false;
      table.setAttribute('aria-busy', 'false');
      updatePagination();
    }
  }
}
async function loadMetrics() {
  const request = ++metricsRequest;
  const count = document.querySelector('#total-count');
  const price = document.querySelector('#total-price');
  const message = document.querySelector('#metrics-message');
  count.textContent = price.textContent = '—';
  message.textContent = 'Загрузка метрик…';
  try {
    const data = await store.getMetrics({ warehouseId: state.warehouseId });
    if (request !== metricsRequest) return;
    count.textContent = `${number.format(data.total_count)} шт.`;
    price.textContent = `${number.format(data.total_price)} ₽`;
    message.textContent = '';
  } catch {
    if (request !== metricsRequest) return;
    message.textContent = 'Не удалось загрузить метрики. Попробуйте обновить данные.';
  }
}
trigger.addEventListener('click', () => {
  const open = trigger.getAttribute('aria-expanded') !== 'true';
  options.hidden = !open;
  trigger.setAttribute('aria-expanded', String(open));
  if (open) options.querySelector('[aria-selected="true"]')?.focus();
});
options.addEventListener('click', (event) => {
  const option = event.target.closest('[data-warehouse-id]');
  if (!option) return;
  clearTimeout(searchTimer);
  state.warehouseId = option.dataset.warehouseId;
  state.search = searchInput.value.trim();
  state.page = 1;
  renderWarehouses();
  closeWarehouseMenu();
  trigger.focus();
  loadProducts();
  loadMetrics();
});
options.addEventListener('keydown', (event) => {
  const buttons = [...options.querySelectorAll('button')];
  const index = buttons.indexOf(document.activeElement);
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    buttons[(index + (event.key === 'ArrowDown' ? 1 : -1) + buttons.length) % buttons.length]?.focus();
  }
  if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault();
    buttons[event.key === 'Home' ? 0 : buttons.length - 1]?.focus();
  }
});
trigger.addEventListener('keydown', (event) => {
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') { event.preventDefault(); if (options.hidden) trigger.click(); }
});
document.addEventListener('click', (event) => {
  if (!event.target.closest('#warehouse-picker')) closeWarehouseMenu();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !options.hidden) { closeWarehouseMenu(); trigger.focus(); }
});
document.querySelector('#warehouse-picker').addEventListener('focusout', (event) => {
  if (!event.currentTarget.contains(event.relatedTarget)) closeWarehouseMenu();
});
searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  // Ignore a previous result while a new search is pending.
  productsRequest++;
  productsLoading = true;
  table.setAttribute('aria-busy', 'true');
  productList.replaceChildren();
  document.querySelector('#product-count').textContent = '';
  document.querySelector('#catalog-message').textContent = 'Поиск товаров…';
  updatePagination();
  searchTimer = setTimeout(() => {
    state.search = searchInput.value.trim();
    state.page = 1;
    loadProducts();
  }, 400);
});
previous.addEventListener('click', () => { if (previous.disabled) return; state.page--; loadProducts(); });
next.addEventListener('click', () => { if (next.disabled) return; state.page++; loadProducts(); });
document.querySelector('#reload-data').addEventListener('click', () => {
  clearTimeout(searchTimer);
  const search = searchInput.value.trim();
  if (search !== state.search) state.page = 1;
  state.search = search;
  loadWarehouses(); loadProducts(); loadMetrics();
});
const dialog = document.querySelector('#auth-dialog');
const form = document.querySelector('#auth-form');
const message = document.querySelector('#form-message');
const title = document.querySelector('#auth-title');
const description = document.querySelector('#auth-description');
const password = document.querySelector('#password');
const submit = document.querySelector('#submit-auth');
const loginTab = document.querySelector('#login-tab');
const registerTab = document.querySelector('#register-tab');
const shell = document.querySelector('.app-shell');
const logoutButton = document.querySelector('#logout-button');
const checking = document.querySelector('#session-check');
let mode = 'login';
let currentUser = null;
let authBusy = false;

function setMode(nextMode) {
  mode = nextMode;
  const registering = mode === 'register';
  title.textContent = registering ? 'Создать аккаунт' : 'Вход в систему';
  description.textContent = registering ? 'Заполните поля, чтобы зарегистрироваться.' : 'Введите данные своей учётной записи.';
  submit.textContent = registering ? 'Зарегистрироваться' : 'Войти';
  password.autocomplete = registering ? 'new-password' : 'current-password';
  loginTab.classList.toggle('selected', !registering);
  registerTab.classList.toggle('selected', registering);
  loginTab.setAttribute('aria-selected', String(!registering));
  registerTab.setAttribute('aria-selected', String(registering));
  message.textContent = '';
  message.className = 'form-message';
}
function showLogin(text = '') {
  sessionEpoch++;
  currentUser = null;
  clearTimeout(searchTimer);
  productsRequest++;
  metricsRequest++;
  warehousesLoading = false;
  state.warehouses = []; state.warehouseId = ''; state.search = ''; state.page = 1; state.total = 0;
  searchInput.value = '';
  productList.replaceChildren(); renderWarehouses(); closeWarehouseMenu();
  document.querySelector('#total-count').textContent = document.querySelector('#total-price').textContent = '—';
  shell.hidden = true;
  checking.hidden = true;
  form.reset();
  password.type = 'password';
  document.querySelector('#password-toggle').textContent = 'Показать';
  document.querySelector('#password-toggle').setAttribute('aria-label', 'Показать пароль');
  setMode('login');
  message.textContent = text;
  if (!dialog.open) dialog.showModal();
}
function openAccount(user) {
  currentUser = user;
  checking.hidden = true;
  shell.hidden = false;
  dialog.close();
  form.reset();
  document.querySelector('.profile-label').textContent = user.email;
  document.querySelector('#account-button').setAttribute('aria-label', `Аккаунт: ${user.email}`);
  loadWarehouses(); loadProducts(); loadMetrics();
}
dialog.addEventListener('cancel', (event) => { if (!currentUser) event.preventDefault(); });
loginTab.addEventListener('click', () => { if (!authBusy) setMode('login'); });
registerTab.addEventListener('click', () => { if (!authBusy) setMode('register'); });
document.querySelector('#password-toggle').addEventListener('click', (event) => {
  const showing = password.type === 'password';
  password.type = showing ? 'text' : 'password';
  event.currentTarget.textContent = showing ? 'Скрыть' : 'Показать';
  event.currentTarget.setAttribute('aria-label', showing ? 'Скрыть пароль' : 'Показать пароль');
});
form.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (authBusy || !form.reportValidity()) return;
  const email = document.querySelector('#email').value.trim();
  if (new TextEncoder().encode(password.value).length > 72) { message.textContent = 'Пароль слишком длинный: максимум 72 байта.'; return; }
  authBusy = true;
  submit.disabled = loginTab.disabled = registerTab.disabled = true;
  message.className = 'form-message';
  message.textContent = mode === 'register' ? 'Создание аккаунта…' : 'Выполняется вход…';
  try {
    const credentials = { email, password: password.value };
    if (mode === 'register') {
      await store.register(credentials);
      setMode('login');
      password.value = '';
      message.className = 'form-message success';
      message.textContent = 'Регистрация завершена. Войдите с созданным паролем.';
      password.focus();
    } else {
      const data = await store.login(credentials);
      openAccount(data.user);
    }
  } catch (error) { message.textContent = error.message; }
  finally { authBusy = false; submit.disabled = loginTab.disabled = registerTab.disabled = false; }
});
logoutButton.addEventListener('click', async () => {
  logoutButton.disabled = true;
  try { await store.logout(); showLogin('Вы вышли из аккаунта.'); }
  catch (error) {
    if (error.status === 401) showLogin();
    else document.querySelector('#catalog-message').textContent = error.message;
  } finally { logoutButton.disabled = false; }
});
window.addEventListener('session-expired', () => { if (currentUser) showLogin('Сессия истекла. Войдите снова.'); });
(async () => {
  try { const data = await store.me(); openAccount(data.user); }
  catch (error) { showLogin(error.status === 401 ? '' : error.message); }
})();
