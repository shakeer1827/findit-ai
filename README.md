# FindIt AI — Intelligent Lost & Found Ecosystem

FindIt AI is a multi-institution, privacy-first Lost & Found platform powered by multi-agent AI collaboration, computer vision, voice-based reporting, location intelligence, QR tagging, smart kiosks, BLE tracker support, and management-authorized CCTV detection.

---

## Architecture

- **Frontend:** React 18, TypeScript, Vite, Tailwind CSS, React Router, Lucide Icons, Leaflet (OpenStreetMap)
- **Backend:** Python 3, FastAPI, Pydantic, LangGraph (with pure-Python DAG fallback), OpenCV, Google Gemini (optional free tier), QRCode
- **Database & Auth:** Supabase PostgreSQL (`pgvector`), Supabase Auth (Email/Password + Google OAuth), Supabase Storage, Row Level Security (RLS), Realtime

---

## 1. Supabase Database Setup

1. Create a free project at [supabase.com](https://supabase.com).
2. Open the **SQL Editor** in your Supabase Dashboard and execute the migration files **in order**:
   1. `supabase/migrations/001_initial_schema.sql`
   2. `supabase/migrations/002_rls_policies.sql`
   3. `supabase/migrations/003_storage_buckets.sql`
   4. `supabase/migrations/004_seed_defaults.sql`
3. *(Optional)* To enable Google Sign-In:
   - Go to **Authentication -> Providers -> Google** in Supabase, add your Google OAuth Client ID & Secret, and add `http://localhost:5173/dashboard` to **Authentication -> URL Configuration -> Redirect URLs**.

---

## 2. Environment Variables

Never commit `.env` files to version control.

### Backend (`backend/.env` copied from `backend/.env.example`)
| Variable | Required | Description |
| :--- | :--- | :--- |
| `SUPABASE_URL` | Yes | Your Supabase project URL |
| `SUPABASE_ANON_KEY` | Yes | Your Supabase anon/public key |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Your Supabase service role key (server-side only) |
| `SUPABASE_JWT_SECRET` | Recommended | JWT secret from Supabase Project Settings -> API |
| `GEMINI_API_KEY` | Optional | Free-tier key from Google AI Studio for LLM parsing & verification |
| `RESEND_API_KEY` / `SMTP_*` | Optional | Email notification delivery credentials |

### Frontend (`frontend/.env` copied from `frontend/.env.example`)
| Variable | Required | Description |
| :--- | :--- | :--- |
| `VITE_SUPABASE_URL` | Yes | Same Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Yes | Same Supabase anon/public key |
| `VITE_API_BASE_URL` | Yes | `http://localhost:8000` locally or your deployed FastAPI URL |

---

## 3. Local Development

### Start the Backend API
```powershell
cd backend
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```

Run backend tests:
```powershell
cd backend
.\.venv\Scripts\python.exe -m pytest -v
```

### Start the Frontend App
```powershell
cd frontend
npm run dev
```

Open `http://localhost:5173`.

*(Optional Local Deep-Learning Models)*: To enable OpenCLIP visual embeddings, local Whisper transcription, and YOLOv8 CCTV object detection on compatible Python environments (3.10–3.12 or Linux containers), run:
```powershell
.\.venv\Scripts\python.exe -m pip install -r requirements-ml.txt
```

---

## 4. Production Deployment

- **Frontend (Vercel):** Import `frontend/`, set Root Directory to `frontend`, Build Command `npm run build`, Output Directory `dist`, and add `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_API_BASE_URL`. `frontend/vercel.json` handles SPA routing.
- **Backend (Render / Railway / Fly.io):** Deploy `backend/` using `backend/Dockerfile`, set `ALLOWED_ORIGINS` and `FRONTEND_URL` to your Vercel domain, and configure all `backend/.env` secrets in the host's environment settings.
