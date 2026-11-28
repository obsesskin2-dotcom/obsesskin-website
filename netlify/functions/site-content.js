// Public, read-only: the website settings/products/pages/media/SEO that the admin saved.
// Every visitor loads this so admin changes are visible to everyone, not just the admin's browser.
const { response, sb } = require('./_supabase');

const PUBLIC_SECTIONS = ['products', 'pages', 'settings', 'seo', 'menu', 'media', 'shipping'];
const PRIVATE_KEYS = ['obs_email_security_settings_v1'];

exports.handler = async (event) => {
  if (event.httpMethod === 'OPTIONS') return response(200, { ok: true });
  if (event.httpMethod !== 'GET') return response(405, { error: 'Method not allowed.' });
  try {
    const r = await sb(`admin_content?select=section,content,updated_at&section=in.(${PUBLIC_SECTIONS.join(',')})`);
    const content = {};
    (r.data || []).forEach(row => {
      const obj = row?.content && typeof row.content === 'object' && !Array.isArray(row.content) ? row.content : {};
      Object.entries(obj).forEach(([k, v]) => { if (!PRIVATE_KEYS.includes(k)) content[k] = v; });
    });
    return response(200, { content }, { 'Cache-Control': 'public, max-age=0, must-revalidate' });
  } catch (e) {
    return response(e.statusCode || 500, { error: e.message || 'Website content could not be loaded.' });
  }
};
