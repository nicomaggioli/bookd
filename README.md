# BOOKD

Static production build for [bookdplatform.com](https://bookdplatform.com), published via GitHub Pages.

All files in this repository are generated from the private source repository (`bookd-backend`). Do not edit files here directly.

- `index.html`, `roster.html`, `artists.html`, `about.html`, `contact.html`, `terms.html`, `404.html`: public pages
- `<slug>.html`, `artist.html`: artist profiles
- `assets/`: media, icons, and Open Graph images
- `bookd-*.js`, `dc-runtime.js`: client scripts and runtime (`bookd-config.js` contains only the public Supabase URL and publishable key; all access control is enforced by Postgres RLS)
- `CNAME`, `_headers`, `robots.txt`, `site.webmanifest`, `favicon.ico`: domain, security/cache headers, crawler, and icon metadata

