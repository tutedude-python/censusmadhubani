"""
Local development server for Census 2027 — Nagar Nigam Madhubani.
Serves static files and provides a local /api/drive endpoint using Python stdlib
so the project can be previewed and tested locally on Windows without Node.js.
Usage:
    py dev-server.py [port]
"""

import json
import os
import re
import sys
import urllib.error
import urllib.parse
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT_DIR = os.path.dirname(os.path.abspath(__file__))

CATEGORY_ENV_MAP = {
    "all": "GDRIVE_FOLDER_ALL",
    "phases": "GDRIVE_FOLDER_PHASES",
    "training": "GDRIVE_FOLDER_TRAINING",
    "logistics": "GDRIVE_FOLDER_LOGISTICS",
    "janUpyogi": "GDRIVE_FOLDER_JAN_UPYOGI",
    "officers": "GDRIVE_FOLDER_OFFICERS",
    "moments": "GDRIVE_FOLDER_MOMENTS",
}


def load_dotenv():
    for fname in (".env.local", ".env"):
        fpath = os.path.join(ROOT_DIR, fname)
        if not os.path.isfile(fpath):
            continue
        with open(fpath, "r", encoding="utf-8") as fh:
            for line in fh:
                line = line.strip()
                if not line or line.startswith("#") or "=" not in line:
                    continue
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def extract_folder_id(raw):
    if not raw:
        return ""
    raw = raw.strip()
    m = re.search(r"/folders/([a-zA-Z0-9_-]+)", raw)
    if m:
        return m.group(1)
    if re.fullmatch(r"[a-zA-Z0-9_-]{10,80}", raw):
        return raw
    return ""


def clean_title(name):
    name = re.sub(r"\.[^/.]+$", "", name or "")
    return re.sub(r"\s+", " ", re.sub(r"[_-]+", " ", name)).strip()


def infer_category(name, fallback="moments"):
    low = (name or "").lower()
    if any(k in low for k in ("train", "prashikshan", "workshop")):
        return "training"
    if any(k in low for k in ("kit", "logistic", "distribut", "lena")):
        return "logistics"
    if any(k in low for k in ("jan", "upyogi", "welfare", "work", "karya")):
        return "janUpyogi"
    if any(k in low for k in ("officer", "dm", "adhikari", "team")):
        return "officers"
    if any(k in low for k in ("phase", "charan", "survey", "field")):
        return "phases"
    return fallback


def normalize_file(f, cat="moments"):
    fid = f["id"]
    mime = f.get("mimeType", "")
    is_video = mime.startswith("video/")
    img_meta = f.get("imageMediaMetadata") or {}
    vid_meta = f.get("videoMediaMetadata") or {}
    return {
        "id": fid,
        "name": f.get("name", ""),
        "title": clean_title(f.get("name", "")),
        "description": f.get("description", ""),
        "mimeType": mime,
        "type": "video" if is_video else "image",
        "category": cat,
        "createdTime": f.get("createdTime"),
        "sizeBytes": int(f["size"]) if f.get("size") else None,
        "width": img_meta.get("width") or vid_meta.get("width"),
        "height": img_meta.get("height") or vid_meta.get("height"),
        "durationMillis": int(vid_meta["durationMillis"]) if vid_meta.get("durationMillis") else None,
        "thumbUrl": f"https://drive.google.com/thumbnail?id={fid}&sz=w800",
        "imageUrl": f"https://lh3.googleusercontent.com/d/{fid}=w1600",
        "fallbackImageUrl": f"https://drive.google.com/thumbnail?id={fid}&sz=w1600",
        "videoEmbedUrl": f"https://drive.google.com/file/d/{fid}/preview",
        "driveViewUrl": f.get("webViewLink") or f"https://drive.google.com/file/d/{fid}/view",
    }


def list_folder_files(folder_id, api_key):
    q = (
        f"'{folder_id}' in parents and trashed = false and "
        "(mimeType contains 'image/' or mimeType contains 'video/' "
        "or mimeType = 'application/vnd.google-apps.folder')"
    )
    fields = (
        "nextPageToken,files(id,name,mimeType,description,createdTime,size,webViewLink,"
        "imageMediaMetadata(width,height),videoMediaMetadata(width,height,durationMillis))"
    )
    files = []
    page_token = ""
    while True:
        params = {
            "q": q,
            "fields": fields,
            "orderBy": "createdTime desc",
            "pageSize": "100",
            "supportsAllDrives": "true",
            "includeItemsFromAllDrives": "true",
            "key": api_key,
        }
        if page_token:
            params["pageToken"] = page_token
        url = "https://www.googleapis.com/drive/v3/files?" + urllib.parse.urlencode(params)
        req = urllib.request.Request(url, headers={"Accept": "application/json"})
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        files.extend(data.get("files", []))
        page_token = data.get("nextPageToken", "")
        if not page_token or len(files) >= 300:
            break
    return files


class CensusHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=ROOT_DIR, **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/drive":
            return self.handle_drive_api(parsed.query)
        return super().do_GET()

    def handle_drive_api(self, query_str):
        qs = urllib.parse.parse_qs(query_str)
        category = qs.get("category", ["all"])[0]
        raw_folder = qs.get("folderId", [""])[0]
        recursive = qs.get("recursive", ["true"])[0] != "false"

        api_key = os.environ.get("GOOGLE_DRIVE_API_KEY", "")
        env_key = CATEGORY_ENV_MAP.get(category, "GDRIVE_FOLDER_ALL")
        folder_id = extract_folder_id(raw_folder) or extract_folder_id(
            os.environ.get(env_key) or os.environ.get("GDRIVE_FOLDER_ALL", "")
        )

        if not api_key or not folder_id:
            payload = {
                "configured": False,
                "message": "GOOGLE_DRIVE_API_KEY or folderId not configured; using manifest links.",
                "items": [],
                "folders": [],
            }
            return self.send_json(200, payload)

        try:
            root_items = list_folder_files(folder_id, api_key)
            subfolders = [f for f in root_items if f.get("mimeType") == "application/vnd.google-apps.folder"]
            direct_media = [
                normalize_file(f, "moments" if category == "all" else category)
                for f in root_items
                if f.get("mimeType") != "application/vnd.google-apps.folder"
            ]
            nested_media = []
            if recursive and subfolders:
                for sf in subfolders[:12]:
                    sf_files = list_folder_files(sf["id"], api_key)
                    sub_cat = infer_category(sf.get("name", ""), "moments" if category == "all" else category)
                    for f in sf_files:
                        if f.get("mimeType") != "application/vnd.google-apps.folder":
                            item = normalize_file(f, sub_cat)
                            item["folderName"] = sf.get("name", "")
                            nested_media.append(item)

            items = direct_media + nested_media
            return self.send_json(
                200,
                {
                    "configured": True,
                    "folderId": folder_id,
                    "count": len(items),
                    "folders": [
                        {"id": sf["id"], "name": sf.get("name", ""), "category": infer_category(sf.get("name", ""))}
                        for sf in subfolders
                    ],
                    "items": items,
                },
            )
        except Exception as exc:
            return self.send_json(502, {"configured": True, "error": str(exc), "items": []})

    def send_json(self, code, data):
        raw = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)


if __name__ == "__main__":
    load_dotenv()
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 4173
    server = ThreadingHTTPServer(("127.0.0.1", port), CensusHandler)
    print(f"Census 2027 Madhubani server running at http://127.0.0.1:{port}")
    server.serve_forever()
