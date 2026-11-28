# OBSESSKIN — Netlify + Supabase

This repository is arranged for GitHub-connected Netlify deployment.

## Repository structure

```text
OBSESSKIN_GITHUB_READY/
├── index.html
├── netlify.toml
├── .gitignore
├── .env.example
├── README.md
├── DEPLOY_README_UR.txt
└── netlify/
    └── functions/
        ├── _supabase.js
        ├── supabase-config.js
        ├── admin-manage.js
        ├── submit-review.js
        ├── create-order.js
        ├── site-content.js   (public: admin-saved content for every visitor)
        └── track-order.js    (public: order tracking by Tracking ID)
└── supabase/
    └── schema.sql            (run once in Supabase SQL Editor)
```

## Deploy through GitHub

1. Create a new GitHub repository.
2. Upload the **contents of this folder** to the repository root (do not upload an extra nested folder).
3. In Netlify, choose **Add new site → Import an existing project** and connect that GitHub repository.
4. Keep the build settings compatible with `netlify.toml`:
   - Build command: leave empty
   - Publish directory: `.`
   - Functions directory: `netlify/functions`
5. Add these environment variables in Netlify site configuration:
   - `SUPABASE_URL`
   - `SUPABASE_PUBLISHABLE_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
6. Trigger a new deploy after setting the variables.

## Security

- Never put `SUPABASE_SERVICE_ROLE_KEY` in `index.html`, browser JavaScript, GitHub, or a public file.
- Set the service-role key only in Netlify environment variables.
- `.env` files are ignored by Git.

## Supabase setup

Run `supabase/schema.sql` once in the Supabase SQL Editor. It creates all tables, security policies, the
public `media` storage bucket and the starting products. Then create your admin user in
Authentication → Users and add it to `admin_users` (see the end of schema.sql).

## How data flows

- Admin edits (settings, products, pages, menu, SEO, media) → `admin_content` in Supabase; images/videos → Storage bucket `media`.
- Every visitor loads that content via `site-content`, so changes appear for everyone.
- Products saved by the admin are mirrored into the `products` table used by checkout.
- Orders → `orders` / `order_items`; the admin dashboard loads them live and saves status/tracking edits back.
- Customers track orders from any device via `track-order`.

Email notifications (Gmail SMTP, no dependencies): set `GMAIL_USER` and `GMAIL_APP_PASSWORD` (Google App Password) in Netlify. New orders email the admin (address from Admin → Email & Security) and the customer; admin order updates email the customer.
