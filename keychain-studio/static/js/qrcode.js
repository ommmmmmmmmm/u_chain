// Pure-JS ISO/IEC 18004 QR Code Generator (Versions 1-9, Byte mode, EC Level L)
// Exposed as window.MiniQRCode.encode(text) -> { version, size, modules: boolean[][] }

(function (global) {
    'use strict';

    const GF_EXP = new Uint8Array(512);
    const GF_LOG = new Uint8Array(256);
    (function initGF() {
        let x = 1;
        for (let i = 0; i < 255; i++) {
            GF_EXP[i] = x;
            GF_LOG[x] = i;
            x <<= 1;
            if (x & 0x100) x ^= 0x11d;
        }
        for (let i = 255; i < 512; i++) {
            GF_EXP[i] = GF_EXP[i - 255];
        }
    })();

    function gfMul(a, b) {
        if (a === 0 || b === 0) return 0;
        return GF_EXP[GF_LOG[a] + GF_LOG[b]];
    }

    function rsGenPoly(ecLen) {
        let poly = [1];
        for (let i = 0; i < ecLen; i++) {
            const next = new Array(poly.length + 1).fill(0);
            const root = GF_EXP[i];
            for (let j = 0; j < poly.length; j++) {
                next[j] ^= poly[j];
                next[j + 1] ^= gfMul(poly[j], root);
            }
            poly = next;
        }
        return poly;
    }

    function rsRemainder(data, ecLen) {
        const gen = rsGenPoly(ecLen);
        const res = new Uint8Array(data.length + ecLen);
        res.set(data, 0);
        for (let i = 0; i < data.length; i++) {
            const factor = res[i];
            if (factor !== 0) {
                for (let j = 0; j < gen.length; j++) {
                    res[i + j] ^= gfMul(gen[j], factor);
                }
            }
        }
        return res.slice(data.length);
    }

    // Version table for EC Level L (format bits: 01)
    // [totalDataCodewords, numBlocks, ecCodewordsPerBlock, alignmentCenters, versionBits]
    const VERSIONS = {
        1: [19, 1, 7, [], 0],
        2: [34, 1, 10, [6, 18], 0],
        3: [55, 1, 15, [6, 22], 0],
        4: [80, 1, 20, [6, 26], 0],
        5: [108, 1, 26, [6, 30], 0],
        6: [136, 2, 18, [6, 34], 0],
        7: [156, 2, 20, [6, 22, 38], 0x07c94],
        8: [194, 2, 24, [6, 24, 42], 0x085bc],
        9: [232, 2, 30, [6, 26, 46], 0x09a99]
    };

    function encodeBytes(str) {
        if (typeof TextEncoder !== 'undefined') {
            return Array.from(new TextEncoder().encode(str));
        }
        const out = [];
        for (let i = 0; i < str.length; i++) {
            out.push(str.charCodeAt(i) & 0xff);
        }
        return out;
    }

    function chooseVersion(byteLen) {
        for (let v = 1; v <= 9; v++) {
            const capacityBytes = VERSIONS[v][0] - 2; // 4-bit mode + 8-bit len + 4-bit term = 16 bits = 2 bytes
            if (byteLen <= capacityBytes) return v;
        }
        throw new Error('URL too long for QR (max 230 bytes)');
    }

    function buildCodewords(bytes, version) {
        const [totalData, numBlocks, ecPerBlock] = VERSIONS[version];
        const bits = [];
        const pushBits = (val, len) => {
            for (let i = len - 1; i >= 0; i--) {
                bits.push((val >>> i) & 1);
            }
        };

        pushBits(0b0100, 4); // Byte mode
        pushBits(bytes.length, 8);
        for (const b of bytes) pushBits(b, 8);

        const maxBits = totalData * 8;
        const termLen = Math.min(4, maxBits - bits.length);
        pushBits(0, termLen);

        while (bits.length % 8 !== 0) bits.push(0);

        const dataBytes = [];
        for (let i = 0; i < bits.length; i += 8) {
            let v = 0;
            for (let j = 0; j < 8; j++) v = (v << 1) | bits[i + j];
            dataBytes.push(v);
        }
        let padToggle = 0;
        while (dataBytes.length < totalData) {
            dataBytes.push(padToggle % 2 === 0 ? 0xec : 0x11);
            padToggle++;
        }

        // Split into blocks (for V1..V9 EC-L, blocks are equal size)
        const blockLen = Math.floor(totalData / numBlocks);
        const dataBlocks = [];
        const ecBlocks = [];
        for (let b = 0; b < numBlocks; b++) {
            const slice = dataBytes.slice(b * blockLen, (b + 1) * blockLen);
            dataBlocks.push(slice);
            ecBlocks.push(Array.from(rsRemainder(slice, ecPerBlock)));
        }

        const result = [];
        for (let i = 0; i < blockLen; i++) {
            for (let b = 0; b < numBlocks; b++) result.push(dataBlocks[b][i]);
        }
        for (let i = 0; i < ecPerBlock; i++) {
            for (let b = 0; b < numBlocks; b++) result.push(ecBlocks[b][i]);
        }
        return result;
    }

    function createMatrix(version) {
        const size = version * 4 + 17;
        const modules = Array.from({ length: size }, () => new Array(size).fill(false));
        const isFunc = Array.from({ length: size }, () => new Array(size).fill(false));

        const setFunc = (r, c, dark) => {
            if (r >= 0 && r < size && c >= 0 && c < size) {
                modules[r][c] = !!dark;
                isFunc[r][c] = true;
            }
        };

        const drawFinder = (top, left) => {
            for (let dr = -1; dr <= 7; dr++) {
                for (let dc = -1; dc <= 7; dc++) {
                    const r = top + dr;
                    const c = left + dc;
                    if (r < 0 || r >= size || c < 0 || c >= size) continue;
                    const inOuter = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
                    const onBorder = dr === 0 || dr === 6 || dc === 0 || dc === 6;
                    const inInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
                    setFunc(r, c, inOuter && (onBorder || inInner));
                }
            }
        };

        drawFinder(0, 0);
        drawFinder(0, size - 7);
        drawFinder(size - 7, 0);

        // Timing patterns
        for (let i = 8; i < size - 8; i++) {
            const dark = i % 2 === 0;
            setFunc(6, i, dark);
            setFunc(i, 6, dark);
        }

        // Alignment patterns
        const centers = VERSIONS[version][3];
        for (const r of centers) {
            for (const c of centers) {
                if ((r === 6 && c === 6) || (r === 6 && c === size - 7) || (r === size - 7 && c === 6)) {
                    continue;
                }
                for (let dr = -2; dr <= 2; dr++) {
                    for (let dc = -2; dc <= 2; dc++) {
                        const dark = Math.max(Math.abs(dr), Math.abs(dc)) !== 1;
                        setFunc(r + dr, c + dc, dark);
                    }
                }
            }
        }

        // Dark module
        setFunc(size - 8, 8, true);

        // Reserve format info cells
        for (let i = 0; i < 9; i++) {
            if (i !== 6) {
                setFunc(8, i, false);
                setFunc(i, 8, false);
            }
        }
        for (let i = 0; i < 8; i++) {
            setFunc(8, size - 1 - i, false);
            if (i < 7) setFunc(size - 1 - i, 8, false);
        }

        // Version info for >= 7
        const vBits = VERSIONS[version][4];
        if (version >= 7 && vBits) {
            for (let i = 0; i < 18; i++) {
                const dark = ((vBits >>> i) & 1) === 1;
                const a = size - 11 + (i % 3);
                const b = Math.floor(i / 3);
                setFunc(a, b, dark);
                setFunc(b, a, dark);
            }
        }

        return { size, modules, isFunc };
    }

    function placeData(matrix, codewords) {
        const { size, modules, isFunc } = matrix;
        let bitIdx = 0;
        const totalBits = codewords.length * 8;

        for (let right = size - 1; right >= 1; right -= 2) {
            if (right === 6) right = 5;
            for (let vert = 0; vert < size; vert++) {
                for (let j = 0; j < 2; j++) {
                    const col = right - j;
                    const upward = ((right + 1) & 2) === 0;
                    const row = upward ? size - 1 - vert : vert;
                    if (!isFunc[row][col]) {
                        let dark = false;
                        if (bitIdx < totalBits) {
                            const byte = codewords[bitIdx >>> 3];
                            dark = ((byte >>> (7 - (bitIdx & 7))) & 1) === 1;
                            bitIdx++;
                        }
                        modules[row][col] = dark;
                    }
                }
            }
        }
    }

    function applyMask(modules, isFunc, size, mask) {
        const out = modules.map(r => r.slice());
        for (let r = 0; r < size; r++) {
            for (let c = 0; c < size; c++) {
                if (isFunc[r][c]) continue;
                let inv = false;
                switch (mask) {
                    case 0: inv = (r + c) % 2 === 0; break;
                    case 1: inv = r % 2 === 0; break;
                    case 2: inv = c % 3 === 0; break;
                    case 3: inv = (r + c) % 3 === 0; break;
                    case 4: inv = (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0; break;
                    case 5: inv = ((r * c) % 2) + ((r * c) % 3) === 0; break;
                    case 6: inv = (((r * c) % 2) + ((r * c) % 3)) % 2 === 0; break;
                    case 7: inv = (((r + c) % 2) + ((r * c) % 3)) % 2 === 0; break;
                }
                if (inv) out[r][c] = !out[r][c];
            }
        }
        return out;
    }

    function drawFormatBits(modules, size, mask) {
        // EC Level L = 01
        const data = (0b01 << 3) | mask;
        let rem = data << 10;
        for (let i = 4; i >= 0; i--) {
            if ((rem >>> (i + 10)) & 1) rem ^= 0x537 << i;
        }
        const bits = ((data << 10) | rem) ^ 0x5412;

        for (let i = 0; i <= 5; i++) modules[8][i] = ((bits >>> i) & 1) === 1;
        modules[8][7] = ((bits >>> 6) & 1) === 1;
        modules[8][8] = ((bits >>> 7) & 1) === 1;
        modules[7][8] = ((bits >>> 8) & 1) === 1;
        for (let i = 9; i < 15; i++) modules[14 - i][8] = ((bits >>> i) & 1) === 1;

        for (let i = 0; i < 8; i++) modules[size - 1 - i][8] = ((bits >>> i) & 1) === 1;
        for (let i = 8; i < 15; i++) modules[8][size - 15 + i] = ((bits >>> i) & 1) === 1;
    }

    function penaltyScore(modules, size) {
        let score = 0;
        // Rule 1: runs of 5+ same color
        for (let r = 0; r < size; r++) {
            let run = 1;
            for (let c = 1; c < size; c++) {
                if (modules[r][c] === modules[r][c - 1]) {
                    run++;
                    if (run === 5) score += 3;
                    else if (run > 5) score += 1;
                } else run = 1;
            }
        }
        for (let c = 0; c < size; c++) {
            let run = 1;
            for (let r = 1; r < size; r++) {
                if (modules[r][c] === modules[r - 1][c]) {
                    run++;
                    if (run === 5) score += 3;
                    else if (run > 5) score += 1;
                } else run = 1;
            }
        }
        // Rule 2: 2x2 blocks
        for (let r = 0; r < size - 1; r++) {
            for (let c = 0; c < size - 1; c++) {
                const v = modules[r][c];
                if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
                    score += 3;
                }
            }
        }
        return score;
    }

    function encode(text) {
        const bytes = encodeBytes(String(text || ''));
        const version = chooseVersion(bytes.length);
        const codewords = buildCodewords(bytes, version);
        const matrix = createMatrix(version);
        placeData(matrix, codewords);

        let bestMask = 0;
        let bestModules = null;
        let bestScore = Infinity;

        for (let m = 0; m < 8; m++) {
            const masked = applyMask(matrix.modules, matrix.isFunc, matrix.size, m);
            drawFormatBits(masked, matrix.size, m);
            const s = penaltyScore(masked, matrix.size);
            if (s < bestScore) {
                bestScore = s;
                bestMask = m;
                bestModules = masked;
            }
        }

        return {
            version,
            size: matrix.size,
            mask: bestMask,
            modules: bestModules
        };
    }

    global.MiniQRCode = { encode };
})(window);

