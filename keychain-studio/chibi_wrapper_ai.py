"""
Chibi Pet Wrapper AI — Option 2: 1-Click 5x5 Prompt + Smart 5x5 / 4x4 / 2x2 / 1x1 Slicer
----------------------------------------------------------------------------------------
Accepts:
  1. A 5x5 AI-generated Chibi Emotion Sprite Sheet (25 poses from free Gemini / ChatGPT):
       Row 1: IDLE, HALF_BLINK, BLINK, LOOK_L, LOOK_R
       Row 2: WINK, SMILE, LAUGH, WAVE_1, WAVE_2
       Row 3: CHEER_1, CHEER_2, WHOA, LOVE_1, LOVE_2
       Row 4: PET_1, PET_2, DANCE_1, DANCE_2, THINK
       Row 5: DIZZY_1, DIZZY_2, SLEEPY, ZZZ, GRIEVE
  2. A 4x4 Chibi Sprite Sheet (16 poses).
  3. A 2x2 Chibi Sprite Sheet (4 poses).
  4. A single 1-bit chibi image (1 pose).

Strips accidental grid lines and corner watermarks (e.g. Gemini star), snaps cuts to
the darkest seams between panels, converts each panel to razor-sharp 128x64 (1,024B) +
56x50 (350B) 0.96" OLED bitmaps, and self-verifies every output.
"""

import base64
import re
import numpy as np
from PIL import Image

from mochi_pipeline import (
    MOCHI_ENGINE_VERSION,
    _fallback_border_cutout,
    _is_already_1bit_black_bg,
    _is_already_transparent,
    _strip_black_bg_and_watermarks,
    bits_to_preview_png_data_url,
    pack_oled_bitmap,
    to_crisp_oled_1bit,
)

FRAME_6X6_SLOTS = [
    {'idx': 0,  'key': 'idle_open',  'label': 'IDLE',     'mood': 0},
    {'idx': 1,  'key': 'breathe',    'label': 'BREATHE',  'mood': 0},
    {'idx': 2,  'key': 'idle_half',  'label': 'HALF BLK', 'mood': 0},
    {'idx': 3,  'key': 'idle_blink', 'label': 'BLINK',    'mood': 0},
    {'idx': 4,  'key': 'look_left',  'label': 'LOOK L',   'mood': 11},
    {'idx': 5,  'key': 'look_right', 'label': 'LOOK R',   'mood': 11},
    {'idx': 6,  'key': 'wink',       'label': 'WINK',     'mood': 1},
    {'idx': 7,  'key': 'smile_1',    'label': 'SMILE 1',  'mood': 1},
    {'idx': 8,  'key': 'smile_2',    'label': 'SMILE 2',  'mood': 1},
    {'idx': 9,  'key': 'laugh',      'label': 'LAUGH',    'mood': 1},
    {'idx': 10, 'key': 'wave_1',     'label': 'WAVE 1',   'mood': 5},
    {'idx': 11, 'key': 'wave_2',     'label': 'WAVE 2',   'mood': 5},
    {'idx': 12, 'key': 'wave_3',     'label': 'WAVE 3',   'mood': 5},
    {'idx': 13, 'key': 'cheer_1',    'label': 'CHEER 1',  'mood': 3},
    {'idx': 14, 'key': 'cheer_2',    'label': 'CHEER 2',  'mood': 3},
    {'idx': 15, 'key': 'cheer_3',    'label': 'CHEER 3',  'mood': 3},
    {'idx': 16, 'key': 'whoa_1',     'label': 'WHOA 1',   'mood': 3},
    {'idx': 17, 'key': 'whoa_2',     'label': 'WHOA 2',   'mood': 3},
    {'idx': 18, 'key': 'love_1',     'label': 'LOVE 1',   'mood': 2},
    {'idx': 19, 'key': 'love_2',     'label': 'LOVE 2',   'mood': 2},
    {'idx': 20, 'key': 'love_3',     'label': 'LOVE 3',   'mood': 2},
    {'idx': 21, 'key': 'pet_1',      'label': 'PET 1',    'mood': 9},
    {'idx': 22, 'key': 'pet_2',      'label': 'PET 2',    'mood': 9},
    {'idx': 23, 'key': 'pet_3',      'label': 'PET 3',    'mood': 9},
    {'idx': 24, 'key': 'dance_1',    'label': 'DANCE 1',  'mood': 7},
    {'idx': 25, 'key': 'dance_2',    'label': 'DANCE 2',  'mood': 7},
    {'idx': 26, 'key': 'dance_3',    'label': 'DANCE 3',  'mood': 7},
    {'idx': 27, 'key': 'think_1',    'label': 'THINK 1',  'mood': 6},
    {'idx': 28, 'key': 'think_2',    'label': 'THINK 2',  'mood': 6},
    {'idx': 29, 'key': 'aha',        'label': 'AHA!',     'mood': 6},
    {'idx': 30, 'key': 'dizzy_1',    'label': 'DIZZY 1',  'mood': 10},
    {'idx': 31, 'key': 'dizzy_2',    'label': 'DIZZY 2',  'mood': 10},
    {'idx': 32, 'key': 'sleepy',     'label': 'SLEEPY',   'mood': 4},
    {'idx': 33, 'key': 'zzz',        'label': 'ZZZ',      'mood': 4},
    {'idx': 34, 'key': 'grieve_1',   'label': 'GRIEVE 1', 'mood': 8},
    {'idx': 35, 'key': 'grieve_2',   'label': 'GRIEVE 2', 'mood': 8},
]

FRAME_5X5_SLOTS = [
    {'idx': 0,  'key': 'idle_open',  'label': 'IDLE',     'mood': 0},
    {'idx': 1,  'key': 'idle_half',  'label': 'HALF BLK', 'mood': 0},
    {'idx': 2,  'key': 'idle_blink', 'label': 'BLINK',    'mood': 0},
    {'idx': 3,  'key': 'look_left',  'label': 'LOOK L',   'mood': 11},
    {'idx': 4,  'key': 'look_right', 'label': 'LOOK R',   'mood': 11},
    {'idx': 5,  'key': 'wink',       'label': 'WINK',     'mood': 1},
    {'idx': 6,  'key': 'smile',      'label': 'SMILE',    'mood': 1},
    {'idx': 7,  'key': 'laugh',      'label': 'LAUGH',    'mood': 1},
    {'idx': 8,  'key': 'wave_1',     'label': 'WAVE 1',   'mood': 5},
    {'idx': 9,  'key': 'wave_2',     'label': 'WAVE 2',   'mood': 5},
    {'idx': 10, 'key': 'cheer_1',    'label': 'CHEER 1',  'mood': 3},
    {'idx': 11, 'key': 'cheer_2',    'label': 'CHEER 2',  'mood': 3},
    {'idx': 12, 'key': 'surprised',  'label': 'WHOA!',    'mood': 3},
    {'idx': 13, 'key': 'love_1',     'label': 'LOVE 1',   'mood': 2},
    {'idx': 14, 'key': 'love_2',     'label': 'LOVE 2',   'mood': 2},
    {'idx': 15, 'key': 'petted_1',   'label': 'PET 1',    'mood': 9},
    {'idx': 16, 'key': 'petted_2',   'label': 'PET 2',    'mood': 9},
    {'idx': 17, 'key': 'dance_1',    'label': 'DANCE 1',  'mood': 7},
    {'idx': 18, 'key': 'dance_2',    'label': 'DANCE 2',  'mood': 7},
    {'idx': 19, 'key': 'think',      'label': 'THINK',    'mood': 6},
    {'idx': 20, 'key': 'dizzy_1',    'label': 'DIZZY 1',  'mood': 10},
    {'idx': 21, 'key': 'dizzy_2',    'label': 'DIZZY 2',  'mood': 10},
    {'idx': 22, 'key': 'sleepy_1',   'label': 'SLEEPY',   'mood': 4},
    {'idx': 23, 'key': 'sleepy_2',   'label': 'ZZZ',      'mood': 4},
    {'idx': 24, 'key': 'comfort',    'label': 'GRIEVE',   'mood': 8},
]

FRAME_4X4_SLOTS = [
    {'idx': 0,  'key': 'idle_open',  'label': 'IDLE',    'mood': 0},
    {'idx': 1,  'key': 'idle_blink', 'label': 'BLINK',   'mood': 0},
    {'idx': 2,  'key': 'look_left',  'label': 'LOOK',    'mood': 11},
    {'idx': 3,  'key': 'wink',       'label': 'WINK',    'mood': 1},
    {'idx': 4,  'key': 'smile',      'label': 'SMILE',   'mood': 1},
    {'idx': 5,  'key': 'laugh',      'label': 'LAUGH',   'mood': 1},
    {'idx': 6,  'key': 'wave',       'label': 'WAVE',    'mood': 5},
    {'idx': 7,  'key': 'cheer',      'label': 'CHEER',   'mood': 3},
    {'idx': 8,  'key': 'love',       'label': 'LOVE',    'mood': 2},
    {'idx': 9,  'key': 'petted',     'label': 'PETTED',  'mood': 9},
    {'idx': 10, 'key': 'dance',      'label': 'DANCE',   'mood': 7},
    {'idx': 11, 'key': 'think',      'label': 'THINK',   'mood': 6},
    {'idx': 12, 'key': 'dizzy_1',    'label': 'DIZZY 1', 'mood': 10},
    {'idx': 13, 'key': 'dizzy_2',    'label': 'DIZZY 2', 'mood': 10},
    {'idx': 14, 'key': 'sleepy',     'label': 'SLEEPY',  'mood': 4},
    {'idx': 15, 'key': 'comfort',    'label': 'GRIEVE',  'mood': 8},
]

COPYABLE_CHIBI_PROMPT = (
    "Create a detailed 5x5 pixel-art sprite sheet (25 equal square panels arranged in 5 rows by "
    "5 columns with clean pure-black spacing between every character, NO grid lines, NO borders, "
    "NO text, NO labels, NO numbers) of the character in this image redrawn as an expressive, "
    "adorable 1-bit monochrome pixel-art chibi pet for a 128x64 0.96-inch OLED screen. "
    "Style: pure pitch-black (#000000) background, crisp flat pure-white (#FFFFFF) fills with "
    "rich, sharp 1-pixel black manga ink details (distinct hair strands, bangs, eyelashes, "
    "nose dot, expressive mouths/smiles, cheek blush ticks, collar & sleeve folds) and pure-black "
    "outfits/glasses with crisp 1-pixel white rim outlines and lens highlights. Cute oversized "
    "chibi head, tiny stubby body, consistent character size and proportions in all 25 panels. "
    "Strictly pure black and pure white pixels only, zero gray, zero dithering.\n"
    "Row 1 (left to right):\n"
    "1. IDLE: Looking forward, detailed sparkling eyes (or iconic glasses with shine), tiny nose dot, gentle relaxed smile.\n"
    "2. HALF BLINK: Same calm pose as #1 with eyelids halfway lowered.\n"
    "3. BLINK: Same calm pose as #1 with both eyes peacefully closed in soft curved blink lines.\n"
    "4. LOOK LEFT: Curious glance slightly left, slight head tilt, playful small smile.\n"
    "5. LOOK RIGHT: Curious glance slightly right, slight head tilt, cheeky smile.\n"
    "Row 2 (left to right):\n"
    "6. WINK: Playful wink (one eye closed '>', one eye open), cute confident grin.\n"
    "7. SMILE: Big joyful beaming open smile (:D), happy '^ ^' eyes, cute cheek blush marks.\n"
    "8. LAUGH: Laughing happily with '> <' squeezed eyes, wide open laugh, joyful bouncy shoulders.\n"
    "9. WAVE 1: Friendly greeting with one little hand raised waving tilted left and warm smile.\n"
    "10. WAVE 2: Same friendly greeting with the raised waving hand tilted right.\n"
    "Row 3 (left to right):\n"
    "11. CHEER 1: Both little arms raised high cheering excitedly, sparkly eyes.\n"
    "12. CHEER 2: Joyful mini-jump cheer pose with tiny stars around head.\n"
    "13. SURPRISED: Big wide surprised eyes, tiny 'O' mouth, shocked cute pose.\n"
    "14. LOVE 1: Adoring heart-shaped eyes, rosy cheek blush ticks, sweet smile.\n"
    "15. LOVE 2: Shy affectionate pose hugging self with heart eyes and tiny floating hearts.\n"
    "Row 4 (left to right):\n"
    "16. PETTED 1: Blissful purring face, cozy closed 'u u' happy eyes, blush marks.\n"
    "17. PETTED 2: Leaning happily into head pats with cute ':3' cat smile and sparkles.\n"
    "18. DANCE 1: Grooving dance pose leaning left with happy smirk and tiny music note.\n"
    "19. DANCE 2: Grooving dance pose leaning right with joyful grin and tiny music note.\n"
    "20. THINK: Curious head tilt, little hand on chin, pondering 'o' mouth.\n"
    "Row 5 (left to right):\n"
    "21. DIZZY 1: Dizzy chibi leaning left with bold swirling '@ @' spiral eyes, squiggly mouth, tiny stars.\n"
    "22. DIZZY 2: Dizzy chibi leaning right with swirling '@ @' eyes, woozy tongue-out mouth, orbiting stars.\n"
    "23. SLEEPY: Drowsy half-closed eyes, tiny sleepy yawn.\n"
    "24. ZZZ: Peaceful sleeping chibi with closed eyes, tiny sleep bubble and floating 'z'.\n"
    "25. GRIEVE/COMFORT: Deeply comforting chibi with big glistening teary eyes, falling teardrop, soft empathetic smile, holding a glowing white pixel heart."
)

PET_EMOTIONS = [
    {'id': 0,  'key': 'idle',    'label': '😌 CALM',     'desc': 'Breathing, 3-frame blink & looking around'},
    {'id': 1,  'key': 'happy',   'label': '😊 SMILE',    'desc': 'Beaming smile & laugh animation'},
    {'id': 2,  'key': 'love',    'label': '😍 LOVE',     'desc': '2-frame heart eyes & rising hearts'},
    {'id': 3,  'key': 'excited', 'label': '🤩 CHEER',    'desc': '2-frame cheering jump & sparkles'},
    {'id': 4,  'key': 'sleepy',  'label': '😴 SLEEPY',   'desc': '2-frame drowsy yawn & Zzz nap'},
    {'id': 5,  'key': 'wave',    'label': '👋 WAVE',     'desc': '2-frame friendly waving greeting'},
    {'id': 6,  'key': 'think',   'label': '🤔 THINK',    'desc': 'Hand-on-chin curious thinking pose'},
    {'id': 7,  'key': 'dance',   'label': '💃 DANCE',    'desc': '2-frame grooving dance & music notes'},
    {'id': 8,  'key': 'comfort', 'label': '🫂 GRIEVE',   'desc': 'Teary comforting chibi holding a heart'},
    {'id': 9,  'key': 'petted',  'label': '🥰 PETTED',   'desc': '2-frame blissful purring face'},
    {'id': 10, 'key': 'dizzy',   'label': '💫 DIZZY',    'desc': '2-frame wobbling @.@ spiral eyes'},
]

PET_SPEECH_BY_EMOTION = {
    'idle':    'Hanging out with you ✨',
    'happy':   'Yay! Seeing you makes me smile! 😊',
    'love':    'Sending you warm hearts ♥',
    'excited': 'Whoa!! Let’s gooo!',
    'sleepy':  'Getting cozy… zzz',
    'wave':    'Hey there! Good to see you!',
    'think':   'Hmm… wondering what you’re up to!',
    'dance':   'Vibing right here with you ♪',
    'comfort': 'I’m right here grieving with you… ♥',
    'petted':  'Hehe! Head pats feel nice~ ♥',
    'dizzy':   'Whoaah!! Everything is spinning!! @.@',
}


def _strip_grid_lines(img_rgba):
    """Remove any accidental full-width/full-height white or gray grid divider lines."""
    arr = np.asarray(img_rgba.convert('RGBA')).copy()
    rgb = arr[:, :, :3].astype(np.float32)
    luma = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
    row_line = np.mean(luma > 95.0, axis=1) > 0.72
    col_line = np.mean(luma > 95.0, axis=0) > 0.72
    arr[row_line, :, :3] = 0
    arr[:, col_line, :3] = 0
    return Image.fromarray(arr, mode='RGBA')


def _find_grid_seams(luma, n):
    """
    Find the best internal cut coordinates for an n x n grid by snapping each
    nominal boundary k/n to the darkest row/column within +/-3.2% of the sheet.
    Returns (x_cuts, y_cuts, max_seam_bright, populated_ratio).
    """
    h, w = luma.shape
    bright = luma > 45.0
    row_prof = np.mean(bright, axis=1)
    col_prof = np.mean(bright, axis=0)

    win_ratio = 0.026 if n >= 6 else (0.030 if n >= 5 else 0.035)
    win_x = max(2, int(w * win_ratio))
    win_y = max(2, int(h * win_ratio))

    x_cuts = [0]
    y_cuts = [0]
    seam_vals = []

    for k in range(1, n):
        cx = int(round(w * k / n))
        lo, hi = max(1, cx - win_x), min(w - 1, cx + win_x + 1)
        best_x = lo + int(np.argmin(col_prof[lo:hi]))
        x_cuts.append(best_x)
        seam_vals.append(float(col_prof[best_x]))

        cy = int(round(h * k / n))
        lo, hi = max(1, cy - win_y), min(h - 1, cy + win_y + 1)
        best_y = lo + int(np.argmin(row_prof[lo:hi]))
        y_cuts.append(best_y)
        seam_vals.append(float(row_prof[best_y]))

    x_cuts.append(w)
    y_cuts.append(h)

    populated = 0
    total = n * n
    for r in range(n):
        for c in range(n):
            x0, x1 = x_cuts[c], x_cuts[c + 1]
            y0, y1 = y_cuts[r], y_cuts[r + 1]
            mx = max(1, (x1 - x0) // 12)
            my = max(1, (y1 - y0) // 12)
            cell = bright[y0 + my:max(y0 + my + 1, y1 - my), x0 + mx:max(x0 + mx + 1, x1 - mx)]
            if cell.size > 0 and float(np.mean(cell)) > 0.012:
                populated += 1

    max_seam = max(seam_vals) if seam_vals else 1.0
    return x_cuts, y_cuts, max_seam, populated / float(total)


def _detect_grid_size(img_rgba):
    """Auto-detect whether the dropped image is a 5x5, 4x4, 2x2, or 1x1 chibi sheet."""
    im = _strip_grid_lines(img_rgba)
    im.thumbnail((640, 640), Image.Resampling.LANCZOS)
    arr = np.asarray(im)
    rgb = arr[:, :, :3].astype(np.float32)
    luma = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]

    _, _, max_seam_5, pop_5 = _find_grid_seams(luma, 5)
    if pop_5 >= 0.84 and max_seam_5 < 0.12:
        return 5

    _, _, max_seam_4, pop_4 = _find_grid_seams(luma, 4)
    if pop_4 >= 0.85 and max_seam_4 < 0.11:
        return 4

    _, _, max_seam_2, pop_2 = _find_grid_seams(luma, 2)
    if pop_2 >= 0.99 and max_seam_2 < 0.09:
        return 2

    return 1


def _clean_panel_to_rgba(panel_rgba):
    """Isolate a single panel cleanly (supports black-bg 1-bit art, transparent PNG, or light-bg art)."""
    if _is_already_transparent(panel_rgba):
        return panel_rgba
    if _is_already_1bit_black_bg(panel_rgba):
        return _strip_black_bg_and_watermarks(panel_rgba)
    return _fallback_border_cutout(panel_rgba)


def slice_nxn_chibi_sheet(sheet_img, n):
    """Slice an n x n chibi sprite sheet using seam-snapping into n*n clean RGBA panels."""
    im = _strip_grid_lines(sheet_img)
    arr = np.asarray(im)
    rgb = arr[:, :, :3].astype(np.float32)
    luma = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]

    x_cuts, y_cuts, _, _ = _find_grid_seams(luma, n)
    panels = []
    for r in range(n):
        for c in range(n):
            x0, x1 = x_cuts[c], x_cuts[c + 1]
            y0, y1 = y_cuts[r], y_cuts[r + 1]
            pad_x = max(1, int((x1 - x0) * 0.02))
            pad_y = max(1, int((y1 - y0) * 0.02))
            crop = im.crop((x0 + pad_x, y0 + pad_y, max(x0 + pad_x + 2, x1 - pad_x), max(y0 + pad_y + 2, y1 - pad_y)))
            panels.append(_clean_panel_to_rgba(crop))
    return panels


def slice_2x2_chibi_sheet(sheet_img):
    """Backward-compatible helper returning the 4 named quadrants of a 2x2 sheet."""
    panels = slice_nxn_chibi_sheet(sheet_img, 2)
    return {
        'idle': panels[0],
        'happy': panels[1],
        'dizzy': panels[2],
        'comfort': panels[3],
    }


def verify_chibi_pet_result(mochi):
    issues = []
    idle_raw = base64.b64decode(mochi.get('oled_idle_open_b64', '') or '')
    mini_raw = base64.b64decode(mochi.get('oled_mini_open_b64', '') or '')
    if len(idle_raw) != 1024:
        issues.append(f'Invalid 128x64 bitmap length: {len(idle_raw)}')
    if len(mini_raw) != 350:
        issues.append(f'Invalid 56x50 bitmap length: {len(mini_raw)}')
    bits = np.unpackbits(np.frombuffer(idle_raw, dtype=np.uint8)).reshape(64, 128) if len(idle_raw) == 1024 else np.zeros((64, 128), dtype=np.uint8)
    density = float(np.mean(bits > 0))
    if density < 0.02:
        issues.append(f'Character silhouette too sparse ({density:.1%})')
    elif density > 0.88:
        issues.append(f'Character silhouette over-saturated ({density:.1%})')
    bb = mochi.get('char_bbox') or {}
    if int(bb.get('w', 0)) < 10 or int(bb.get('h', 0)) < 14:
        issues.append(f'Character bounding box too small: {bb}')
    return {
        'passed': len(issues) == 0,
        'issues': issues,
        'pixel_density': round(density, 4),
        'idle_bytes': len(idle_raw),
        'mini_bytes': len(mini_raw),
        'frame_count': int(mochi.get('frame_count', 1)),
        'bbox': bb,
        'emotions_ready': len(PET_EMOTIONS),
    }


class ChibiPetWrapperAI:
    """
    Option 2 Processor:
      - Auto-detects 5x5 (25 frames), 4x4 (16 frames), 2x2 (4 frames), or 1x1 (single chibi).
      - Converts every panel to razor-sharp 128x64 (1,024B) + 56x50 (350B) OLED bitmaps.
    """

    def generate(
        self,
        input_image,
        name='MOCHI',
        style='sheet_5x5',
        threshold_bias=0.0,
        line_strength=0.55,
        portrait_zoom=None,
        gemini_api_key=None,
        get_remove_fn=None,
        fallback_fn=None,
    ):
        clean_name = re.sub(r'[|\r\n]+', ' ', str(name or 'MOCHI')).strip()[:12].upper() or 'MOCHI'
        img_rgba = input_image.convert('RGBA')
        grid_n = _detect_grid_size(img_rgba)

        frames_b64 = []
        frames_png = []
        frame_meta = []

        if grid_n == 6:
            panels = slice_nxn_chibi_sheet(img_rgba, 6)
            all_bits = []
            idle_bbox = None
            for i, panel in enumerate(panels):
                bits, bbox, _ = to_crisp_oled_1bit(panel, width=128, height=64, line_strength=0.72)
                if i == 0:
                    idle_bbox = bbox
                all_bits.append(bits)
                frames_b64.append(pack_oled_bitmap(bits))
                frames_png.append(bits_to_preview_png_data_url(bits, scale=2))
                slot = FRAME_6X6_SLOTS[i]
                frame_meta.append({'idx': i, 'key': slot['key'], 'label': slot['label'], 'mood': slot['mood']})

            idle_bits = all_bits[0]
            blink_bits = all_bits[3]
            happy_bits = all_bits[8]
            dizzy_bits = all_bits[30]
            comfort_bits = all_bits[35]
            mini_open_bits, mini_bbox, _ = to_crisp_oled_1bit(panels[0], width=56, height=50, line_strength=0.72)
            mini_blink_bits, _, _ = to_crisp_oled_1bit(panels[3], width=56, height=50, line_strength=0.72)
            detected_mode = 'sheet_6x6'
            has_multi = True
            frame_count = 36

        elif grid_n == 5:
            panels = slice_nxn_chibi_sheet(img_rgba, 5)
            all_bits = []
            idle_bbox = None
            for i, panel in enumerate(panels):
                bits, bbox, _ = to_crisp_oled_1bit(panel, width=128, height=64, line_strength=0.72)
                if i == 0:
                    idle_bbox = bbox
                all_bits.append(bits)
                frames_b64.append(pack_oled_bitmap(bits))
                frames_png.append(bits_to_preview_png_data_url(bits, scale=2))
                slot = FRAME_5X5_SLOTS[i]
                frame_meta.append({'idx': i, 'key': slot['key'], 'label': slot['label'], 'mood': slot['mood']})

            idle_bits = all_bits[0]
            blink_bits = all_bits[2]
            happy_bits = all_bits[6]
            dizzy_bits = all_bits[20]
            comfort_bits = all_bits[24]
            mini_open_bits, mini_bbox, _ = to_crisp_oled_1bit(panels[0], width=56, height=50, line_strength=0.72)
            mini_blink_bits, _, _ = to_crisp_oled_1bit(panels[2], width=56, height=50, line_strength=0.72)
            detected_mode = 'sheet_5x5'
            has_multi = True
            frame_count = 25

        elif grid_n == 4:
            panels = slice_nxn_chibi_sheet(img_rgba, 4)
            all_bits = []
            idle_bbox = None
            for i, panel in enumerate(panels):
                bits, bbox, _ = to_crisp_oled_1bit(panel, width=128, height=64, line_strength=0.72)
                if i == 0:
                    idle_bbox = bbox
                all_bits.append(bits)
                frames_b64.append(pack_oled_bitmap(bits))
                frames_png.append(bits_to_preview_png_data_url(bits, scale=2))
                slot = FRAME_4X4_SLOTS[i]
                frame_meta.append({'idx': i, 'key': slot['key'], 'label': slot['label'], 'mood': slot['mood']})

            idle_bits = all_bits[0]
            blink_bits = all_bits[1]
            happy_bits = all_bits[4]
            dizzy_bits = all_bits[12]
            comfort_bits = all_bits[15]
            mini_open_bits, mini_bbox, _ = to_crisp_oled_1bit(panels[0], width=56, height=50, line_strength=0.72)
            mini_blink_bits, _, _ = to_crisp_oled_1bit(panels[1], width=56, height=50, line_strength=0.72)
            detected_mode = 'sheet_4x4'
            has_multi = True
            frame_count = 16

        elif grid_n == 2:
            quads = slice_2x2_chibi_sheet(img_rgba)
            idle_bits, idle_bbox, _ = to_crisp_oled_1bit(quads['idle'], width=128, height=64, line_strength=0.72)
            blink_bits = idle_bits
            happy_bits, _, _ = to_crisp_oled_1bit(quads['happy'], width=128, height=64, line_strength=0.72)
            dizzy_bits, _, _ = to_crisp_oled_1bit(quads['dizzy'], width=128, height=64, line_strength=0.72)
            comfort_bits, _, _ = to_crisp_oled_1bit(quads['comfort'], width=128, height=64, line_strength=0.72)
            mini_open_bits, mini_bbox, _ = to_crisp_oled_1bit(quads['idle'], width=56, height=50, line_strength=0.72)
            mini_blink_bits = mini_open_bits
            for idx, (key, lbl, mood, b) in enumerate([
                ('idle_open', 'IDLE', 0, idle_bits),
                ('smile', 'SMILE', 1, happy_bits),
                ('dizzy_1', 'DIZZY', 10, dizzy_bits),
                ('comfort', 'GRIEVE', 8, comfort_bits),
            ]):
                frames_b64.append(pack_oled_bitmap(b))
                frames_png.append(bits_to_preview_png_data_url(b, scale=2))
                frame_meta.append({'idx': idx, 'key': key, 'label': lbl, 'mood': mood})
            detected_mode = 'sheet_2x2'
            has_multi = True
            frame_count = 4

        else:
            cleaned = _clean_panel_to_rgba(img_rgba)
            idle_bits, idle_bbox, _ = to_crisp_oled_1bit(cleaned, width=128, height=64, line_strength=0.72)
            blink_bits = idle_bits
            happy_bits = idle_bits
            dizzy_bits = idle_bits
            comfort_bits = idle_bits
            mini_open_bits, mini_bbox, _ = to_crisp_oled_1bit(cleaned, width=56, height=50, line_strength=0.72)
            mini_blink_bits = mini_open_bits
            frames_b64.append(pack_oled_bitmap(idle_bits))
            frames_png.append(bits_to_preview_png_data_url(idle_bits, scale=2))
            frame_meta.append({'idx': 0, 'key': 'idle_open', 'label': 'IDLE', 'mood': 0})
            detected_mode = 'single_chibi'
            has_multi = False
            frame_count = 1

        mochi = {
            'engine_version': MOCHI_ENGINE_VERSION,
            'name': clean_name,
            'accent_color': '#38bdf8',
            'style': detected_mode,
            'grid_size': grid_n,
            'frame_count': frame_count,
            'has_multi_ai_frames': has_multi,
            'char_bbox': idle_bbox,
            'mini_bbox': mini_bbox,
            # Full dynamic frame bank (25 for 5x5, 16 for 4x4, 4 for 2x2, 1 for single)
            'oled_frames_b64': frames_b64,
            'frames_png': frames_png,
            'frame_meta': frame_meta,
            # Legacy named slots (always populated for backward compatibility)
            'frame_open_png': bits_to_preview_png_data_url(idle_bits, scale=2),
            'frame_blink_png': bits_to_preview_png_data_url(blink_bits, scale=2),
            'frame_happy_png': bits_to_preview_png_data_url(happy_bits, scale=2),
            'frame_dizzy_png': bits_to_preview_png_data_url(dizzy_bits, scale=2),
            'frame_comfort_png': bits_to_preview_png_data_url(comfort_bits, scale=2),
            'oled_idle_w': 128,
            'oled_idle_h': 64,
            'oled_idle_open_b64': pack_oled_bitmap(idle_bits),
            'oled_idle_blink_b64': pack_oled_bitmap(blink_bits),
            'oled_idle_happy_b64': pack_oled_bitmap(happy_bits),
            'oled_idle_dizzy_b64': pack_oled_bitmap(dizzy_bits),
            'oled_idle_comfort_b64': pack_oled_bitmap(comfort_bits),
            'oled_mini_w': 56,
            'oled_mini_h': 50,
            'oled_mini_open_b64': pack_oled_bitmap(mini_open_bits),
            'oled_mini_blink_b64': pack_oled_bitmap(mini_blink_bits),
            'pet_persona': {
                'species': 'chibi_companion',
                'emotions': [e['key'] for e in PET_EMOTIONS],
                'speech': PET_SPEECH_BY_EMOTION,
                'empathy_enabled': True,
            },
        }
        mochi['verification'] = verify_chibi_pet_result(mochi)
        return mochi


chibi_wrapper_ai = ChibiPetWrapperAI()
