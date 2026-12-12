import io
import base64
import hashlib
import numpy as np
from PIL import Image, ImageOps
from scipy.ndimage import sobel


TOP_STYLES = [
    'Racing Fin',     # 0
    'Cat Ears',       # 1
    'Bunny Ears',     # 2
    'Bear Ears',      # 3
    'Devil Horns',    # 4
    'Cyber Antenna',  # 5
    'Angel Halo',     # 6
    'Royal Crown'     # 7
]

VISOR_STYLES = [
    'Classic JDM',    # 0
    'Cyber Angular',  # 1
    'Kawaii Wide',    # 2
    'Mecha Split'     # 3
]

EYE_STYLES = [
    'Kawaii Sparkle', # 0
    'Cyber Neon',     # 1
    'Sharp Anime',    # 2
    'Starlight',      # 3
    'Cozy Dreamy',    # 4
    'Pixel Retro'     # 5
]

EMBLEM_STYLES = [
    'Blush Cheeks',   # 0
    'Racing Stripe',  # 1
    'Visor Scanline', # 2
    'Cat Whiskers',   # 3
    'Bolt Crest',     # 4
    'Star Emblem'     # 5
]

AURA_STYLES = [
    'Sparkles',       # 0
    'Hearts',         # 1
    'Lightning',      # 2
    'Music Notes',    # 3
    'Stars',          # 4
    'Drift Flames'    # 5
]


def _rgb_to_hex(rgb):
    r, g, b = [max(0, min(255, int(round(c)))) for c in rgb]
    return f'#{r:02x}{g:02x}{b:02x}'


def _rgb_to_hsv_array(rgb01):
    cmax = rgb01.max(axis=1)
    cmin = rgb01.min(axis=1)
    delta = cmax - cmin
    sat = np.where(cmax > 1e-4, delta / np.maximum(cmax, 1e-4), 0.0)
    val = cmax

    hue = np.zeros_like(cmax)
    nz = delta > 1e-4
    r, g, b = rgb01[:, 0], rgb01[:, 1], rgb01[:, 2]
    rmask = nz & (cmax == r)
    gmask = nz & (cmax == g)
    bmask = nz & (cmax == b)
    hue[rmask] = (((g[rmask] - b[rmask]) / delta[rmask]) % 6.0) / 6.0
    hue[gmask] = (((b[gmask] - r[gmask]) / delta[gmask]) + 2.0) / 6.0
    hue[bmask] = (((r[bmask] - g[bmask]) / delta[bmask]) + 4.0) / 6.0
    return hue, sat, val


def _extract_palette(rgba_arr, mask):
    """Extract 3 character-inspired colors: helmet primary, trim secondary, and neon visor glow."""
    if not np.any(mask):
        return '#e60012', '#1c1f2b', '#00f0ff', 0.5, 0.5

    pixels = rgba_arr[mask, :3].astype(np.float32)
    # Subsample cleanly for fast deterministic clustering
    step = max(1, len(pixels) // 4000)
    sample = pixels[::step]
    rgb01 = sample / 255.0
    hue, sat, val = _rgb_to_hsv_array(rgb01)

    mean_sat = float(np.mean(sat))
    mean_val = float(np.mean(val))

    # Quantize into coarse RGB clusters to find dominant body colors
    q = np.clip((rgb01 * 7.0).astype(np.int32), 0, 7)
    keys = q[:, 0] * 64 + q[:, 1] * 8 + q[:, 2]
    uniq, counts = np.unique(keys, return_counts=True)
    order = np.argsort(-counts)

    clusters = []
    for idx in order[:24]:
        k = uniq[idx]
        c_pixels = sample[keys == k]
        mean_rgb = c_pixels.mean(axis=0)
        c_max = float(mean_rgb.max() / 255.0)
        c_min = float(mean_rgb.min() / 255.0)
        c_sat = (c_max - c_min) / max(c_max, 1e-4)
        clusters.append((mean_rgb, int(counts[idx]), c_sat, c_max))

    # 1. Primary helmet color: dominant iconic color (slightly preferring non-pure-black/white if prominent)
    primary = clusters[0][0]
    for rgb, cnt, c_sat, c_val in clusters[:6]:
        if cnt >= clusters[0][1] * 0.25 and c_sat > 0.28 and 0.18 < c_val < 0.96:
            primary = rgb
            break

    # 2. Secondary trim color: visually distinct from primary
    secondary = np.array([28.0, 32.0, 44.0], dtype=np.float32)
    for rgb, cnt, c_sat, c_val in clusters:
        dist = float(np.linalg.norm(rgb - primary))
        if dist > 75.0:
            secondary = rgb
            break

    # 3. Visor OLED glow color: brightest high-saturation signature accent from the character
    vibrant_mask = (sat > 0.42) & (val > 0.45)
    if np.sum(vibrant_mask) > 25:
        v_rgb = sample[vibrant_mask]
        v_sat = sat[vibrant_mask]
        v_val = val[vibrant_mask]
        # Score by vibrancy + luminance
        scores = v_sat * 0.65 + v_val * 0.35
        top_idx = np.argsort(-scores)[:max(10, len(scores) // 8)]
        glow_rgb = v_rgb[top_idx].mean(axis=0)
        # Boost to luminous OLED emissive brightness
        peak = max(float(glow_rgb.max()), 1.0)
        glow_rgb = np.clip(glow_rgb * (255.0 / peak), 0, 255)
    else:
        # Clean electric cyan/white glow for monochrome characters
        glow_rgb = np.array([120.0, 235.0, 255.0], dtype=np.float32)

    return _rgb_to_hex(primary), _rgb_to_hex(secondary), _rgb_to_hex(glow_rgb), mean_sat, mean_val


def _infer_traits_from_character(rgba_arr, mask, mean_sat, mean_val, seed_int):
    """Analyze character silhouette geometry, edge energy, and tone to craft an inspired Dasai Mochi."""
    h, w = mask.shape
    ys, xs = np.where(mask)
    if len(ys) == 0:
        return 0, 0, 0, 0, 0

    y0, y1 = int(ys.min()), int(ys.max()) + 1
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    crop_mask = mask[y0:y1, x0:x1]
    crop_rgb = rgba_arr[y0:y1, x0:x1, :3].astype(np.float32) / 255.0
    ch, cw = crop_mask.shape

    # Analyze upper 22% silhouette for twin peaks (ears/horns) vs single center spike vs broad crown
    top_slice = crop_mask[:max(4, int(ch * 0.22)), :]
    col_profile = top_slice.mean(axis=0)
    thirds = np.array_split(col_profile, 3)
    left_mass = float(thirds[0].mean()) if len(thirds[0]) else 0.0
    mid_mass = float(thirds[1].mean()) if len(thirds[1]) else 0.0
    right_mass = float(thirds[2].mean()) if len(thirds[2]) else 0.0
    edge_mass = (left_mass + right_mass) * 0.5

    # Compute edge angularity / detail energy
    luma = 0.299 * crop_rgb[:, :, 0] + 0.587 * crop_rgb[:, :, 1] + 0.114 * crop_rgb[:, :, 2]
    gx = sobel(luma, axis=1)
    gy = sobel(luma, axis=0)
    edge_energy = float(np.mean(np.hypot(gx, gy)[crop_mask]))

    # Top headgear inspired by character silhouette + vibe
    if edge_mass > mid_mass * 1.15 and edge_mass > 0.12:
        # Twin peaks at top -> ears or horns
        if mean_val < 0.36:
            top_style = 4  # Devil Horns (dark/edgy twin peaks)
        elif ch / max(1.0, cw) > 1.35:
            top_style = 2  # Bunny Ears (tall silhouette)
        elif mean_sat > 0.45:
            top_style = 1  # Cat Ears (vibrant playful)
        else:
            top_style = 3  # Bear Ears
    elif mid_mass > edge_mass * 1.85 and mid_mass > 0.18:
        # Strong central peak -> antenna, halo, crown, or racing fin
        if mean_val > 0.68:
            top_style = 6  # Angel Halo
        elif edge_energy > 0.42:
            top_style = 5  # Cyber Antenna
        else:
            top_style = 7  # Royal Crown
    else:
        # Balanced helmet / racing silhouette -> pick harmoniously from character metrics
        if mean_val < 0.35 and edge_energy > 0.35:
            top_style = 4 if (seed_int % 2 == 0) else 0
        elif mean_sat > 0.50:
            top_style = [1, 7, 2, 0][seed_int % 4]
        else:
            top_style = [0, 5, 6, 3][seed_int % 4]

    # Visor style from edge sharpness & brightness
    if edge_energy > 0.46 and mean_val < 0.45:
        visor_style = 1  # Cyber Angular
    elif mean_sat > 0.48 and mean_val > 0.55:
        visor_style = 2  # Kawaii Wide
    elif edge_energy > 0.38:
        visor_style = 3  # Mecha Split
    else:
        visor_style = 0  # Classic JDM

    # Eye style from character energy & palette
    if visor_style == 1:
        eye_style = 1 if (seed_int % 2 == 0) else 2
    elif mean_val > 0.62 and mean_sat > 0.45:
        eye_style = 0 if (seed_int % 2 == 0) else 3
    elif mean_val < 0.35:
        eye_style = 2  # Sharp Anime
    elif mean_sat < 0.25:
        eye_style = 4 if (seed_int % 2 == 0) else 5
    else:
        eye_style = seed_int % len(EYE_STYLES)

    # Cheek / helmet emblem
    if top_style == 1:
        emblem = 3  # Cat Whiskers
    elif visor_style == 1:
        emblem = 2  # Visor Scanline
    elif top_style == 0:
        emblem = 1  # Racing Stripe
    elif mean_sat > 0.52 and mean_val > 0.50:
        emblem = 0  # Blush Cheeks
    else:
        emblem = (seed_int >> 3) % len(EMBLEM_STYLES)

    # Floating aura particles
    if mean_val < 0.36:
        aura = 2 if (seed_int % 2 == 0) else 5  # Lightning or Drift Flames
    elif mean_sat > 0.55 and mean_val > 0.55:
        aura = 0 if (seed_int % 2 == 0) else 1  # Sparkles or Hearts
    else:
        aura = (seed_int >> 5) % len(AURA_STYLES)

    return top_style, visor_style, eye_style, emblem, aura


def _make_inspiration_thumb(img):
    thumb = img.copy()
    thumb.thumbnail((128, 128), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    thumb.save(buf, format='PNG')
    return 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode('ascii')


def inspire_dasai_mochi(input_image, name='MOCHI', get_remove_fn=None, fallback_fn=None):
    """
    Analyze an uploaded character image and synthesize a unique, stylized Dasai Mochi
    inspired by the character's palette, silhouette, and energy (not a 1:1 image copy).
    """
    img = ImageOps.exif_transpose(input_image).convert('RGBA')
    max_dim = 640
    if max(img.size) > max_dim:
        img.thumbnail((max_dim, max_dim), Image.Resampling.LANCZOS)

    arr = np.asarray(img)
    transparent_ratio = float(np.mean(arr[:, :, 3] < 20))
    if transparent_ratio < 0.08:
        remove_fn, session = get_remove_fn() if get_remove_fn is not None else (None, None)
        if remove_fn is not None:
            if session is not None:
                img = remove_fn(img, session=session).convert('RGBA')
            else:
                img = remove_fn(img).convert('RGBA')
        elif fallback_fn is not None:
            img = fallback_fn(img).convert('RGBA')

    arr = np.asarray(img)
    mask = arr[:, :, 3] > 28
    if not np.any(mask):
        mask = np.ones(arr.shape[:2], dtype=bool)

    # Deterministic visual signature hash from downsampled character image
    small_sig = img.resize((24, 24), Image.Resampling.BILINEAR).tobytes()
    digest = hashlib.sha256(small_sig).hexdigest()
    seed_hex = digest[:4].upper()
    seed_int = int(seed_hex, 16)

    helmet_primary, helmet_secondary, visor_glow, mean_sat, mean_val = _extract_palette(arr, mask)
    top_style, visor_style, eye_style, emblem, aura = _infer_traits_from_character(
        arr, mask, mean_sat, mean_val, seed_int
    )

    return {
        'name': name,
        'seed': seed_hex,
        'helmet_primary': helmet_primary,
        'helmet_secondary': helmet_secondary,
        'visor_glow': visor_glow,
        'top_style': int(top_style),
        'visor_style': int(visor_style),
        'eye_style': int(eye_style),
        'emblem': int(emblem),
        'aura': int(aura),
        'inspiration_thumb': _make_inspiration_thumb(img),
        'shader': {
            'rim': 1.25,
            'gloss': 1.0,
            'visorBloom': 1.15
        },
        'labels': {
            'top': TOP_STYLES[top_style],
            'visor': VISOR_STYLES[visor_style],
            'eyes': EYE_STYLES[eye_style],
            'emblem': EMBLEM_STYLES[emblem],
            'aura': AURA_STYLES[aura]
        }
    }
