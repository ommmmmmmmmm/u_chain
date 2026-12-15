// KeyChain Mochi Engine v2 — fast 1-bit 128x64 framebuffer renderer + "alive" behavior brain.
// The exact same behaviors (actions, poses, gesture sprites) are implemented in the ESP32 firmware,
// so what you see in the browser / mobile app is what the 0.96" OLED shows.

(function (global) {
    'use strict';

    const MOODS = [
        { id: 0, key: 'idle',    label: '😌 CALM' },
        { id: 1, key: 'happy',   label: '😊 HAPPY' },
        { id: 2, key: 'love',    label: '😍 LOVE' },
        { id: 3, key: 'excited', label: '🤩 EXCITED' },
        { id: 4, key: 'sleepy',  label: '😴 SLEEPY' },
        { id: 5, key: 'wave',    label: '👋 WAVE' },
        { id: 6, key: 'think',   label: '🤔 CURIOUS' },
        { id: 7, key: 'dance',   label: '💃 DANCE' },
        { id: 8, key: 'comfort', label: '🫂 GRIEVE' },
        { id: 9, key: 'petted',  label: '🥰 PETTED' },
        { id: 10, key: 'dizzy',  label: '💫 DIZZY' }
    ];

    const ACT = { IDLE: 0, HAPPY: 1, LOVE: 2, EXCITED: 3, SLEEPY: 4, WAVE: 5, THINK: 6, DANCE: 7, COMFORT: 8, PETTED: 9, DIZZY: 10, LOOK: 11 };

    const PET_SPEECH = {
        0: 'Hanging out with you ✨',
        1: 'Yay! Seeing you makes me smile! 😊',
        2: 'Sending you warm hearts ♥',
        3: 'Whoa!! Let’s gooo!',
        4: 'Getting cozy… zzz',
        5: 'Hey there! Good to see you!',
        6: 'Hmm… wondering what you’re up to!',
        7: 'Vibing right here with you ♪',
        8: 'I’m right here grieving with you… ♥',
        9: 'Hehe! Head pats feel nice~ ♥',
        10: 'Whoaah!! Everything is spinning!! @.@',
        11: 'Looking around… 👀'
    };

    // Autonomous "alive" actions: [action, weight, durationMs]
    const AUTO_ACTIONS = [
        [ACT.WAVE, 3, 2600],
        [ACT.LOOK, 3, 3000],
        [ACT.HAPPY, 2, 1800],
        [ACT.THINK, 1, 3200],
        [ACT.DANCE, 1, 3600],
        [ACT.LOVE, 1, 2600]
    ];

    const TINTS = {
        white: [[255, 255, 255], [255, 255, 255]],
        ice:   [[216, 243, 255], [216, 243, 255]],
        dual:  [[255, 216, 77],  [69, 214, 255]]   // top 16 rows yellow, rest blue (dual-zone 0.96")
    };

    function decodeBase64Bytes(b64) {
        if (!b64) return null;
        try {
            const bin = atob(b64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
            return bytes;
        } catch (e) {
            return null;
        }
    }

    const _frameCache = new WeakMap();
    function getFrames(mochi) {
        if (!mochi) return null;
        let f = _frameCache.get(mochi);
        if (!f) {
            const rawBank = Array.isArray(mochi.oled_frames_b64) ? mochi.oled_frames_b64 : [];
            const bank = rawBank.map(decodeBase64Bytes).filter((b) => b && b.length === 1024);
            f = {
                bank,
                has36: bank.length === 36,
                has25: bank.length === 25,
                has16: bank.length === 16,
                open: decodeBase64Bytes(mochi.oled_idle_open_b64),
                blink: decodeBase64Bytes(mochi.oled_idle_blink_b64),
                happy: decodeBase64Bytes(mochi.oled_idle_happy_b64),
                dizzy: decodeBase64Bytes(mochi.oled_idle_dizzy_b64),
                comfort: decodeBase64Bytes(mochi.oled_idle_comfort_b64),
                miniOpen: decodeBase64Bytes(mochi.oled_mini_open_b64),
                miniBlink: decodeBase64Bytes(mochi.oled_mini_blink_b64)
            };
            f.valid = !!(f.open && f.open.length === 1024);
            f.miniValid = !!(f.miniOpen && f.miniOpen.length === 350);
            _frameCache.set(mochi, f);
        }
        return f;
    }

    function blinkStage(T) {
        // 0 = open, 1 = half-blink, 2 = full-blink
        const m = T % 3.6;
        if (m > 3.45 && m <= 3.55) return 2;
        if (m > 3.40 && m <= 3.60) return 1;
        const c = T % 11;
        if ((c > 5.0 && c < 5.12) || (c > 5.26 && c < 5.38)) return 2;
        return 0;
    }

    function pickActiveBitmap(frames, act, t, T, pose) {
        if (frames.has36) {
            const b = frames.bank;
            const bs = blinkStage(T);
            switch (act) {
                case ACT.LOOK: {
                    if (bs === 2) return b[3];
                    if (bs === 1) return b[2];
                    const s = Math.sin(t * 2.1);
                    return s < -0.3 ? b[4] : (s > 0.3 ? b[5] : b[0]);
                }
                case ACT.HAPPY: {
                    const seq = [7, 8, 9, 8];
                    return b[seq[Math.floor(t * 5.0) % 4]];
                }
                case ACT.WAVE: {
                    const seq = [10, 11, 12, 11];
                    return b[seq[Math.floor(t * 5.5) % 4]];
                }
                case ACT.EXCITED: {
                    if (t < 0.22) return b[16];
                    if (t < 0.46) return b[17];
                    const seq = [13, 14, 15, 14];
                    return b[seq[Math.floor(t * 5.5) % 4]];
                }
                case ACT.LOVE: {
                    const seq = [18, 19, 20, 19];
                    return b[seq[Math.floor(t * 3.0) % 4]];
                }
                case ACT.PETTED: {
                    const seq = [21, 22, 23, 22];
                    return b[seq[Math.floor(t * 3.6) % 4]];
                }
                case ACT.DANCE: {
                    const seq = [24, 25, 26, 25];
                    return b[seq[Math.floor(t * 4.5) % 4]];
                }
                case ACT.THINK: {
                    const seq = [27, 28, 27, 29];
                    return b[seq[Math.floor(t * 1.4) % 4]];
                }
                case ACT.DIZZY:
                    return (Math.floor(t * 6.0) % 2) ? b[31] : b[30];
                case ACT.SLEEPY:
                    return (Math.floor(t * 1.2) % 2) ? b[33] : b[32];
                case ACT.COMFORT:
                    return (Math.floor(t * 1.2) % 2) ? b[35] : b[34];
                default:
                    if (bs === 2) return b[3];
                    if (bs === 1) return b[2];
                    if ((T % 13.0) > 8.6 && (T % 13.0) < 9.5) return b[6]; // cheeky wink!
                    return Math.sin(T * 2.2) > 0.45 ? b[1] : b[0]; // subtle breathe!
            }
        }
        if (frames.has25) {
            const b = frames.bank;
            const bs = blinkStage(T);
            switch (act) {
                case ACT.LOOK: {
                    if (bs === 2) return b[2];
                    if (bs === 1) return b[1];
                    const s = Math.sin(t * 2.1);
                    return s < -0.3 ? b[3] : (s > 0.3 ? b[4] : b[0]);
                }
                case ACT.HAPPY:
                    return (Math.floor(t * 4.5) % 2) ? b[7] : b[6];
                case ACT.WAVE:
                    return (Math.floor(t * 5.0) % 2) ? b[9] : b[8];
                case ACT.EXCITED:
                    if (t < 0.35) return b[12]; // WHOA! flash before cheering
                    return (Math.floor(t * 5.0) % 2) ? b[11] : b[10];
                case ACT.LOVE:
                    return (Math.floor(t * 2.6) % 2) ? b[14] : b[13];
                case ACT.PETTED:
                    return (Math.floor(t * 3.2) % 2) ? b[16] : b[15];
                case ACT.DANCE:
                    return (Math.floor(t * 3.4) % 2) ? b[18] : b[17];
                case ACT.THINK:
                    return (Math.floor(t * 1.4) % 2) ? b[19] : b[3];
                case ACT.DIZZY:
                    return (Math.floor(t * 6.0) % 2) ? b[21] : b[20];
                case ACT.SLEEPY:
                    return (Math.floor(t * 1.2) % 2) ? b[23] : b[22];
                case ACT.COMFORT:
                    return b[24];
                default:
                    if (bs === 2) return b[2];
                    if (bs === 1) return b[1];
                    if ((T % 13.0) > 8.6 && (T % 13.0) < 9.5) return b[5]; // occasional cheeky wink!
                    return b[0];
            }
        }
        if (frames.has16) {
            const b = frames.bank;
            const blinkNow = naturalBlink(T);
            switch (act) {
                case ACT.LOOK:
                    if (blinkNow) return b[1];
                    return Math.sin(t * 2.1) < -0.2 ? b[2] : (Math.sin(t * 2.1) > 0.65 ? b[3] : b[0]);
                case ACT.HAPPY:
                    return (Math.floor(t * 4.5) % 2) ? b[5] : b[4];
                case ACT.WAVE:
                    return (Math.floor(t * 3.5) % 2) ? b[6] : b[4];
                case ACT.EXCITED:
                    return (Math.floor(t * 5.0) % 2) ? b[7] : b[5];
                case ACT.LOVE:
                    return (Math.floor(t * 2.4) % 2) ? b[8] : b[4];
                case ACT.PETTED:
                    return (Math.floor(t * 3.0) % 2) ? b[9] : b[4];
                case ACT.DANCE:
                    return (Math.floor(t * 3.2) % 2) ? b[10] : b[7];
                case ACT.THINK:
                    return (Math.floor(t * 1.4) % 2) ? b[11] : b[2];
                case ACT.DIZZY:
                    return (Math.floor(t * 6.0) % 2) ? b[13] : b[12];
                case ACT.SLEEPY:
                    return (Math.floor(t * 1.2) % 2) ? b[14] : b[1];
                case ACT.COMFORT:
                    return b[15];
                default:
                    if (blinkNow) return b[1];
                    if ((T % 13.0) > 8.6 && (T % 13.0) < 9.5) return b[3]; // occasional cheeky wink!
                    return b[0];
            }
        }
        if ((act === ACT.HAPPY || act === ACT.WAVE || act === ACT.PETTED || act === ACT.LOVE) && frames.happy && frames.happy.length === 1024) {
            return frames.happy;
        }
        if (act === ACT.DIZZY && frames.dizzy && frames.dizzy.length === 1024) {
            return frames.dizzy;
        }
        if (act === ACT.COMFORT && frames.comfort && frames.comfort.length === 1024) {
            return frames.comfort;
        }
        if ((pose.frame === 'blink' || act === ACT.SLEEPY) && frames.blink && frames.blink.length === 1024) {
            return frames.blink;
        }
        return frames.open;
    }

    // ========================================================
    // 1-BIT 128x64 FRAMEBUFFER (mirrors Adafruit_GFX on the ESP32)
    // ========================================================

    class OledFB {
        constructor(w = 128, h = 64) {
            this.w = w;
            this.h = h;
            this.buf = new Uint8Array(w * h);
            this._off = null;
            this._img = null;
        }

        clear() { this.buf.fill(0); }

        px(x, y, c = 1) {
            x |= 0; y |= 0;
            if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
            this.buf[y * this.w + x] = c;
        }

        hline(x, y, w, c = 1) { for (let i = 0; i < w; i++) this.px(x + i, y, c); }
        vline(x, y, h, c = 1) { for (let i = 0; i < h; i++) this.px(x, y + i, c); }
        fillRect(x, y, w, h, c = 1) { for (let j = 0; j < h; j++) this.hline(x, y + j, w, c); }

        line(x0, y0, x1, y1, c = 1) {
            x0 |= 0; y0 |= 0; x1 |= 0; y1 |= 0;
            const dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
            const dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
            let err = dx + dy;
            for (let guard = 0; guard < 512; guard++) {
                this.px(x0, y0, c);
                if (x0 === x1 && y0 === y1) break;
                const e2 = 2 * err;
                if (e2 >= dy) { err += dy; x0 += sx; }
                if (e2 <= dx) { err += dx; y0 += sy; }
            }
        }

        fillCircle(cx, cy, r, c = 1) {
            cx |= 0; cy |= 0;
            for (let dy = -r; dy <= r; dy++) {
                const dx = Math.floor(Math.sqrt(r * r - dy * dy) + 0.35);
                this.hline(cx - dx, cy + dy, dx * 2 + 1, c);
            }
        }

        // Draw one packed MSB-first row of a bitmap at (dx, ty)
        blitRow(bytes, rowBytes, sy, srcW, dx, ty) {
            if (ty < 0 || ty >= this.h) return;
            const off = sy * rowBytes;
            const rowStart = ty * this.w;
            for (let x = 0; x < srcW; x++) {
                if (bytes[off + (x >> 3)] & (0x80 >> (x & 7))) {
                    const X = dx + x;
                    if (X >= 0 && X < this.w) this.buf[rowStart + X] = 1;
                }
            }
        }

        present(ctx, scale, tint = 'white') {
            if (!this._off) {
                this._off = document.createElement('canvas');
                this._off.width = this.w;
                this._off.height = this.h;
                this._offCtx = this._off.getContext('2d');
                this._img = this._offCtx.createImageData(this.w, this.h);
            }
            const pal = TINTS[tint] || TINTS.white;
            const d = this._img.data;
            for (let y = 0; y < this.h; y++) {
                const col = y < 16 ? pal[0] : pal[1];
                for (let x = 0; x < this.w; x++) {
                    const i = y * this.w + x;
                    const p = i * 4;
                    if (this.buf[i]) {
                        d[p] = col[0]; d[p + 1] = col[1]; d[p + 2] = col[2];
                    } else {
                        d[p] = 0; d[p + 1] = 0; d[p + 2] = 0;
                    }
                    d[p + 3] = 255;
                }
            }
            this._offCtx.putImageData(this._img, 0, 0);
            ctx.imageSmoothingEnabled = false;
            ctx.drawImage(this._off, 0, 0, this.w * scale, this.h * scale);
        }
    }

    // ========================================================
    // GESTURE / EMOTE SPRITES (white with black outline so they read over anything)
    // ========================================================

    const HEART = ['.XX.XX.', 'XXXXXXX', 'XXXXXXX', '.XXXXX.', '..XXX..', '...X...'];

    function drawPattern(fb, pat, x, y) {
        for (let r = 0; r < pat.length; r++) {
            for (let c = 0; c < pat[r].length; c++) {
                if (pat[r][c] === 'X') fb.px(x + c, y + r, 1);
            }
        }
    }

    function drawSparkle(fb, x, y, big) {
        const s = big ? 2 : 1;
        fb.hline(x - s, y, s * 2 + 1, 1);
        fb.vline(x, y - s, s * 2 + 1, 1);
    }

    function drawZ(fb, x, y, s) {
        fb.hline(x, y, s + 1, 1);
        fb.line(x + s, y, x, y + s, 1);
        fb.hline(x, y + s, s + 1, 1);
    }

    function drawNote(fb, x, y) {
        fb.vline(x + 2, y, 5, 1);
        fb.px(x + 3, y, 1); fb.px(x + 4, y + 1, 1);
        fb.fillRect(x, y + 4, 2, 2, 1);
        fb.px(x + 2, y + 5, 1);
    }

    function drawBubble(fb, x, y, w, h) {
        // rounded white outline, black inside, tail at bottom-left
        fb.fillRect(x + 1, y + 1, w - 2, h - 2, 0);
        fb.hline(x + 1, y, w - 2, 1);
        fb.hline(x + 1, y + h - 1, w - 2, 1);
        fb.vline(x, y + 1, h - 2, 1);
        fb.vline(x + w - 1, y + 1, h - 2, 1);
        fb.px(x + 1, y + h, 1);
        fb.px(x, y + h + 1, 1);
    }

    function drawWavingHand(fb, sx, sy, angle) {
        const L = 11;
        const hx = Math.round(sx + Math.sin(angle) * L);
        const hy = Math.round(sy - Math.cos(angle) * L);
        // Arm with black outline
        fb.line(sx - 1, sy, hx - 1, hy, 0);
        fb.line(sx + 2, sy, hx + 2, hy, 0);
        fb.line(sx, sy, hx, hy, 1);
        fb.line(sx + 1, sy, hx + 1, hy, 1);
        // Mitten hand with 3 finger bumps
        fb.fillCircle(hx, hy, 5, 0);
        fb.fillCircle(hx, hy, 4, 1);
        fb.px(hx - 2, hy - 5, 1); fb.px(hx, hy - 5, 1); fb.px(hx + 2, hy - 5, 1);
        fb.px(hx - 1, hy - 1, 0); fb.px(hx + 1, hy - 1, 0); // tiny finger creases
        // Motion lines on the outer swing
        if (angle > 0.8) {
            fb.line(hx + 7, hy - 3, hx + 8, hy - 1, 1);
            fb.line(hx + 7, hy + 1, hx + 8, hy + 3, 1);
        } else if (angle < 0.35) {
            fb.line(hx - 7, hy - 3, hx - 8, hy - 1, 1);
        }
    }

    // ========================================================
    // BEHAVIOR BRAIN (forced reactions + autonomous idle life)
    // ========================================================

    class MochiBrain {
        constructor() {
            this.forced = -1;
            this.forcedStart = 0;
            this.forcedUntil = 0;
            this.auto = ACT.IDLE;
            this.autoStart = 0;
            this.autoUntil = 0;
            this.autonomous = true;
            this.nextAutoAt = performance.now() + 2200; // greet shortly after appearing
        }

        trigger(mood, durMs, now = performance.now()) {
            mood = mood | 0;
            if (mood <= 0) {
                this.forced = -1;
                return;
            }
            this.forced = mood;
            this.forcedStart = now;
            this.forcedUntil = durMs > 0 ? now + durMs : Infinity;
        }

        current(now) {
            if (this.forced > 0) {
                if (now < this.forcedUntil) return { act: this.forced, t: (now - this.forcedStart) / 1000 };
                this.forced = -1;
                this.nextAutoAt = now + 5000;
            }
            if (this.auto !== ACT.IDLE) {
                if (now < this.autoUntil) return { act: this.auto, t: (now - this.autoStart) / 1000 };
                this.auto = ACT.IDLE;
                this.nextAutoAt = now + 6000 + Math.random() * 6000;
            }
            if (this.autonomous && now >= this.nextAutoAt) {
                const total = AUTO_ACTIONS.reduce((s, a) => s + a[1], 0);
                let r = Math.random() * total;
                for (const [act, w, dur] of AUTO_ACTIONS) {
                    r -= w;
                    if (r <= 0) {
                        this.auto = act;
                        this.autoStart = now;
                        this.autoUntil = now + dur;
                        return { act, t: 0 };
                    }
                }
            }
            return { act: ACT.IDLE, t: now / 1000 };
        }
    }

    function naturalBlink(T) {
        if ((T % 3.6) > 3.45) return true;
        const c = T % 11;
        return (c > 5.0 && c < 5.12) || (c > 5.26 && c < 5.38);
    }

    // Pose = which face frame + how the sprite moves this tick
    function computePose(act, t, T) {
        const pose = { frame: naturalBlink(T) ? 'blink' : 'open', dx: 0, dy: 0, headOff: 0, shear: 0 };
        const breath = Math.sin(T * 2.2) > 0.55 ? 1 : 0;
        switch (act) {
            case ACT.LOOK:
                pose.dx = Math.round(2.4 * Math.sin(t * 2.1));
                pose.shear = pose.dx * 0.012;
                pose.headOff = breath;
                break;
            case ACT.WAVE:
                pose.frame = 'happy';
                pose.dy = -Math.round(Math.abs(Math.sin(t * 5)));
                break;
            case ACT.HAPPY: {
                const s = Math.abs(Math.sin(t * 7));
                pose.frame = 'happy';
                pose.dy = -Math.round(s * 3);
                pose.headOff = s < 0.2 ? 1 : 0;
                break;
            }
            case ACT.LOVE:
                pose.frame = 'happy';
                pose.headOff = breath;
                pose.shear = Math.sin(t * 2) * 0.03;
                break;
            case ACT.EXCITED:
                pose.dy = -Math.round(Math.abs(Math.sin(t * 10)) * 3);
                break;
            case ACT.SLEEPY:
                pose.frame = 'blink';
                pose.headOff = Math.sin(T * 1.2) > 0 ? 1 : 0;
                pose.shear = 0.03;
                break;
            case ACT.THINK:
                pose.dx = -1;
                pose.shear = -0.02;
                break;
            case ACT.DANCE: {
                const ph = t * Math.PI * 3.2;
                pose.frame = Math.floor(t * 3.2) % 2 ? 'happy' : 'open';
                pose.shear = Math.sin(ph) * 0.07;
                pose.dy = -Math.round(Math.abs(Math.sin(ph)) * 2);
                break;
            }
            case ACT.COMFORT:
                // Grieve / Comfort: gentle empathetic droop & lean-in with calm steady breathing
                pose.dx = 2;
                pose.dy = 1;
                pose.shear = Math.sin(t * 1.3) * 0.025 - 0.02;
                pose.headOff = Math.sin(T * 1.4) > 0.4 ? 1 : 0;
                break;
            case ACT.PETTED:
                // Purring micro-bounce + happy wiggle when petted on head
                pose.frame = 'happy';
                pose.dy = -Math.round(Math.abs(Math.sin(t * 9.5)) * 2.4);
                pose.shear = Math.sin(t * 8.0) * 0.04;
                break;
            case ACT.DIZZY:
                // Swung around: rapid side-to-side wobble + tilt!
                pose.dx = Math.round(Math.sin(t * 14.0) * 5.0);
                pose.dy = -Math.round(Math.abs(Math.cos(t * 7.0)) * 2.0);
                pose.shear = Math.sin(t * 12.0) * 0.11;
                break;
            default:
                pose.headOff = breath;
        }
        return pose;
    }

    function drawCharacter(fb, bytes, bbox, pose) {
        const split = bbox.y + Math.round(bbox.h * 0.62);
        const bottom = bbox.y + bbox.h;
        for (let ty = 0; ty < 64; ty++) {
            let sy = ty - pose.dy;
            if (ty < split + pose.dy) sy -= pose.headOff;
            if (sy < 0 || sy >= 64) continue;
            const rowShift = Math.round((bottom - ty) * pose.shear);
            fb.blitRow(bytes, 16, sy, 128, pose.dx + rowShift, ty);
        }
    }

    function drawEffects(fb, act, t, T, bbox, pose) {
        const left = bbox.x, right = bbox.x + bbox.w, top = bbox.y;
        const clampX = (x) => Math.max(2, Math.min(125, x));
        const twinkle = (i) => (((T * 6) | 0) + i) % 2 === 0;

        switch (act) {
            case ACT.WAVE:
                // Let the character's own drawn pose shine (no synthetic waving hand overlay)
                drawSparkle(clampX(right + 5), top + 12, twinkle(0));
                break;
            case ACT.HAPPY:
                drawSparkle(fb, clampX(left - 6), top + 10, twinkle(0));
                drawSparkle(fb, clampX(right + 5), top + 16, twinkle(1));
                drawSparkle(fb, clampX(left - 3), top + Math.round(bbox.h * 0.6), twinkle(2));
                break;
            case ACT.LOVE:
                for (let i = 0; i < 3; i++) {
                    const p = (t * 14 + i * 13) % 40;
                    const y = Math.round(top + bbox.h * 0.6 - p);
                    const baseX = i % 2 ? right + 4 : left - 11;
                    const x = clampX(baseX + Math.round(Math.sin(t * 3 + i) * 2));
                    if (y > -6) drawPattern(fb, HEART, Math.min(120, x), y);
                }
                break;
            case ACT.EXCITED: {
                const bx = Math.min(117, right - 2), by = Math.max(0, top);
                drawBubble(fb, bx, by, 9, 12);
                fb.vline(bx + 4, by + 2, 5, 1);
                fb.px(bx + 4, by + 9, 1);
                drawSparkle(fb, clampX(left - 6), top + 14, twinkle(0));
                break;
            }
            case ACT.SLEEPY:
                for (let i = 0; i < 3; i++) {
                    const p = (t * 0.8 + i / 3) % 1;
                    const x = Math.min(122, right + Math.round(p * 8) - 2);
                    const y = Math.round(top + 14 - p * 16);
                    drawZ(fb, x, y, 2 + Math.round(p * 2));
                }
                break;
            case ACT.THINK: {
                const bx = Math.min(108, right - 2), by = Math.max(0, top - 1);
                fb.px(bx - 3, by + 15, 1);
                fb.fillCircle(bx - 1, by + 12, 1, 1);
                drawBubble(fb, bx, by, 19, 10);
                const dots = Math.floor(t * 2.5) % 4;
                for (let i = 0; i < dots; i++) fb.fillRect(bx + 4 + i * 4, by + 4, 2, 2, 1);
                break;
            }
            case ACT.DANCE:
                for (let i = 0; i < 2; i++) {
                    const p = (t * 0.9 + i * 0.5) % 1;
                    const x = clampX(i ? right + 3 : left - 9);
                    drawNote(fb, Math.min(121, x), Math.round(top + 22 - p * 20));
                }
                break;
            case ACT.COMFORT: {
                // Subtle warm pulsing heart beside the character (no synthetic paw overlay)
                const hx = Math.min(119, right + 3);
                const hy = top + 12 + Math.round(Math.sin(t * 2.4) * 1.5);
                drawPattern(fb, HEART, hx, hy);
                break;
            }
            case ACT.PETTED:
                for (let i = 0; i < 2; i++) {
                    const p = (t * 16 + i * 14) % 34;
                    const y = Math.round(top + bbox.h * 0.52 - p);
                    const x = clampX(i ? right + 3 : left - 10);
                    if (y > -6) drawPattern(fb, HEART, Math.min(120, x), y);
                }
                drawSparkle(clampX(left - 5), top + 10, twinkle(0));
                drawSparkle(clampX(right + 5), top + 14, twinkle(1));
                break;
            case ACT.DIZZY: {
                // Spinning stars orbiting above the chibi's head!
                const cxHead = bbox.x + Math.round(bbox.w * 0.5) + pose.dx;
                const cyHalo = Math.max(4, top - 3);
                for (let i = 0; i < 3; i++) {
                    const ang = t * 7.5 + (i * Math.PI * 2) / 3;
                    const sx = clampX(Math.round(cxHead + Math.cos(ang) * 18));
                    const sy = Math.max(2, Math.round(cyHalo + Math.sin(ang) * 3));
                    drawSparkle(sx, sy, i === 0 || twinkle(i));
                }
                break;
            }
            default:
                break;
        }
    }

    function drawFallbackFace(fb, cx, cy, frame) {
        const bw = 44, bh = 34, l = cx - bw / 2, tp = cy - bh / 2;
        fb.hline(l + 3, tp, bw - 6, 1); fb.hline(l + 3, tp + bh - 1, bw - 6, 1);
        fb.vline(l, tp + 3, bh - 6, 1); fb.vline(l + bw - 1, tp + 3, bh - 6, 1);
        fb.line(l, tp + 3, l + 3, tp, 1); fb.line(l + bw - 1, tp + 3, l + bw - 4, tp, 1);
        fb.line(l, tp + bh - 4, l + 3, tp + bh - 1, 1); fb.line(l + bw - 1, tp + bh - 4, l + bw - 4, tp + bh - 1, 1);
        [cx - 10, cx + 10].forEach((ex) => {
            if (frame === 'blink') fb.hline(ex - 4, cy - 3, 9, 1);
            else if (frame === 'happy') { fb.line(ex - 4, cy - 1, ex, cy - 5, 1); fb.line(ex, cy - 5, ex + 4, cy - 1, 1); }
            else fb.fillCircle(ex, cy - 3, 3, 1);
        });
        fb.line(cx - 3, cy + 6, cx, cy + 8, 1); fb.line(cx, cy + 8, cx + 3, cy + 6, 1);
    }

    // ========================================================
    // STAGE CONTROLLER (used by the Mochi Forge, ESP32 modal, and any WebView/mobile shell)
    // ========================================================

    class Mochi2DStage {
        constructor(canvas, opts = {}) {
            this.canvas = canvas;
            this.ctx = canvas ? canvas.getContext('2d') : null;
            this.fb = new OledFB(128, 64);
            this.brain = new MochiBrain();
            this.mochi = null;
            this.tint = 'white';
            this.viewMode = 'idle';
            this.qrObj = null;
            this.qrLabel = '@keychain';
            this.showEyeGuides = false;
            this.guide = { y: 0.5, dx: 0.14, r: 0.085 };
            this.fps = opts.fps || 20;
            this.rafId = null;
            this._lastDraw = 0;
            this.lastAct = ACT.IDLE;
        }

        loadMochi(mochi) {
            this.mochi = mochi || null;
            if (mochi) {
                this.guide = {
                    y: typeof mochi.eye_y === 'number' ? mochi.eye_y : 0.5,
                    dx: typeof mochi.eye_dx === 'number' ? mochi.eye_dx : 0.14,
                    r: typeof mochi.eye_r === 'number' ? mochi.eye_r : 0.085
                };
            }
            return Promise.resolve();
        }

        // Hold a mood (durMs=0) or play it for durMs then return to autonomous life
        setMood(moodId, durMs = 0) { this.brain.trigger(moodId, durMs); }
        trigger(moodId, durMs = 2600) { this.brain.trigger(moodId, durMs); }
        pet() {
            this.affection = (this.affection || 0) + 1;
            this.brain.trigger(ACT.PETTED, 2600);
            return { mood: ACT.PETTED, bond: this.affection };
        }
        petAt(oledX, oledY) {
            const bb = (this.mochi && this.mochi.char_bbox) || { x: 36, y: 8, w: 56, h: 50 };
            // Petting the lower heart/chest spot grieves & comforts with you; petting head gives head pats!
            if (oledY > bb.y + bb.h * 0.50) {
                this.comfortMe();
                return { mood: ACT.COMFORT, bond: this.affection || 0 };
            }
            return this.pet();
        }
        dizzy() {
            this.brain.trigger(ACT.DIZZY, 3200);
        }
        comfortMe() {
            this.brain.trigger(ACT.COMFORT, 5500);
        }
        getSpeech() {
            return PET_SPEECH[this.lastAct] || PET_SPEECH[0];
        }
        setAutonomous(on) { this.brain.autonomous = !!on; }
        setTint(tint) { this.tint = TINTS[tint] ? tint : 'white'; }

        setViewMode(mode, qrObj = null, qrLabel = null) {
            const next = mode === 'qr' ? 'qr' : 'idle';
            if (next === 'qr' && this.viewMode !== 'qr') {
                this._qrEnteredAt = performance.now();
            }
            this.viewMode = next;
            if (qrObj) this.qrObj = qrObj;
            if (qrLabel) this.qrLabel = qrLabel;
        }

        setEyeGuides(show, eyeY, eyeDx, eyeR) {
            this.showEyeGuides = !!show;
            if (typeof eyeY === 'number') this.guide.y = eyeY;
            if (typeof eyeDx === 'number') this.guide.dx = eyeDx;
            if (typeof eyeR === 'number') this.guide.r = eyeR;
        }

        renderNow(now = performance.now()) {
            if (!this.ctx) return;
            const fb = this.fb;
            const scale = this.canvas.width / 128;
            const T = now / 1000;
            const { act, t } = this.brain.current(now);
            this.lastAct = act;
            const frames = getFrames(this.mochi);
            fb.clear();

            if (this.viewMode === 'qr') {
                this._renderQr(fb, frames, act, t, T);
                fb.present(this.ctx, scale, this.tint);
                const caption = String(this.qrLabel || (this.mochi && this.mochi.name) || '@keychain').slice(0, 10);
                this.ctx.fillStyle = this.tint === 'white' ? '#ffffff' : (this.tint === 'ice' ? '#d8f3ff' : '#45d6ff');
                this.ctx.font = `bold ${Math.round(7 * scale)}px monospace`;
                this.ctx.textAlign = 'left';
                this.ctx.textBaseline = 'alphabetic';
                this.ctx.fillText(caption, 2 * scale, 62 * scale);
                return;
            }

            const pose = computePose(act, t, T);
            if (frames && frames.valid) {
                const bbox = (this.mochi && this.mochi.char_bbox) || { x: 32, y: 1, w: 64, h: 63 };
                const activeBytes = pickActiveBitmap(frames, act, t, T, pose);
                drawCharacter(fb, activeBytes, bbox, pose);
                drawEffects(fb, act, t, T, bbox, pose);
            } else {
                drawFallbackFace(fb, 64, 30 + pose.dy, pose.frame);
            }
            fb.present(this.ctx, scale, this.tint);
        }

        _renderQr(fb, frames, act, t, T) {
            const qr = this.qrObj;
            const n = qr ? qr.size : 25;
            const s = n <= 30 ? 2 : 1;
            const quiet = 3;
            const box = n * s + quiet * 2;
            const sx = Math.max(64, 128 - box);
            const sy = Math.max(0, Math.floor((64 - box) / 2));

            // Smooth "peeping out from behind the QR code" animation!
            const sinceEnter = this._qrEnteredAt ? (performance.now() - this._qrEnteredAt) / 1000 : 10;
            const introSlide = Math.min(1, sinceEnter / 0.55); // slides out from behind QR on activation
            const easedIntro = 1 - Math.pow(1 - introSlide, 3);
            // Periodic curious peek back behind QR edge and pop back out
            const cyc = T % 6.8;
            let peekFactor = 1.0;
            if (cyc > 4.8 && cyc < 5.4) peekFactor = 1.0 - ((cyc - 4.8) / 0.6) * 0.55;
            else if (cyc >= 5.4 && cyc < 6.0) peekFactor = 0.45 + ((cyc - 5.4) / 0.6) * 0.55;

            const visibleRatio = easedIntro * peekFactor;
            // Anchor right side of chibi tucked behind sx (QR left edge) and slide left to peep out!
            const peepX = Math.round(sx - 6 - 44 * visibleRatio);
            const dy = Math.round(Math.sin(T * 3.0) * 1.3);
            const blink = naturalBlink(T) || act === ACT.SLEEPY;

            // Draw chibi behind the QR (clipped strictly to x < sx so QR stays 100% scannable)
            if (frames && frames.miniValid) {
                const bytes = (blink && frames.miniBlink) ? frames.miniBlink : frames.miniOpen;
                for (let y = 0; y < 50; y++) {
                    const ty = 4 + y + dy;
                    if (ty < 0 || ty >= 54) continue;
                    const off = y * 7;
                    for (let x = 0; x < 56; x++) {
                        const dx = peepX + x;
                        if (dx < 0 || dx >= sx) continue;
                        if (bytes[off + (x >> 3)] & (0x80 >> (x & 7))) fb.px(dx, ty, 1);
                    }
                }
            } else {
                drawFallbackFace(fb, Math.min(sx - 14, peepX + 26), 27 + dy, blink ? 'blink' : 'open');
            }

            // Cute tiny chibi paws gripping the left edge of the QR code!
            if (visibleRatio > 0.35) {
                fb.fillCircle(sx - 2, 22 + dy, 2, 1);
                fb.fillCircle(sx - 2, 36 + dy, 2, 1);
            }

            // Clear caption strip so label stays crisp
            fb.fillRect(0, 54, sx, 10, 0);

            // Draw crisp unobstructed QR code ON TOP of the peeping chibi
            if (!qr) return;
            fb.fillRect(sx, sy, box, box, 1);
            for (let y = 0; y < n; y++) {
                for (let x = 0; x < n; x++) {
                    if (qr.isDark(x, y)) fb.fillRect(sx + quiet + x * s, sy + quiet + y * s, s, s, 0);
                }
            }
        }

        start() {
            this.stop();
            const interval = 1000 / this.fps;
            const tick = (now) => {
                this.rafId = requestAnimationFrame(tick);
                if (document.hidden) return;
                if (now - this._lastDraw < interval) return;
                this._lastDraw = now;
                this.renderNow(now);
            };
            this.rafId = requestAnimationFrame(tick);
        }

        stop() {
            if (this.rafId) {
                cancelAnimationFrame(this.rafId);
                this.rafId = null;
            }
        }
    }

    // Backward-compatible one-shot render helpers (each canvas gets its own cached stage)
    const _stageCache = new WeakMap();
    function _stageFor(canvas) {
        let st = _stageCache.get(canvas);
        if (!st) {
            st = new Mochi2DStage(canvas);
            _stageCache.set(canvas, st);
        }
        return st;
    }

    function renderOledIdle(canvas, mochi, timeMs, moodId = 0, tint = 'white') {
        if (!canvas) return;
        const st = _stageFor(canvas);
        if (st.mochi !== mochi) st.loadMochi(mochi);
        st.setTint(tint);
        st.setViewMode('idle');
        if (moodId > 0 && st.brain.forced !== moodId) st.setMood(moodId, 0);
        st.renderNow();
    }

    function renderOledWithQR(canvas, mochi, qrObj, labelText, timeMs, moodId = 0, tint = 'white') {
        if (!canvas) return;
        const st = _stageFor(canvas);
        if (st.mochi !== mochi) st.loadMochi(mochi);
        st.setTint(tint);
        st.setViewMode('qr', qrObj, labelText);
        if (moodId > 0 && st.brain.forced !== moodId) st.setMood(moodId, 0);
        st.renderNow();
    }

    global.MochiEngine = {
        VERSION: 3,
        MOODS,
        ACT,
        PET_SPEECH,
        OledFB,
        MochiBrain,
        Mochi2DStage,
        computePose,
        renderOledIdle,
        renderOledWithQR
    };
})(typeof window !== 'undefined' ? window : globalThis);
