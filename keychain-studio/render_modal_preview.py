import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter

def create_modal_preview(output_path):
    W, H = 640, 680
    base = Image.new("RGBA", (W, H), (11, 12, 16, 255))
    
    try:
        font_h1 = ImageFont.truetype("arialbd.ttf", 20)
        font_desc = ImageFont.truetype("arial.ttf", 13)
        font_label = ImageFont.truetype("arialbd.ttf", 13)
        font_input = ImageFont.truetype("arial.ttf", 14)
        font_pill = ImageFont.truetype("arialbd.ttf", 11)
        font_btn = ImageFont.truetype("arialbd.ttf", 14)
        font_card_sub = ImageFont.truetype("arialbd.ttf", 10)
        font_card_main = ImageFont.truetype("arialbd.ttf", 14)
    except:
        font_h1 = font_desc = font_label = font_input = font_pill = font_btn = font_card_sub = font_card_main = ImageFont.load_default()

    draw = ImageDraw.Draw(base)

    # Modal Box (Dark card with subtle glow and border)
    mx, my, mw, mh = 40, 30, 560, 620
    draw.rounded_rectangle([mx, my, mx + mw, my + mh], radius=16, fill=(24, 25, 32, 255), outline=(50, 52, 65, 255), width=1)

    # Modal Header
    draw.text((mx + 24, my + 24), "🔗 Add Social / Contact Card", fill=(255, 255, 255), font=font_h1)
    draw.text((mx + mw - 40, my + 22), "×", fill=(140, 140, 150), font=font_h1)
    draw.text((mx + 24, my + 54), "Enter your channel name or ID below to create a custom neon-glowing keychain link card.", fill=(150, 150, 165), font=font_desc)

    # --- Option 1: Enter ID / Channel Name ---
    oy = my + 90
    draw.text((mx + 24, oy), "1. Enter ID / Channel Name / Handle *", fill=(240, 240, 250), font=font_label)
    # Input box
    draw.rounded_rectangle([mx + 24, oy + 22, mx + mw - 24, oy + 64], radius=8, fill=(16, 17, 22), outline=(168, 85, 247), width=2)
    draw.text((mx + 38, oy + 34), "@AryanGamingYT", fill=(255, 255, 255), font=font_input)

    # --- Option 2: Choose Platform ---
    oy = my + 175
    draw.text((mx + 24, oy), "2. Choose Platform", fill=(240, 240, 250), font=font_label)
    platforms = [
        ("YouTube", (255, 40, 81), True),
        ("Instagram", (255, 45, 135), False),
        ("Snapchat", (255, 214, 0), False),
        ("Discord", (88, 101, 242), False),
        ("WhatsApp", (0, 230, 118), False),
        ("LinkedIn", (0, 149, 255), False),
    ]
    px = mx + 24
    py = oy + 24
    pw, ph = 80, 42
    for p_name, p_col, is_active in platforms:
        if is_active:
            draw.rounded_rectangle([px, py, px + pw, py + ph], radius=8, fill=(p_col[0]//4, p_col[1]//4, p_col[2]//4), outline=p_col, width=2)
            draw.text((px + pw//2 - 22, py + 14), p_name, fill=(255, 255, 255), font=font_pill)
        else:
            draw.rounded_rectangle([px, py, px + pw, py + ph], radius=8, fill=(20, 21, 28), outline=(50, 52, 65), width=1)
            draw.text((px + pw//2 - 24, py + 14), p_name, fill=(180, 180, 190), font=font_pill)
        px += pw + 8

    # --- Option 3: Card Title Label ---
    oy = my + 260
    draw.text((mx + 24, oy), "3. Card Title Label", fill=(240, 240, 250), font=font_label)
    draw.rounded_rectangle([mx + 24, oy + 22, mx + mw - 24, oy + 64], radius=8, fill=(16, 17, 22), outline=(50, 52, 65), width=1)
    draw.text((mx + 38, oy + 34), "YOUTUBE CHANNEL", fill=(255, 255, 255), font=font_input)

    # --- Option 4: Glow Color ---
    oy = my + 345
    draw.text((mx + 24, oy), "4. Neon Glow Color", fill=(240, 240, 250), font=font_label)
    draw.rounded_rectangle([mx + 24, oy + 22, mx + 68, oy + 60], radius=6, fill=(255, 40, 81), outline=(255, 255, 255), width=1)
    draw.rounded_rectangle([mx + 80, oy + 22, mx + mw - 24, oy + 60], radius=6, fill=(16, 17, 22), outline=(50, 52, 65), width=1)
    draw.text((mx + 96, oy + 33), "#ff2851", fill=(200, 200, 210), font=font_input)

    # --- Live Preview Box ---
    oy = my + 430
    draw.rounded_rectangle([mx + 24, oy, mx + mw - 24, oy + 105], radius=12, fill=(10, 11, 16), outline=(40, 42, 55), width=1)
    draw.text((mx + mw//2 - 45, oy + 10), "LIVE CARD PREVIEW", fill=(120, 120, 135), font=font_pill)
    
    # Render glowing card inside preview
    cx = mx + (mw - 340) // 2
    cy = oy + 32
    cw, ch = 340, 56
    cr = ch // 2

    # Glow layer
    glow_box = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    g_draw = ImageDraw.Draw(glow_box)
    g_draw.rounded_rectangle([cx - 2, cy - 2, cx + cw + 2, cy + ch + 2], radius=cr + 2, outline=(255, 40, 81, 200), width=5)
    glow_blurred = glow_box.filter(ImageFilter.GaussianBlur(radius=8))
    base = Image.alpha_composite(base, glow_blurred)
    draw = ImageDraw.Draw(base)

    # Card Body
    draw.rounded_rectangle([cx, cy, cx + cw, cy + ch], radius=cr, fill=(14, 16, 24, 240), outline=(255, 40, 81), width=2)
    # Icon circle
    draw.ellipse([cx + 10, cy + 12, cx + 42, cy + 44], fill=(255, 0, 0))
    draw.polygon([(cx + 22, cy + 22), (cx + 32, cy + 28), (cx + 22, cy + 34)], fill=(255, 255, 255))
    # Text
    draw.text((cx + 52, cy + 12), "YOUTUBE CHANNEL", fill=(255, 40, 81), font=font_card_sub)
    draw.text((cx + 52, cy + 28), "@AryanGamingYT", fill=(255, 255, 255), font=font_card_main)
    # Copy pill
    draw.rounded_rectangle([cx + cw - 70, cy + 15, cx + cw - 14, cy + ch - 15], radius=13, fill=(255, 255, 255, 24), outline=(255, 255, 255, 60), width=1)
    draw.text((cx + cw - 58, cy + 21), "Copy", fill=(255, 255, 255), font=font_pill)

    # Modal Bottom Buttons
    oy = my + 555
    # Cancel button
    draw.rounded_rectangle([mx + mw - 290, oy, mx + mw - 190, oy + 42], radius=8, fill=(35, 37, 48), outline=(60, 62, 75), width=1)
    draw.text((mx + mw - 262, oy + 12), "Cancel", fill=(200, 200, 210), font=font_btn)
    # Submit button
    draw.rounded_rectangle([mx + mw - 180, oy, mx + mw - 24, oy + 42], radius=8, fill=(168, 85, 247))
    draw.text((mx + mw - 170, oy + 12), "Add Card to Canvas →", fill=(255, 255, 255), font=font_btn)

    base.save(output_path, "PNG")
    print(f"Saved modal preview to {output_path}")

if __name__ == "__main__":
    out_dir = r"C:\Users\SHREE\.gemini\antigravity\brain\dcc8b629-52e1-4c53-afa7-f7ebea8da776"
    out_file = os.path.join(out_dir, "social_creator_modal_preview.png")
    create_modal_preview(out_file)
