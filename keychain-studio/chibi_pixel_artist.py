"""
Universal 1-Bit Chibi Pixel Artist (Works on ANY Character, Zero API Key)
-------------------------------------------------------------------------
Instead of hardcoding one character template (like Gojo), this engine:
  1. Extracts the uploaded character's REAL head / hair / hat / ears / mask
     silhouette using rembg (with smart border-cutout fallback).
  2. Simplifies it into chunky, clean, speckle-free 1-bit chibi pixel art
     (preserving dark hair/masks with a crisp 1px white outline, and bright
     hair/faces with clean minimal facial features).
  3. Attaches a cute, compact, color-matched stubby chibi body + animated paws
     underneath the character's real head so EVERY character gets:
       - IDLE    : real cute chibi head + stubby body & resting paws
       - HAPPY   : joyful raised waving chibi hand + sparkles
       - DIZZY   : dizzy wobble + spinning stars & @ swirl above head
       - COMFORT : soft falling teardrop + both chibi paws holding a glowing heart
"""

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import (
    binary_closing,
    binary_dilation,
    binary_erosion,
    binary_fill_holes,
    gaussian_filter,
    label,
)

from mochi_pipeline import (
    _despeckle_alpha,
    _find_neck_row,
    isolate_character_rgba,
)


def _draw_pixel_heart(draw, cx, cy, filled=True):
    pat = [
        '.XX...XX.',
        'XXXX.XXXX',
        'XXXXXXXXX',
        'XXXXXXXXX',
        '.XXXXXXX.',
        '..XXXXX..',
        '...XXX...',
        '....X....',
    ]
    ox, oy = cx - 4, cy - 4
    for r, row in enumerate(pat):
        for c, ch in enumerate(row):
            if ch == 'X':
                draw.point((ox + c, oy + r), fill=255 if filled else 0)


def _extract_head_and_outfit_tone(rgba):
    """
    Crop the character's REAL head/upper-silhouette (hair, hat, ears, mask, face)
    and detect whether the character's lower outfit is dark or light.
    """
    arr = np.asarray(rgba)
    alpha = arr[:, :, 3] > 28
    if not np.any(alpha):
        return rgba, True

    ys, xs = np.where(alpha)
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    cropped = rgba.crop((x0, y0, x1, y1))
    cropped.thumbnail((320, 320), Image.Resampling.LANCZOS)

    c_arr = np.asarray(cropped)
    c_alpha = c_arr[:, :, 3] > 28
    h, w = c_alpha.shape
    rgb = c_arr[:, :, :3].astype(np.float32)
    luma = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]

    # Detect lower-outfit brightness so the chibi body matches the character's outfit!
    bot_a = c_alpha[int(h * 0.68):, :]
    bot_vals = luma[int(h * 0.68):, :][bot_a]
    outfit_dark = (float(np.median(bot_vals)) < 120.0) if bot_vals.size > 10 else True

    # Find neck/chin split so we keep the character's FULL real head (hair, hat, ears, face)
    neck, score = _find_neck_row(c_alpha)
    aspect = h / max(1.0, w)
    if score < 0.90 and neck >= int(h * 0.25):
        # Include a bit below the neck so chin/mouth/jawline is never clipped
        head_end = min(h, int(neck * 1.12))
    elif aspect > 1.25:
        head_end = int(h * 0.56)
    else:
        # Round mascot / head-only / chibi image -> keep top 78% as head
        head_end = int(h * 0.78)

    head_crop = cropped.crop((0, 0, w, max(16, head_end)))
    ha = np.asarray(head_crop)[:, :, 3] > 28
    if np.any(ha):
        hy, hx = np.where(ha)
        head_crop = head_crop.crop((int(hx.min()), int(hy.min()), int(hx.max()) + 1, int(hy.max()) + 1))

    return head_crop, outfit_dark


def _render_clean_head_1bit(head_rgba, max_w=46, max_h=38):
    """
    Convert ANY character's real head/hat/ears/hair into ultra-clean, chunky,
    speckle-free 1-bit pixel art (works for white hair, dark hair, masks, mascots!).
    Returns (bits_2d_bool, alpha_2d_bool) sized (nh, nw).
    """
    # Cartoon-simplify RGB before downscaling so shading gradients become clean flat cel regions
    work = head_rgba.copy()
    work.thumbnail((256, 256), Image.Resampling.LANCZOS)
    r, g, b, a_ch = work.split()
    rgb_sm = Image.merge('RGB', (r, g, b)).filter(ImageFilter.MedianFilter(size=5))
    r2, g2, b2 = rgb_sm.split()
    work = Image.merge('RGBA', (r2, g2, b2, a_ch))

    cw, ch = work.size
    scale = min(max_w / max(1, cw), max_h / max(1, ch))
    nw = max(12, int(round(cw * scale)))
    nh = max(12, int(round(ch * scale)))

    small = work.resize((nw, nh), Image.Resampling.LANCZOS)
    arr = np.asarray(small)
    alpha = arr[:, :, 3] > 64
    alpha = binary_closing(alpha, iterations=1)
    alpha = binary_fill_holes(alpha)

    rgb = arr[:, :, :3].astype(np.float32)
    luma = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]

    # Check if already 1-bit pixel art
    fg_vals = luma[alpha]
    if fg_vals.size < 12:
        return alpha.copy(), alpha

    mid_ratio = float(np.mean((fg_vals > 40.0) & (fg_vals < 215.0)))
    if mid_ratio < 0.22:
        bits = (luma >= 128.0) & alpha
        inner = binary_erosion(alpha, iterations=1)
        # Keep crisp 1px white outline around dark hair/hats/masks even on flat-colored art
        bits |= (alpha & (~inner) & (~bits))
    else:
        # Adaptive Otsu split on foreground luminance
        hist, _ = np.histogram(fg_vals, bins=48, range=(0, 255))
        prob = hist.astype(np.float64) / max(1, hist.sum())
        bins_c = np.linspace(3, 252, 48)
        best_t, best_var = 108.0, -1.0
        for k in range(4, 44):
            w0, w1 = prob[:k].sum(), prob[k:].sum()
            if w0 < 0.06 or w1 < 0.06:
                continue
            m0 = (prob[:k] * bins_c[:k]).sum() / w0
            m1 = (prob[k:] * bins_c[k:]).sum() / w1
            var = w0 * w1 * (m0 - m1) ** 2
            if var > best_var:
                best_var, best_t = var, bins_c[k]
        thresh = float(np.clip(best_t, 74.0, 145.0))

        # Keep warm/bright skin solid white so faces stay clean & readable
        warm_skin = (rgb[:, :, 0] > 110.0) & ((rgb[:, :, 0] - rgb[:, :, 2]) > 18.0) & (luma > thresh * 0.62)
        # Keep bright saturated colors (like yellow Pikachu / red Mario cap) bright white too!
        bright_sat = (np.max(rgb, axis=2) > 155.0) & (luma > 88.0)
        bright = ((luma >= thresh) | warm_skin | bright_sat) & alpha
        dark = alpha & (~bright)
        bits = bright.copy()

        # Carve only strong, clean dark facial/hair lines (eyes, mouth, hat brim, bangs)
        hi = work.resize((nw * 2, nh * 2), Image.Resampling.LANCZOS)
        hi_rgb = np.asarray(hi)[:, :, :3].astype(np.float32)
        hi_l = 0.299 * hi_rgb[:, :, 0] + 0.587 * hi_rgb[:, :, 1] + 0.114 * hi_rgb[:, :, 2]
        valley_hi = np.clip(gaussian_filter(hi_l, sigma=1.6) - gaussian_filter(hi_l, sigma=0.5), 0, 255)
        valley = valley_hi.reshape(nh, 2, nw, 2).max(axis=(1, 3))
        inner = binary_erosion(alpha, iterations=1)
        bits[(valley > 34.0) & bright & inner] = False

        # Crisp 1px white outline around dark hair/masks/hats so dark characters pop on black OLED!
        outer_rim = alpha & (~inner) & dark
        bits[outer_rim] = True

    # Clean isolated 1px speckles inside the head
    bits &= alpha
    return bits, alpha


def _draw_chibi_body(draw, cx, by, outfit_dark=True, emotion='idle'):
    """Draw a cute compact stubby chibi body + animated paws underneath ANY character's real head."""
    if outfit_dark:
        draw.rounded_rectangle([cx - 12, by, cx + 12, by + 14], radius=5, fill=0, outline=255, width=1)
        draw.line([(cx, by + 2), (cx, by + 13)], fill=255, width=1)
        draw.point((cx + 4, by + 7), fill=255)
    else:
        draw.rounded_rectangle([cx - 12, by, cx + 12, by + 14], radius=5, fill=255, outline=0, width=1)
        draw.line([(cx - 3, by + 2), (cx - 3, by + 7)], fill=0, width=1)
        draw.line([(cx + 3, by + 2), (cx + 3, by + 7)], fill=0, width=1)

    if emotion == 'happy':
        # Cute raised waving right hand + happy sparkles!
        draw.line([(cx + 10, by + 4), (cx + 15, by - 2)], fill=255, width=2)
        draw.ellipse([cx + 13, by - 8, cx + 20, by - 1], fill=255, outline=0, width=1)
        draw.ellipse([cx - 14, by + 6, cx - 8, by + 12], fill=255, outline=0, width=1)
    elif emotion == 'comfort':
        # Both little chibi paws holding a glowing white pixel heart in front!
        draw.ellipse([cx - 9, by + 4, cx - 2, by + 11], fill=255, outline=0, width=1)
        draw.ellipse([cx + 2, by + 4, cx + 9, by + 11], fill=255, outline=0, width=1)
        _draw_pixel_heart(draw, cx, by + 5, filled=True)
    else:
        # Cute resting chibi paws
        draw.ellipse([cx - 14, by + 6, cx - 8, by + 12], fill=255, outline=0, width=1)
        draw.ellipse([cx + 8, by + 6, cx + 14, by + 12], fill=255, outline=0, width=1)


def build_universal_chibi_frames(input_image, get_remove_fn=None, fallback_fn=None):
    """
    Universal Chibi Builder for ANY character image:
      - Isolates character -> extracts REAL head/hair/hat/ears -> cleans to 1-bit pixel art
      - Attaches cute stubby chibi body + animated emotion overlays (idle, happy, dizzy, comfort)
    Returns dict of 128x64 & 56x50 boolean bitmaps + char_bbox.
    """
    isolated = _despeckle_alpha(
        isolate_character_rgba(input_image, get_remove_fn=get_remove_fn, fallback_fn=fallback_fn)
    )
    head_rgba, outfit_dark = _extract_head_and_outfit_tone(isolated)
    head_bits, head_alpha = _render_clean_head_1bit(head_rgba, max_w=46, max_h=38)
    nh, nw = head_bits.shape

    cx = 64
    hx = cx - nw // 2
    hy = max(6, 46 - nh)  # Head sits neatly on top of chibi body at y = 46!
    by = min(47, hy + nh - 2)

    def compose(emotion):
        im = Image.new('L', (128, 64), 0)
        draw = ImageDraw.Draw(im)

        # 1. Cute stubby chibi body & paws (drawn behind chin)
        _draw_chibi_body(draw, cx, by, outfit_dark=outfit_dark, emotion=emotion)

        # 2. Composite the character's REAL cleaned 1-bit head on top (opaque alpha clears body behind chin!)
        canvas_arr = np.asarray(im).copy()
        for ry in range(nh):
            ty = hy + ry
            if ty < 0 or ty >= 64:
                continue
            for rx in range(nw):
                tx = hx + rx
                if tx < 0 or tx >= 128:
                    continue
                if head_alpha[ry, rx]:
                    canvas_arr[ty, tx] = 255 if head_bits[ry, rx] else 0

        im = Image.fromarray(canvas_arr, mode='L')
        draw = ImageDraw.Draw(im)

        # 3. Clean emotion indicators around the real chibi head (never corrupting the face!)
        if emotion == 'happy':
            for sx, sy in ((hx - 5, hy + 6), (hx + nw + 4, hy + 10)):
                if 2 <= sx <= 125 and 2 <= sy <= 61:
                    draw.line([(sx - 2, sy), (sx + 2, sy)], fill=255, width=1)
                    draw.line([(sx, sy - 2), (sx, sy + 2)], fill=255, width=1)
        elif emotion == 'dizzy':
            # Spinning stars & tiny @ swirl orbiting above the head
            for sx, sy in ((cx - 14, max(3, hy - 3)), (cx, max(2, hy - 4)), (cx + 14, max(3, hy - 2))):
                draw.line([(sx - 2, sy), (sx + 2, sy)], fill=255, width=1)
                draw.line([(sx, sy - 2), (sx, sy + 2)], fill=255, width=1)
        elif emotion == 'comfort':
            # Gentle falling teardrop beside the head + glowing heart already held in paws!
            tx = max(3, hx - 3)
            ty = min(56, hy + nh // 2)
            draw.line([(tx, ty), (tx, ty + 3)], fill=255, width=1)
            draw.point((tx, ty + 5), fill=255)

        bits = np.asarray(im) > 127
        ys, xs = np.where(bits)
        if xs.size > 0:
            bbox = {
                'x': int(xs.min()), 'y': int(ys.min()),
                'w': int(xs.max() - xs.min() + 1), 'h': int(ys.max() - ys.min() + 1)
            }
        else:
            bbox = {'x': 36, 'y': 8, 'w': 56, 'h': 52}
        return bits, bbox

    idle_bits, idle_bbox = compose('idle')
    happy_bits, _ = compose('happy')
    dizzy_bits, _ = compose('dizzy')
    comfort_bits, _ = compose('comfort')

    # Mini 56x50 QR companion frame
    im_idle = Image.fromarray((idle_bits.astype(np.uint8) * 255), mode='L')
    crop_idle = im_idle.crop((
        idle_bbox['x'], idle_bbox['y'],
        idle_bbox['x'] + idle_bbox['w'], idle_bbox['y'] + idle_bbox['h']
    ))
    cw, ch = crop_idle.size
    sc = min(50 / max(1, cw), 46 / max(1, ch))
    mw, mh = max(1, int(round(cw * sc))), max(1, int(round(ch * sc)))
    mini_im = Image.new('L', (56, 50), 0)
    mini_im.paste(crop_idle.resize((mw, mh), Image.Resampling.NEAREST), ((56 - mw) // 2, 50 - mh))
    mini_bits = np.asarray(mini_im) > 127

    return {
        'idle': idle_bits,
        'blink': idle_bits,
        'happy': happy_bits,
        'dizzy': dizzy_bits,
        'comfort': comfort_bits,
        'mini': mini_bits,
        'bbox': idle_bbox,
        'mini_bbox': {'x': (56 - mw) // 2, 'y': 50 - mh, 'w': mw, 'h': mh},
        'outfit_dark': outfit_dark,
    }
