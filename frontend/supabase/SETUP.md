# MySQL setup

The site no longer uses Supabase. Product data, admin login, and uploaded images go through the Node API in `backend/`, which stores rows in MySQL.

## 1. Create the environment file

```bash
cd backend
cp .env.example .env
```

Set `MYSQL_USER`, `MYSQL_PASSWORD`, and `MYSQL_DATABASE` to your MySQL server. Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` for the first admin login. The API creates that user on startup if the email is not already in `admins`.

## 2. Start MySQL and the API

MySQL must be running locally (or reachable at `MYSQL_HOST`).

```bash
cd backend
npm install
npm run dev
```

On first start the API creates the database (if the MySQL user is allowed to) and the `products` and `admins` tables from `backend/sql/schema.sql`.

API: `http://localhost:4000`  
Health check: `http://localhost:4000/api/health`

## 3. Start the website

```bash
cd frontend
npm install --legacy-peer-deps
npm start
```

Leave `REACT_APP_API_URL` empty in `frontend/.env.local` during development. The React dev server proxies `/api` to port 4000.

Admin login: `/admin/login`

## 4. Seed the catalogue

```bash
cd backend
npm run seed
```

This downloads the catalogue images into `backend/uploads/seed/` and inserts the products.

## 5. Deploy

The React app is still a static build:

```bash
cd frontend
npm run build
```

Set `REACT_APP_API_URL` to the public API origin before building if the website and API are on different hosts. Set `PUBLIC_BASE_URL` on the API to that same public origin so image links keep working.

The API process has to stay running next to MySQL. Uploaded files live in `backend/uploads/`.

## Security notes

- Do not commit `backend/.env`
- Admin routes require the login token issued by `POST /api/admin/login`
- Public routes only return products with `is_published = 1`
- Product images must be files uploaded through the API
