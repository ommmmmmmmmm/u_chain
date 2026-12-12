// 3D SDF-Raymarched PBR GLSL Dasai Mochi Engine + 8-Mood 128x64 ESP32 OLED Simulator

(function (global) {
    'use strict';

    const TRAIT_LABELS = {
        top: ['Racing Fin', 'Cat Ears', 'Bunny Ears', 'Bear Ears', 'Devil Horns', 'Cyber Antenna', 'Angel Halo', 'Royal Crown'],
        visor: ['Classic JDM', 'Cyber Angular', 'Kawaii Wide', 'Mecha Split'],
        eyes: ['Kawaii Sparkle', 'Cyber Neon', 'Sharp Anime', 'Starlight', 'Cozy Dreamy', 'Pixel Retro'],
        emblem: ['Blush Cheeks', 'Racing Stripe', 'Visor Scanline', 'Cat Whiskers', 'Bolt Crest', 'Star Emblem'],
        aura: ['Sparkles', 'Hearts', 'Lightning', 'Music Notes', 'Stars', 'Drift Flames']
    };

    const MOODS = [
        { id: 0, key: 'idle',      label: '😌 IDLE' },
        { id: 1, key: 'happy',     label: '😊 HAPPY' },
        { id: 2, key: 'love',      label: '😍 LOVE' },
        { id: 3, key: 'excited',   label: '🤩 EXCITED' },
        { id: 4, key: 'cool',      label: '😎 COOL' },
        { id: 5, key: 'sleepy',    label: '😴 SLEEPY' },
        { id: 6, key: 'surprised', label: '😲 SURPRISED' },
        { id: 7, key: 'fire',      label: '🔥 FIRE' }
    ];

    function defaultMochi(name = 'MOCHI') {
        return {
            name: String(name || 'MOCHI').slice(0, 12).toUpperCase(),
            seed: '7A3F',
            helmet_primary: '#e60012',
            helmet_secondary: '#1d2230',
            visor_glow: '#00f0ff',
            top_style: 1,
            visor_style: 0,
            eye_style: 0,
            emblem: 0,
            aura: 0,
            shader: { rim: 1.25, gloss: 1.0, visorBloom: 1.15 }
        };
    }

    function toSerialCommand(mochi) {
        const m = mochi || defaultMochi();
        const safeName = String(m.name || 'MOCHI').replace(/[|\r\n]+/g, ' ').trim().slice(0, 12).toUpperCase() || 'MOCHI';
        return `SET_MOCHI|${safeName}|${m.top_style|0}|${m.visor_style|0}|${m.eye_style|0}|${m.emblem|0}|${m.aura|0}|${m.seed || '7A3F'}`;
    }

    function hexToRgbNorm(hex) {
        const clean = String(hex || '#e60012').replace('#', '');
        const n = parseInt(clean.length === 6 ? clean : 'e60012', 16);
        return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
    }

    // ========================================================
    // REAL-TIME 3D SDF RAYMARCHED PBR DASAI MOCHI GLSL SHADER
    // ========================================================

    const VERT_SRC = `
        attribute vec2 a_pos;
        varying vec2 v_uv;
        void main() {
            v_uv = a_pos;
            gl_Position = vec4(a_pos, 0.0, 1.0);
        }
    `;

    const FRAG_SRC = `
        precision highp float;
        varying vec2 v_uv;

        uniform float u_time;
        uniform vec2 u_pointer;
        uniform vec3 u_primary;
        uniform vec3 u_secondary;
        uniform vec3 u_glow;
        uniform float u_topStyle;
        uniform float u_visorStyle;
        uniform float u_eyeStyle;
        uniform float u_emblem;
        uniform float u_mood;
        uniform float u_rim;
        uniform float u_gloss;
        uniform float u_bloom;

        mat2 rot2(float a) {
            float c = cos(a), s = sin(a);
            return mat2(c, -s, s, c);
        }

        float smin(float a, float b, float k) {
            float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
            return mix(b, a, h) - k * h * (1.0 - h);
        }

        float sdSphere(vec3 p, float r) {
            return length(p) - r;
        }

        float sdEllipsoid(vec3 p, vec3 r) {
            float k0 = length(p / r);
            float k1 = length(p / (r * r));
            return k0 * (k0 - 1.0) / k1;
        }

        float sdRoundBox(vec3 p, vec3 b, float r) {
            vec3 q = abs(p) - b;
            return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
        }

        float sdCapsule(vec3 p, vec3 a, vec3 b, float r) {
            vec3 pa = p - a, ba = b - a;
            float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
            return length(pa - ba * h) - r;
        }

        float sdTorus(vec3 p, vec2 t) {
            vec2 q = vec2(length(p.xz) - t.x, p.y);
            return length(q) - t.y;
        }

        float sdRoundCone(vec3 p, vec3 a, vec3 b, float r1, float r2) {
            vec3 ba = b - a;
            float l2 = dot(ba, ba);
            float rr = r1 - r2;
            float a2 = l2 - rr * rr;
            float il2 = 1.0 / l2;
            vec3 pa = p - a;
            float y = dot(pa, ba);
            float z = y - l2;
            vec3 w = pa * l2 - ba * y;
            float x2 = dot(w, w);
            float y2 = y * y * l2;
            float z2 = z * z * l2;
            float k = sign(rr) * rr * rr * x2;
            if (sign(z) * a2 * z2 > k) return sqrt(x2 + z2) * il2 - r2;
            if (sign(y) * a2 * y2 < k) return sqrt(x2 + y2) * il2 - r1;
            return (sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
        }

        // Returns vec2(distance, materialId)
        // mat 1 = Helmet Primary, mat 2 = Secondary Trim/Headgear, mat 3 = Glossy Glass Visor, mat 4 = Emissive Accent
        vec2 mapScene(vec3 p) {
            // Subtle breathing & playful emotion bounce
            float moodIdx = floor(u_mood + 0.5);
            float bounceAmp = (moodIdx == 3.0 || moodIdx == 7.0) ? 0.075 : 0.032;
            float bounceFreq = (moodIdx == 3.0 || moodIdx == 7.0) ? 6.5 : 2.5;
            p.y -= sin(u_time * bounceFreq) * bounceAmp;

            // Interactive head rotation toward mouse + gentle idle sway
            float yaw = u_pointer.x * 0.42 + sin(u_time * 1.1) * 0.14;
            float pitch = -u_pointer.y * 0.25 + cos(u_time * 1.4) * 0.05;
            p.xz = rot2(yaw) * p.xz;
            p.yz = rot2(pitch) * p.yz;

            // 1. Iconic Dasai Mochi Helmet Shell (cute chibi rounded JDM racing helmet)
            float helmet = sdEllipsoid(p, vec3(0.92, 0.80, 0.86));
            // Slight flat-bottom chin contour + cute cheek fullness
            float chinCut = p.y + 0.66 - 0.08 * cos(p.x * 2.4);
            helmet = max(helmet, -chinCut);
            // Smooth bevel back into plushness
            helmet = smin(helmet, sdEllipsoid(p - vec3(0.0, -0.14, 0.04), vec3(0.90, 0.56, 0.82)), 0.12);

            // Chin bar / lower rim lip
            float chinBar = sdRoundBox(p - vec3(0.0, -0.52, 0.52), vec3(0.46, 0.09, 0.22), 0.07);
            helmet = smin(helmet, chinBar, 0.08);

            vec2 res = vec2(helmet, 1.0);

            // 2. Side Ear-Pod Housings (Dasai Mochi signature side caps)
            vec3 sp = vec3(abs(p.x), p.y, p.z);
            float pod = sdEllipsoid(sp - vec3(0.91, -0.06, -0.02), vec3(0.14, 0.27, 0.27));
            float podRing = sdTorus((sp - vec3(0.97, -0.06, -0.02)).yxz, vec2(0.16, 0.03));
            if (pod < res.x) res = vec2(pod, 2.0);
            if (podRing < res.x) res = vec2(podRing, 4.0);

            // 3. Recessed Curved Glossy OLED Visor Face
            vec3 vp = p - vec3(0.0, 0.02, 0.44);
            float vStyle = floor(u_visorStyle + 0.5);
            vec3 vBox = vec3(0.56, 0.34, 0.36);
            float vRad = 0.15;
            if (vStyle == 1.0) { vBox = vec3(0.60, 0.26, 0.38); vRad = 0.06; }       // Cyber Angular
            else if (vStyle == 2.0) { vBox = vec3(0.60, 0.39, 0.36); vRad = 0.20; }  // Kawaii Wide
            else if (vStyle == 3.0) { vBox = vec3(0.58, 0.32, 0.36); vRad = 0.10; }  // Mecha Split

            float visorCavity = sdRoundBox(vp, vBox, vRad);
            // Carve subtle recess into helmet shell
            if (res.y == 1.0) {
                res.x = max(res.x, -(visorCavity - 0.035));
            }
            // Curved glossy glass visor sitting neatly inside cavity
            float visorGlass = max(sdEllipsoid(p - vec3(0.0, 0.01, 0.06), vec3(0.89, 0.77, 0.85)), visorCavity);
            if (visorGlass < res.x) res = vec2(visorGlass, 3.0);

            // 4. Character-Inspired 3D Sculpted Top Headgear (0..7)
            float top = floor(u_topStyle + 0.5);
            vec3 tp = vec3(abs(p.x), p.y, p.z);
            if (top == 0.0) {
                // Racing Aero Fin / Spoiler
                float fin = sdRoundBox(p - vec3(0.0, 0.78, -0.14), vec3(0.055, 0.17, 0.48), 0.04);
                float wing = sdRoundBox(p - vec3(0.0, 0.62, -0.78), vec3(0.54, 0.045, 0.15), 0.03);
                float d0 = min(fin, wing);
                if (d0 < res.x) res = vec2(d0, 2.0);
            } else if (top == 1.0) {
                // Sculpted Cat Ears
                float ear = sdRoundCone(tp, vec3(0.46, 0.64, -0.02), vec3(0.62, 1.14, -0.08), 0.20, 0.055);
                float inner = sdRoundCone(tp, vec3(0.47, 0.68, 0.08), vec3(0.59, 1.02, 0.02), 0.10, 0.03);
                if (ear < res.x) res = vec2(ear, 2.0);
                if (inner < res.x) res = vec2(inner, 4.0);
            } else if (top == 2.0) {
                // Tall Playful Bunny Ears
                float ear = sdCapsule(tp, vec3(0.36, 0.68, -0.04), vec3(0.48, 1.32, -0.10), 0.15);
                if (ear < res.x) res = vec2(ear, 2.0);
            } else if (top == 3.0) {
                // Chunky Round Bear Ears
                float ear = sdSphere(tp - vec3(0.58, 0.72, -0.04), 0.24);
                float earIn = sdSphere(tp - vec3(0.58, 0.72, 0.09), 0.14);
                if (ear < res.x) res = vec2(ear, 2.0);
                if (earIn < res.x) res = vec2(earIn, 4.0);
            } else if (top == 4.0) {
                // Swept Devil / Oni Horns
                vec3 hp = tp - vec3(0.42, 0.66, 0.02);
                hp.xy = rot2(-0.35) * hp.xy;
                float horn = sdRoundCone(hp, vec3(0.0, 0.0, 0.0), vec3(0.16, 0.48, -0.18), 0.14, 0.03);
                if (horn < res.x) res = vec2(horn, 4.0);
            } else if (top == 5.0) {
                // Cyber Antenna + Glowing Orb
                float stem = sdCapsule(p, vec3(0.0, 0.74, -0.05), vec3(0.0, 1.18, -0.10), 0.042);
                float orb = sdSphere(p - vec3(0.0, 1.24, -0.10), 0.11);
                if (stem < res.x) res = vec2(stem, 2.0);
                if (orb < res.x) res = vec2(orb, 4.0);
            } else if (top == 6.0) {
                // Floating Glowing Angel Halo
                vec3 hp = p - vec3(0.0, 1.06 + sin(u_time * 3.0) * 0.04, -0.02);
                float halo = sdTorus(hp, vec2(0.46, 0.055));
                if (halo < res.x) res = vec2(halo, 4.0);
            } else {
                // Royal Mini Crown
                float band = sdTorus(p - vec3(0.0, 0.79, 0.0), vec2(0.30, 0.065));
                float spikeC = sdRoundCone(p, vec3(0.0, 0.80, 0.24), vec3(0.0, 1.08, 0.26), 0.075, 0.025);
                float spikeS = sdRoundCone(tp, vec3(0.24, 0.80, 0.12), vec3(0.30, 1.03, 0.14), 0.07, 0.025);
                float cr = min(band, min(spikeC, spikeS));
                if (cr < res.x) res = vec2(cr, 4.0);
            }

            return res;
        }

        vec3 calcNormal(vec3 p) {
            const float e = 0.0025;
            vec2 h = vec2(1.0, -1.0) * 0.5773 * e;
            return normalize(
                h.xyy * mapScene(p + h.xyy).x +
                h.yyx * mapScene(p + h.yyx).x +
                h.yxy * mapScene(p + h.yxy).x +
                h.xxx * mapScene(p + h.xxx).x
            );
        }

        float calcAO(vec3 pos, vec3 nor) {
            float occ = 0.0;
            float sca = 1.0;
            for (int i = 0; i < 5; i++) {
                float h = 0.02 + 0.11 * float(i) / 4.0;
                float d = mapScene(pos + h * nor).x;
                occ += (h - d) * sca;
                sca *= 0.78;
            }
            return clamp(1.0 - 2.4 * occ, 0.15, 1.0);
        }

        // 2D SDF helpers for glowing OLED visor expressions
        float sd2Box(vec2 p, vec2 b, float r) {
            vec2 q = abs(p) - b;
            return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
        }

        float sd2Seg(vec2 p, vec2 a, vec2 b) {
            vec2 pa = p - a, ba = b - a;
            float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
            return length(pa - ba * h);
        }

        float sd2Heart(vec2 p) {
            p.x = abs(p.x);
            p.y += 0.08;
            if (p.y + p.x > 0.16) return sqrt(dot(p - vec2(0.04, 0.12), p - vec2(0.04, 0.12))) - 0.06;
            float d1 = length(p - vec2(0.075, 0.075)) - 0.075;
            float d2 = sd2Seg(p, vec2(0.0, -0.05), vec2(0.11, 0.05)) - 0.035;
            return min(d1, d2);
        }

        // Renders glowing OLED eyes, mouth, and cheek marks directly onto the curved visor!
        vec3 evalVisorOLED(vec3 pHit) {
            // Undo head rotation to get local visor coordinates
            float moodIdx = floor(u_mood + 0.5);
            float bounceAmp = (moodIdx == 3.0 || moodIdx == 7.0) ? 0.075 : 0.032;
            float bounceFreq = (moodIdx == 3.0 || moodIdx == 7.0) ? 6.5 : 2.5;
            vec3 lp = pHit;
            lp.y -= sin(u_time * bounceFreq) * bounceAmp;
            float yaw = u_pointer.x * 0.42 + sin(u_time * 1.1) * 0.14;
            float pitch = -u_pointer.y * 0.25 + cos(u_time * 1.4) * 0.05;
            lp.xz = rot2(yaw) * lp.xz;
            lp.yz = rot2(pitch) * lp.yz;

            vec2 uv = lp.xy - vec2(0.0, 0.02);
            // Subtle eye look drift in idle mode
            float lookX = (moodIdx == 0.0) ? sin(u_time * 0.9) * 0.045 : 0.0;
            uv.x -= lookX;

            // Periodic double-blink in idle mode
            float blinkT = mod(u_time, 3.8);
            bool isBlink = (moodIdx == 0.0) && (blinkT > 3.60);

            vec2 ep = vec2(abs(uv.x) - 0.22, uv.y - 0.03);
            float dEye = 1.0;
            float dMouth = 1.0;
            float dExtra = 1.0;

            if (moodIdx == 1.0) {
                // HAPPY: joyful ^ ^ arcs + big happy smile
                dEye = min(sd2Seg(ep, vec2(-0.10, -0.02), vec2(0.0, 0.07)),
                           sd2Seg(ep, vec2(0.0, 0.07), vec2(0.10, -0.02))) - 0.026;
                vec2 mp = uv - vec2(0.0, -0.13);
                dMouth = abs(length(mp - vec2(0.0, 0.06)) - 0.10) - 0.018;
                if (mp.y > 0.01) dMouth = 1.0;
            } else if (moodIdx == 2.0) {
                // LOVE: pulsing hearts in eyes!
                float pulse = 1.0 + 0.12 * sin(u_time * 8.0);
                dEye = sd2Heart(ep / pulse) * pulse;
                vec2 mp = uv - vec2(0.0, -0.15);
                dMouth = sd2Seg(vec2(abs(mp.x), mp.y), vec2(0.0, 0.01), vec2(0.06, -0.02)) - 0.018;
            } else if (moodIdx == 3.0) {
                // EXCITED: bright star eyes + open hype mouth
                float s1 = sd2Seg(ep, vec2(-0.10, 0.0), vec2(0.10, 0.0)) - 0.022;
                float s2 = sd2Seg(ep, vec2(0.0, -0.10), vec2(0.0, 0.10)) - 0.022;
                float s3 = sd2Seg(ep, vec2(-0.07, -0.07), vec2(0.07, 0.07)) - 0.016;
                float s4 = sd2Seg(ep, vec2(-0.07, 0.07), vec2(0.07, -0.07)) - 0.016;
                dEye = min(min(s1, s2), min(s3, s4));
                dMouth = abs(sd2Box(uv - vec2(0.0, -0.15), vec2(0.09, 0.055), 0.03)) - 0.014;
            } else if (moodIdx == 4.0) {
                // COOL: sleek glowing cyber shades bar + smirk
                dEye = sd2Box(vec2(uv.x, uv.y - 0.04), vec2(0.36, 0.065), 0.025);
                dMouth = sd2Seg(uv - vec2(0.02, -0.15), vec2(-0.08, -0.01), vec2(0.09, 0.025)) - 0.018;
            } else if (moodIdx == 5.0) {
                // SLEEPY: cozy droopy half-closed lids + tiny peaceful mouth
                dEye = sd2Box(ep - vec2(0.0, -0.02), vec2(0.095, 0.015), 0.008);
                dMouth = length(uv - vec2(0.0, -0.15)) - 0.026;
            } else if (moodIdx == 6.0) {
                // SURPRISED: wide glowing O O eyes + :o mouth
                dEye = abs(length(ep) - 0.095) - 0.024;
                dMouth = abs(length(uv - vec2(0.0, -0.15)) - 0.048) - 0.016;
            } else if (moodIdx == 7.0) {
                // FIRE / HYPE: fierce slanted anime glowing eyes
                vec2 fp = ep;
                fp = rot2(-0.32) * fp;
                dEye = sd2Box(fp, vec2(0.11, 0.042), 0.018);
                dMouth = sd2Seg(vec2(abs(uv.x), uv.y + 0.15), vec2(0.0, 0.015), vec2(0.10, -0.015)) - 0.018;
            } else {
                // IDLE: Character-inspired signature Eye Style (0..5)
                float eStyle = floor(u_eyeStyle + 0.5);
                if (isBlink) {
                    dEye = sd2Box(ep, vec2(0.10, 0.015), 0.008);
                } else if (eStyle == 0.0) {
                    // Kawaii Sparkle
                    dEye = sd2Box(ep, vec2(0.065, 0.095), 0.045);
                    float spark = length(ep - vec2(-0.03, 0.04)) - 0.026;
                    dEye = max(dEye, -spark);
                } else if (eStyle == 1.0) {
                    // Cyber Neon Bars
                    dEye = sd2Box(ep, vec2(0.105, 0.045), 0.018);
                } else if (eStyle == 2.0) {
                    // Sharp Anime Slanted
                    vec2 sp2 = rot2(-0.24) * ep;
                    dEye = sd2Box(sp2, vec2(0.105, 0.05), 0.02);
                } else if (eStyle == 3.0) {
                    // Starlight
                    float s1 = sd2Seg(ep, vec2(-0.09, 0.0), vec2(0.09, 0.0)) - 0.022;
                    float s2 = sd2Seg(ep, vec2(0.0, -0.09), vec2(0.0, 0.09)) - 0.022;
                    dEye = min(s1, s2);
                } else if (eStyle == 4.0) {
                    // Cozy Dreamy Ovals
                    dEye = length(ep * vec2(1.0, 0.72)) - 0.085;
                } else {
                    // Pixel Retro blocks
                    dEye = sd2Box(ep, vec2(0.075, 0.075), 0.006);
                }
                // Subtle cute mouth
                vec2 mp = uv - vec2(0.0, -0.15);
                dMouth = sd2Seg(vec2(abs(mp.x), mp.y), vec2(0.0, 0.015), vec2(0.055, -0.01)) - 0.015;
            }

            // Subtle cheek emblem inside visor
            float emb = floor(u_emblem + 0.5);
            if (emb == 0.0 || moodIdx == 1.0 || moodIdx == 2.0) {
                dExtra = sd2Box(vec2(abs(uv.x) - 0.34, uv.y + 0.09), vec2(0.045, 0.014), 0.008);
            } else if (emb == 3.0) {
                vec2 wp = vec2(abs(uv.x) - 0.36, uv.y + 0.06);
                dExtra = min(sd2Seg(wp, vec2(-0.04, 0.02), vec2(0.05, 0.03)),
                             sd2Seg(wp, vec2(-0.04, -0.02), vec2(0.05, -0.03))) - 0.008;
            }

            // Crisp neon core + lush OLED bloom halo
            vec3 eyeCol = (moodIdx == 2.0) ? vec3(1.0, 0.22, 0.55)
                        : ((moodIdx == 7.0) ? vec3(1.0, 0.35, 0.05) : u_glow);

            float eyeCore = smoothstep(0.012, -0.004, dEye);
            float eyeBloom = exp(-max(dEye, 0.0) * 14.0) * 0.75 * u_bloom;
            float mouthCore = smoothstep(0.010, -0.004, dMouth);
            float mouthBloom = exp(-max(dMouth, 0.0) * 18.0) * 0.45 * u_bloom;
            float extraCore = smoothstep(0.010, -0.004, dExtra) * 0.65;

            // Subtle OLED scanline micro-texture inside visor
            float scanline = 0.88 + 0.12 * sin(uv.y * 190.0);

            vec3 face = (eyeCol * (eyeCore * 1.4 + eyeBloom)
                       + mix(eyeCol, vec3(1.0), 0.45) * (mouthCore * 1.1 + mouthBloom)
                       + vec3(1.0, 0.35, 0.6) * extraCore) * scanline;
            return face;
        }

        void main() {
            vec2 uv = v_uv;

            // Camera setup
            vec3 ro = vec3(0.0, 0.14, 3.05);
            vec3 rd = normalize(vec3(uv * 0.88, -1.65));

            // Studio backdrop with volumetric character glow & floating bokeh orbs
            float bgR = length(uv - vec2(0.0, 0.05));
            vec3 col = mix(vec3(0.07, 0.075, 0.11), vec3(0.015, 0.016, 0.025), smoothstep(0.0, 1.15, bgR));
            col += u_glow * exp(-bgR * 2.5) * 0.20;
            col += u_primary * exp(-length(uv - vec2(-0.35, -0.3)) * 2.8) * 0.12;

            // Floating glowing aura orbs in background
            for (int i = 0; i < 6; i++) {
                float fi = float(i);
                float a = u_time * (0.45 + fi * 0.07) + fi * 1.08;
                vec2 op = vec2(cos(a) * (0.68 + 0.08 * sin(fi * 2.1)),
                               sin(a * 1.25) * 0.58 + 0.08);
                float od = length(uv - op);
                col += mix(u_glow, vec3(1.0), 0.35) * exp(-od * 16.0) * (0.35 + 0.25 * sin(u_time * 3.0 + fi));
            }

            // Soft studio contact shadow underneath Mochi
            vec2 shUv = (uv - vec2(0.0, -0.76)) * vec2(1.15, 4.4);
            float floorShadow = exp(-dot(shUv, shUv) * 3.8);
            col *= (1.0 - floorShadow * 0.65);

            // Raymarch 3D Dasai Mochi SDF
            float t = 0.0;
            float matId = -1.0;
            for (int i = 0; i < 64; i++) {
                vec3 p = ro + rd * t;
                vec2 h = mapScene(p);
                if (h.x < 0.0025) {
                    matId = h.y;
                    break;
                }
                t += h.x * 0.88;
                if (t > 6.5) break;
            }

            if (matId > 0.0) {
                vec3 pos = ro + rd * t;
                vec3 N = calcNormal(pos);
                vec3 V = -rd;
                float ao = calcAO(pos, N);

                vec3 keyL = normalize(vec3(1.1 + u_pointer.x * 0.7, 1.35 - u_pointer.y * 0.5, 1.4));
                vec3 fillL = normalize(vec3(-1.2, -0.4, 0.8));

                float diffKey = max(dot(N, keyL), 0.0);
                float wrapKey = clamp(dot(N, keyL) * 0.55 + 0.45, 0.0, 1.0);
                float diffFill = clamp(dot(N, fillL) * 0.5 + 0.5, 0.0, 1.0);

                vec3 H = normalize(keyL + V);
                float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.0);

                // Fake studio softbox environment reflection
                vec3 R = reflect(-V, N);
                float softbox = smoothstep(0.62, 0.92, dot(R, normalize(vec3(0.45, 0.72, 0.52))));
                float horizonRefl = smoothstep(-0.1, 0.4, R.y) * 0.16;

                vec3 surf = vec3(0.0);

                if (matId < 1.5) {
                    // Material 1: Satin-Gloss Painted Dasai Helmet Shell (Primary Color + optional Racing Stripe)
                    vec3 baseCol = u_primary;
                    if (floor(u_emblem + 0.5) == 1.0 && abs(pos.x) < 0.13 && pos.y > 0.25) {
                        baseCol = mix(u_primary, u_secondary, 0.85);
                    }
                    float spec = pow(max(dot(N, H), 0.0), 42.0) * 0.55 * u_gloss;
                    surf = baseCol * (0.24 + 0.82 * wrapKey) * ao
                         + baseCol * vec3(0.35, 0.48, 0.75) * diffFill * 0.22 * ao
                         + vec3(1.0, 0.98, 0.96) * (spec + softbox * 0.34 * u_gloss)
                         + u_glow * fresnel * 0.75 * u_rim;
                } else if (matId < 2.5) {
                    // Material 2: Matte-Satin Secondary Trim / Ears / Side Pods
                    float spec = pow(max(dot(N, H), 0.0), 28.0) * 0.35 * u_gloss;
                    surf = u_secondary * (0.22 + 0.78 * wrapKey) * ao
                         + vec3(0.95, 0.97, 1.0) * (spec + horizonRefl * u_gloss)
                         + u_glow * fresnel * 0.55 * u_rim;
                } else if (matId < 3.5) {
                    // Material 3: Curved Glossy Black Obsidian OLED Visor Glass!
                    vec3 glassBase = vec3(0.025, 0.03, 0.045);
                    float glassSpec = pow(max(dot(N, H), 0.0), 96.0) * 1.15 * u_gloss;
                    vec3 refl = vec3(0.85, 0.92, 1.0) * (softbox * 0.55 + fresnel * 0.42 + horizonRefl) * u_gloss;
                    vec3 oledFace = evalVisorOLED(pos);
                    surf = glassBase + refl + vec3(1.0) * glassSpec + oledFace;
                } else {
                    // Material 4: Emissive Accent / Halo / Crown / Horns / Side Ring
                    float spec = pow(max(dot(N, H), 0.0), 48.0) * 0.5 * u_gloss;
                    surf = u_glow * (0.85 + 0.45 * diffKey) + vec3(1.0) * spec + u_glow * fresnel * 0.6 * u_rim;
                }

                // Filmic tone mapping
                surf = surf / (surf + vec3(0.24)) * 1.22;
                col = surf;
            }

            gl_FragColor = vec4(col, 1.0);
        }
    `;

    class MochiWebGLStage {
        constructor(canvas) {
            this.canvas = canvas;
            this.gl = canvas ? (canvas.getContext('webgl', { alpha: false, antialias: true }) || canvas.getContext('experimental-webgl')) : null;
            this.program = null;
            this.mochi = defaultMochi();
            this.moodId = 0;
            this.pointer = [0.12, -0.08];
            this.rafId = null;
            this.startTime = performance.now();

            if (this.gl) {
                this.initGL();
                this.bindPointer();
            }
        }

        initGL() {
            const gl = this.gl;
            const compile = (type, src) => {
                const s = gl.createShader(type);
                gl.shaderSource(s, src);
                gl.compileShader(s);
                if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
                    console.error('Dasai Mochi GLSL error:', gl.getShaderInfoLog(s));
                    return null;
                }
                return s;
            };
            const vs = compile(gl.VERTEX_SHADER, VERT_SRC);
            const fs = compile(gl.FRAGMENT_SHADER, FRAG_SRC);
            if (!vs || !fs) return;

            const prog = gl.createProgram();
            gl.attachShader(prog, vs);
            gl.attachShader(prog, fs);
            gl.linkProgram(prog);
            if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
                console.error('Dasai Mochi link error:', gl.getProgramInfoLog(prog));
                return;
            }
            this.program = prog;

            const buf = gl.createBuffer();
            gl.bindBuffer(gl.ARRAY_BUFFER, buf);
            gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
            const loc = gl.getAttribLocation(prog, 'a_pos');
            gl.enableVertexAttribArray(loc);
            gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

            this.u = {
                time: gl.getUniformLocation(prog, 'u_time'),
                pointer: gl.getUniformLocation(prog, 'u_pointer'),
                primary: gl.getUniformLocation(prog, 'u_primary'),
                secondary: gl.getUniformLocation(prog, 'u_secondary'),
                glow: gl.getUniformLocation(prog, 'u_glow'),
                topStyle: gl.getUniformLocation(prog, 'u_topStyle'),
                visorStyle: gl.getUniformLocation(prog, 'u_visorStyle'),
                eyeStyle: gl.getUniformLocation(prog, 'u_eyeStyle'),
                emblem: gl.getUniformLocation(prog, 'u_emblem'),
                mood: gl.getUniformLocation(prog, 'u_mood'),
                rim: gl.getUniformLocation(prog, 'u_rim'),
                gloss: gl.getUniformLocation(prog, 'u_gloss'),
                bloom: gl.getUniformLocation(prog, 'u_bloom')
            };
        }

        bindPointer() {
            if (!this.canvas) return;
            this.canvas.addEventListener('mousemove', (e) => {
                const r = this.canvas.getBoundingClientRect();
                this.pointer = [
                    ((e.clientX - r.left) / r.width) * 2 - 1,
                    ((e.clientY - r.top) / r.height) * 2 - 1
                ];
            });
            this.canvas.addEventListener('mouseleave', () => {
                this.pointer = [0.12, -0.08];
            });
        }

        setMochi(mochi) {
            this.mochi = mochi || defaultMochi();
        }

        setMood(moodId) {
            this.moodId = Math.max(0, Math.min(7, moodId | 0));
        }

        renderFrame(now) {
            if (!this.gl || !this.program) return;
            const gl = this.gl;
            gl.viewport(0, 0, this.canvas.width, this.canvas.height);
            gl.useProgram(this.program);

            const m = this.mochi || defaultMochi();
            const sh = m.shader || {};
            const pCol = hexToRgbNorm(m.helmet_primary);
            const sCol = hexToRgbNorm(m.helmet_secondary);
            const gCol = hexToRgbNorm(m.visor_glow);

            gl.uniform1f(this.u.time, (now - this.startTime) / 1000.0);
            gl.uniform2f(this.u.pointer, this.pointer[0], this.pointer[1]);
            gl.uniform3f(this.u.primary, pCol[0], pCol[1], pCol[2]);
            gl.uniform3f(this.u.secondary, sCol[0], sCol[1], sCol[2]);
            gl.uniform3f(this.u.glow, gCol[0], gCol[1], gCol[2]);
            gl.uniform1f(this.u.topStyle, m.top_style | 0);
            gl.uniform1f(this.u.visorStyle, m.visor_style | 0);
            gl.uniform1f(this.u.eyeStyle, m.eye_style | 0);
            gl.uniform1f(this.u.emblem, m.emblem | 0);
            gl.uniform1f(this.u.mood, this.moodId);
            gl.uniform1f(this.u.rim, sh.rim !== undefined ? sh.rim : 1.25);
            gl.uniform1f(this.u.gloss, sh.gloss !== undefined ? sh.gloss : 1.0);
            gl.uniform1f(this.u.bloom, sh.visorBloom !== undefined ? sh.visorBloom : 1.15);

            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }

        start() {
            this.stop();
            const tick = (now) => {
                this.renderFrame(now);
                this.rafId = requestAnimationFrame(tick);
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

    // ========================================================
    // HIGH-DETAIL 128x64 ESP32 OLED DASAI MOCHI SIMULATOR
    // ========================================================

    function oledPlotter(ctx, scale = 2, fg = '#e8f7ff', bg = '#05080d') {
        const px = (x, y, on = true) => {
            const ix = Math.round(x), iy = Math.round(y);
            if (ix < 0 || ix >= 128 || iy < 0 || iy >= 64) return;
            ctx.fillStyle = on ? fg : bg;
            ctx.fillRect(ix * scale, iy * scale, scale, scale);
        };
        const rect = (x, y, w, h, on = true) => {
            ctx.fillStyle = on ? fg : bg;
            ctx.fillRect(Math.round(x) * scale, Math.round(y) * scale, Math.round(w) * scale, Math.round(h) * scale);
        };
        const roundRect = (x, y, w, h, r, fill, on = true) => {
            const ix = Math.round(x), iy = Math.round(y), iw = Math.round(w), ih = Math.round(h);
            const rr = Math.min(r, Math.floor(iw / 2), Math.floor(ih / 2));
            for (let dy = 0; dy < ih; dy++) {
                for (let dx = 0; dx < iw; dx++) {
                    let inside = true, onEdge = false, cx = -1, cy = -1;
                    if (dx < rr && dy < rr) { cx = rr - 1; cy = rr - 1; }
                    else if (dx >= iw - rr && dy < rr) { cx = iw - rr; cy = rr - 1; }
                    else if (dx < rr && dy >= ih - rr) { cx = rr - 1; cy = ih - rr; }
                    else if (dx >= iw - rr && dy >= ih - rr) { cx = iw - rr; cy = ih - rr; }
                    if (cx >= 0) {
                        const d2 = (dx - cx) * (dx - cx) + (dy - cy) * (dy - cy);
                        inside = d2 <= rr * rr;
                        onEdge = inside && d2 >= (rr - 1.2) * (rr - 1.2);
                    } else {
                        onEdge = (dx === 0 || dx === iw - 1 || dy === 0 || dy === ih - 1);
                    }
                    if (fill ? inside : onEdge) px(ix + dx, iy + dy, on);
                }
            }
        };
        const circle = (cx, cy, r, fill, on = true) => {
            const icx = Math.round(cx), icy = Math.round(cy);
            for (let dy = -r; dy <= r; dy++) {
                for (let dx = -r; dx <= r; dx++) {
                    const d2 = dx * dx + dy * dy;
                    if (fill ? d2 <= r * r : (d2 <= r * r && d2 >= (r - 1.2) * (r - 1.2))) {
                        px(icx + dx, icy + dy, on);
                    }
                }
            }
        };
        const line = (x0, y0, x1, y1, on = true) => {
            let ix0 = Math.round(x0), iy0 = Math.round(y0);
            const ix1 = Math.round(x1), iy1 = Math.round(y1);
            const dx = Math.abs(ix1 - ix0), sx = ix0 < ix1 ? 1 : -1;
            const dy = -Math.abs(iy1 - iy0), sy = iy0 < iy1 ? 1 : -1;
            let err = dx + dy;
            while (true) {
                px(ix0, iy0, on);
                if (ix0 === ix1 && iy0 === iy1) break;
                const e2 = 2 * err;
                if (e2 >= dy) { err += dy; ix0 += sx; }
                if (e2 <= dx) { err += dx; iy0 += sy; }
            }
        };
        const tri = (x0, y0, x1, y1, x2, y2) => {
            line(x0, y0, x1, y1); line(x1, y1, x2, y2); line(x2, y2, x0, y0);
        };
        return { px, rect, roundRect, circle, line, tri };
    }

    function drawOledDasaiMochi(p, mochi, cx, cy, mini, tMs, moodOverride = 0) {
        const m = mochi || defaultMochi();
        const t = tMs / 1000;
        const mood = moodOverride | 0;
        const fast = (mood === 3 || mood === 7);
        const dy = Math.round(Math.sin(t * (fast ? 8.5 : 3.2)) * (fast ? 2.6 : 1.6));
        const y = cy + dy;
        const bw = mini ? 36 : 64;
        const bh = mini ? 26 : 42;
        const left = cx - Math.floor(bw / 2);
        const top = y - Math.floor(bh / 2);

        // 1. Top Headgear (0..7)
        const ts = m.top_style | 0;
        if (ts === 0) { // Racing Fin
            p.rect(cx - (mini ? 2 : 3), top - (mini ? 4 : 6), mini ? 4 : 6, mini ? 4 : 6);
        } else if (ts === 1) { // Cat Ears
            const s = mini ? 7 : 12;
            p.tri(left + 4, top + 2, left + 4 + s, top + 1, left + 3, top - s + 2);
            p.tri(left + bw - 5, top + 2, left + bw - 5 - s, top + 1, left + bw - 4, top - s + 2);
        } else if (ts === 2) { // Bunny Ears
            const ew = mini ? 5 : 8, eh = mini ? 9 : 14;
            p.roundRect(left + (mini ? 6 : 12), top - eh + 3, ew, eh, 2, false);
            p.roundRect(left + bw - (mini ? 11 : 20), top - eh + 3, ew, eh, 2, false);
        } else if (ts === 3) { // Bear Ears
            const r = mini ? 4 : 7;
            p.circle(left + (mini ? 6 : 10), top + 1, r, false);
            p.circle(left + bw - (mini ? 7 : 11), top + 1, r, false);
        } else if (ts === 4) { // Devil Horns
            const h = mini ? 7 : 11;
            p.tri(left + 6, top + 1, left + 12, top + 1, left + 2, top - h);
            p.tri(left + bw - 7, top + 1, left + bw - 13, top + 1, left + bw - 3, top - h);
        } else if (ts === 5) { // Cyber Antenna
            const ah = mini ? 6 : 10;
            p.line(cx, top, cx, top - ah);
            p.circle(cx, top - ah - 2, mini ? 2 : 3, true);
        } else if (ts === 6) { // Angel Halo
            const hw = mini ? 14 : 26;
            p.roundRect(cx - Math.floor(hw / 2), top - (mini ? 6 : 9), hw, mini ? 3 : 4, 2, false);
        } else { // Royal Crown
            const cw = mini ? 10 : 18;
            p.line(cx - cw / 2, top, cx - cw / 2, top - (mini ? 5 : 7));
            p.line(cx - cw / 2, top - (mini ? 5 : 7), cx - cw / 4, top - 2);
            p.line(cx - cw / 4, top - 2, cx, top - (mini ? 6 : 8));
            p.line(cx, top - (mini ? 6 : 8), cx + cw / 4, top - 2);
            p.line(cx + cw / 4, top - 2, cx + cw / 2, top - (mini ? 5 : 7));
            p.line(cx + cw / 2, top - (mini ? 5 : 7), cx + cw / 2, top);
        }

        // 2. Sculpted Dasai Helmet Outer Shell + Side Ear-Pods + Recessed Visor Frame
        p.roundRect(left, top, bw, bh, mini ? 8 : 13, false);
        p.rect(left - 2, y - (mini ? 4 : 7), 2, mini ? 8 : 14);
        p.rect(left + bw, y - (mini ? 4 : 7), 2, mini ? 8 : 14);
        const vRad = (m.visor_style === 1) ? (mini ? 2 : 4) : (mini ? 6 : 10);
        p.roundRect(left + (mini ? 4 : 6), top + (mini ? 4 : 6), bw - (mini ? 8 : 12), bh - (mini ? 8 : 12), vRad, false);

        // 3. Expressive Visor Face (Supports all 8 Feedback Moods!)
        const isBlink = (mood === 0) && ((t % 3.8) > 3.6);
        const lookX = (mood === 0) ? Math.round(Math.sin(t * 0.9) * (mini ? 1 : 2)) : 0;
        const eyeOff = mini ? 7 : 13;
        const eyeY = y - (mini ? 1 : 2);
        const lx = cx - eyeOff + lookX;
        const rx = cx + eyeOff + lookX;

        const drawEye = (ex, isRight) => {
            if (isBlink || mood === 5) {
                p.rect(ex - (mini ? 2 : 5), eyeY + (mood === 5 ? 1 : 0), mini ? 5 : 10, 2);
                return;
            }
            if (mood === 1) { // Happy ^ ^
                const w = mini ? 3 : 6;
                p.line(ex - w, eyeY + 1, ex, eyeY - 3);
                p.line(ex, eyeY - 3, ex + w, eyeY + 1);
                return;
            }
            if (mood === 2) { // Love hearts
                p.px(ex - 1, eyeY - 2); p.px(ex + 1, eyeY - 2);
                p.rect(ex - 2, eyeY - 1, 5, 2);
                p.rect(ex - 1, eyeY + 1, 3, 1);
                p.px(ex, eyeY + 2);
                return;
            }
            if (mood === 3) { // Excited stars
                const s = mini ? 3 : 5;
                p.line(ex - s, eyeY, ex + s, eyeY);
                p.line(ex, eyeY - s, ex, eyeY + s);
                return;
            }
            if (mood === 4) { // Cool shades bar
                if (!isRight) p.roundRect(cx - (mini ? 11 : 20), eyeY - 2, mini ? 22 : 40, mini ? 5 : 7, 2, true);
                return;
            }
            if (mood === 6) { // Surprised O O
                p.circle(ex, eyeY, mini ? 3 : 5, false);
                return;
            }
            if (mood === 7) { // Fire slanted fierce eyes
                const w = mini ? 3 : 6;
                if (!isRight) { p.line(ex - w, eyeY - 3, ex + w, eyeY); p.rect(ex - w + 1, eyeY, w * 2 - 1, 2); }
                else { p.line(ex - w, eyeY, ex + w, eyeY - 3); p.rect(ex - w, eyeY, w * 2 - 1, 2); }
                return;
            }
            // Idle signature eye style (0..5)
            const es = m.eye_style | 0;
            if (es === 0) {
                p.circle(ex, eyeY, mini ? 3 : 5, true);
                p.px(ex - 1, eyeY - 1, false);
            } else if (es === 1) {
                p.roundRect(ex - (mini ? 3 : 6), eyeY - 2, mini ? 6 : 12, mini ? 4 : 5, 1, true);
            } else if (es === 2) {
                p.rect(ex - (mini ? 3 : 5), eyeY - 1, mini ? 6 : 10, mini ? 3 : 4);
            } else if (es === 3) {
                const s = mini ? 3 : 4;
                p.line(ex - s, eyeY, ex + s, eyeY);
                p.line(ex, eyeY - s, ex, eyeY + s);
            } else if (es === 4) {
                p.roundRect(ex - (mini ? 2 : 3), eyeY - (mini ? 3 : 5), mini ? 4 : 6, mini ? 6 : 10, 2, true);
            } else {
                p.rect(ex - (mini ? 2 : 4), eyeY - (mini ? 2 : 4), mini ? 4 : 8, mini ? 4 : 8);
            }
        };

        drawEye(lx, false);
        drawEye(rx, true);

        // Mouth
        const my = y + (mini ? 5 : 9);
        if (mood === 3 || mood === 6) {
            p.circle(cx, my, mini ? 2 : 3, false);
        } else if (mood === 1) {
            p.line(cx - (mini ? 4 : 7), my - 1, cx, my + 2);
            p.line(cx, my + 2, cx + (mini ? 4 : 7), my - 1);
        } else {
            p.line(cx - 3, my, cx, my + 2);
            p.line(cx, my + 2, cx + 3, my);
        }

        // Aura particles
        const fy = Math.round(Math.sin(t * 3.5) * 3);
        const drawAura = (ax, ay) => {
            p.line(ax - 2, ay, ax + 2, ay);
            p.line(ax, ay - 2, ax, ay + 2);
        };
        if (!mini) {
            drawAura(left - 11, top + 9 + fy);
            drawAura(left + bw + 11, top + 13 - fy);
        }
    }

    function renderOledIdle(canvas, mochi, tMs = Date.now(), moodOverride = 0) {
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const scale = Math.max(1, Math.floor(canvas.width / 128));
        ctx.fillStyle = '#05080d';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const m = mochi || defaultMochi();
        const p = oledPlotter(ctx, scale);
        drawOledDasaiMochi(p, m, 64, 31, false, tMs, moodOverride);

        ctx.fillStyle = '#8ad4ff';
        ctx.font = `bold ${6 * scale}px monospace`;
        ctx.fillText(String(m.name || 'MOCHI').slice(0, 9), 3 * scale, 61 * scale);
        ctx.fillStyle = '#475569';
        ctx.fillText('QR:TAP', 96 * scale, 61 * scale);
    }

    function renderOledWithQR(canvas, mochi, qrObj, label, tMs = Date.now(), moodOverride = 0) {
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        const scale = Math.max(1, Math.floor(canvas.width / 128));
        ctx.fillStyle = '#05080d';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        const m = mochi || defaultMochi();
        const p = oledPlotter(ctx, scale);
        drawOledDasaiMochi(p, m, 30, 27, true, tMs, moodOverride);

        const caption = String(label || m.name || 'SCAN QR').slice(0, 10);
        ctx.fillStyle = '#e8f7ff';
        ctx.font = `bold ${6 * scale}px monospace`;
        ctx.fillText(caption, 2 * scale, 61 * scale);

        if (qrObj) {
            const n = qrObj.size;
            const qrScale = n <= 30 ? 2 : 1;
            const qrPx = n * qrScale;
            const quiet = 3;
            const boxPx = qrPx + quiet * 2;
            const oledX = Math.max(64, 128 - boxPx);
            const oledY = Math.floor((64 - boxPx) / 2);

            ctx.fillStyle = '#e8f7ff';
            ctx.fillRect(oledX * scale, oledY * scale, boxPx * scale, boxPx * scale);
            ctx.fillStyle = '#05080d';
            for (let r = 0; r < n; r++) {
                for (let c = 0; c < n; c++) {
                    if (qrObj.modules[r][c]) {
                        ctx.fillRect(
                            (oledX + quiet + c * qrScale) * scale,
                            (oledY + quiet + r * qrScale) * scale,
                            qrScale * scale,
                            qrScale * scale
                        );
                    }
                }
            }
        }
    }

    global.MochiEngine = {
        TRAIT_LABELS,
        MOODS,
        defaultMochi,
        toSerialCommand,
        MochiWebGLStage,
        renderOledIdle,
        renderOledWithQR
    };
})(window);
