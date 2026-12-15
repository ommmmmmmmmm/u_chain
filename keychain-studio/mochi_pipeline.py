import base64
import io
import json
import os
import re
import urllib.error
import urllib.request
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import binary_dilation, binary_erosion, binary_fill_holes, gaussian_filter, label, sobel

# ==============================================================================
# 0.96" OLED (128x64 SSD1306) CRISP 1-BIT PIXEL-ART CHARACTER MOCHI PIPELINE
# ------------------------------------------------------------------------------
# Converts any uploaded character image into razor-sharp, zero-dither 1-bit
# monochrome pixel art tailored for a 0.96-inch 128x64 OLED display:
#   - Pure pitch-black (#000000) background
#   - Solid crisp WHITE bright regions (hair, face, skin) + clean 1px BLACK lines
#   - Solid crisp BLACK dark regions (jacket, sunglasses) + clean 1px WHITE rims
#   - Native 128x64 (1,024B) Idle Blink/Happy animation frames
#   - Native 56x50 (350B) Mini Blink animation frames for the QR screen
#   - Optional 1-click Gemini AI Chibi Pixel-Art transformation
# ==============================================================================

GEMINI_CHIBI_SHEET_PROMPT = (
    "Create a 2x2 grid sprite sheet (4 equal square panels, NO borders, NO grid lines, "
    "NO text, NO labels, NO watermarks) of the character in this image redrawn as a small, "
    "adorable 1-bit monochrome pixel-art chibi pet for a 128x64 0.96-inch OLED screen. "
    "Style: pure pitch-black (#000000) background, flat solid pure-white (#FFFFFF) fills "
    "with crisp 1-pixel black outlines for hair/face, and solid pure-black fills with crisp "
    "1-pixel white outlines for dark clothes/glasses. Cute oversized chibi head, tiny stubby "
    "body, simplified cute features (NOT a detailed 1:1 copy). Strictly pure black and pure "
    "white pixels only, zero gray shading, zero dithering.\n"
    "- Top-left panel: Calm cute chibi idle pose looking forward.\n"
    "- Top-right panel: Happy smiling chibi with joyful ^ ^ eyes and a cute waving hand.\n"
    "- Bottom-left panel: Dizzy chibi with swirling @ @ spiral eyes, tilted head, and tiny stars.\n"
    "- Bottom-right panel: Sad/comforting chibi with gentle teary eyes holding a small white heart."
)


def _clamp(v, lo, hi):
    return max(lo, min(hi, v))


def _is_already_transparent(img_rgba):
    arr = np.asarray(img_rgba)
    if arr.ndim != 3 or arr.shape[2] < 4:
        return False
    return float(np.mean(arr[:, :, 3] < 24)) >= 0.08


def _is_already_1bit_black_bg(img_rgba):
    """Detect if the user uploaded crisp 1-bit monochrome pixel art on a black background."""
    arr = np.asarray(img_rgba)
    rgb = arr[:, :, :3].astype(np.float32)
    border = np.concatenate([rgb[0, :], rgb[-1, :], rgb[:, 0], rgb[:, -1]], axis=0)
    if float(np.median(border)) >= 28.0:
        return False
    luma = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    fg = luma[luma > 24.0]
    if fg.size < 20:
        return False
    mid_ratio = float(np.mean((fg > 42.0) & (fg < 212.0)))
    return mid_ratio < 0.24


def _strip_black_bg_and_watermarks(img_rgba):
    """For 1-bit art on black background: drop tiny corner watermarks and keep interior blacks opaque."""
    img = img_rgba.copy()
    img.thumbnail((640, 640), Image.Resampling.LANCZOS)
    arr = np.asarray(img).copy()
    rgb = arr[:, :, :3].astype(np.float32)

    fg = np.max(rgb, axis=2) > 26
    if np.any(fg):
        fg_dil = binary_dilation(fg, iterations=8)
        lbl, num = label(fg_dil)
        if num > 1:
            sizes = np.bincount(lbl.ravel())
            sizes[0] = 0
            max_sz = sizes.max()
            # Drop tiny disconnected corner watermarks (< 3% of main character)
            keep_ids = np.where(sizes >= max(30, max_sz * 0.03))[0]
            keep = np.isin(lbl, keep_ids)
            arr[~keep, :] = 0

    # Flood-remove outer black background connected to image border; keep interior black (glasses/jacket) opaque
    bg_cand = np.max(arr[:, :, :3], axis=2) < 26
    lbl_b, _ = label(bg_cand)
    b_ids = np.unique(np.concatenate([lbl_b[0, :], lbl_b[-1, :], lbl_b[:, 0], lbl_b[:, -1]]))
    b_ids = b_ids[b_ids > 0]
    arr[np.isin(lbl_b, b_ids), 3] = 0
    return Image.fromarray(arr, mode='RGBA')


def _discover_gemini_image_models(key):
    """Query Gemini ListModels dynamically so we always use models actually enabled on this API key."""
    discovered = []
    try:
        req = urllib.request.Request(
            'https://generativelanguage.googleapis.com/v1beta/models?pageSize=100',
            headers={'x-goog-api-key': key},
            method='GET'
        )
        with urllib.request.urlopen(req, timeout=12) as resp:
            data = json.loads(resp.read().decode('utf-8'))
        for m in data.get('models') or []:
            methods = m.get('supportedGenerationMethods') or []
            raw_name = (m.get('name') or '').replace('models/', '').strip()
            low = raw_name.lower()
            if 'generateContent' in methods and ('image' in low or 'banana' in low):
                discovered.append(raw_name)
    except Exception:
        pass

    # Prefer newest flash image models first, then any other discovered image models, then known fallbacks
    preferred = [
        'gemini-2.5-flash-image',
        'gemini-3.1-flash-image-preview',
        'gemini-2.0-flash-exp-image-generation',
        'gemini-2.5-flash-image-preview',
        'gemini-3-pro-image-preview',
    ]
    ordered = []
    for p in preferred:
        if p in discovered and p not in ordered:
            ordered.append(p)
    for d in discovered:
        if d not in ordered:
            ordered.append(d)
    if not ordered:
        ordered = list(preferred)
    return ordered


def chibify_with_gemini(input_image, api_key, prompt=None):
    """
    Real AI Chibi 1-Bit Pixel-Art generation via Google Gemini image generation API.
    Dynamically discovers enabled image models via ListModels. Zero extra pip dependencies.
    """
    key = (api_key or os.environ.get('GEMINI_API_KEY') or '').strip()
    if not key:
        raise ValueError('Paste your free Gemini API key (aistudio.google.com/apikey) to generate real AI chibi pixel art.')

    prep = input_image.convert('RGB')
    prep.thumbnail((768, 768), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    prep.save(buf, format='PNG')
    img_b64 = base64.b64encode(buf.getvalue()).decode('ascii')

    models = _discover_gemini_image_models(key)
    errors = []
    use_prompt = prompt or GEMINI_CHIBI_SHEET_PROMPT

    for model_name in models:
        url = f'https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent'
        body = {
            'contents': [{
                'parts': [
                    {'text': use_prompt},
                    {'inlineData': {'mimeType': 'image/png', 'data': img_b64}}
                ]
            }],
            'generationConfig': {
                'responseModalities': ['TEXT', 'IMAGE']
            }
        }
        req = urllib.request.Request(
            url,
            data=json.dumps(body).encode('utf-8'),
            headers={'Content-Type': 'application/json', 'x-goog-api-key': key},
            method='POST'
        )
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                result = json.loads(resp.read().decode('utf-8'))
            for cand in result.get('candidates') or []:
                for part in (cand.get('content') or {}).get('parts') or []:
                    inline = part.get('inlineData') or part.get('inline_data')
                    if inline and inline.get('data'):
                        raw_bytes = base64.b64decode(inline['data'])
                        return Image.open(io.BytesIO(raw_bytes)).convert('RGBA')
            errors.append(f'{model_name}: no image returned')
        except urllib.error.HTTPError as e:
            err_msg = ''
            try:
                err_json = json.loads(e.read().decode('utf-8', errors='ignore'))
                err_msg = (err_json.get('error') or {}).get('message', '')[:140]
            except Exception:
                pass
            errors.append(f'{model_name} (HTTP {e.code}): {err_msg}')
            if e.code in (401, 403):
                break
        except Exception as e:
            errors.append(f'{model_name}: {str(e)[:120]}')

    # Surface the most informative error (prefer non-404 like 429 quota over 404)
    non_404 = [e for e in errors if 'HTTP 404' not in e]
    summary = non_404[0] if non_404 else (errors[0] if errors else 'No Gemini image models available on this API key.')
    raise RuntimeError(summary)


def _fallback_border_cutout(img_rgba):
    """
    Smart border flood-fill fallback when rembg isn't available.
    1) Strips pure-white / pure-black letterbox bars first (so white sidebars
       never merge with white hair!).
    2) Flood-fills only the true outer background color from the non-letterbox border.
    """
    arr = np.asarray(img_rgba.convert('RGBA')).copy()
    h, w = arr.shape[:2]
    rgb = arr[:, :, :3].astype(np.float32)

    # Step 1: Remove straight uniform letterbox/pillarbox margins (e.g. white or black sidebars)
    col_white = np.mean(np.min(rgb, axis=2) > 242.0, axis=0) > 0.94
    col_black = np.mean(np.max(rgb, axis=2) < 15.0, axis=0) > 0.94
    row_white = np.mean(np.min(rgb, axis=2) > 242.0, axis=1) > 0.94
    row_black = np.mean(np.max(rgb, axis=2) < 15.0, axis=1) > 0.94

    is_bar = np.zeros((h, w), dtype=bool)
    is_bar[:, col_white | col_black] = True
    is_bar[row_white | row_black, :] = True

    # Find the inner content rectangle (excluding letterbox bars)
    valid_cols = np.where(~(col_white | col_black))[0]
    valid_rows = np.where(~(row_white | row_black))[0]
    x0 = int(valid_cols[0]) if valid_cols.size > 8 else 0
    x1 = int(valid_cols[-1]) + 1 if valid_cols.size > 8 else w
    y0 = int(valid_rows[0]) if valid_rows.size > 8 else 0
    y1 = int(valid_rows[-1]) + 1 if valid_rows.size > 8 else h

    # Step 2: Sample the true background along the top/upper-left/upper-right of the inner frame
    top_strip = rgb[y0:min(y1, y0 + 4), x0:x1, :].reshape(-1, 3)
    left_strip = rgb[y0:y0 + max(1, (y1 - y0) * 2 // 3), x0:min(x1, x0 + 3), :].reshape(-1, 3)
    right_strip = rgb[y0:y0 + max(1, (y1 - y0) * 2 // 3), max(x0, x1 - 3):x1, :].reshape(-1, 3)
    border_px = np.concatenate([top_strip, left_strip, right_strip], axis=0)

    q = (border_px // 24) * 24 + 12
    vals, counts = np.unique(q, axis=0, return_counts=True)
    bg_col = vals[int(np.argmax(counts))].astype(np.float32)

    cand = np.linalg.norm(rgb - bg_col, axis=2) < 74.0
    lbl, _ = label(cand)
    b_ids = np.unique(np.concatenate([
        lbl[y0, x0:x1],
        lbl[y0:y0 + max(1, (y1 - y0) * 3 // 4), x0],
        lbl[y0:y0 + max(1, (y1 - y0) * 3 // 4), max(x0, x1 - 1)]
    ]))
    b_ids = b_ids[b_ids > 0]
    is_bg = is_bar | np.isin(lbl, b_ids)

    # Clear enclosed saturated sky pockets trapped between hair spikes if bg_col is saturated sky
    if (np.max(bg_col) - np.min(bg_col)) > 38.0 and np.mean(bg_col) < 225.0:
        is_bg |= (np.linalg.norm(rgb - bg_col, axis=2) < 68.0)

    arr[is_bg, 3] = 0
    return Image.fromarray(arr, mode='RGBA')


def isolate_character_rgba(input_image, get_remove_fn=None, fallback_fn=None):
    """Isolate character cleanly onto transparent background without losing hair or body parts."""
    img = input_image.convert('RGBA')

    # Already transparent PNG/WebP -> keep directly
    if _is_already_transparent(img):
        return img

    # Already crisp 1-bit monochrome pixel art on pure black background (like Gemini chibi OLED art)
    if _is_already_1bit_black_bg(img):
        return _strip_black_bg_and_watermarks(img)

    # Otherwise remove background via rembg neural cutout (keeps white hair & full body intact!)
    work = img.copy()
    work.thumbnail((768, 768), Image.Resampling.LANCZOS)
    if get_remove_fn is not None:
        try:
            remove_fn, session = get_remove_fn()
            if remove_fn is not None:
                cut = remove_fn(work, session=session) if session is not None else remove_fn(work)
                if isinstance(cut, Image.Image):
                    cut_rgba = cut.convert('RGBA')
                    # Guard: if rembg over-erased (>94% transparent), fall back to smart border flood
                    fg_ratio = float(np.mean(np.asarray(cut_rgba)[:, :, 3] > 20))
                    if fg_ratio >= 0.06:
                        return cut_rgba
        except Exception as e:
            print(f'Mochi rembg fallback: {e}')

    return _fallback_border_cutout(work)


def _extract_accent_color(rgba_img):
    """Pick a vibrant accent color from the character for UI accents (falls back to ice-cyan for 1-bit)."""
    arr = np.asarray(rgba_img.resize((64, 64), Image.Resampling.BILINEAR))
    mask = arr[:, :, 3] > 120
    if not np.any(mask):
        return '#38bdf8'
    rgb = arr[mask][:, :3].astype(np.float32)
    sat = (rgb.max(axis=1) - rgb.min(axis=1)) / (rgb.max(axis=1) + 1.0)
    vivid = rgb[sat > 0.25]
    if vivid.shape[0] < 12:
        return '#38bdf8'
    med = np.median(vivid, axis=0)
    return '#{:02x}{:02x}{:02x}'.format(int(med[0]), int(med[1]), int(med[2]))


def to_crisp_oled_1bit(rgba_img, width=128, height=64, threshold_bias=0.0, line_strength=0.58, portrait_zoom=1.0):
    """
    Crisp, zero-dither 1-bit pixel-art converter configured for a 0.96" 128x64 OLED.
      - Pure black background
      - Solid pure-white bright areas (hair, skin) with crisp 1px black ink strokes
      - Solid pure-black dark areas (jacket, sunglasses) with crisp 1px white rims/folds
    Returns (bits_2d_bool, char_bbox_dict, is_native_1bit).
    """
    arr_src = np.asarray(rgba_img)
    alpha_src = arr_src[:, :, 3] > 22

    # Drop only tiny far-away noise specks while keeping hair spikes, hands, and body parts connected
    if np.any(alpha_src):
        h_s, w_s = alpha_src.shape
        bridge_iters = max(4, min(10, min(h_s, w_s) // 45))
        fg_dil = binary_dilation(alpha_src, iterations=bridge_iters)
        lbl, num = label(fg_dil)
        if num > 1:
            sizes = np.bincount(lbl.ravel())
            sizes[0] = 0
            max_sz = sizes.max()
            keep_ids = np.where(sizes >= max(24, max_sz * 0.005))[0]
            alpha_src = alpha_src & np.isin(lbl, keep_ids)

    if np.any(alpha_src):
        ys, xs = np.where(alpha_src)
        y0, y1 = int(ys.min()), int(ys.max()) + 1
        x0, x1 = int(xs.min()), int(xs.max()) + 1
        # Optional Portrait Zoom: anchors top of hair and zooms slightly closer onto face/bust
        if portrait_zoom > 1.01:
            bh = y1 - y0
            bw = x1 - x0
            new_h = max(16, int(round(bh / portrait_zoom)))
            new_w = max(16, int(round(bw / portrait_zoom)))
            cx = (x0 + x1) // 2
            y1 = min(arr_src.shape[0], y0 + new_h)
            x0 = max(0, cx - new_w // 2)
            x1 = min(arr_src.shape[1], x0 + new_w)
        cropped = rgba_img.crop((x0, y0, x1, y1))
    else:
        cropped = rgba_img

    cw, ch = cropped.size
    # Maximize 0.96" OLED detail: use nearly the full 64px height & up to 112px width
    if width >= 100:
        pad_top = 1
        pad_bot = 1
        max_h = height - pad_top - pad_bot  # 62px tall for crisp detail
        max_w = 112
    else:
        pad_top = 1
        pad_bot = 1
        max_h = height - pad_top - pad_bot
        max_w = width - 4
    scale = min(max_w / max(1, cw), max_h / max(1, ch))
    nw = max(1, int(round(cw * scale)))
    nh = max(1, int(round(ch * scale)))
    ox = (width - nw) // 2
    oy = (height - pad_bot - nh) if nh >= max_h - 4 else (pad_top + (max_h - nh) // 2)
    bbox = {'x': ox, 'y': oy, 'w': nw, 'h': nh}

    # Check if source is already crisp 1-bit monochrome pixel art
    src_arr = np.asarray(cropped)
    src_rgb = src_arr[:, :, :3].astype(np.float32)
    src_a = src_arr[:, :, 3] > 28
    src_luma = 0.299 * src_rgb[:, :, 0] + 0.587 * src_rgb[:, :, 1] + 0.114 * src_rgb[:, :, 2]
    fg_luma = src_luma[src_a] if np.any(src_a) else src_luma.ravel()
    mid_ratio = float(np.mean((fg_luma > 40.0) & (fg_luma < 215.0)))
    is_already_1bit = (mid_ratio < 0.22)

    if is_already_1bit:
        hi = cropped.resize((nw * 2, nh * 2), Image.Resampling.BILINEAR)
        hi_c = Image.new('RGBA', (width * 2, height * 2), (0, 0, 0, 0))
        hi_c.paste(hi, (ox * 2, oy * 2))
        ha = np.asarray(hi_c)
        hl = (0.299 * ha[:, :, 0] + 0.587 * ha[:, :, 1] + 0.114 * ha[:, :, 2]).astype(np.float32)
        h_alpha = ha[:, :, 3] > 60

        l_mean = hl.reshape(height, 2, width, 2).mean(axis=(1, 3))
        l_min = hl.reshape(height, 2, width, 2).min(axis=(1, 3))
        l_max = hl.reshape(height, 2, width, 2).max(axis=(1, 3))
        a_blk = h_alpha.reshape(height, 2, width, 2).any(axis=(1, 3))

        base_t = 132.0 - threshold_bias * 55.0
        bits = (l_mean >= base_t) & a_blk
        # Preserve crisp 1px black hair strands, eyes & facial details inside white regions
        in_white = binary_erosion(bits, iterations=1)
        black_cut = float(np.clip(45.0 + line_strength * 50.0, 35.0, 98.0))
        thin_black = (l_min < black_cut) & (l_mean < 228.0) & in_white
        bits[thin_black] = False
        # Preserve crisp 1px white collar/jacket/hand outlines on dark regions
        thin_white = (l_max > 180.0) & (l_mean > 50.0) & (~bits) & a_blk
        bits[thin_white] = True
        return bits, bbox, True

    # Full-color anime/photo -> Clean Cel-Art 1-bit OLED
    resized = cropped.resize((nw, nh), Image.Resampling.LANCZOS)
    canvas = Image.new('RGBA', (width, height), (0, 0, 0, 0))
    canvas.paste(resized, (ox, oy))
    c_arr = np.asarray(canvas)
    alpha = c_arr[:, :, 3] > 72
    rgb = c_arr[:, :, :3].astype(np.float32)
    luma = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]

    hi_canvas = Image.new('RGBA', (width * 2, height * 2), (0, 0, 0, 0))
    hi_canvas.paste(cropped.resize((nw * 2, nh * 2), Image.Resampling.LANCZOS), (ox * 2, oy * 2))
    hi_arr = np.asarray(hi_canvas)
    hi_rgb = hi_arr[:, :, :3].astype(np.float32)
    hi_luma = 0.299 * hi_rgb[:, :, 0] + 0.587 * hi_rgb[:, :, 1] + 0.114 * hi_rgb[:, :, 2]

    # 2-class Otsu split on foreground luminance (bright hair/skin vs dark outfit/eyes)
    fg_vals = luma[alpha]
    thresh = 108.0
    if fg_vals.size > 16:
        hist, _ = np.histogram(fg_vals, bins=64, range=(0, 255))
        prob = hist.astype(np.float64) / max(1, hist.sum())
        bins_c = np.linspace(2, 253, 64)
        best_t, best_var = 108.0, -1.0
        for k in range(6, 58):
            w0, w1 = prob[:k].sum(), prob[k:].sum()
            if w0 < 0.05 or w1 < 0.05:
                continue
            m0 = (prob[:k] * bins_c[:k]).sum() / w0
            m1 = (prob[k:] * bins_c[k:]).sum() / w1
            var = w0 * w1 * (m0 - m1) ** 2
            if var > best_var:
                best_var, best_t = var, bins_c[k]
        thresh = float(np.clip(best_t, 76.0, 142.0))
    thresh = thresh - threshold_bias * 55.0

    # Keep warm/peach shaded anime skin solid white (prevents half-face shadows turning black)
    warm_skin = (rgb[:, :, 0] > 105.0) & ((rgb[:, :, 0] - rgb[:, :, 2]) > 18.0) & (luma > thresh * 0.60)
    bright_fill = ((luma >= thresh) | warm_skin) & alpha
    dark_fill = alpha & (~bright_fill)
    bits = bright_fill.copy()

    # Carve SHARP dark ink strokes AND color-boundary lines inside bright zones (separates hair bangs/skin/hands)
    g_s = gaussian_filter(hi_luma, sigma=0.55)
    g_l = gaussian_filter(hi_luma, sigma=1.65)
    valley_hi = np.clip(g_l - g_s, 0, 255)
    valley = valley_hi.reshape(height, 2, width, 2).max(axis=(1, 3))

    c_gx = np.max(np.abs(sobel(hi_rgb, axis=1)), axis=2) / 4.0
    c_gy = np.max(np.abs(sobel(hi_rgb, axis=0)), axis=2) / 4.0
    c_grad = np.hypot(c_gx, c_gy).reshape(height, 2, width, 2).max(axis=(1, 3))

    inner_alpha = binary_erosion(alpha, iterations=1)
    valley_t = float(np.clip(44.0 - line_strength * 27.0, 14.0, 46.0))
    color_edge_t = float(np.clip(72.0 - line_strength * 32.0, 32.0, 74.0))
    ink_lines = ((valley > valley_t) | ((c_grad > color_edge_t) & (valley > valley_t * 0.42))) & bright_fill & inner_alpha
    bits[ink_lines] = False

    # Add crisp 1px WHITE contour outline on dark regions (shoulders/collar),
    # but skip the flat bottom cut-off edge of bust portraits so it blends into the black OLED
    outer_rim = alpha & (~inner_alpha) & dark_fill
    outer_rim[max(0, oy + nh - 2):, :] = False
    bits[outer_rim] = True

    # Add crisp 1px white collar/lapel fold highlights inside dark clothing
    ridge_hi = np.clip(g_s - g_l, 0, 255)
    ridge = ridge_hi.reshape(height, 2, width, 2).max(axis=(1, 3))
    near_bright = binary_dilation(bright_fill, iterations=1)
    dark_ridge_t = float(np.clip(24.0 - line_strength * 12.0, 8.5, 26.0))
    dark_rim_lines = (ridge > dark_ridge_t) & (luma > 34.0) & dark_fill & inner_alpha & (~near_bright)
    bits[dark_rim_lines] = True

    # Remove isolated 1px speckles in the lower clothing zone while preserving eye specular glints
    h_eye_cut = int(height * 0.62)
    lower_dark = dark_fill & (~outer_rim)
    lower_dark[:h_eye_cut, :] = False
    lower_white_in_dark = bits & lower_dark
    if np.any(lower_white_in_dark):
        lbl_d, _ = label(lower_white_in_dark)
        sz_d = np.bincount(lbl_d.ravel())
        bits[np.isin(lbl_d, np.where(sz_d == 1)[0])] = False

    bits &= alpha
    return bits, bbox, False


def detect_eyes_on_1bit(bits, bbox):
    """
    Auto-detect bilateral dark eye blobs inside the bright face region of the 128x64 1-bit sprite.
    Returns (eye_y, eye_dx, eye_r) normalized relative to the character bounding box.
    """
    x0, y0, cw, ch = bbox['x'], bbox['y'], max(1, bbox['w']), max(1, bbox['h'])
    sub = bits[y0:y0 + ch, x0:x0 + cw]
    if sub.size < 64:
        return 0.50, 0.14, 0.085

    # Look for dark holes surrounded by white face in the upper-middle portrait band (y in 26%..66%)
    ry0, ry1 = int(ch * 0.26), int(ch * 0.66)
    rx0, rx1 = int(cw * 0.14), int(cw * 0.86)
    if ry1 <= ry0 + 4 or rx1 <= rx0 + 6:
        return 0.50, 0.14, 0.085

    # Find enclosed dark eye/glasses regions inside the white face (binary_fill_holes fills eyes of any size!)
    filled = binary_fill_holes(binary_dilation(sub, iterations=1))
    dark_in_face = (~sub) & filled

    roi = dark_in_face[ry0:ry1, rx0:rx1]
    lbl, num = label(roi)
    blobs = []
    cx_local = cw * 0.5
    min_eye_area = max(9, int(round(cw * ch * 0.0025)))
    for i in range(1, num + 1):
        ys, xs = np.where(lbl == i)
        area = ys.size
        if area < min_eye_area or area > (cw * ch * 0.10):
            continue
        by = float(ys.mean()) + ry0
        bx = float(xs.mean()) + rx0
        bw = float(xs.max() - xs.min() + 1)
        bh = float(ys.max() - ys.min() + 1)
        aspect = bw / max(1.0, bh)
        if 0.50 <= aspect <= 2.2:
            blobs.append((bx, by, area, max(bw, bh) * 0.5))

    # Pick the best left-right pair of dark eye/glasses blobs
    best_pair = None
    best_score = -1.0
    for i in range(len(blobs)):
        for j in range(i + 1, len(blobs)):
            x1, y1, a1, r1 = blobs[i]
            x2, y2, a2, r2 = blobs[j]
            if x1 > x2:
                x1, y1, a1, r1, x2, y2, a2, r2 = x2, y2, a2, r2, x1, y1, a1, r1
            sep = x2 - x1
            if sep < cw * 0.16 or sep > cw * 0.62:
                continue
            y_diff = abs(y1 - y2)
            if y_diff > ch * 0.18:
                continue
            mid_x = 0.5 * (x1 + x2)
            center_pen = abs(mid_x - cx_local) / max(1.0, cw)
            size_sim = min(a1, a2) / max(1.0, max(a1, a2))
            score = ((a1 + a2) ** 1.5) * size_sim * max(0.25, 1.0 - center_pen * 1.6) * max(0.35, 1.0 - y_diff / max(1.0, ch * 0.28))
            if score > best_score:
                best_score = score
                best_pair = (x1, y1, r1, x2, y2, r2)

    if best_pair is not None:
        x1, y1, r1, x2, y2, r2 = best_pair
        eye_y = _clamp(((y1 + y2) * 0.5) / ch, 0.22, 0.72)
        eye_dx = _clamp(((x2 - x1) * 0.5) / cw, 0.08, 0.30)
        eye_r = _clamp(((r1 + r2) * 0.5) / max(cw, ch) * 1.32, 0.06, 0.135)
        return float(eye_y), float(eye_dx), float(eye_r)

    return 0.50, 0.14, 0.085


def synthesize_1bit_oled_blink(bits_open, bbox, eye_y=0.50, eye_dx=0.14, eye_r=0.085, mode='blink'):
    """
    Draw crisp, hand-pixelled 1-bit closed blink (- -) or happy (^ ^) eyes directly
    onto the 128x64 or 56x50 OLED bitmap so every pixel stays razor sharp.
    """
    h, w = bits_open.shape
    x0, y0, cw, ch = bbox['x'], bbox['y'], max(1, bbox['w']), max(1, bbox['h'])
    cx = x0 + cw * 0.5

    ey = int(round(y0 + eye_y * ch))
    dx = max(3, int(round(eye_dx * cw)))
    rx = max(2, int(round(eye_r * cw * 1.12)))
    ry = max(2, int(round(eye_r * ch * 0.96)))

    img = Image.fromarray((bits_open.astype(np.uint8) * 255), mode='L')
    draw = ImageDraw.Draw(img)

    for ex in (int(round(cx - dx)), int(round(cx + dx))):
        # Sample ring around the eye to decide whether face around eyes is white (usual) or dark
        y_a, y_b = max(0, ey - ry - 2), min(h, ey + ry + 3)
        x_a, x_b = max(0, ex - rx - 2), min(w, ex + rx + 3)
        patch = bits_open[y_a:y_b, x_a:x_b]
        white_face = True if patch.size == 0 else (float(np.mean(patch)) >= 0.32)
        bg_col = 255 if white_face else 0
        line_col = 0 if white_face else 255

        # Cleanly cover the open eye/sunglasses with face tone
        draw.ellipse([ex - rx, ey - ry, ex + rx, ey + ry], fill=bg_col)
        if mode == 'blink':
            # Crisp 1px cute curved closed-eyelid line
            draw.line([(ex - rx + 1, ey), (ex + rx - 1, ey)], fill=line_col, width=1)
            if rx >= 3:
                draw.point((ex - rx, max(0, ey - 1)), fill=line_col)
                draw.point((ex + rx, max(0, ey - 1)), fill=line_col)
        elif mode == 'happy':
            # Crisp 1px happy anime ^ ^ arc
            arc_h = max(2, min(4, ry // 2 + 1))
            draw.line([(ex - rx + 1, ey + 1), (ex, ey - arc_h)], fill=line_col, width=1)
            draw.line([(ex, ey - arc_h), (ex + rx - 1, ey + 1)], fill=line_col, width=1)

    return np.asarray(img) > 127


def pack_oled_bitmap(bits):
    """Pack a 2D boolean array (H, W) with W%8==0 MSB-first into base64 for Adafruit_GFX::drawBitmap."""
    h, w = bits.shape
    assert w % 8 == 0, 'OLED bitmap width must be a multiple of 8'
    packed = np.packbits(bits.astype(np.uint8), axis=1, bitorder='big')
    return base64.b64encode(packed.tobytes()).decode('ascii')


def bits_to_preview_png_data_url(bits, scale=2):
    """Render a 128x64 1-bit bitmap to a crisp nearest-neighbor PNG data URL (256x128)."""
    h, w = bits.shape
    img = Image.fromarray((bits.astype(np.uint8) * 255), mode='L').convert('RGBA')
    if scale > 1:
        img = img.resize((w * scale, h * scale), Image.Resampling.NEAREST)
    buf = io.BytesIO()
    img.save(buf, format='PNG', optimize=True)
    return 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode('ascii')



# ==============================================================================
# OFFLINE CHIBI TRANSFORM + FAST RE-TUNE CACHE
# ==============================================================================

MOCHI_ENGINE_VERSION = 2
MOCHI_STYLES = ('chibi', 'ai_chibi', 'original')


def _despeckle_alpha(rgba, min_frac=0.004):
    """Remove only tiny far-away background specks while preserving hair spikes, hands, and body parts."""
    arr = np.asarray(rgba).copy()
    a = arr[:, :, 3] > 24
    if not np.any(a):
        return rgba
    h, w = a.shape
    bridge_iters = max(4, min(10, min(h, w) // 45))
    lbl, num = label(binary_dilation(a, iterations=bridge_iters))
    if num > 1:
        sizes = np.bincount(lbl.ravel())
        sizes[0] = 0
        keep_ids = np.where(sizes >= max(24, sizes.max() * min_frac))[0]
        arr[~np.isin(lbl, keep_ids), 3] = 0
    # Only drop very faint <22 alpha haze so wispy hair & dark jacket edges survive
    arr[arr[:, :, 3] < 22, 3] = 0
    return Image.fromarray(arr, mode='RGBA')


def _alpha_bbox(img, thresh=40):
    a = np.asarray(img)[:, :, 3] > thresh
    if not np.any(a):
        return None
    ys, xs = np.where(a)
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def _find_neck_row(alpha):
    """Find the head/body split: narrowest silhouette row that widens below (neck/chin line)."""
    h, w = alpha.shape
    widths = alpha.sum(axis=1).astype(np.float64)
    k = max(3, h // 30)
    kernel = np.ones(k) / k
    sm = np.convolve(widths, kernel, mode='same')
    aspect = h / max(1, w)
    lo, hi = (0.12, 0.42) if aspect > 1.6 else (0.38, 0.80)
    look = max(4, int(h * 0.18))
    best_r, best_s = int(h * 0.6), 1e9
    for r in range(int(h * lo), max(int(h * lo) + 1, int(h * hi))):
        below = sm[r:min(h, r + look)].max()
        score = sm[r] / (below + 1.0)
        if score < best_s:
            best_s, best_r = score, r
    return best_r, best_s


def chibify_local(rgba, body_ratio=0.35):
    """
    Offline cute chibi transform (no API key needed):
      - Smooths out hyper-detailed 1-to-1 portrait noise into clean cel-like chibi shapes
      - Keeps the character's cute head big and squashes the body into a tiny stubby chibi body
    """
    bb = _alpha_bbox(rgba)
    if bb is None:
        return rgba
    img = rgba.crop(bb)
    img.thumbnail((320, 320), Image.Resampling.LANCZOS)

    # Simplify micro-details so it looks like a cute stylized chibi rather than a 1:1 photo replica
    r, g, b, a_ch = img.split()
    rgb_simplified = Image.merge('RGB', (r, g, b)).filter(ImageFilter.MedianFilter(size=5))
    r2, g2, b2 = rgb_simplified.split()
    img = Image.merge('RGBA', (r2, g2, b2, a_ch))

    alpha = np.asarray(img)[:, :, 3] > 40
    h, w = alpha.shape
    if h < 24 or w < 16:
        return img

    neck, score = _find_neck_row(alpha)
    # No clear neck (e.g. a mascot blob / head-only image) -> already chibi-like, keep as is
    if score > 0.92:
        return img

    head = img.crop((0, 0, w, neck))
    body = img.crop((0, neck, w, h))
    hb, bdb = _alpha_bbox(head), _alpha_bbox(body)
    if hb is None or bdb is None:
        return img

    # Keep horizontal alignment: head and body share the same character center line
    head_c = img.crop((hb[0], hb[1], hb[2], hb[3]))
    body_c = img.crop((bdb[0], neck + bdb[1], bdb[2], neck + bdb[3]))
    hw, hh = head_c.size
    bw, bh = body_c.size
    head_cx = (hb[0] + hb[2]) / 2.0
    body_cx = (bdb[0] + bdb[2]) / 2.0

    tgt_bh = max(4, int(round(hh * body_ratio)))
    tgt_bw = max(4, int(round(max(bw * 0.72, min(bw, hw * 1.05)))))
    body_s = body_c.resize((tgt_bw, tgt_bh), Image.Resampling.LANCZOS)

    overlap = max(1, int(round(hh * 0.05)))
    W = max(hw, tgt_bw) + 8
    H = hh + tgt_bh - overlap + 4
    out = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    center = W / 2.0
    # Shift body so its original center offset relative to the head is preserved (scaled)
    body_offset = (body_cx - head_cx) * (tgt_bw / max(1, bw))
    out.alpha_composite(body_s, (int(round(center - tgt_bw / 2.0 + body_offset)), 2 + hh - overlap))
    out.alpha_composite(head_c, (int(round(center - hw / 2.0)), 2))
    return out


def _png_data_url(img, max_side=384):
    im = img.copy()
    im.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, format='PNG', optimize=True)
    return 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode('ascii')


def generate_animated_character_mochi(
    input_image,
    name='MOCHI',
    eye_y=None,
    eye_dx=None,
    eye_r=None,
    threshold_bias=0.0,
    line_strength=0.58,
    portrait_zoom=None,
    style='chibi',
    gemini_api_key=None,
    get_remove_fn=None,
    fallback_fn=None,
    use_ai_chibi=None,
):
    """
    0.96" 128x64 OLED Character Mochi pipeline (engine v2).

    style:
      'chibi'    -> offline big-head chibi transform (default, no API key)
      'ai_chibi' -> Gemini redraws a chibi 1-bit portrait; falls back to 'chibi' on any failure
      'original' -> keep the character's original proportions

    Returns frames + a cached transparent `source_png` (+ `source_style`) so the
    client can re-tune eyes/lines instantly without re-running background removal.
    """
    if use_ai_chibi:  # backward compatibility with older clients
        style = 'ai_chibi'
    style = style if style in MOCHI_STYLES else 'chibi'
    warnings = []

    clean_name = re.sub(r'[|\r\n]+', ' ', str(name or 'MOCHI')).strip()[:12].upper() or 'MOCHI'
    t_bias = float(_clamp(float(threshold_bias if threshold_bias is not None else 0.0), -0.40, 0.40))
    l_str = float(_clamp(float(line_strength if line_strength is not None else 0.34), 0.0, 1.0))

    working = input_image.convert('RGBA')
    applied_style = style

    if style == 'ai_chibi':
        try:
            working = chibify_with_gemini(working, gemini_api_key)
        except Exception as e:
            warnings.append(f'AI chibi unavailable ({str(e)[:140]}). Used the offline chibi style instead.')
            applied_style = 'chibi'

    was_1bit_art = _is_already_1bit_black_bg(working)
    isolated = _despeckle_alpha(isolate_character_rgba(working, get_remove_fn=get_remove_fn, fallback_fn=fallback_fn))
    accent_color = _extract_accent_color(isolated)

    # Cache for fast re-tuning (AI output is already chibi, so re-tunes use 'original')
    source_png = _png_data_url(isolated)
    source_style = 'original' if applied_style == 'ai_chibi' else applied_style

    if applied_style == 'chibi' and not was_1bit_art:
        art = chibify_local(isolated)
    else:
        art = isolated

    if portrait_zoom is None:
        p_zoom = 1.0 if (applied_style != 'original' or was_1bit_art) else 1.15
    else:
        p_zoom = float(_clamp(float(portrait_zoom), 1.0, 1.50))

    idle_open_bits, idle_bbox, is_native_1bit = to_crisp_oled_1bit(
        art, width=128, height=64, threshold_bias=t_bias, line_strength=l_str, portrait_zoom=p_zoom
    )

    # Keep the character's exact original face & eyes untouched (no synthetic eye overwriting!)
    mini_open_bits, mini_bbox, _ = to_crisp_oled_1bit(
        art, width=56, height=50, threshold_bias=t_bias, line_strength=l_str, portrait_zoom=p_zoom
    )

    idle_open_b64 = pack_oled_bitmap(idle_open_bits)
    mini_open_b64 = pack_oled_bitmap(mini_open_bits)
    open_png = bits_to_preview_png_data_url(idle_open_bits, scale=2)

    return {
        'engine_version': MOCHI_ENGINE_VERSION,
        'name': clean_name,
        'accent_color': accent_color,
        'style': applied_style,
        'requested_style': style,
        'used_ai_chibi': applied_style == 'ai_chibi',
        'is_native_1bit': is_native_1bit,
        'warnings': warnings,
        'source_png': source_png,
        'source_style': source_style,
        'char_bbox': idle_bbox,
        'mini_bbox': mini_bbox,
        'threshold_bias': round(t_bias, 3),
        'line_strength': round(l_str, 3),
        'portrait_zoom': round(p_zoom, 3),
        'frame_open_png': open_png,
        'frame_blink_png': open_png,
        'frame_happy_png': open_png,
        'oled_idle_w': 128,
        'oled_idle_h': 64,
        'oled_idle_open_b64': idle_open_b64,
        'oled_idle_blink_b64': idle_open_b64,
        'oled_idle_happy_b64': idle_open_b64,
        'oled_mini_w': 56,
        'oled_mini_h': 50,
        'oled_mini_open_b64': mini_open_b64,
        'oled_mini_blink_b64': mini_open_b64,
    }
