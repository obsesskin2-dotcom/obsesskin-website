// Public order tracking by Tracking ID. Returns delivery/payment progress only —
// never the customer's phone number or address.
const { response, sb } = require('./_supabase');

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return response(200, { ok: true });
  if (event.httpMethod !== 'GET') return response(405, { error: 'Method not allowed.' });
  try {
    const id = String(event.queryStringParameters?.trackingId || '').trim().toUpperCase();
    if (!/^OBS-[A-Z0-9]{6,20}$/.test(id)) return response(400, { error: 'Please enter a valid Tracking ID (e.g. OBS-1A2B3C4D5E).' });
    const r = await sb(`orders?select=tracking_id,customer_name,payment_method,payment_status,order_status,dispatch_date,current_location,tracking_note,estimated_delivery_days,expected_delivery_date,expected_delivery_time,delivery_status,subtotal,delivery_fee,total,created_at,order_items(product_name_snapshot,quantity,price)&tracking_id=eq.${encodeURIComponent(id)}&limit=1`);
    const o = r.data?.[0];
    if (!o) return response(404, { error: 'Order not found. Please check your Tracking ID.' });
    o.customer_name = String(o.customer_name || '').split(/\s+/)[0] || 'Customer';
    return response(200, { order: o });
  } catch (e) {
    return response(e.statusCode || 500, { error: e.message || 'Tracking is unavailable right now.' });
  }
};
