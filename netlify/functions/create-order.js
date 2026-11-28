const { response, sb, inList } = require('./_supabase');
const { notifyNewOrder } = require('./_mailer');

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return response(200, { ok: true });
  if (event.httpMethod !== 'POST') return response(405, { error: 'Method not allowed.' });
  try {
    const b = JSON.parse(event.body || '{}');
    const customer = String(b.customerName || '').trim().slice(0, 120);
    const email = String(b.email || '').trim().slice(0, 200);
    const phone = String(b.phone || '').trim().slice(0, 40);
    const address = String(b.address || '').trim().slice(0, 1000);
    const items = Array.isArray(b.items) ? b.items.slice(0, 50) : [];
    if (!customer || !phone || !address || !items.length) return response(400, { error: 'Name, phone, address and products are required.' });

    const names = [...new Set(items.map(x => String(x.name || '').trim()).filter(Boolean))];
    if (!names.length) return response(400, { error: 'Your bag has no valid products.' });
    const p = await sb(`products?select=id,name,price,is_active,estimated_delivery_date&name=in.${encodeURIComponent(inList(names))}`);
    const byName = new Map((p.data || []).map(x => [x.name.toLowerCase(), x]));

    const clean = [];
    for (const item of items) {
      const name = String(item.name || '').trim();
      const product = byName.get(name.toLowerCase());
      if (!product || !product.is_active || product.price === null) return response(400, { error: `Product unavailable: ${name}` });
      const quantity = Math.max(1, Math.min(99, parseInt(item.quantity, 10) || 1));
      clean.push({ product_id: product.id, product_name_snapshot: product.name, quantity, price: Number(product.price), estimated_delivery_date: product.estimated_delivery_date || null });
    }

    const subtotal = clean.reduce((sum, x) => sum + x.price * x.quantity, 0);
    const deliveryFee = Math.max(0, Math.min(100000, Number(b.deliveryFee) || 0));
    const total = subtotal + deliveryFee;
    const method = String(b.paymentMethod || 'cod').slice(0, 40);
    const paymentStatus = String(b.paymentStatus || (method === 'cod' ? 'Cash on Delivery' : 'Wallet payment pending verification')).slice(0, 100);
    const tx = String(b.transactionReference || '').slice(0, 160);
    const wallet = String(b.deliveryFeeWallet || '').slice(0, 40);
    const days = 5;
    const expected = new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);

    const inserted = await sb('orders?select=id', {
      method: 'POST',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        customer_name: customer, email: email || null, phone, address,
        subtotal, delivery_fee: deliveryFee, total,
        payment_method: method, payment_status: paymentStatus,
        transaction_reference: tx || null, delivery_fee_wallet: wallet || null,
        order_status: 'Received', delivery_status: 'Not Delivered',
        estimated_delivery_days: days, expected_delivery_date: expected
      })
    });
    const order = inserted.data?.[0];
    if (!order?.id) throw new Error('Order record was not returned.');
    const trackingId = `OBS-${order.id.replace(/-/g, '').slice(0, 10).toUpperCase()}`;
    await sb(`orders?id=eq.${encodeURIComponent(order.id)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ tracking_id: trackingId }) });
    try {
      await sb('order_items', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(clean.map(x => ({ ...x, order_id: order.id }))) });
    } catch (e) {
      await sb(`orders?id=eq.${encodeURIComponent(order.id)}`, { method: 'DELETE' }).catch(() => {});
      throw e;
    }
    try {
      await notifyNewOrder({ id: order.id, tracking_id: trackingId, customer_name: customer, email, phone, address, subtotal, delivery_fee: deliveryFee, total, payment_method: method, payment_status: paymentStatus, transaction_reference: tx, expected_delivery_date: expected }, clean);
    } catch (e) { console.warn('Order email failed:', e.message); }
    return response(201, { ok: true, orderId: order.id, trackingId, total, expectedDeliveryDate: expected });
  } catch (e) {
    return response(e.statusCode || 500, { error: e.message || 'Order could not be saved.' });
  }
};
