import os
import io
import re
import json
import socket
import sqlite3
import base64
import secrets
from datetime import datetime, timezone, timedelta
from functools import wraps
from flask import Flask, render_template, request, jsonify, session, Response, abort
from werkzeug.security import generate_password_hash, check_password_hash
from PIL import Image, ImageOps
from chibi_wrapper_ai import chibi_wrapper_ai, PET_EMOTIONS

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, 'data')
DB_PATH = os.path.join(DATA_DIR, 'keychain.db')
SECRET_FILE = os.path.join(DATA_DIR, '.secret_key')

app = Flask(__name__, template_folder='templates', static_folder='static')


def _load_secret_key():
    env_key = os.environ.get('SECRET_KEY')
    if env_key:
        return env_key
    os.makedirs(DATA_DIR, exist_ok=True)
    if os.path.exists(SECRET_FILE):
        with open(SECRET_FILE, 'r', encoding='utf-8') as f:
            key = f.read().strip()
            if key:
                return key
    key = base64.urlsafe_b64encode(os.urandom(32)).decode('ascii')
    with open(SECRET_FILE, 'w', encoding='utf-8') as f:
        f.write(key)
    return key


app.secret_key = _load_secret_key()
app.config['MAX_CONTENT_LENGTH'] = 16 * 1024 * 1024  # 16 MB for canvas payloads

# Bearer tokens let native mobile apps (Flutter / React Native / Capacitor) call the same API without cookies
from itsdangerous import URLSafeTimedSerializer, BadSignature, SignatureExpired
TOKEN_MAX_AGE_SECONDS = 60 * 60 * 24 * 30
_token_serializer = URLSafeTimedSerializer(app.secret_key, salt='keychain-mobile-token')


def issue_api_token(user_id):
    return _token_serializer.dumps({'uid': int(user_id)})


def read_api_token(token):
    try:
        data = _token_serializer.loads(token, max_age=TOKEN_MAX_AGE_SECONDS)
        return int(data.get('uid'))
    except (BadSignature, SignatureExpired, TypeError, ValueError):
        return None


@app.after_request
def add_cors_headers(resp):
    # Token-based CORS for mobile/webview clients (no cookies are shared cross-origin)
    if request.path.startswith('/api/'):
        resp.headers['Access-Control-Allow-Origin'] = '*'
        resp.headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization'
        resp.headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
    return resp


def get_db():
    os.makedirs(DATA_DIR, exist_ok=True)
    conn = sqlite3.connect(DB_PATH, timeout=15)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA journal_mode=WAL')
    conn.execute('PRAGMA foreign_keys = ON')
    return conn


def init_db():
    with get_db() as conn:
        conn.execute('''
            CREATE TABLE IF NOT EXISTS users (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                username TEXT UNIQUE NOT NULL,
                display_name TEXT NOT NULL,
                password_hash TEXT NOT NULL,
                created_at TEXT NOT NULL
            )
        ''')
        conn.execute('''
            CREATE TABLE IF NOT EXISTS pages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                profile_type TEXT NOT NULL DEFAULT 'personal',
                slug TEXT NOT NULL,
                title TEXT NOT NULL,
                subtitle TEXT NOT NULL DEFAULT '',
                contact_name TEXT NOT NULL DEFAULT '',
                contact_phone TEXT NOT NULL DEFAULT '',
                contact_email TEXT NOT NULL DEFAULT '',
                image_data TEXT NOT NULL,
                hotspots_json TEXT NOT NULL,
                canvas_state_json TEXT NOT NULL,
                qr_label TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL,
                UNIQUE(user_id, profile_type),
                UNIQUE(slug, profile_type),
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
        ''')

        # Migrate legacy single-profile `pages` table if needed
        cols = {row['name'] for row in conn.execute('PRAGMA table_info(pages)').fetchall()}
        if 'profile_type' not in cols:
            conn.execute('''
                CREATE TABLE pages_v2 (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id INTEGER NOT NULL,
                    profile_type TEXT NOT NULL DEFAULT 'personal',
                    slug TEXT NOT NULL,
                    title TEXT NOT NULL,
                    subtitle TEXT NOT NULL DEFAULT '',
                    contact_name TEXT NOT NULL DEFAULT '',
                    contact_phone TEXT NOT NULL DEFAULT '',
                    contact_email TEXT NOT NULL DEFAULT '',
                    image_data TEXT NOT NULL,
                    hotspots_json TEXT NOT NULL,
                    canvas_state_json TEXT NOT NULL,
                    qr_label TEXT NOT NULL DEFAULT '',
                    updated_at TEXT NOT NULL,
                    UNIQUE(user_id, profile_type),
                    UNIQUE(slug, profile_type),
                    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
                )
            ''')
            conn.execute('''
                INSERT INTO pages_v2 (
                    id, user_id, profile_type, slug, title, subtitle,
                    contact_name, contact_phone, contact_email,
                    image_data, hotspots_json, canvas_state_json, qr_label, updated_at
                )
                SELECT
                    id, user_id, 'personal', slug, title, subtitle,
                    '', '', '',
                    image_data, hotspots_json, canvas_state_json, qr_label, updated_at
                FROM pages
            ''')
            conn.execute('DROP TABLE pages')
            conn.execute('ALTER TABLE pages_v2 RENAME TO pages')

        conn.execute('''
            CREATE TABLE IF NOT EXISTS scan_requests (
                id TEXT PRIMARY KEY,
                user_id INTEGER NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                choice TEXT DEFAULT NULL,
                scanner_info TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                decided_at TEXT DEFAULT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
        ''')
        conn.execute('''
            CREATE TABLE IF NOT EXISTS companions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER UNIQUE NOT NULL,
                answers_json TEXT NOT NULL,
                dna_json TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
        ''')
        conn.commit()


init_db()


def utc_now():
    return datetime.now(timezone.utc)


def utc_now_iso():
    return utc_now().strftime('%Y-%m-%dT%H:%M:%SZ')


def parse_iso(ts):
    return datetime.strptime(ts, '%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=timezone.utc)


def normalize_username(raw):
    if not isinstance(raw, str):
        return None
    cleaned = raw.strip().lower()
    if not re.fullmatch(r'[a-z0-9_-]{3,32}', cleaned):
        return None
    return cleaned


def normalize_profile_type(raw):
    if isinstance(raw, str) and raw.strip().lower() == 'professional':
        return 'professional'
    return 'personal'


def sanitize_redirect_url(url):
    if not isinstance(url, str):
        return '#'
    trimmed = url.strip()
    lowered = trimmed.lower()
    if lowered.startswith(('http://', 'https://', 'mailto:', '/api/contact.vcf?')):
        return trimmed
    return '#'


def get_lan_ip():
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.connect(('8.8.8.8', 80))
        ip = sock.getsockname()[0]
        if ip and not ip.startswith('127.'):
            return ip
    except OSError:
        pass
    finally:
        sock.close()
    try:
        ip = socket.gethostbyname(socket.gethostname())
        if ip and not ip.startswith('127.'):
            return ip
    except OSError:
        pass
    return '127.0.0.1'


def summarize_scanner_ua(ua):
    if not ua:
        return 'Mobile QR Scanner'
    u = ua.lower()
    if 'iphone' in u or 'ipad' in u:
        return 'iPhone / iPad Camera'
    if 'android' in u:
        return 'Android Phone Camera'
    if 'windows' in u or 'macintosh' in u or 'linux' in u:
        return 'Desktop Browser'
    return 'Mobile QR Scanner'


def get_current_user():
    uid = session.get('user_id')
    if not uid:
        auth = request.headers.get('Authorization', '')
        if auth.lower().startswith('bearer '):
            uid = read_api_token(auth[7:].strip())
    if not uid:
        return None
    with get_db() as conn:
        return conn.execute(
            'SELECT id, username, display_name, created_at FROM users WHERE id = ?',
            (uid,)
        ).fetchone()


def get_pages_summary_map(conn, user_id):
    rows = conn.execute(
        'SELECT profile_type, slug, title, subtitle, contact_name, contact_phone, contact_email, qr_label, updated_at '
        'FROM pages WHERE user_id = ?',
        (user_id,)
    ).fetchall()
    result = {'personal': None, 'professional': None}
    for row in rows:
        ptype = row['profile_type']
        if ptype in result:
            result[ptype] = {
                'profile_type': ptype,
                'slug': row['slug'],
                'title': row['title'],
                'subtitle': row['subtitle'],
                'contact_name': row['contact_name'],
                'contact_phone': row['contact_phone'],
                'contact_email': row['contact_email'],
                'qr_label': row['qr_label'],
                'updated_at': row['updated_at'],
                'page_path': f"/u/{row['slug']}"
            }
    return result


def get_companion_for_user(conn, user_id):
    row = conn.execute(
        'SELECT dna_json, updated_at FROM companions WHERE user_id = ?',
        (user_id,)
    ).fetchone()
    if not row:
        return None
    mochi = json.loads(row['dna_json'])
    if not isinstance(mochi, dict) or mochi.get('oled_idle_w') != 128 or 'oled_idle_open_b64' not in mochi:
        return None
    return {
        'mochi': mochi,
        'updated_at': row['updated_at']
    }


def login_required(fn):
    @wraps(fn)
    def wrapper(*args, **kwargs):
        user = get_current_user()
        if not user:
            return jsonify({'error': 'Authentication required'}), 401
        return fn(user, *args, **kwargs)
    return wrapper


# Lazy loaded background removal function and cached ONNX session
REMBG_AVAILABLE = None
REMBG_SESSION = None


def get_rembg():
    global REMBG_AVAILABLE, REMBG_SESSION
    if REMBG_AVAILABLE is None:
        try:
            from rembg import remove, new_session
            REMBG_SESSION = new_session("u2net")
            REMBG_AVAILABLE = remove
            print("rembg + u2net session successfully loaded.")
        except Exception as e:
            print(f"Failed to load rembg: {e}. Falling back to border flood-fill cutout.")
            REMBG_AVAILABLE = False
            REMBG_SESSION = None
    return REMBG_AVAILABLE


def fallback_remove_background(img):
    from collections import deque
    img = img.convert("RGBA")
    w, h = img.size
    pixels = img.load()
    visited = [[False] * w for _ in range(h)]
    queue = deque()

    for x in range(w):
        queue.append((x, 0))
        queue.append((x, h - 1))
        visited[0][x] = True
        visited[h - 1][x] = True
    for y in range(1, h - 1):
        queue.append((0, y))
        queue.append((w - 1, y))
        visited[y][0] = True
        visited[y][w - 1] = True

    ref = pixels[0, 0]
    threshold_sq = 50 * 50

    while queue:
        cx, cy = queue.popleft()
        r, g, b, a = pixels[cx, cy]
        dist_sq = (r - ref[0]) ** 2 + (g - ref[1]) ** 2 + (b - ref[2]) ** 2
        if dist_sq <= threshold_sq:
            pixels[cx, cy] = (r, g, b, 0)
            for nx, ny in ((cx + 1, cy), (cx - 1, cy), (cx, cy + 1), (cx, cy - 1)):
                if 0 <= nx < w and 0 <= ny < h and not visited[ny][nx]:
                    visited[ny][nx] = True
                    queue.append((nx, ny))
    return img


def clean_vcard_value(val):
    if not val:
        return ''
    return re.sub(r'[\r\n]+', ' ', str(val)).strip()


def build_vcard_text(user_row, page_row, hotspots, page_url):
    fn = clean_vcard_value(page_row['contact_name'] or page_row['title'] or user_row['display_name'] or user_row['username'])
    phone = clean_vcard_value(page_row['contact_phone'])
    email = clean_vcard_value(page_row['contact_email'])

    if not phone:
        for h in hotspots:
            if (h.get('platform') or '').lower() == 'whatsapp' and h.get('handle'):
                phone = clean_vcard_value(h['handle'])
                break

    if not email:
        for h in hotspots:
            if (h.get('platform') or '').lower() == 'email' and h.get('handle'):
                email = clean_vcard_value(h['handle'])
                break

    lines = [
        'BEGIN:VCARD',
        'VERSION:3.0',
        f'FN:{fn}',
        f'N:{fn};;;;',
        f"TITLE:{'Professional Keychain' if page_row['profile_type'] == 'professional' else 'Personal Keychain'}"
    ]
    if phone:
        lines.append(f'TEL;TYPE=CELL:{phone}')
    if email:
        lines.append(f'EMAIL;TYPE=INTERNET:{email}')
    if page_url:
        lines.append(f'URL:{clean_vcard_value(page_url)}')

    notes = []
    for h in hotspots:
        label = clean_vcard_value(h.get('label') or h.get('platform') or 'LINK')
        handle = clean_vcard_value(h.get('handle') or '')
        rurl = clean_vcard_value(h.get('redirect_url') or '')
        if handle:
            notes.append(f'{label}: {handle}')
        if rurl and rurl.startswith(('http://', 'https://')):
            lines.append(f'URL:{rurl}')

    if notes:
        lines.append('NOTE:' + ' | '.join(notes))
    lines.append('END:VCARD')
    return '\r\n'.join(lines) + '\r\n'


def resolve_authorized_page(username):
    """Authorize access to a user's published page via approved scan_id or owner preview."""
    slug = username.strip().lower()
    scan_id = request.args.get('scan', '').strip()
    preview_mode = request.args.get('preview', '').strip().lower()

    with get_db() as conn:
        user_row = conn.execute(
            'SELECT id, username, display_name FROM users WHERE username = ?',
            (slug,)
        ).fetchone()
        if not user_row:
            return None

        profile_type = None
        if preview_mode in ('personal', 'professional'):
            viewer = get_current_user()
            if viewer and viewer['id'] == user_row['id']:
                profile_type = preview_mode
        elif scan_id:
            scan_row = conn.execute(
                'SELECT id, user_id, status, choice FROM scan_requests WHERE id = ?',
                (scan_id,)
            ).fetchone()
            if (
                scan_row
                and scan_row['user_id'] == user_row['id']
                and scan_row['status'] == 'approved'
                and scan_row['choice'] in ('personal', 'professional')
            ):
                profile_type = scan_row['choice']

        if not profile_type:
            return None

        page_row = conn.execute(
            'SELECT * FROM pages WHERE user_id = ? AND profile_type = ?',
            (user_row['id'], profile_type)
        ).fetchone()
        if not page_row:
            return None
        return user_row, page_row


@app.route('/')
def index():
    return render_template('index.html')


@app.route('/api/network-info')
def api_network_info():
    lan_ip = get_lan_ip()
    host_parts = request.host.split(':')
    port = host_parts[1] if len(host_parts) > 1 else os.environ.get('PORT', '5000')
    scheme = request.scheme or 'http'
    port_suffix = f':{port}' if port not in ('80', '443', '') else ''
    return jsonify({
        'lan_ip': lan_ip,
        'port': port,
        'lan_base_url': f'{scheme}://{lan_ip}{port_suffix}',
        'request_origin': request.host_url.rstrip('/')
    })


@app.route('/api/auth/register', methods=['POST'])
def api_auth_register():
    data = request.get_json(silent=True) or {}
    username = normalize_username(data.get('username', ''))
    password = data.get('password', '')
    display_name = (data.get('display_name') or '').strip()

    if not username:
        return jsonify({'error': 'Username must be 3-32 chars (letters, numbers, _ or -).'}), 400
    if not isinstance(password, str) or len(password) < 4:
        return jsonify({'error': 'Password must be at least 4 characters.'}), 400
    if not display_name:
        display_name = username

    now = utc_now_iso()
    pw_hash = generate_password_hash(password)
    try:
        with get_db() as conn:
            cur = conn.execute(
                'INSERT INTO users (username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?)',
                (username, display_name[:60], pw_hash, now)
            )
            user_id = cur.lastrowid
            conn.commit()
    except sqlite3.IntegrityError:
        return jsonify({'error': 'That username is already taken.'}), 409

    session['user_id'] = user_id
    return jsonify({
        'authenticated': True,
        'token': issue_api_token(user_id),
        'user': {
            'id': user_id,
            'username': username,
            'display_name': display_name[:60]
        },
        'pages': {'personal': None, 'professional': None},
        'page': None
    })


@app.route('/api/auth/login', methods=['POST'])
def api_auth_login():
    data = request.get_json(silent=True) or {}
    username = (data.get('username') or '').strip().lower()
    password = data.get('password') or ''

    if not username or not password:
        return jsonify({'error': 'Username and password are required.'}), 400

    with get_db() as conn:
        user = conn.execute(
            'SELECT id, username, display_name, password_hash FROM users WHERE username = ?',
            (username,)
        ).fetchone()
        if not user or not check_password_hash(user['password_hash'], password):
            return jsonify({'error': 'Invalid username or password.'}), 401

        session['user_id'] = user['id']
        pages_map = get_pages_summary_map(conn, user['id'])
        companion = get_companion_for_user(conn, user['id'])

    return jsonify({
        'authenticated': True,
        'token': issue_api_token(user['id']),
        'user': {
            'id': user['id'],
            'username': user['username'],
            'display_name': user['display_name']
        },
        'pages': pages_map,
        'page': pages_map['personal'] or pages_map['professional'],
        'companion': companion
    })


@app.route('/api/auth/logout', methods=['POST'])
def api_auth_logout():
    session.clear()
    return jsonify({'ok': True})


@app.route('/api/auth/me')
def api_auth_me():
    user = get_current_user()
    if not user:
        return jsonify({'authenticated': False})
    with get_db() as conn:
        pages_map = get_pages_summary_map(conn, user['id'])
        companion = get_companion_for_user(conn, user['id'])
    return jsonify({
        'authenticated': True,
        'user': {
            'id': user['id'],
            'username': user['username'],
            'display_name': user['display_name']
        },
        'pages': pages_map,
        'page': pages_map['personal'] or pages_map['professional'],
        'companion': companion
    })


@app.route('/api/mochi/generate', methods=['POST'])
def api_mochi_generate():
    try:
        data = request.get_json(silent=True) or {}
        image_data = data.get('image', '')
        if not isinstance(image_data, str) or ',' not in image_data:
            return jsonify({'error': 'Valid character image data URL is required.'}), 400

        _, encoded = image_data.split(',', 1)
        img_bytes = base64.b64decode(encoded)
        input_image = Image.open(io.BytesIO(img_bytes))

        name = re.sub(r'[|\r\n]+', ' ', str(data.get('name') or 'MOCHI')).strip()[:12].upper() or 'MOCHI'

        def opt_float(key, lo, hi, default=None):
            val = data.get(key)
            if val is None or val == '':
                return default
            try:
                return max(lo, min(hi, float(val)))
            except (TypeError, ValueError):
                return default

        eye_y = opt_float('eye_y', 0.15, 0.78, None)
        eye_dx = opt_float('eye_dx', 0.05, 0.34, None)
        eye_r = opt_float('eye_r', 0.035, 0.14, None)
        threshold_bias = opt_float('threshold_bias', -0.40, 0.40, 0.0)
        line_strength = opt_float('line_strength', 0.0, 1.0, 0.58)
        portrait_zoom = opt_float('portrait_zoom', 1.0, 1.50, None)
        style = str(data.get('style') or ('ai_chibi' if data.get('use_ai_chibi') else 'chibi')).strip().lower()
        if style not in ('chibi', 'ai_chibi', 'original'):
            style = 'chibi'
        gemini_api_key = str(data.get('gemini_api_key') or '').strip()

        def _lazy_rembg():
            fn = get_rembg()
            return (fn if fn else None), REMBG_SESSION

        mochi = chibi_wrapper_ai.generate(
            input_image,
            name=name,
            threshold_bias=threshold_bias,
            line_strength=line_strength,
            portrait_zoom=portrait_zoom,
            style=style,
            gemini_api_key=gemini_api_key,
            get_remove_fn=_lazy_rembg,
            fallback_fn=fallback_remove_background
        )
        return jsonify({
            'ok': True,
            'mochi': mochi,
            'emotions': PET_EMOTIONS,
            'has_env_gemini_key': bool(os.environ.get('GEMINI_API_KEY'))
        })
    except ValueError as e:
        msg = str(e)
        return jsonify({
            'error': msg.replace('NEEDS_API_KEY: ', ''),
            'needs_api_key': msg.startswith('NEEDS_API_KEY:')
        }), 400
    except Exception as e:
        print(f'Error in api_mochi_generate: {e}')
        return jsonify({'error': str(e)}), 500


@app.route('/api/companion', methods=['GET', 'POST'])
@login_required
def api_companion(user):
    if request.method == 'GET':
        with get_db() as conn:
            comp = get_companion_for_user(conn, user['id'])
        if not comp:
            return jsonify({'exists': False})
        return jsonify({'exists': True, **comp})

    data = request.get_json(silent=True) or {}
    mochi = data.get('mochi')
    if not isinstance(mochi, dict):
        return jsonify({'error': 'Generated character Mochi object is required.'}), 400

    for k in ('frame_open_png', 'frame_blink_png', 'frame_happy_png'):
        v = mochi.get(k, '')
        if not (isinstance(v, str) and v.startswith('data:image/png;base64,')):
            return jsonify({'error': f'Valid {k} is required.'}), 400

    expected_sizes = {
        'oled_idle_open_b64': 1024,
        'oled_idle_blink_b64': 1024,
        'oled_idle_happy_b64': 1024,
        'oled_mini_open_b64': 350,
        'oled_mini_blink_b64': 350
    }
    for k, exp_len in expected_sizes.items():
        try:
            raw = base64.b64decode(mochi.get(k, ''))
        except Exception:
            return jsonify({'error': f'Invalid base64 for {k}.'}), 400
        if len(raw) != exp_len:
            return jsonify({'error': f'Unexpected byte length for {k} (expected {exp_len}).'}), 400

    clean_name = re.sub(r'[|\r\n]+', ' ', str(mochi.get('name') or user['username'])).strip()[:12].upper() or 'MOCHI'
    accent_color = str(mochi.get('accent_color') or '#38bdf8')[:16]
    if not re.fullmatch(r'#[0-9a-fA-F]{6}', accent_color):
        accent_color = '#38bdf8'

    raw_bbox = mochi.get('char_bbox') if isinstance(mochi.get('char_bbox'), dict) else {}
    char_bbox = {
        'x': max(0, min(127, int(raw_bbox.get('x', 32)))),
        'y': max(0, min(63, int(raw_bbox.get('y', 1)))),
        'w': max(1, min(128, int(raw_bbox.get('w', 64)))),
        'h': max(1, min(64, int(raw_bbox.get('h', 63))))
    }

    source_png = mochi.get('source_png') or ''
    if not (isinstance(source_png, str) and source_png.startswith('data:image/png;base64,') and len(source_png) < 3_000_000):
        source_png = ''
    style = mochi.get('style') if mochi.get('style') in ('sheet_6x6', 'sheet_5x5', 'sheet_4x4', 'sheet_2x2', 'single_chibi', 'chibi', 'ai_chibi', 'original') else 'sheet_6x6'
    source_style = mochi.get('source_style') if mochi.get('source_style') in ('chibi', 'original') else 'chibi'

    # Validate optional 6x6 / 5x5 / 4x4 / 2x2 dynamic frame bank (up to 36 frames of 1024B each)
    clean_frames_b64 = []
    raw_frames = mochi.get('oled_frames_b64')
    if isinstance(raw_frames, list):
        for fb in raw_frames[:36]:
            if isinstance(fb, str):
                try:
                    if len(base64.b64decode(fb)) == 1024:
                        clean_frames_b64.append(fb)
                except Exception:
                    pass
    clean_frames_png = []
    raw_pngs = mochi.get('frames_png')
    if isinstance(raw_pngs, list):
        for fp in raw_pngs[:36]:
            if isinstance(fp, str) and fp.startswith('data:image/png;base64,'):
                clean_frames_png.append(fp)
    clean_frame_meta = mochi.get('frame_meta') if isinstance(mochi.get('frame_meta'), list) else []
    grid_size = int(mochi.get('grid_size') or (6 if len(clean_frames_b64) == 36 else (5 if len(clean_frames_b64) == 25 else (4 if len(clean_frames_b64) == 16 else (2 if len(clean_frames_b64) == 4 else 1)))))
    frame_count = len(clean_frames_b64) if clean_frames_b64 else 1

    clean_mochi = {
        'engine_version': 3,
        'name': clean_name,
        'accent_color': accent_color,
        'style': style,
        'source_style': source_style,
        'source_png': source_png,
        'grid_size': grid_size,
        'frame_count': frame_count,
        'has_multi_ai_frames': bool(mochi.get('has_multi_ai_frames')) or (frame_count > 1),
        'eye_y': float(mochi.get('eye_y', 0.50)),
        'eye_dx': float(mochi.get('eye_dx', 0.14)),
        'eye_r': float(mochi.get('eye_r', 0.085)),
        'char_bbox': char_bbox,
        'threshold_bias': float(mochi.get('threshold_bias', 0.0)),
        'line_strength': float(mochi.get('line_strength', 0.58)),
        'portrait_zoom': float(mochi.get('portrait_zoom', 1.15)),
        'oled_frames_b64': clean_frames_b64,
        'frames_png': clean_frames_png,
        'frame_meta': clean_frame_meta[:36],
        'frame_open_png': mochi['frame_open_png'],
        'frame_blink_png': mochi['frame_blink_png'],
        'frame_happy_png': mochi['frame_happy_png'],
        'frame_dizzy_png': mochi.get('frame_dizzy_png') or mochi['frame_open_png'],
        'frame_comfort_png': mochi.get('frame_comfort_png') or mochi['frame_open_png'],
        'oled_idle_w': 128,
        'oled_idle_h': 64,
        'oled_idle_open_b64': mochi['oled_idle_open_b64'],
        'oled_idle_blink_b64': mochi['oled_idle_blink_b64'],
        'oled_idle_happy_b64': mochi['oled_idle_happy_b64'],
        'oled_idle_dizzy_b64': mochi.get('oled_idle_dizzy_b64') or mochi['oled_idle_open_b64'],
        'oled_idle_comfort_b64': mochi.get('oled_idle_comfort_b64') or mochi['oled_idle_open_b64'],
        'oled_mini_w': 56,
        'oled_mini_h': 50,
        'oled_mini_open_b64': mochi['oled_mini_open_b64'],
        'oled_mini_blink_b64': mochi['oled_mini_blink_b64']
    }

    now = utc_now_iso()
    with get_db() as conn:
        conn.execute('''
            INSERT INTO companions (user_id, answers_json, dna_json, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
                answers_json = excluded.answers_json,
                dna_json = excluded.dna_json,
                updated_at = excluded.updated_at
        ''', (user['id'], '[]', json.dumps(clean_mochi), now))
        conn.commit()

    return jsonify({'ok': True, 'mochi': clean_mochi, 'updated_at': now})


def build_device_sync_lines(mochi, qr_url=None, qr_label=None, chunk_size=96):
    """
    Transport-agnostic device sync script (USB Serial, BLE, or a native mobile app).
    Send each line + '\\n' and wait for an 'OK|...' reply before sending the next.
    """
    lines = ['PING']
    if qr_url:
        safe_url = re.sub(r'[|\r\n]', '', qr_url)[:160]
        safe_label = re.sub(r'[|\r\n]', ' ', qr_label or '@keychain').strip()[:24]
        lines.append(f'SET_QR|{safe_url}|{safe_label}')
    name = re.sub(r'[|\r\n]+', ' ', mochi.get('name') or 'MOCHI').strip()[:12]
    slots = [
        ('IDLE_OPEN', 'oled_idle_open_b64'),
        ('IDLE_HAPPY', 'oled_idle_happy_b64'),
        ('IDLE_DIZZY', 'oled_idle_dizzy_b64'),
        ('IDLE_COMFORT', 'oled_idle_comfort_b64'),
        ('MINI_OPEN', 'oled_mini_open_b64'),
    ]
    for slot, key in slots:
        b64 = mochi.get(key) or ''
        if not b64:
            continue
        if slot in ('IDLE_HAPPY', 'IDLE_DIZZY', 'IDLE_COMFORT') and b64 == mochi.get('oled_idle_open_b64'):
            continue
        lines.append(f'BMP_BEGIN|{slot}|{name}')
        for i in range(0, len(b64), chunk_size):
            lines.append(f'BMP_CHUNK|{b64[i:i + chunk_size]}')
        lines.append('BMP_END')
    bb = mochi.get('char_bbox') or {}
    lines.append(f"SET_META|{int(bb.get('x', 32))}|{int(bb.get('y', 1))}|{int(bb.get('w', 64))}|{int(bb.get('h', 63))}")
    lines.append('SET_MOOD|5|3000')
    return lines


@app.route('/api/mochi/device-pack')
@login_required
def api_mochi_device_pack(user):
    """Everything a mobile app needs to animate the Mochi locally and sync it to the keychain over BLE/USB."""
    with get_db() as conn:
        comp = get_companion_for_user(conn, user['id'])
    if not comp:
        return jsonify({'error': 'No saved Mochi yet.'}), 404
    mochi = comp['mochi']
    qr_url = request.args.get('qr_url') or ''
    qr_label = request.args.get('qr_label') or f"@{user['username']}"
    frames = {k: mochi[k] for k in (
        'oled_idle_open_b64', 'oled_idle_blink_b64', 'oled_idle_happy_b64',
        'oled_mini_open_b64', 'oled_mini_blink_b64'
    )}
    return jsonify({
        'protocol': 'KCMOCHI/2',
        'display': {'width': 128, 'height': 64, 'controller': 'SSD1306 0.96in', 'bit_order': 'MSB-first rows'},
        'ble': {
            'service_uuid': '6e400001-b5a3-f393-e0a9-e50e24dcca9e',
            'rx_write_uuid': '6e400002-b5a3-f393-e0a9-e50e24dcca9e',
            'tx_notify_uuid': '6e400003-b5a3-f393-e0a9-e50e24dcca9e',
            'device_name_prefix': 'KeyChain-Mochi'
        },
        'moods': {
            'IDLE': 0, 'HAPPY': 1, 'LOVE': 2, 'EXCITED': 3, 'SLEEPY': 4,
            'WAVE': 5, 'THINK': 6, 'DANCE': 7, 'COMFORT': 8, 'PETTED': 9, 'DIZZY': 10
        },
        'mochi': {
            'name': mochi['name'],
            'char_bbox': mochi.get('char_bbox'),
            'eye_y': mochi.get('eye_y'), 'eye_dx': mochi.get('eye_dx'), 'eye_r': mochi.get('eye_r'),
            'frames': frames
        },
        'sync_lines': build_device_sync_lines(mochi, qr_url or None, qr_label)
    })


@app.route('/api/pages/mine')
@login_required
def api_pages_mine(user):
    profile_type = normalize_profile_type(request.args.get('profile_type', 'personal'))
    with get_db() as conn:
        row = conn.execute(
            'SELECT profile_type, slug, title, subtitle, contact_name, contact_phone, contact_email, '
            'qr_label, hotspots_json, canvas_state_json, updated_at '
            'FROM pages WHERE user_id = ? AND profile_type = ?',
            (user['id'], profile_type)
        ).fetchone()
    if not row:
        return jsonify({'exists': False, 'profile_type': profile_type})
    return jsonify({
        'exists': True,
        'profile_type': row['profile_type'],
        'page': {
            'profile_type': row['profile_type'],
            'slug': row['slug'],
            'title': row['title'],
            'subtitle': row['subtitle'],
            'contact_name': row['contact_name'],
            'contact_phone': row['contact_phone'],
            'contact_email': row['contact_email'],
            'qr_label': row['qr_label'],
            'hotspots': json.loads(row['hotspots_json']),
            'canvas_state': json.loads(row['canvas_state_json']),
            'updated_at': row['updated_at'],
            'page_path': f"/u/{row['slug']}"
        }
    })


@app.route('/api/pages/save', methods=['POST'])
@login_required
def api_pages_save(user):
    data = request.get_json(silent=True) or {}
    profile_type = normalize_profile_type(data.get('profile_type', 'personal'))
    image_data = data.get('image_data', '')
    if not isinstance(image_data, str) or not image_data.startswith('data:image/png;base64,'):
        return jsonify({'error': 'Valid PNG image_data is required.'}), 400

    default_title = f"{user['display_name'] or user['username']} ({profile_type.title()})"
    title = (data.get('title') or default_title).strip()[:80]
    subtitle = (data.get('subtitle') or '').strip()[:160]
    contact_name = (data.get('contact_name') or '').strip()[:80]
    contact_phone = (data.get('contact_phone') or '').strip()[:40]
    contact_email = (data.get('contact_email') or '').strip()[:100]
    qr_label = (data.get('qr_label') or f"@{user['username']}").strip()[:24]

    raw_hotspots = data.get('hotspots') or []
    if not isinstance(raw_hotspots, list):
        return jsonify({'error': 'hotspots must be a list.'}), 400

    sanitized_hotspots = []
    for h in raw_hotspots:
        if not isinstance(h, dict):
            continue
        sanitized_hotspots.append({
            'id': str(h.get('id', '')),
            'platform': str(h.get('platform', 'custom')),
            'label': str(h.get('label', 'LINK'))[:40],
            'handle': str(h.get('handle', ''))[:120],
            'redirect_url': sanitize_redirect_url(h.get('redirect_url', '#')),
            'color': str(h.get('color', '#ff2d87'))[:20],
            'x': float(h.get('x', 0)),
            'y': float(h.get('y', 0)),
            'width': float(h.get('width', 310)),
            'height': float(h.get('height', 54)),
            'rotation': float(h.get('rotation', 0)),
            'copied': bool(h.get('copied', False))
        })

    canvas_state = data.get('canvas_state') or []
    if not isinstance(canvas_state, list):
        canvas_state = []

    slug = user['username']
    now = utc_now_iso()

    with get_db() as conn:
        conn.execute('''
            INSERT INTO pages (
                user_id, profile_type, slug, title, subtitle,
                contact_name, contact_phone, contact_email,
                image_data, hotspots_json, canvas_state_json, qr_label, updated_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id, profile_type) DO UPDATE SET
                slug = excluded.slug,
                title = excluded.title,
                subtitle = excluded.subtitle,
                contact_name = excluded.contact_name,
                contact_phone = excluded.contact_phone,
                contact_email = excluded.contact_email,
                image_data = excluded.image_data,
                hotspots_json = excluded.hotspots_json,
                canvas_state_json = excluded.canvas_state_json,
                qr_label = excluded.qr_label,
                updated_at = excluded.updated_at
        ''', (
            user['id'],
            profile_type,
            slug,
            title,
            subtitle,
            contact_name,
            contact_phone,
            contact_email,
            image_data,
            json.dumps(sanitized_hotspots),
            json.dumps(canvas_state),
            qr_label,
            now
        ))
        conn.commit()
        pages_map = get_pages_summary_map(conn, user['id'])

    return jsonify({
        'ok': True,
        'profile_type': profile_type,
        'pages': pages_map,
        'page': pages_map[profile_type]
    })


@app.route('/api/scans/pending')
@login_required
def api_scans_pending(user):
    cutoff = (utc_now() - timedelta(seconds=120)).strftime('%Y-%m-%dT%H:%M:%SZ')
    with get_db() as conn:
        # Expire stale pending requests automatically
        conn.execute(
            "UPDATE scan_requests SET status = 'denied', choice = 'deny', decided_at = ? "
            "WHERE user_id = ? AND status = 'pending' AND created_at < ?",
            (utc_now_iso(), user['id'], cutoff)
        )
        rows = conn.execute(
            "SELECT id, scanner_info, created_at FROM scan_requests "
            "WHERE user_id = ? AND status = 'pending' ORDER BY created_at DESC LIMIT 5",
            (user['id'],)
        ).fetchall()
        pages_map = get_pages_summary_map(conn, user['id'])
        conn.commit()

    return jsonify({
        'pending': [
            {
                'scan_id': r['id'],
                'scanner_info': r['scanner_info'],
                'created_at': r['created_at']
            }
            for r in rows
        ],
        'has_personal': pages_map['personal'] is not None,
        'has_professional': pages_map['professional'] is not None
    })


@app.route('/api/scans/<scan_id>/decide', methods=['POST'])
@login_required
def api_scans_decide(user, scan_id):
    data = request.get_json(silent=True) or {}
    choice = (data.get('choice') or '').strip().lower()
    if choice not in ('personal', 'professional', 'deny'):
        return jsonify({'error': 'choice must be personal, professional, or deny.'}), 400

    with get_db() as conn:
        scan = conn.execute(
            'SELECT id, user_id, status FROM scan_requests WHERE id = ?',
            (scan_id,)
        ).fetchone()
        if not scan or scan['user_id'] != user['id']:
            return jsonify({'error': 'Scan request not found.'}), 404

        if choice in ('personal', 'professional'):
            page = conn.execute(
                'SELECT id FROM pages WHERE user_id = ? AND profile_type = ?',
                (user['id'], choice)
            ).fetchone()
            if not page:
                return jsonify({'error': f'You have not published your {choice} page yet.'}), 400
            new_status = 'approved'
        else:
            new_status = 'denied'

        conn.execute(
            'UPDATE scan_requests SET status = ?, choice = ?, decided_at = ? WHERE id = ?',
            (new_status, choice, utc_now_iso(), scan_id)
        )
        conn.commit()

    return jsonify({'ok': True, 'scan_id': scan_id, 'status': new_status, 'choice': choice})


@app.route('/api/scans/<scan_id>/status')
def api_scans_status(scan_id):
    with get_db() as conn:
        scan = conn.execute(
            'SELECT sr.*, u.username, u.display_name '
            'FROM scan_requests sr JOIN users u ON u.id = sr.user_id '
            'WHERE sr.id = ?',
            (scan_id,)
        ).fetchone()
        if not scan:
            return jsonify({'status': 'denied'}), 404

        if scan['status'] == 'pending':
            age = (utc_now() - parse_iso(scan['created_at'])).total_seconds()
            if age > 120:
                conn.execute(
                    "UPDATE scan_requests SET status = 'denied', choice = 'deny', decided_at = ? WHERE id = ?",
                    (utc_now_iso(), scan_id)
                )
                conn.commit()
                return jsonify({'status': 'denied'})
            return jsonify({'status': 'pending'})

        if scan['status'] != 'approved' or scan['choice'] not in ('personal', 'professional'):
            return jsonify({'status': 'denied'})

        page = conn.execute(
            'SELECT profile_type, slug, title, subtitle, hotspots_json, updated_at '
            'FROM pages WHERE user_id = ? AND profile_type = ?',
            (scan['user_id'], scan['choice'])
        ).fetchone()
        if not page:
            return jsonify({'status': 'denied'})

    hotspots = json.loads(page['hotspots_json'])
    return jsonify({
        'status': 'approved',
        'profile_type': page['profile_type'],
        'page': {
            'title': page['title'],
            'slug': page['slug'],
            'owner_name': scan['display_name'] or scan['username'],
            'profile_type': page['profile_type'],
            'updated_at': page['updated_at'],
            'image_url': f"/u/{page['slug']}/image.png?scan={scan_id}&v={page['updated_at']}",
            'hotspots': hotspots
        }
    })


@app.route('/u/<username>')
def public_user_page(username):
    slug = username.strip().lower()
    preview_mode = request.args.get('preview', '').strip().lower()

    with get_db() as conn:
        user_row = conn.execute(
            'SELECT id, username, display_name FROM users WHERE username = ?',
            (slug,)
        ).fetchone()
        if not user_row:
            return render_template('public_page.html', mode='not_found', requested_username=slug), 404

        # Owner preview shortcut (when clicking MY PAGE from inside studio)
        if preview_mode in ('personal', 'professional'):
            viewer = get_current_user()
            if viewer and viewer['id'] == user_row['id']:
                page_row = conn.execute(
                    'SELECT profile_type, slug, title, hotspots_json, updated_at '
                    'FROM pages WHERE user_id = ? AND profile_type = ?',
                    (user_row['id'], preview_mode)
                ).fetchone()
                if not page_row:
                    return render_template('public_page.html', mode='not_found', requested_username=slug), 404
                return render_template(
                    'public_page.html',
                    mode='approved',
                    username=user_row['username'],
                    display_name=user_row['display_name'],
                    page={
                        'title': page_row['title'],
                        'slug': page_row['slug'],
                        'owner_name': user_row['display_name'] or user_row['username'],
                        'profile_type': page_row['profile_type'],
                        'image_url': f"/u/{page_row['slug']}/image.png?preview={preview_mode}&v={page_row['updated_at']}",
                        'hotspots': json.loads(page_row['hotspots_json'])
                    }
                )

        # Every real QR scan creates a pending scan request so the owner's app pops up the choice
        scan_id = secrets.token_urlsafe(16)
        scanner_info = summarize_scanner_ua(request.headers.get('User-Agent', ''))
        conn.execute(
            'INSERT INTO scan_requests (id, user_id, status, scanner_info, created_at) VALUES (?, ?, ?, ?, ?)',
            (scan_id, user_row['id'], 'pending', scanner_info, utc_now_iso())
        )
        conn.commit()

    return render_template(
        'public_page.html',
        mode='pending',
        scan_id=scan_id,
        username=user_row['username'],
        display_name=user_row['display_name']
    )


@app.route('/u/<username>/image.png')
def public_user_image(username):
    resolved = resolve_authorized_page(username)
    if not resolved:
        abort(403)
    _, page_row = resolved

    data_url = page_row['image_data']
    if ',' not in data_url:
        abort(500)
    _, encoded = data_url.split(',', 1)
    img_bytes = base64.b64decode(encoded)
    return Response(
        img_bytes,
        mimetype='image/png',
        headers={'Cache-Control': 'no-store, max-age=0'}
    )


@app.route('/api/contact.vcf')
def api_contact_vcard():
    phone = clean_vcard_value(request.args.get('phone', ''))[:40]
    name = clean_vcard_value(request.args.get('name', ''))[:80] or 'KeyChain Contact'
    if not phone:
        abort(400)
    lines = [
        'BEGIN:VCARD',
        'VERSION:3.0',
        f'FN:{name}',
        f'N:{name};;;;',
        f'TEL;TYPE=CELL,VOICE:{phone}',
        'END:VCARD'
    ]
    vcf_text = '\r\n'.join(lines) + '\r\n'
    safe_filename = re.sub(r'[^a-zA-Z0-9_-]+', '_', name).strip('_') or 'contact'
    ua = (request.headers.get('User-Agent') or '').lower()
    is_ios = any(tok in ua for tok in ('iphone', 'ipad', 'ipod'))
    disposition = 'inline' if is_ios else 'attachment'
    return Response(
        vcf_text,
        mimetype='text/vcard; charset=utf-8',
        headers={
            'Content-Disposition': f'{disposition}; filename="{safe_filename}.vcf"',
            'Cache-Control': 'no-store, max-age=0'
        }
    )


@app.route('/api/cutout', methods=['POST'])
def api_cutout():
    try:
        data = request.get_json()
        if not data or 'image' not in data:
            return jsonify({"error": "No image data provided"}), 400

        _, encoded = data['image'].split(',', 1)
        img_data = base64.b64decode(encoded)
        input_image = ImageOps.exif_transpose(Image.open(io.BytesIO(img_data))).convert("RGBA")

        remove_fn = get_rembg()
        if remove_fn:
            if REMBG_SESSION is not None:
                output_image = remove_fn(input_image, session=REMBG_SESSION)
            else:
                output_image = remove_fn(input_image)
            method = "rembg"
        else:
            output_image = fallback_remove_background(input_image)
            method = "fallback"

        buffered = io.BytesIO()
        output_image.save(buffered, format="PNG")
        output_str = base64.b64encode(buffered.getvalue()).decode('utf-8')

        return jsonify({"image": f"data:image/png;base64,{output_str}", "method": method})
    except Exception as e:
        print(f"Error in api_cutout: {e}")
        return jsonify({"error": str(e)}), 500


if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5000))
    app.run(host='0.0.0.0', port=port, debug=False, threaded=True)
