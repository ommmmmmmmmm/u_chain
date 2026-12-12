// ESP32 Web Serial Controller & Live 128x64 OLED (QR + Dasai Mochi) Preview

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
        this.previewMode = 'qr'; // 'qr' | 'idle'
        this.previewTimer = null;
        this.cachedQrUrl = null;
        this.cachedQrObj = null;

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
                if (this.app.currentUser && this.app.hasAnyPublishedPage()) {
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
        const btnPrevQr = document.getElementById('btn-esp-preview-qr');
        const btnPrevIdle = document.getElementById('btn-esp-preview-idle');
        const btnEditMochi = document.getElementById('btn-esp-edit-mochi');

        if (btnConnect) btnConnect.onclick = () => this.connect();
        if (btnDisconnect) btnDisconnect.onclick = () => this.disconnect();
        if (btnPush) btnPush.onclick = () => this.pushQR();
        if (btnUseLan) btnUseLan.onclick = () => this.applyDefaultUrl('lan');
        if (btnUseOrigin) btnUseOrigin.onclick = () => this.applyDefaultUrl('origin');
        if (urlInput) urlInput.oninput = () => this.renderOledPreview();
        if (labelInput) labelInput.oninput = () => this.renderOledPreview();

        if (btnPrevQr) {
            btnPrevQr.onclick = () => {
                this.previewMode = 'qr';
                btnPrevQr.classList.add('active');
                if (btnPrevIdle) btnPrevIdle.classList.remove('active');
                this.renderOledPreview();
            };
        }
        if (btnPrevIdle) {
            btnPrevIdle.onclick = () => {
                this.previewMode = 'idle';
                btnPrevIdle.classList.add('active');
                if (btnPrevQr) btnPrevQr.classList.remove('active');
                this.renderOledPreview();
            };
        }
        if (btnEditMochi) {
            btnEditMochi.onclick = () => {
                this.closeModal();
                this.app.openMochiQuiz();
            };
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

    updateActiveMochiSummary() {
        const el = document.getElementById('esp-active-mochi-label');
        if (!el || !window.MochiEngine) return;
        const mochi = this.app.getCompanionMochi();
        const topName = window.MochiEngine.TRAIT_LABELS.top[mochi.top_style | 0] || 'Mochi';
        const eyeName = window.MochiEngine.TRAIT_LABELS.eyes[mochi.eye_style | 0] || '';
        el.textContent = `${mochi.name} · ${topName} · ${eyeName}`;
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
            } else if (!this.app.hasAnyPublishedPage()) {
                warnNotPublished.innerHTML = 'You have not published a Personal or Professional page yet. Click <strong>Publish</strong> in the studio first so scanning the QR opens your latest design.';
                warnNotPublished.style.display = 'block';
            } else {
                warnNotPublished.style.display = 'none';
            }
        }

        this.applyDefaultUrl('auto');
        this.updateActiveMochiSummary();
        this.updateConnectionUI();
        overlay.style.display = 'flex';
        this.startPreviewAnimation();
    }

    closeModal() {
        this.stopPreviewAnimation();
        const overlay = document.getElementById('esp32-sync-overlay');
        if (overlay) overlay.style.display = 'none';
    }

    startPreviewAnimation() {
        this.stopPreviewAnimation();
        this.renderOledPreview();
        this.previewTimer = setInterval(() => this.renderOledPreview(), 80);
    }

    stopPreviewAnimation() {
        if (this.previewTimer) {
            clearInterval(this.previewTimer);
            this.previewTimer = null;
        }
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
        if (!canvas || !urlInput) return;

        const mochi = this.app.getCompanionMochi();

        if (this.previewMode === 'idle' && window.MochiEngine) {
            window.MochiEngine.renderOledIdle(canvas, mochi, Date.now(), 0);
            if (metaEl) {
                metaEl.textContent = `Idle Dasai Mochi: ${mochi.name} · Touch GPIO 4 for QR`;
                metaEl.style.color = '#9ca3af';
            }
            return;
        }

        const url = (urlInput.value || '').trim() || 'https://keychain.local';
        const label = ((labelInput ? labelInput.value : '') || (mochi && mochi.name) || '@keychain').trim().slice(0, 12);

        try {
            if (this.cachedQrUrl !== url && window.MiniQRCode) {
                this.cachedQrObj = window.MiniQRCode.encode(url);
                this.cachedQrUrl = url;
            }
            if (window.MochiEngine && this.cachedQrObj) {
                window.MochiEngine.renderOledWithQR(canvas, mochi, this.cachedQrObj, label, Date.now());
                const n = this.cachedQrObj.size;
                const scale = n <= 30 ? 2 : 1;
                if (metaEl) {
                    metaEl.textContent = `QR v${this.cachedQrObj.version} (${n}×${n}, ${scale}x) + ${(mochi && mochi.name) || 'Mochi'} · ${url.length} chars`;
                    metaEl.style.color = '#9ca3af';
                }
            }
        } catch (err) {
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#05080d';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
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
            const payload = line.slice(3);
            if (this.pendingAckResolve) {
                this.pendingAckResolve({ ok: true, payload });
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

    sendAndWaitAck(line, timeoutMs = 4000) {
        return new Promise(async (resolve, reject) => {
            try {
                this.pendingAckResolve = resolve;
                clearTimeout(this.pendingAckTimeout);
                this.pendingAckTimeout = setTimeout(() => {
                    if (this.pendingAckResolve) {
                        this.pendingAckResolve({ ok: false, timeout: true });
                        this.pendingAckResolve = null;
                    }
                }, timeoutMs);
                await this.sendLine(line);
            } catch (err) {
                clearTimeout(this.pendingAckTimeout);
                this.pendingAckResolve = null;
                reject(err);
            }
        });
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

        const safeUrl = url.replace(/[|\r\n]/g, '');

        try {
            if (this.app.currentUser && !this.app.getActivePublishedPage()) {
                await this.app.publishCurrentPage({ silentIfUnchanged: true });
            }

            this.updateConnectionUI('SYNCING QR + MOCHI...');
            const qrAck = await this.sendAndWaitAck(`SET_QR|${safeUrl}|${label}`);
            clearTimeout(this.pendingAckTimeout);
            if (!qrAck.ok && !qrAck.timeout) {
                this.app.showToast('ESP32 rejected QR: ' + qrAck.error);
                return;
            }

            if (window.MochiEngine) {
                const mochi = this.app.getCompanionMochi();
                const cmd = window.MochiEngine.toSerialCommand(mochi);
                const mAck = await this.sendAndWaitAck(cmd);
                clearTimeout(this.pendingAckTimeout);
                if (!mAck.ok && !mAck.timeout) {
                    this.app.showToast('ESP32 rejected Mochi: ' + mAck.error);
                    return;
                }
            }

            this.updateConnectionUI('SYNCED QR + MOCHI ✓');
            this.app.showToast('⚡ Synced QR & Inspired Dasai Mochi to ESP32!');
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
