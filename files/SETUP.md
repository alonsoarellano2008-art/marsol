# Arellano Crew App — Setup Guide

This is a PWA (installable web app) for job site scheduling and crew clock in/out.
No app store needed — see "Install on phones" at the bottom.

## 1. Create a free Supabase project (this is your shared database)

1. Go to supabase.com → New Project (free tier is plenty for this).
2. Once it's created, go to **Project Settings → API**.
   - Copy the **Project URL** → paste into `config.js` as `SUPABASE_URL`
   - Copy the **anon public key** → paste into `config.js` as `SUPABASE_ANON_KEY`
3. Go to the **SQL Editor** tab and run this to create the tables:

```sql
create table workers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz default now()
);

create table jobs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text,
  status text default 'upcoming', -- upcoming | active | done
  created_at timestamptz default now()
);

create table clock_events (
  id uuid primary key default gen_random_uuid(),
  worker_id uuid references workers(id),
  job_id uuid references jobs(id),
  clock_in timestamptz not null,
  clock_out timestamptz
);

create table schedule (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references jobs(id),
  worker_id uuid references workers(id),
  date date not null
);

-- Allow the app to read/write (internal tool, no public signup — locked down by
-- the fact that nobody outside your crew has the link or admin PIN)
alter table workers enable row level security;
alter table jobs enable row level security;
alter table clock_events enable row level security;
alter table schedule enable row level security;

create policy "public access" on workers for all using (true) with check (true);
create policy "public access" on jobs for all using (true) with check (true);
create policy "public access" on clock_events for all using (true) with check (true);
create policy "public access" on schedule for all using (true) with check (true);
```

4. Set your real admin PIN in `config.js` (`ADMIN_PIN`) — change it from the default "1234".

## 2. Add real app icons (optional but recommended)

Drop two PNG files into this folder: `icon-192.png` (192x192) and `icon-512.png` (512x512).
Your logo on a solid dark background works well. If you skip this, the app still installs,
it just uses a default icon.

## 3. Deploy it somewhere it can live at a real URL

Easiest free option — **Vercel**:
1. Push this folder to a GitHub repo.
2. Go to vercel.com → New Project → import that repo → Deploy.
3. You'll get a URL like `arellano-crew.vercel.app` — that's the link everyone uses.

(Netlify or GitHub Pages work the same way if you prefer those.)

## 4. Install on phones

- Open the deployed link in **Safari** (iPhone) or **Chrome** (Android).
- iPhone: tap the Share icon → "Add to Home Screen."
- Android: tap the ⋮ menu → "Install app" (or "Add to Home Screen").
- It now sits on the home screen like a real app, fullscreen, no browser bar.

## How it works day to day

- **Admin tab** (PIN-gated): add job sites, add workers, see who's clocked in live,
  view clock history.
- **Schedule tab**: tap any day to see what's assigned. Admin can tap "+ Add job to
  this day" to assign a crew to a job for a specific date.
- **Clock tab**: each worker taps their own name (the app remembers who you are on
  your phone after that), then taps the job site they're at to clock in. Jobs
  scheduled for them today are marked with a star and sorted to the top.

## Notes

- Data syncs across everyone's phones automatically (polls every 20 seconds — good
  enough for this use case, can upgrade to instant realtime later if needed).
- The admin PIN is light security meant to keep it tidy, not a bank vault — anyone
  with the PIN can edit. Fine for a small family crew; let me know if you want
  per-person admin accounts later.
- Once you're on QuickBooks Online, clock_events data here can feed straight into
  payroll hours — that's the natural next integration.
