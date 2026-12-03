# Hostinger server setup (Single plan, no Git)

This plan allows **one website**. Do not create a second site and do not use Git. Delete the current website, then put this project in the `public_html` folder Hostinger gives you.

The live address is `https://javionfasteners.com`. The website and the API stay on that same address.

## 1. On your Mac, build first

```bash
cd /Users/sahil-mac/Javion/Javion
npm run build
```

That command fills the local `public/` folder. Upload from these local places:

| On your Mac | What it is |
|---|---|
| `/Users/sahil-mac/Javion/Javion/package.json` | Start command for the server |
| `/Users/sahil-mac/Javion/Javion/backend/` | API |
| `/Users/sahil-mac/Javion/Javion/public/` | Built website (`index.html`, images, videos) |
| `/Users/sahil-mac/Javion/Javion/backend/.env` | Database and admin settings. Edit the copy that you upload. |

Do not upload `frontend/`, `node_modules`, or `.git`.

## 2. Delete the current Hostinger website

1. Open [hPanel](https://hpanel.hostinger.com) → **Websites**.
2. Open the website that is already on this plan.
3. Download a backup if you still need the old files.
4. Remove that website.
5. Leave **Delete email service** unchecked so mail keeps working.
6. The domain stays in the account. **Create site** works again because the one slot is empty.

After this, File Manager shows the default folder:

```text
public_html/
```

That folder is the website root. It is empty except for Hostinger’s default page. Delete that default `index.html` (and any default `index.php`) before uploading.

## 3. Create these folders inside `public_html`

In File Manager, inside `public_html`, create only these folders. Do not create `frontend`.

```text
public_html/
  backend/
    src/
    sql/
    uploads/
  public/
```

`uploads/` can be empty. New product images from the admin are saved there.

## 4. Upload these files

Upload the **contents** so the names match. Do not wrap them in an extra `Javion` folder.

| Create on Hostinger | Upload from your Mac |
|---|---|
| `public_html/package.json` | `/Users/sahil-mac/Javion/Javion/package.json` |
| `public_html/backend/package.json` | `.../backend/package.json` |
| `public_html/backend/package-lock.json` | `.../backend/package-lock.json` |
| `public_html/backend/src/` (all files) | `.../backend/src/` |
| `public_html/backend/sql/schema.sql` | `.../backend/sql/schema.sql` |
| `public_html/backend/.env` | `.../backend/.env` |
| `public_html/public/` (everything inside) | `.../Javion/public/` |

`public/` on the server must contain `index.html`, `.htaccess`, `static/`, `images/`, `videos/`, and `documents/` directly. In File Manager, turn on **Show hidden files** so `.htaccess` and `.env` are visible.

Finished tree:

```text
public_html/
  package.json
  backend/
    package.json
    package-lock.json
    .env
    src/
      server.js
      db.js
      config.js
    sql/
      schema.sql
    uploads/
  public/
    index.html
    .htaccess
    static/
    images/
    videos/
    documents/
```

## 5. Edit `backend/.env` on the server

The file from your Mac points at Hostinger from outside. On the server the database is on the same machine, so change the host:

```env
MYSQL_HOST=localhost
MYSQL_PORT=3306
MYSQL_USER=u849908110_javion_db
MYSQL_PASSWORD=the password from hPanel → Databases
MYSQL_DATABASE=u849908110_javion_db

JWT_SECRET=a long private random string
PUBLIC_BASE_URL=https://javionfasteners.com
```

Leave `ADMIN_EMAIL` as it is. The admin user is already in the database. Do not put this `.env` file inside `public/`.

## 6. Other Hostinger settings

The slot is free after the delete, so create **one** site. This is the same website, not a second one.

1. **Websites → Create site → Node.js**.
2. Domain: `javionfasteners.com`.
3. Deployment: **Upload your files**. Do not connect GitHub.
4. Application root: `public_html`.
5. Node.js version: **20**.
6. Build command: `npm install --prefix backend`
7. Start command: `npm start`
8. Entry file, if asked: `backend/src/server.js`

In the same Node.js screen, add environment variables (same values as `.env`):

| Name | Value |
|---|---|
| `MYSQL_HOST` | `localhost` |
| `MYSQL_PORT` | `3306` |
| `MYSQL_USER` | `u849908110_javion_db` |
| `MYSQL_PASSWORD` | database password from hPanel |
| `MYSQL_DATABASE` | `u849908110_javion_db` |
| `JWT_SECRET` | the same long random string |
| `PUBLIC_BASE_URL` | `https://javionfasteners.com` |

Then:

1. **Databases**: do not create a new database. `u849908110_javion_db` already has the tables and the 14 products.
2. **SSL**: turn on the free certificate for `javionfasteners.com`.
3. **DNS**: if the domain is at GoDaddy, point the `@` A record to the Hostinger server IP shown in hPanel. No `api` subdomain.
4. Click **Start** / **Deploy**.

`npm start` runs `node backend/src/server.js`. That one process serves:

| URL | Folder |
|---|---|
| `https://javionfasteners.com` | `public_html/public` |
| `https://javionfasteners.com/api/health` | `public_html/backend` |
| `https://javionfasteners.com/uploads/...` | `public_html/backend/uploads` |

## 7. Check

- Homepage opens the Javion site, not Hostinger’s default page.
- `/api/health` shows `{"ok":true,"database":"mysql"}`.
- `/about`, `/products`, `/industries`, and `/admin/login` open directly.
- Admin login uses the email already stored in MySQL.

If the homepage is still `Cannot GET /`, `public/index.html` was not uploaded, or the Node app was not started. If `/api/health` fails, `MYSQL_HOST` is not `localhost` or the Node app is not running.
