# Census 2027 — Nagar Nigam Madhubani (जनगणना 2027 — नगर निगम मधुबनी)

An official-grade, cinematic, bilingual (**English + हिन्दी**) digital portfolio & media archive built for **Census 2027 — Nagar Nigam Madhubani**.

Because high-resolution photos and documentary videos exceed Vercel deployment size limits, **zero media files are stored inside this repository**. All photos and videos stream directly from **Google Drive**.

---

## Key Features
- **Cinematic Hero & Documentary Reel**: Plays your Census 2027 Hero Video directly from Google Drive.
- **Chronological Phases (Phase 01 to Phase 05)**:
  - Phase 01: Census Cell Setup, Ward Demarcation & HLB Mapping
  - Phase 02: Master Trainer, Supervisor & Enumerator Trainings (प्रशिक्षण)
  - Phase 03: Kit Distribution, ID Cards & Daily Return Logs (सामग्री लेना-देना)
  - Phase 04: Door-to-Door Field Enumeration & Live Supervision
  - Phase 05: Data Reconciliation & Final Heritage Archive
- **Jan Upyogi Karya (जन-उपयोगी कार्य)**: Detailed showcase of district public-utility works (Sanitation, PCC Roads & Drainage, LED Street Lighting, Pokhar/Pond Rejuvenation & Mithila Art, Digital Governance, Health & Education).
- **District Leadership & Officers Directory (जिला पदाधिकारी एवं अन्य अधिकारीगण)**: Profiles for District Magistrate, Municipal Commissioner, Nodal & Charge Officers, Master Trainers, and Field Enumerators — with an interactive **"View Moments"** inspection gallery drawer for each officer.
- **Cinematic Photo & Video Gallery**: Filterable by Videos, Phases, Training, Kit Lena-Dena, Jan Upyogi Karya, and Officers, with HD Lightbox & Google Drive Video Theater.
- **Built-in Google Drive Media Studio (`Google Drive Sync` button)**:
  - Option A: Connect a shared Google Drive folder (auto-scans subfolders like `Training`, `Logistics`, `Jan Upyogi`, `Officers`, `Phases`).
  - Option B: Paste individual Google Drive photo/video share links (`drive.google.com/file/d/.../view`) without even needing an API key, update officer names/photos, and export `census-data.json`.

---

## Google Drive Setup (कोई स्टोरेज समस्या नहीं!)

### Method 1: Automatic Google Drive Folder Sync (Recommended for Large Photo/Video Collections)
1. Create a Google Drive folder (e.g. `Census 2027 Madhubani`) and inside it create subfolders named:
   - `Training`
   - `Logistics` (or `Kit Distribution`)
   - `Phases`
   - `Jan Upyogi`
   - `Officers`
   - `Moments`
2. Right-click the main folder → **Share** → **General access: Anyone with the link (Viewer)**.
3. Copy the Folder ID from the URL (`https://drive.google.com/drive/folders/FOLDER_ID_HERE`).
4. In [Google Cloud Console](https://console.cloud.google.com/):
   - Enable **Google Drive API**.
   - Create an **API Key** (free tier allows thousands of requests/day).
5. On **Vercel** → Project Settings → **Environment Variables**, add:
   - `GOOGLE_DRIVE_API_KEY` = your API key
   - `GDRIVE_FOLDER_ALL` = your main Google Drive Folder ID
6. Deploy to Vercel — `/api/drive` automatically fetches all photos and videos with CDN caching!

### Method 2: No API Key Needed (Direct Share Links via Built-in Studio)
1. Make sure each photo/video on Google Drive is set to **Anyone with the link → Viewer**.
2. Open the website and click **Google Drive Sync** in the top-right header.
3. Paste individual Google Drive links into Tab 2 (`Add Individual Drive Links`) and edit Officer names/portraits in Tab 3.
4. Click **Download `census-data.json`** and replace `data/census-data.json` in your repository, then redeploy to Vercel.

---

## Local Preview (Windows)
Run the zero-dependency PowerShell server (works immediately on Windows without Node.js or Python):
```powershell
powershell -ExecutionPolicy Bypass -File .\start-server.ps1
```
Or if Python 3 is installed:
```powershell
py dev-server.py 4173
```
Then open `http://127.0.0.1:4173` in your browser.

## Deploy to Vercel
Push this folder to GitHub and import into **Vercel** (Framework Preset: **Other**). No build command is required; `api/drive.js` is automatically deployed as a Vercel Serverless Function.
