// Standalone browser storage for local previews. This is not server-side authentication.
window.WarehouseLocal = (() => {
  const databaseKey = 'warehouse.local.v1';
  const sessionKey = 'warehouse.session.v1';
  const iterations = 210000;
  const publicUser = ({ id, email }) => ({ id, email });
  const makeError = (message, status) => Object.assign(new Error(message), { status });
  function readDatabase() {
    try {
      const raw = localStorage.getItem(databaseKey);
      if (!raw) return { users: [] };
      const data = JSON.parse(raw);
      if (!Array.isArray(data.users)) throw new Error('Invalid storage');
      return data;
    } catch { throw new Error('Не удалось прочитать данные браузера. Разрешите локальное хранилище для этого файла.'); }
  }
  function saveDatabase(data) {
    try { localStorage.setItem(databaseKey, JSON.stringify(data)); }
    catch { throw new Error('Не удалось сохранить данные. Проверьте свободное место и разрешения браузера.'); }
  }
  function readSession() {
    try { return JSON.parse(sessionStorage.getItem(sessionKey) || 'null'); }
    catch { throw new Error('Браузер не разрешил хранение сессии. Откройте файл в обычном окне Chrome или Edge.'); }
  }
  function requireUser(notify = true) {
    const session = readSession();
    const user = session && session.expires > Date.now() ? readDatabase().users.find((item) => item.id === session.userId) : null;
    if (!user) {
      if (notify) window.dispatchEvent(new CustomEvent('session-expired'));
      throw makeError('Войдите в аккаунт.', 401);
    }
    return user;
  }
  function hex(bytes) { return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join(''); }
  function randomId() {
    if (!window.crypto?.subtle) throw new Error('Для локального входа нужен современный Chrome или Edge.');
    return hex(window.crypto.getRandomValues(new Uint8Array(16)));
  }
  async function passwordHash(password, salt) {
    if (!window.crypto?.subtle) throw new Error('Для локального входа нужен современный Chrome или Edge.');
    const key = await window.crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
    const result = await window.crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations }, key, 256);
    return hex(result);
  }
  function validate(credentials) {
    const email = credentials.email.trim().toLowerCase();
    const bytes = new TextEncoder().encode(credentials.password).length;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 255 || bytes < 8 || bytes > 72) throw makeError('Укажите корректную почту и пароль от 8 до 72 байт.', 400);
    return email;
  }
  function initialData() {
    const warehouses = [{ id: randomId(), name: 'Основной склад' }, { id: randomId(), name: 'Склад №2' }];
    const products = [
      { name: 'Наушники Pro X', sku: 'HPX-001', price: 24990, count: 240 },
      { name: 'Клавиатура MX', sku: 'KMX-004', price: 12990, count: 118 },
      { name: 'Мышь Ultra', sku: 'MUL-002', price: 7990, count: 356 },
      { name: 'Монитор 27″', sku: 'MON-027', price: 32990, count: 72 },
    ].map((product, index) => {
      const warehouse = warehouses[index === 3 ? 1 : 0];
      return { ...product, id: randomId(), warehouse_id: warehouse.id, warehouse_name: warehouse.name, image_url: null };
    });
    return { warehouses, products };
  }
  function createClient() {
    return {
      async register(credentials) {
        const email = validate(credentials);
        if (readDatabase().users.some((user) => user.email === email)) throw makeError('Пользователь с такой почтой уже зарегистрирован.', 409);
        const salt = randomId();
        const hash = await passwordHash(credentials.password, salt);
        // Re-read after hashing so another tab's changes are retained.
        const data = readDatabase();
        if (data.users.some((user) => user.email === email)) throw makeError('Пользователь с такой почтой уже зарегистрирован.', 409);
        const user = { id: randomId(), email, salt, hash, ...initialData() };
        data.users.push(user);
        saveDatabase(data);
        return { user: publicUser(user) };
      },
      async login(credentials) {
        const email = validate(credentials);
        const user = readDatabase().users.find((item) => item.email === email);
        const hash = await passwordHash(credentials.password, user?.salt ?? randomId());
        if (!user || hash !== user.hash) throw makeError('Неверная почта или пароль.', 401);
        try { sessionStorage.setItem(sessionKey, JSON.stringify({ userId: user.id, expires: Date.now() + 86400000 })); }
        catch { throw new Error('Браузер не разрешил сохранение сессии.'); }
        return { user: publicUser(user) };
      },
      async me() { return { user: publicUser(requireUser(false)) }; },
      async logout() { sessionStorage.removeItem(sessionKey); return { status: 'OK' }; },
      async getWarehouses() { return requireUser().warehouses; },
      async getProducts({ warehouseId = '', search = '', page = 1, limit = 20 } = {}) {
        const items = requireUser().products.filter((item) => (!warehouseId || item.warehouse_id === warehouseId) && item.name.toLocaleLowerCase('ru-RU').includes(search.toLocaleLowerCase('ru-RU')));
        return { items: items.slice((page - 1) * limit, page * limit), total_items: items.length };
      },
      async getMetrics({ warehouseId = '' } = {}) {
        return requireUser().products.filter((item) => !warehouseId || item.warehouse_id === warehouseId).reduce((total, item) => ({ total_count: total.total_count + (item.count ?? 0), total_price: total.total_price + (item.count ?? 0) * (item.price ?? 0) }), { total_count: 0, total_price: 0 });
      },
    };
  }
  return { createClient };
})();
