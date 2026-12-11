import os
import io
import re
import json
import socket
import sqlite3
import base64
from datetime import datetime, timezone
from functools import wraps
from flask import Flask, render_template, request, jsonify, session, Response, abort
from werkzeug.security import generate_password_hash, check_password_hash
from PIL import Image, ImageOps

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


def get_db():
    os.makedirs(DATA_DIR, exist_ok=True)
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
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
                user_id INTEGER UNIQUE NOT NULL,
                slug TEXT UNIQUE NOT NULL,
                title TEXT NOT NULL,
                subtitle TEXT NOT NULL DEFAULT '',
                image_data TEXT NOT NULL,
                hotspots_json TEXT NOT NULL,
                canvas_state_json TEXT NOT NULL,
                qr_label TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL,
                FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
            )
        ''')
        conn.commit()


init_db()


def utc_now_iso():
    return datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def normalize_username(raw):
    if not isinstance(raw, str):
        return None
    cleaned = raw.strip().lower()
    if not re.fullmatch(r'[a-z0-9_-]{3,32}', cleaned):
        return None
    return cleaned


def sanitize_redirect_url(url):
    if not isinstance(url, str):
        return '#'
    trimmed = url.strip()
    lowered = trimmed.lower()
    if lowered.startswith(('http://', 'https://', 'mailto:')):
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


def get_current_user():
    uid = session.get('user_id')
    if not uid:
        return None
    with get_db() as conn:
        return conn.execute(
            'SELECT id, username, display_name, created_at FROM users WHERE id = ?',
            (uid,)
        ).fetchone()


def get_page_summary(conn, user_id):
    row = conn.execute(
        'SELECT slug, title, subtitle, qr_label, updated_at FROM pages WHERE user_id = ?',
        (user_id,)
    ).fetchone()
    if not row:
        return None
    return {
        'slug': row['slug'],
        'title': row['title'],
        'subtitle': row['subtitle'],
        'qr_label': row['qr_label'],
        'updated_at': row['updated_at'],
        'page_path': f"/u/{row['slug']}"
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

    # Seed from border pixels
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
        'user': {
            'id': user_id,
            'username': username,
            'display_name': display_name[:60]
        },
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
        page = get_page_summary(conn, user['id'])

    return jsonify({
        'authenticated': True,
        'user': {
            'id': user['id'],
            'username': user['username'],
            'display_name': user['display_name']
        },
        'page': page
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
        page = get_page_summary(conn, user['id'])
    return jsonify({
        'authenticated': True,
        'user': {
            'id': user['id'],
            'username': user['username'],
            'display_name': user['display_name']
        },
        'page': page
    })


@app.route('/api/pages/mine')
@login_required
def api_pages_mine(user):
    with get_db() as conn:
        row = conn.execute(
            'SELECT slug, title, subtitle, qr_label, hotspots_json, canvas_state_json, updated_at FROM pages WHERE user_id = ?',
            (user['id'],)
        ).fetchone()
    if not row:
        return jsonify({'exists': False})
    return jsonify({
        'exists': True,
        'page': {
            'slug': row['slug'],
            'title': row['title'],
            'subtitle': row['subtitle'],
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
    image_data = data.get('image_data', '')
    if not isinstance(image_data, str) or not image_data.startswith('data:image/png;base64,'):
        return jsonify({'error': 'Valid PNG image_data is required.'}), 400

    title = (data.get('title') or user['display_name'] or user['username']).strip()[:80]
    subtitle = (data.get('subtitle') or '').strip()[:160]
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
            INSERT INTO pages (user_id, slug, title, subtitle, image_data, hotspots_json, canvas_state_json, qr_label, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(user_id) DO UPDATE SET
                slug = excluded.slug,
                title = excluded.title,
                subtitle = excluded.subtitle,
                image_data = excluded.image_data,
                hotspots_json = excluded.hotspots_json,
                canvas_state_json = excluded.canvas_state_json,
                qr_label = excluded.qr_label,
                updated_at = excluded.updated_at
        ''', (
            user['id'],
            slug,
            title,
            subtitle,
            image_data,
            json.dumps(sanitized_hotspots),
            json.dumps(canvas_state),
            qr_label,
            now
        ))
        conn.commit()

    return jsonify({
        'ok': True,
        'page': {
            'slug': slug,
            'title': title,
            'subtitle': subtitle,
            'qr_label': qr_label,
            'updated_at': now,
            'page_path': f'/u/{slug}'
        }
    })


@app.route('/u/<username>')
def public_user_page(username):
    slug = username.strip().lower()
    with get_db() as conn:
        row = conn.execute('''
            SELECT p.slug, p.title, p.subtitle, p.hotspots_json, p.qr_label, p.updated_at,
                   u.username, u.display_name
            FROM pages p
            JOIN users u ON u.id = p.user_id
            WHERE p.slug = ?
        ''', (slug,)).fetchone()

    if not row:
        return render_template('public_page.html', not_found=True, requested_username=slug), 404

    hotspots = json.loads(row['hotspots_json'])
    return render_template(
        'public_page.html',
        not_found=False,
        page={
            'slug': row['slug'],
            'title': row['title'],
            'subtitle': row['subtitle'],
            'qr_label': row['qr_label'],
            'updated_at': row['updated_at'],
            'username': row['username'],
            'display_name': row['display_name']
        },
        hotspots=hotspots
    )


@app.route('/u/<username>/image.png')
def public_user_image(username):
    slug = username.strip().lower()
    with get_db() as conn:
        row = conn.execute('SELECT image_data FROM pages WHERE slug = ?', (slug,)).fetchone()
    if not row or not row['image_data']:
        abort(404)

    data_url = row['image_data']
    if ',' not in data_url:
        abort(500)
    _, encoded = data_url.split(',', 1)
    img_bytes = base64.b64decode(encoded)
    return Response(
        img_bytes,
        mimetype='image/png',
        headers={'Cache-Control': 'no-store, max-age=0'}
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
    app.run(host='0.0.0.0', port=port, debug=False)
