const { response, sb, requireAdmin, inList } = require('./_supabase');
const { notifyOrderUpdate } = require('./_mailer');
const ORDER_MAIL_COLS = 'id,tracking_id,customer_name,email,order_status,payment_status,dispatch_date,current_location,expected_delivery_date,expected_delivery_time,delivery_status,tracking_note';
async function orderRow(id) { const r = await sb(`orders?select=${ORDER_MAIL_COLS}&id=eq.${encodeURIComponent(id)}&limit=1`); return r.data?.[0] || null; }

const CONTENT_SECTIONS = ['products', 'reviews', 'pages', 'settings', 'seo', 'menu', 'media', 'shipping'];

// Order fields the admin dashboard is allowed to change (local name -> database column).
const ORDER_FIELDS = {
  orderStatus: 'order_status',
  paymentStatus: 'payment_status',
  dispatchDate: 'dispatch_date',
  currentLocation: 'current_location',
  trackingNote: 'tracking_note',
  expectedDeliveryDate: 'expected_delivery_date',
  expectedDeliveryTime: 'expected_delivery_time',
  estimatedDeliveryDays: 'estimated_delivery_days',
  deliveryStatus: 'delivery_status',
  trackingHistory: 'tracking_history',
  paymentVerifiedAt: 'payment_verified_at',
  statusUpdatedAt: 'status_updated_at'
};

async function readSection(section) {
  const r = await sb(`admin_content?select=content&section=eq.${encodeURIComponent(section)}&limit=1`);
  const c = r.data?.[0]?.content;
  return c && typeof c === 'object' && !Array.isArray(c) ? c : {};
}

// Keep the products table (used by checkout) in step with the products managed in the dashboard.
async function syncProductsTable() {
  const products = await readSection('products');
  const settings = await readSection('settings');
  const list = [];
  const seen = new Set();
  [products.obs_admin_products_v1, products.obsfix_added_products].forEach(arr => {
    if (!Array.isArray(arr)) return;
    arr.forEach(p => {
      const name = String(p?.name || '').trim();
      if (!name || seen.has(name.toLowerCase())) return;
      seen.add(name.toLowerCase());
      list.push(p);
    });
  });
  if (!list.length) return;
  const controls = settings.obs_product_controls_v1 && typeof settings.obs_product_controls_v1 === 'object' ? settings.obs_product_controls_v1 : {};
  const rows = list.map(p => {
    const name = String(p.name).trim().slice(0, 160);
    const c = controls[name] || {};
    const price = typeof p.price === 'number' && Number.isFinite(p.price) ? p.price : (p.price !== '' && p.price !== null && Number.isFinite(Number(p.price)) ? Number(p.price) : null);
    const image = typeof p.image === 'string' && /^https?:\/\//i.test(p.image) ? p.image : null;
    return {
      name,
      description: String(p.desc || p.description || '').slice(0, 2000) || null,
      category: String(p.cat || p.category || '').slice(0, 80) || null,
      price,
      image_url: image,
      is_active: price !== null && c.enabled !== false && c.availability !== 'coming_soon'
    };
  });
  await sb('products?on_conflict=name', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify(rows)
  });
  const names = rows.map(r => r.name);
  await sb(`products?name=not.in.${encodeURIComponent(inList(names))}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ is_active: false })
  });
}

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return response(200, { ok: true });
  try {
    await requireAdmin(event);

    if (event.httpMethod === 'GET') {
      const kind = event.queryStringParameters?.kind || 'orders';
      let r;
      if (kind === 'admin-content') r = await sb('admin_content?select=section,content&order=section.asc');
      else if (kind === 'orders') r = await sb('orders?select=*,order_items(id,order_id,product_id,quantity,price,estimated_delivery_date,product_name_snapshot)&order=created_at.desc');
      else if (kind === 'reviews') r = await sb('reviews?select=id,customer_name,review_text,rating,created_at,product_name,is_approved&order=created_at.desc');
      else if (kind === 'products') r = await sb('products?select=id,name,description,price,image_url,category,category_id,is_active,created_at,estimated_delivery_date&order=name.asc');
      else return response(400, { error: 'Unknown manager section.' });
      return response(200, { data: r.data || [] });
    }

    if (event.httpMethod === 'DELETE') {
      const reviewId = String(event.queryStringParameters?.reviewId || '').trim();
      const orderId = String(event.queryStringParameters?.orderId || '').trim();
      if (reviewId) {
        await sb(`reviews?id=eq.${encodeURIComponent(reviewId)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
        return response(200, { ok: true });
      }
      if (orderId) {
        await sb(`orders?id=eq.${encodeURIComponent(orderId)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
        return response(200, { ok: true });
      }
      return response(400, { error: 'Review ID or order ID is required.' });
    }

    if (event.httpMethod === 'PATCH') {
      const b = JSON.parse(event.body || '{}');

      if (b.kind === 'admin-content') {
        if (!CONTENT_SECTIONS.includes(b.section)) return response(400, { error: 'Invalid admin content section.' });
        const updates = b.updates && typeof b.updates === 'object' && !Array.isArray(b.updates)
          ? b.updates
          : (typeof b.key === 'string' && b.key ? { [b.key]: { value: b.value, deleted: b.deleted === true } } : null);
        if (!updates || Object.keys(updates).length > 100 || Object.keys(updates).some(k => !k || k.length > 100)) return response(400, { error: 'Invalid admin content keys.' });
        const content = await readSection(b.section);
        Object.entries(updates).forEach(([key, change]) => {
          if (change && change.deleted === true) delete content[key];
          else content[key] = change?.value;
        });
        await sb('admin_content?on_conflict=section', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
          body: JSON.stringify({ section: b.section, content, updated_at: new Date().toISOString() })
        });
        if (b.section === 'products' || b.section === 'settings') {
          try { await syncProductsTable(); } catch (e) { return response(200, { ok: true, warning: 'Saved, but products table sync failed: ' + e.message }); }
        }
      } else if (b.kind === 'order-status') {
        const allowed = ['Received', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];
        if (!b.orderId || !allowed.includes(b.orderStatus)) return response(400, { error: 'Invalid order status.' });
        const before = await orderRow(b.orderId);
        await sb(`orders?id=eq.${encodeURIComponent(b.orderId)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ order_status: b.orderStatus }) });
        await notifyOrderUpdate(before, await orderRow(b.orderId));
      } else if (b.kind === 'order-update') {
        if (!b.orderId || !b.fields || typeof b.fields !== 'object') return response(400, { error: 'Invalid order update.' });
        const patch = {};
        Object.entries(ORDER_FIELDS).forEach(([local, column]) => {
          if (!Object.prototype.hasOwnProperty.call(b.fields, local)) return;
          let v = b.fields[local];
          if (column === 'tracking_history') v = Array.isArray(v) ? v.slice(-100) : [];
          else if (column === 'estimated_delivery_days') v = Math.max(1, Math.min(365, parseInt(v, 10) || 5));
          else v = v === null || v === undefined ? null : String(v).slice(0, 500);
          patch[column] = v;
        });
        if (!Object.keys(patch).length) return response(400, { error: 'Nothing to update.' });
        const before = await orderRow(b.orderId);
        await sb(`orders?id=eq.${encodeURIComponent(b.orderId)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(patch) });
        await notifyOrderUpdate(before, await orderRow(b.orderId));
      } else if (b.kind === 'review-approval') {
        if (!b.reviewId || typeof b.approved !== 'boolean') return response(400, { error: 'Invalid review update.' });
        await sb(`reviews?id=eq.${encodeURIComponent(b.reviewId)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ is_approved: b.approved }) });
      } else if (b.kind === 'product-delivery') {
        if (!b.productId) return response(400, { error: 'Product ID is required.' });
        const date = b.estimatedDeliveryDate || null;
        if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return response(400, { error: 'Date must be YYYY-MM-DD.' });
        await sb(`products?id=eq.${encodeURIComponent(b.productId)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ estimated_delivery_date: date }) });
      } else return response(400, { error: 'Unknown update type.' });

      return response(200, { ok: true });
    }

    return response(405, { error: 'Method not allowed.' });
  } catch (e) {
    return response(e.statusCode || 500, { error: e.message || 'Admin request failed.' });
  }
};
