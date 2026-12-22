# AI Smart Travel

Full-stack intelligent travel planning platform built with React 19, Vite, Tailwind CSS, TypeScript, and Express.

## Features

- **Trip Planner & Focused Route Guide**: Lock onto a selected destination to get tailored details plus en-route stops between your starting point and destination.
- **Autonomous AI Travel Agent**: Runs live weather (Open-Meteo) and currency conversion (`open.er-api.com`) with free-tier Gemini (`gemini-helium`) or optional self-hosted Ollama.
- **Budget Calculator & Group Expense Splitter**: 8 editable categories, charts, live exchange rates, equal/exact/percentage group splits, and simplified settlement transfers.
- **Interactive Maps & Hotel Comparison**: Google Maps Platform integration with route directions, verified hotel search, side-by-side comparison, and an AI "Which hotel is better?" advisor.
- **Travel Calendar, Live Weather & Reports**: FullCalendar schedule, `.ics` export, PDF report export, and optional email delivery via Resend/SendGrid.
- **Traveller & Admin Authentication**: Email verification code flow, password reset, and a protected Admin Console restricted strictly to a verified Admin `@gmail.com` address.

## Run Locally in VS Code

1. **Install dependencies** (Node.js 18+ recommended):
   ```bash
   npm install
   ```

2. **Configure environment variables**:
   Copy `.env.example` to `.env` and fill in your values:
   ```bash
   cp .env.example .env
   ```
   Key variables:
   - `GEMINI_API_KEY` — Gemini API key for AI features (or set `AI_PROVIDER=ollama`, `OLLAMA_BASE_URL`, `OLLAMA_MODEL` for local Ollama).
   - `VITE_GOOGLE_MAPS_API_KEY` — Google Maps Platform key (optional; enables Maps/Places).
   - `ADMIN_EMAIL` — Restricts Admin Console access strictly to this verified `@gmail.com` address.
   - `RESEND_API_KEY` or `SENDGRID_API_KEY` + `EMAIL_FROM` — Optional, enables real email delivery for verification codes and trip reports.

3. **Start the development server** (runs on `http://localhost:3000`):
   ```bash
   npm run dev
   ```

4. **Build for production**:
   ```bash
   npm run build
   npm start
   ```

## Push to GitHub

```bash
git init
git add .
git commit -m "Initial commit: AI Smart Travel"
git branch -M main
git remote add origin https://github.com/<your-username>/<your-repo>.git
git push -u origin main
```

Note: `.gitignore` excludes `.env`, `node_modules/`, `dist/`, `data/`, and `*.zip` so secrets and runtime data are never pushed to GitHub.
