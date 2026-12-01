const API_BASE = String(process.env.REACT_APP_API_URL || '').replace(/\/$/, '');
const TOKEN_KEY = 'javion_admin_token';
const UPLOAD_MARKER = '/uploads/';

function getAdminToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

function setAdminToken(token) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request(path, { method = 'GET', body, auth = false } = {}) {
  const headers = {};
  if (auth) {
    const token = getAdminToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }

  let payload;
  if (body instanceof FormData) {
    payload = body;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, { method, headers, body: payload });
  } catch {
    const err = new Error('Cannot reach the API. Start the backend and confirm MySQL is running.');
    err.status = 0;
    throw err;
  }

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const err = new Error(data.message || 'Request failed');
    err.status = response.status;
    throw err;
  }
  return data;
}

function asList(value) {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  return [];
}

function mapProduct(row) {
  if (!row) return null;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    category: row.category,
    grades: row.grades || '',
    sizes: row.sizes || '',
    finish: row.finish || '',
    description: row.description || '',
    overview: row.overview || '',
    applications: asList(row.applications),
    standards: asList(row.standards),
    features: asList(row.features),
    image: row.image || '',
    gallery: asList(row.gallery),
    is_published: Boolean(row.is_published),
    sort_order: row.sort_order || 0,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function isManagedUploadUrl(url) {
  return Boolean(url && String(url).includes(UPLOAD_MARKER));
}

export function isAllowedImageUrl(url) {
  const value = String(url || '').trim();
  if (!value) return false;
  if (isManagedUploadUrl(value)) return true;
  return /^https?:\/\//i.test(value);
}

export function mediaUrl(src) {
  if (!src) return '';
  return src;
}

/** Map product so public routes keep using slug as `id`. */
export function normalizeProduct(product) {
  if (!product) return null;
  const row = mapProduct(product);
  return {
    ...row,
    dbId: row.id,
    id: row.slug,
  };
}

function toDbPayload(payload) {
  const image = payload.image || '';
  const gallery = asList(payload.gallery);
  if (image && !isAllowedImageUrl(image)) {
    const err = new Error('Product images must be an uploaded file or an http(s) URL.');
    err.status = 400;
    throw err;
  }
  for (const item of gallery) {
    if (!isAllowedImageUrl(item)) {
      const err = new Error('Gallery images must be uploaded files or http(s) URLs.');
      err.status = 400;
      throw err;
    }
  }
  return {
    slug: String(payload.slug || '').trim(),
    name: String(payload.name || '').trim(),
    category: String(payload.category || '').trim(),
    grades: payload.grades || '',
    sizes: payload.sizes || '',
    finish: payload.finish || '',
    description: payload.description || '',
    overview: payload.overview || '',
    applications: asList(payload.applications),
    standards: asList(payload.standards),
    features: asList(payload.features),
    image,
    gallery,
    is_published: payload.is_published !== false,
    sort_order: Number(payload.sort_order) || 0,
  };
}

export async function fetchProducts(params = {}) {
  const query = new URLSearchParams();
  if (params.category && params.category !== 'All') query.set('category', params.category);
  if (params.q) query.set('q', params.q);
  const suffix = query.toString() ? `?${query}` : '';
  const data = await request(`/api/products${suffix}`);
  return (data || []).map(normalizeProduct);
}

export async function fetchCategories() {
  return request('/api/categories');
}

export async function fetchProductBySlug(slug) {
  return normalizeProduct(await request(`/api/products/${encodeURIComponent(slug)}`));
}

export async function fetchRelatedProducts(slug, limit = 3) {
  const data = await request(`/api/products/${encodeURIComponent(slug)}/related?limit=${limit}`);
  return (data || []).map(normalizeProduct);
}

export async function adminLogin(email, password) {
  const data = await request('/api/admin/login', {
    method: 'POST',
    body: { email: String(email || '').trim(), password: String(password || '') },
  });
  setAdminToken(data.token);
  return {
    ok: true,
    username: data.username || email,
    must_change_password: false,
  };
}

export async function adminLogout() {
  try {
    await request('/api/admin/logout', { method: 'POST', auth: true });
  } finally {
    setAdminToken('');
  }
}

export async function adminMe() {
  if (!getAdminToken()) {
    const err = new Error('Not authenticated');
    err.status = 401;
    throw err;
  }
  return request('/api/admin/me', { auth: true });
}

export async function adminChangePassword(currentPassword, newPassword) {
  return request('/api/admin/password', {
    method: 'POST',
    auth: true,
    body: { currentPassword, newPassword },
  });
}

export async function adminListProducts(params = {}) {
  const query = new URLSearchParams();
  if (params.category && params.category !== 'All') query.set('category', params.category);
  if (params.q) query.set('q', params.q);
  const suffix = query.toString() ? `?${query}` : '';
  const data = await request(`/api/admin/products${suffix}`, { auth: true });
  return (data || []).map(mapProduct);
}

export async function adminGetProduct(id) {
  return mapProduct(await request(`/api/admin/products/${encodeURIComponent(id)}`, { auth: true }));
}

export async function adminCreateProduct(payload) {
  return mapProduct(
    await request('/api/admin/products', { method: 'POST', auth: true, body: toDbPayload(payload) })
  );
}

export async function adminUpdateProduct(id, payload) {
  return mapProduct(
    await request(`/api/admin/products/${encodeURIComponent(id)}`, {
      method: 'PUT',
      auth: true,
      body: toDbPayload(payload),
    })
  );
}

export async function adminDeleteProduct(id) {
  return request(`/api/admin/products/${encodeURIComponent(id)}`, { method: 'DELETE', auth: true });
}

export async function adminUploadImages(files) {
  const list = Array.from(files || []).filter(Boolean);
  if (!list.length) throw new Error('No files selected');
  const body = new FormData();
  list.forEach((file) => body.append('files', file));
  return request('/api/admin/uploads', { method: 'POST', auth: true, body });
}

export async function adminDeleteUpload(url) {
  if (!isManagedUploadUrl(url)) {
    const err = new Error('Only uploaded product images can be deleted this way');
    err.status = 400;
    throw err;
  }
  return request('/api/admin/uploads', { method: 'DELETE', auth: true, body: { url } });
}
