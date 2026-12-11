// ESP32 Web Serial Controller & 128x64 OLED QR Preview

class ESP32SyncController {
    constructor(appController) {
        this.app = appController;
        this.port = null;
        this.reader = null;
        this.writer = null;
        this.readLoopDone = null;
        this.isConnected = false;
        this.networkInfo = null;
        this.pendingAckResolve = null;
        this.pendingAckTimeout = null;
        this.rxBuffer = '';

        this.bindUI();
        this.fetchNetworkInfo();
    }

    bindUI() {
        const btnOpen = document.getElementById('btn-open-esp32-modal');
        const btnOpenFromOutput = document.getElementById('btn-output-sync-esp32');
        const btnClose = document.getElementById('btn-close-esp32-modal');
        const btnCloseBottom = document.getElementById('btn-close-esp32-bottom');

        if (btnOpen) btnOpen.onclick = () => this.openModal();
        if (btnOpenFromOutput) {
            btnOpenFromOutput.onclick = async () => {
                await this.app.publishCurrentPage({ silentIfUnchanged: false });
                if (this.app.currentUser && this.app.publishedPage) {
                    this.openModal();
                }
            };
        }
        if (btnClose) btnClose.onclick = () => this.closeModal();
        if (btnCloseBottom) btnCloseBottom.onclick = () => this.closeModal();

        const btnConnect = document.getElementById('btn-esp-connect');
        const btnDisconnect = document.getElementById('btn-esp-disconnect');
        const btnPush = document.getElementById('btn-esp-push-qr');
        const btnUseLan = document.getElementById('btn-esp-use-lan');
        const btnUseOrigin = document.getElementById('btn-esp-use-origin');
        const urlInput = document.getElementById('esp-target-url');
        const labelInput = document.getElementById('esp-oled-label');

        if (btnConnect) btnConnect.onclick = () => this.connect();
        if (btnDisconnect) btnDisconnect.onclick = () => this.disconnect();
        if (btnPush) btnPush.onclick = () => this.pushQR();

        if (btnUseLan) {
            btnUseLan.onclick = () => {
                this.applyDefaultUrl('lan');
            };
        }
        if (btnUseOrigin) {
            btnUseOrigin.onclick = () => {
                this.applyDefaultUrl('origin');
            };
        }
        if (urlInput) {
            urlInput.oninput = () => this.renderOledPreview();
        }
        if (labelInput) {
            labelInput.oninput = () => this.renderOledPreview();
        }
    }

    async fetchNetworkInfo() {
        try {
            const res = await fetch('/api/network-info');
            if (res.ok) {
                this.networkInfo = await res.json();
            }
        } catch (e) {
            console.warn('Could not fetch network info:', e);
        }
    }

    getRecommendedBaseUrl(mode = 'auto') {
        const origin = window.location.origin;
        const isLocalhost = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin);
        if (mode === 'origin') return origin;
        if (mode === 'lan' && this.networkInfo && this.networkInfo.lan_base_url) {
            return this.networkInfo.lan_base_url;
        }
        if (isLocalhost && this.networkInfo && this.networkInfo.lan_base_url) {
            return this.networkInfo.lan_base_url;
        }
        return origin;
    }

    applyDefaultUrl(mode = 'auto') {
        const urlInput = document.getElementById('esp-target-url');
        const labelInput = document.getElementById('esp-oled-label');
        if (!urlInput) return;

        const base = this.getRecommendedBaseUrl(mode);
        if (this.app.currentUser) {
            const slug = this.app.currentUser.username;
            urlInput.value = `${base}/u/${slug}`;
            if (labelInput && !labelInput.value.trim()) {
                labelInput.value = `@${slug}`;
            }
        } else {
            urlInput.value = base;
        }
        this.renderOledPreview();
    }

    async openModal() {
        await this.fetchNetworkInfo();
        const overlay = document.getElementById('esp32-sync-overlay');
        if (!overlay) return;

        const supportBanner = document.getElementById('esp-serial-unsupported');
        if (supportBanner) {
            supportBanner.style.display = ('serial' in navigator) ? 'none' : 'block';
        }

        const warnNotPublished = document.getElementById('esp-publish-warning');
        if (warnNotPublished) {
            if (!this.app.currentUser) {
                warnNotPublished.innerHTML = 'Log in and publish your page first so your QR points to your personal page.';
                warnNotPublished.style.display = 'block';
            } else if (!this.app.publishedPage) {
                warnNotPublished.innerHTML = 'You have not published your page yet. Click <strong>Publish Page</strong> in the studio first so scanning the QR opens your latest design.';
                warnNotPublished.style.display = 'block';
            } else {
                warnNotPublished.style.display = 'none';
            }
        }

        this.applyDefaultUrl('auto');
        this.updateConnectionUI();
        this.renderOledPreview();
        overlay.style.display = 'flex';
    }

    closeModal() {
        const overlay = document.getElementById('esp32-sync-overlay');
        if (overlay) overlay.style.display = 'none';
    }

    log(msg) {
        const box = document.getElementById('esp-serial-log');
        if (!box) return;
        const time = new Date().toLocaleTimeString();
        box.textContent += `[${time}] ${msg}\n`;
        box.scrollTop = box.scrollHeight;
    }

    updateConnectionUI(statusText = null, isErr = false) {
        const badge = document.getElementById('esp-status-badge');
        const btnConnect = document.getElementById('btn-esp-connect');
        const btnDisconnect = document.getElementById('btn-esp-disconnect');
        const btnPush = document.getElementById('btn-esp-push-qr');

        if (badge) {
            badge.classList.remove('connected', 'error');
            if (isErr) {
                badge.classList.add('error');
                badge.textContent = statusText || 'ERROR';
            } else if (this.isConnected) {
                badge.classList.add('connected');
                badge.textContent = statusText || 'CONNECTED (USB SERIAL)';
            } else {
                badge.textContent = statusText || 'DISCONNECTED';
            }
        }
        if (btnConnect) btnConnect.disabled = this.isConnected || !('serial' in navigator);
        if (btnDisconnect) btnDisconnect.disabled = !this.isConnected;
        if (btnPush) btnPush.disabled = !this.isConnected;
    }

    renderOledPreview() {
        const canvas = document.getElementById('esp-oled-preview');
        const urlInput = document.getElementById('esp-target-url');
        const labelInput = document.getElementById('esp-oled-label');
        const metaEl = document.getElementById('esp-qr-meta');
        if (!canvas || !urlInput || !window.MiniQRCode) return;

        const ctx = canvas.getContext('2d');
        const url = (urlInput.value || '').trim() || 'https://keychain.local';
        const label = ((labelInput ? labelInput.value : '') || '@keychain').trim().slice(0, 14);

        // Canvas is 256x128 (exact 2x scale of 128x64 OLED)
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, 256, 128);

        try {
            const qr = window.MiniQRCode.encode(url);
            const n = qr.size; // e.g. 29 for V3, 33 for V4
            const scale = n <= 30 ? 2 : 1; // 1x OLED pixels per QR module
            const qrPx = n * scale; // OLED pixels
            const quiet = 3; // OLED pixels quiet zone
            const boxPx = qrPx + quiet * 2;
            const oledX = Math.max(64, 128 - boxPx);
            const oledY = Math.floor((64 - boxPx) / 2);

            // Draw white quiet-zone background on right half
            ctx.fillStyle = '#e8f7ff';
            ctx.fillRect(oledX * 2, oledY * 2, boxPx * 2, boxPx * 2);

            // Draw dark QR modules
            ctx.fillStyle = '#05080d';
            for (let r = 0; r < n; r++) {
                for (let c = 0; c < n; c++) {
                    if (qr.modules[r][c]) {
                        ctx.fillRect(
                            (oledX + quiet + c * scale) * 2,
                            (oledY + quiet + r * scale) * 2,
                            scale * 2,
                            scale * 2
                        );
                    }
                }
            }

            // Draw left-pane OLED text simulation
            ctx.fillStyle = '#e8f7ff';
            ctx.font = 'bold 16px monospace';
            ctx.fillText('KEYCHAIN', 8, 28);
            ctx.fillRect(8, 34, 108, 2);
            ctx.font = 'bold 14px monospace';
            ctx.fillText(label, 8, 62);
            ctx.font = '12px monospace';
            ctx.fillStyle = '#8ad4ff';
            ctx.fillText('SCAN QR ->', 8, 108);

            if (metaEl) {
                metaEl.textContent = `QR v${qr.version} (${n}×${n}) · ${url.length} chars · ${scale}x OLED scale`;
                metaEl.style.color = '#9ca3af';
            }
        } catch (err) {
            ctx.fillStyle = '#ff6b78';
            ctx.font = 'bold 13px monospace';
            ctx.fillText('URL TOO LONG', 16, 64);
            if (metaEl) {
                metaEl.textContent = err.message;
                metaEl.style.color = '#ff6b78';
            }
        }
    }

    async connect() {
        if (!('serial' in navigator)) {
            this.app.showToast('Use Chrome or Edge on Desktop/Android for USB Serial.');
            return;
        }
        try {
            this.port = await navigator.serial.requestPort();
            await this.port.open({ baudRate: 115200 });

            const textEncoder = new TextEncoderStream();
            textEncoder.readable.pipeTo(this.port.writable);
            this.writer = textEncoder.writable.getWriter();

            const textDecoder = new TextDecoderStream();
            this.port.readable.pipeTo(textDecoder.readable);
            this.reader = textDecoder.readable.getReader();

            this.isConnected = true;
            this.rxBuffer = '';
            this.updateConnectionUI();
            this.log('USB Serial port opened at 115200 baud.');

            this.readLoopDone = this.startReadLoop();

            // Wait briefly for ESP32 auto-reset on port open, then ping
            setTimeout(() => {
                if (this.isConnected) {
                    this.sendLine('PING');
                }
            }, 1400);
        } catch (err) {
            this.isConnected = false;
            this.updateConnectionUI('CONNECTION FAILED', true);
            this.log(`Error connecting: ${err.message}`);
        }
    }

    async startReadLoop() {
        try {
            while (this.isConnected && this.reader) {
                const { value, done } = await this.reader.read();
                if (done) break;
                if (value) {
                    this.rxBuffer += value;
                    const lines = this.rxBuffer.split(/\r?\n/);
                    this.rxBuffer = lines.pop() || '';
                    for (const line of lines) {
                        const trimmed = line.trim();
                        if (trimmed) this.handleSerialLine(trimmed);
                    }
                }
            }
        } catch (err) {
            if (this.isConnected) {
                this.log(`Serial read ended: ${err.message}`);
            }
        }
    }

    handleSerialLine(line) {
        this.log(`ESP32: ${line}`);
        if (line.startsWith('OK|')) {
            const updatedUrl = line.slice(3);
            this.updateConnectionUI('SYNCED TO ESP32 ✓');
            this.app.showToast('⚡ ESP32 QR updated!');
            if (this.pendingAckResolve) {
                this.pendingAckResolve({ ok: true, url: updatedUrl });
                this.pendingAckResolve = null;
            }
        } else if (line.startsWith('ERR|')) {
            this.updateConnectionUI('ESP32 ERROR', true);
            if (this.pendingAckResolve) {
                this.pendingAckResolve({ ok: false, error: line.slice(4) });
                this.pendingAckResolve = null;
            }
        } else if (line.startsWith('PONG|') || line.startsWith('READY|')) {
            this.updateConnectionUI('CONNECTED · READY');
        }
    }

    async sendLine(line) {
        if (!this.writer || !this.isConnected) {
            throw new Error('ESP32 is not connected');
        }
        this.log(`PC -> ${line}`);
        await this.writer.write(line + '\n');
    }

    async pushQR() {
        if (!this.isConnected) {
            this.app.showToast('Connect your ESP32 via USB first.');
            return;
        }
        const urlInput = document.getElementById('esp-target-url');
        const labelInput = document.getElementById('esp-oled-label');
        const url = (urlInput ? urlInput.value : '').trim();
        const label = ((labelInput ? labelInput.value : '') || '@keychain')
            .replace(/[|\r\n]/g, ' ')
            .trim()
            .slice(0, 24);

        if (!url) {
            this.app.showToast('Enter a target URL first.');
            return;
        }

        // Clean pipe delimiters from URL if any
        const safeUrl = url.replace(/[|\r\n]/g, '');

        try {
            // If user is logged in and hasn't published yet, publish automatically before flashing QR
            if (this.app.currentUser && !this.app.publishedPage) {
                await this.app.publishCurrentPage({ silentIfUnchanged: true });
            }

            this.updateConnectionUI('UPDATING QR...');
            const ackPromise = new Promise((resolve) => {
                this.pendingAckResolve = resolve;
                clearTimeout(this.pendingAckTimeout);
                this.pendingAckTimeout = setTimeout(() => {
                    if (this.pendingAckResolve) {
                        this.pendingAckResolve({ ok: false, timeout: true });
                        this.pendingAckResolve = null;
                    }
                }, 4000);
            });

            await this.sendLine(`SET_QR|${safeUrl}|${label}`);
            const result = await ackPromise;
            clearTimeout(this.pendingAckTimeout);
            if (!result.ok) {
                if (result.timeout) {
                    this.updateConnectionUI('SENT (NO ACK)', false);
                    this.log('Sent command, waiting on ESP32 response timed out. Check OLED screen.');
                } else {
                    this.app.showToast('ESP32 rejected QR: ' + result.error);
                }
            }
        } catch (err) {
            this.updateConnectionUI('SEND FAILED', true);
            this.log(`Send error: ${err.message}`);
        }
    }

    async disconnect() {
        this.isConnected = false;
        try {
            if (this.reader) {
                await this.reader.cancel().catch(() => {});
                this.reader.releaseLock();
                this.reader = null;
            }
            if (this.writer) {
                await this.writer.close().catch(() => {});
                this.writer.releaseLock();
                this.writer = null;
            }
            if (this.port) {
                await this.port.close().catch(() => {});
                this.port = null;
            }
        } catch (e) {
            console.warn('Disconnect cleanup error:', e);
        }
        this.updateConnectionUI('DISCONNECTED');
        this.log('Disconnected from ESP32.');
    }
}

window.ESP32SyncController = ESP32SyncController;

