import os
from PIL import Image, ImageDraw, ImageFont, ImageFilter

def create_social_cards_preview(output_path):
    W, H = 820, 520
    base = Image.new("RGBA", (W, H), (11, 12, 16, 255))
    
    # Try loading fonts, fallback to default if not found
    try:
        font_label = ImageFont.truetype("arialbd.ttf", 11)
        font_handle = ImageFont.truetype("arialbd.ttf", 15)
        font_copy = ImageFont.truetype("arial.ttf", 12)
    except:
        font_label = font_handle = font_copy = ImageFont.load_default()

    cards = [
        {"platform": "instagram", "label": "INSTAGRAM", "handle": "@aryxn.__", "color": (255, 45, 135), "x": 40, "y": 40},
        {"platform": "discord", "label": "DISCORD", "handle": "aryxn_07", "color": (88, 101, 242), "x": 420, "y": 40},
        {"platform": "whatsapp", "label": "WHATSAPP", "handle": "+91 98765 43210", "color": (0, 230, 118), "x": 40, "y": 130},
        {"platform": "linkedin", "label": "LINKEDIN", "handle": "linkedin.com/in/aryxn", "color": (0, 149, 255), "x": 420, "y": 130},
        {"platform": "snapchat", "label": "SNAPCHAT", "handle": "aryxn_here", "color": (255, 214, 0), "x": 40, "y": 220},
        {"platform": "email", "label": "EMAIL", "handle": "aryan@example.com", "color": (255, 59, 48), "x": 420, "y": 220},
        {"platform": "twitter", "label": "TWITTER / X", "handle": "@aryxn", "color": (29, 161, 242), "x": 40, "y": 310},
        {"platform": "spotify", "label": "SPOTIFY", "handle": "Spotify Playlist", "color": (30, 215, 96), "x": 420, "y": 310},
        {"platform": "tiktok", "label": "TIKTOK", "handle": "@aryxn.tiktok", "color": (0, 242, 254), "x": 40, "y": 400},
        {"platform": "youtube", "label": "YOUTUBE", "handle": "youtube.com/@aryxn", "color": (255, 40, 81), "x": 420, "y": 400},
    ]

    card_w, card_h = 360, 64
    r = card_h // 2

    # Draw Glow Layer
    glow_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    glow_draw = ImageDraw.Draw(glow_layer)

    for c in cards:
        cx, cy = c["x"], c["y"]
        col = c["color"]
        # Ambient wide aura
        glow_draw.rounded_rectangle([cx - 2, cy - 2, cx + card_w + 2, cy + card_h + 2], radius=r + 2, outline=(*col, 180), width=6)

    # Blur the glow layer
    glow_blurred = glow_layer.filter(ImageFilter.GaussianBlur(radius=10))
    glow_focused = glow_layer.filter(ImageFilter.GaussianBlur(radius=4))
    
    base = Image.alpha_composite(base, glow_blurred)
    base = Image.alpha_composite(base, glow_focused)

    draw = ImageDraw.Draw(base)

    for c in cards:
        cx, cy = c["x"], c["y"]
        col = c["color"]

        # Pill Background (Translucent dark glass)
        draw.rounded_rectangle([cx, cy, cx + card_w, cy + card_h], radius=r, fill=(14, 16, 24, 230), outline=(*col, 255), width=2)
        
        # Core bright stroke
        draw.rounded_rectangle([cx + 1, cy + 1, cx + card_w - 1, cy + card_h - 1], radius=r - 1, outline=(*col, 200), width=1)

        # Platform Icon Circle
        icon_cx, icon_cy = cx + r, cy + r
        icon_r = 16
        icon_bbox = [icon_cx - icon_r, icon_cy - icon_r, icon_cx + icon_r, icon_cy + icon_r]
        
        platform = c["platform"]
        if platform == "instagram":
            # Gradient simulated or solid vibrant magenta/orange
            draw.ellipse(icon_bbox, fill=(225, 48, 108, 255))
            draw.rounded_rectangle([icon_cx - 7, icon_cy - 7, icon_cx + 7, icon_cy + 7], radius=3, outline=(255, 255, 255, 255), width=2)
            draw.ellipse([icon_cx - 3, icon_cy - 3, icon_cx + 3, icon_cy + 3], outline=(255, 255, 255, 255), width=2)
            draw.ellipse([icon_cx + 4, icon_cy - 4, icon_cx + 5, icon_cy - 3], fill=(255, 255, 255, 255))
        elif platform == "whatsapp":
            draw.ellipse(icon_bbox, fill=(37, 211, 102, 255))
            draw.ellipse([icon_cx - 8, icon_cy - 8, icon_cx + 8, icon_cy + 8], fill=(255, 255, 255, 255))
            draw.ellipse([icon_cx - 5, icon_cy - 5, icon_cx + 5, icon_cy + 5], fill=(37, 211, 102, 255))
        elif platform == "snapchat":
            draw.ellipse(icon_bbox, fill=(255, 214, 0, 255))
            # Ghost body
            draw.ellipse([icon_cx - 5, icon_cy - 8, icon_cx + 5, icon_cy], fill=(255, 255, 255, 255))
            draw.rectangle([icon_cx - 6, icon_cy - 2, icon_cx + 6, icon_cy + 7], fill=(255, 255, 255, 255))
        elif platform == "discord":
            draw.ellipse(icon_bbox, fill=(88, 101, 242, 255))
            draw.ellipse([icon_cx - 8, icon_cy - 5, icon_cx + 8, icon_cy + 5], fill=(255, 255, 255, 255))
            draw.ellipse([icon_cx - 4, icon_cy - 1, icon_cx - 2, icon_cy + 2], fill=(88, 101, 242, 255))
            draw.ellipse([icon_cx + 2, icon_cy - 1, icon_cx + 4, icon_cy + 2], fill=(88, 101, 242, 255))
        elif platform == "linkedin":
            draw.ellipse(icon_bbox, fill=(0, 119, 181, 255))
            draw.text((icon_cx - 5, icon_cy - 9), "in", fill=(255, 255, 255, 255), font=font_handle)
        elif platform == "email":
            draw.ellipse(icon_bbox, fill=(255, 255, 255, 255))
            # Red M
            draw.rectangle([icon_cx - 7, icon_cy - 5, icon_cx - 4, icon_cy + 5], fill=(66, 133, 244, 255))
            draw.rectangle([icon_cx + 4, icon_cy - 5, icon_cx + 7, icon_cy + 5], fill=(52, 168, 83, 255))
            draw.rectangle([icon_cx - 4, icon_cy - 5, icon_cx + 4, icon_cy], fill=(234, 67, 53, 255))
        elif platform == "twitter":
            draw.ellipse(icon_bbox, fill=(0, 0, 0, 255), outline=(50, 50, 50, 255))
            draw.text((icon_cx - 5, icon_cy - 8), "X", fill=(255, 255, 255, 255), font=font_handle)
        elif platform == "spotify":
            draw.ellipse(icon_bbox, fill=(30, 215, 96, 255))
            draw.arc([icon_cx - 8, icon_cy - 6, icon_cx + 8, icon_cy + 6], start=210, end=330, fill=(0, 0, 0, 255), width=2)
            draw.arc([icon_cx - 6, icon_cy - 3, icon_cx + 6, icon_cy + 7], start=210, end=330, fill=(0, 0, 0, 255), width=2)
        elif platform == "youtube":
            draw.ellipse(icon_bbox, fill=(255, 0, 0, 255))
            draw.polygon([(icon_cx - 3, icon_cy - 5), (icon_cx + 5, icon_cy), (icon_cx - 3, icon_cy + 5)], fill=(255, 255, 255, 255))
        else:
            draw.ellipse(icon_bbox, fill=(0, 242, 254, 255))

        # Text labels
        tx = cx + 2 * r + 10
        draw.text((tx, cy + 13), c["label"], fill=col, font=font_label)
        draw.text((tx, cy + 30), c["handle"], fill=(255, 255, 255, 255), font=font_handle)

        # Copy Pill on Right with proper alpha compositing
        badge_w, badge_h = 64, 26
        bx = cx + card_w - badge_w - 14
        by = cy + (card_h - badge_h) // 2
        
        # Draw translucent badge on separate layer
        badge_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        b_draw = ImageDraw.Draw(badge_layer)
        b_draw.rounded_rectangle([bx, by, bx + badge_w, by + badge_h], radius=13, fill=(255, 255, 255, 26), outline=(255, 255, 255, 60), width=1)
        base = Image.alpha_composite(base, badge_layer)
        draw = ImageDraw.Draw(base)

        draw.text((bx + 10, by + 6), "Copy", fill=(255, 255, 255, 240), font=font_copy)
        
        # Double-sheet icon
        icon_x, icon_y = bx + 42, by + 7
        draw.rectangle([icon_x, icon_y, icon_x + 8, icon_y + 10], outline=(255, 255, 255, 220), width=1)
        draw.rectangle([icon_x + 3, icon_y + 3, icon_x + 11, icon_y + 13], outline=(255, 255, 255, 220), width=1)

    base.save(output_path, "PNG")
    print(f"Saved preview to {output_path}")

if __name__ == "__main__":
    out_dir = r"C:\Users\SHREE\.gemini\antigravity\brain\dcc8b629-52e1-4c53-afa7-f7ebea8da776"
    out_file = os.path.join(out_dir, "social_cards_neon_preview.png")
    create_social_cards_preview(out_file)
