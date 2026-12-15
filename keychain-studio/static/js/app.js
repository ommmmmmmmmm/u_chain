// KeyChain Studio Canvas and App Controller

const SOCIAL_PRESETS = {
    instagram: { name: 'INSTAGRAM', handle: '@aryxn.__', color: '#ff2d87' },
    discord: { name: 'DISCORD', handle: 'aryxn_07', color: '#5865f2' },
    whatsapp: { name: 'WHATSAPP', handle: '+91 98765 43210', color: '#00e676' },
    contact: { name: 'SAVE CONTACT', shortName: 'CONTACT', handle: '+91 98765 43210', color: '#10b981' },
    linkedin: { name: 'LINKEDIN', handle: 'linkedin.com/in/aryxn', color: '#0095ff' },
    snapchat: { name: 'SNAPCHAT', handle: 'aryxn_here', color: '#ffd600' },
    email: { name: 'EMAIL', handle: 'aryan@example.com', color: '#ff3b30' },
    twitter: { name: 'TWITTER / X', handle: '@aryxn', color: '#1da1f2' },
    tiktok: { name: 'TIKTOK', handle: '@aryxn.tiktok', color: '#00f2fe' },
    youtube: { name: 'YOUTUBE', handle: 'youtube.com/@aryxn', color: '#ff2851' },
    spotify: { name: 'SPOTIFY', handle: 'Spotify Playlist', color: '#1ed760' },
    custom: { name: 'LINK', handle: 'mywebsite.com', color: '#c084fc' }
};

class AppController {
    constructor() {
        this.currentStep = 1;
        this.originalImage = null; // Original uploaded image base64
        this.cropperInstance = null;
        
        // Canvas State
        this.layers = [];
        this.selectedLayerId = null;
        this.canvas = document.getElementById('collage-canvas');
        this.ctx = this.canvas.getContext('2d');
        this.cutouts = []; // prepared images gallery
        
        // Interactive Canvas variables
        this.isDragging = false;
        this.isScaling = false;
        this.isRotating = false;
        this.activeHandle = null; // 'tl', 'tr', 'bl', 'br', 'rot'
        this.dragOffset = { x: 0, y: 0 };
        this.initialTransform = {};
        
        // Drawing Mode State
        this.isDrawMode = false;
        this.currentBrushPath = null;
        this.brushColor = '#a855f7';
        this.brushSize = 8;
        this.brushOpacity = 1;
        
        // Undo / Redo history
        this.history = [];
        this.historyIndex = -1;

        // Auth, Dual-Profile Published Pages & Live Scan Gate State
        this.currentUser = null;
        this.activeProfileMode = 'personal'; // 'personal' | 'professional'
        this.publishedPages = { personal: null, professional: null };
        this.draftLayersByMode = { personal: null, professional: null };
        this.authMode = 'login';
        this.pendingActionAfterAuth = null;
        this.esp32 = null;
        this.scanPollTimer = null;
        this.activeScanId = null;
        this.handledScanIds = new Set();

        // 2D Animated Character Mochi Forge State
        this.companionMochi = null;
        this.mochiDraft = null;
        this.mochiSourceDataUrl = null;
        this.mochiPreviewMode = 'idle'; // 'idle' | 'qr'
        this.mochiPreviewTimer = null;
        this.mochi2DStage = null;
        this.mochiActiveMood = 0;
        
        this.init();
    }
    
    init() {
        this.setupNavigation();
        this.setupIngestView();
        this.setupPrepView();
        this.setupStudioView();
        this.setupCanvasEvents();
        this.setupAuthAndPublish();
        this.setupMochiQuiz();
        if (window.ESP32SyncController) {
            this.esp32 = new window.ESP32SyncController(this);
        }
        this.pushHistory();

        // Support URL parameters for fast routing and previews
        const urlParams = new URLSearchParams(window.location.search);
        this.checkAuthSession(urlParams);
        if (urlParams.get('step') === '3') {
            this.setStep(3);
            if (urlParams.get('demo') === 'social') {
                this.layers = [
                    {
                        id: 'layer_ig',
                        type: 'social',
                        name: 'Instagram Card',
                        platform: 'instagram',
                        label: 'INSTAGRAM',
                        handle: '@phantom_thief',
                        color: '#ff2d87',
                        glow: 140,
                        x: 45,
                        y: 120,
                        width: 310,
                        height: 54,
                        rotation: 0,
                        opacity: 1,
                        visible: true,
                        locked: false
                    },
                    {
                        id: 'layer_spot',
                        type: 'social',
                        name: 'Spotify Card',
                        platform: 'spotify',
                        label: 'SPOTIFY',
                        handle: 'Persona 5 OST Playlist',
                        color: '#1db954',
                        glow: 140,
                        x: 45,
                        y: 190,
                        width: 310,
                        height: 54,
                        rotation: 0,
                        opacity: 1,
                        visible: true,
                        locked: false
                    },
                    {
                        id: 'layer_yt',
                        type: 'social',
                        name: 'YouTube Card',
                        platform: 'youtube',
                        label: 'YOUTUBE',
                        handle: 'Phantom Thieves Official',
                        color: '#ff0000',
                        glow: 140,
                        x: 45,
                        y: 260,
                        width: 310,
                        height: 54,
                        rotation: 0,
                        opacity: 1,
                        visible: true,
                        locked: false
                    },
                    {
                        id: 'layer_wa',
                        type: 'social',
                        name: 'WhatsApp Card',
                        platform: 'whatsapp',
                        label: 'WHATSAPP',
                        handle: '+1 (555) 019-2834',
                        color: '#25d366',
                        glow: 140,
                        x: 45,
                        y: 330,
                        width: 310,
                        height: 54,
                        rotation: 0,
                        opacity: 1,
                        visible: true,
                        locked: false
                    }
                ];
                this.selectedLayerId = 'layer_ig';
                this.showInspector('social');
                this.drawCanvas();
                this.renderLayersList();
            }
            if (urlParams.get('modal') === 'social') {
                const overlay = document.getElementById('social-picker-overlay');
                if (overlay) overlay.style.display = 'flex';
            }
            if (urlParams.get('modal') === 'output') {
                this.openOutputModal();
            }
        }
    }
    
    // ==========================================
    // STEP 1: NAVIGATION & FLOW
    // ==========================================
    
    setupNavigation() {
        // Step bar header navigation
        document.querySelectorAll('.step').forEach((el, index) => {
            el.addEventListener('click', () => {
                this.setStep(index + 1);
            });
        });

        // Tab switching in Prep Workspace
        document.querySelectorAll('.tab-btn').forEach(btn => {
            btn.addEventListener('click', () => {
                document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
                document.querySelectorAll('.sidebar-tab-content').forEach(c => c.classList.remove('active'));
                
                btn.classList.add('active');
                const tabId = btn.getAttribute('data-tab');
                document.getElementById(tabId).classList.add('active');
            });
        });
    }
    
    setStep(stepNum) {
        this.currentStep = stepNum;
        
        // Update Step indicator class
        document.querySelectorAll('.step').forEach((el, index) => {
            if (index + 1 === stepNum) {
                el.classList.add('step-active');
            } else {
                el.classList.remove('step-active');
            }
        });
        
        // Toggle view sections
        document.querySelectorAll('.workspace-section').forEach(sec => sec.classList.remove('active'));
        
        if (stepNum === 1) {
            document.getElementById('section-ingest').classList.add('active');
            document.getElementById('btn-export-top').style.display = 'none';
        } else if (stepNum === 2) {
            document.getElementById('section-prep').classList.add('active');
            document.getElementById('btn-export-top').style.display = 'none';
        } else if (stepNum === 3) {
            document.getElementById('section-studio').classList.add('active');
            document.getElementById('btn-export-top').style.display = 'inline-flex';
            this.drawCanvas();
            this.renderLayersList();
        }
    }
    
    // ==========================================
    // STEP 2: INGEST VIEW (Drag/Drop, Stock)
    // ==========================================
    
    setupIngestView() {
        const dropZone = document.getElementById('drop-zone');
        const fileInput = document.getElementById('file-input');
        
        dropZone.onclick = () => fileInput.click();
        
        fileInput.onchange = (e) => {
            if (e.target.files && e.target.files[0]) {
                this.loadSourceImage(e.target.files[0]);
            }
        };
        
        // Drag Over
        dropZone.addEventListener('dragover', (e) => {
            e.preventDefault();
            dropZone.classList.add('dragover');
        });
        
        dropZone.addEventListener('dragleave', () => {
            dropZone.classList.remove('dragover');
        });
        
        dropZone.addEventListener('drop', (e) => {
            e.preventDefault();
            dropZone.classList.remove('dragover');
            if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                this.loadSourceImage(e.dataTransfer.files[0]);
            }
        });
        
        // Stock Card Trigger
        document.getElementById('stock-card-lake').onclick = () => {
            const stockPath = document.querySelector('#stock-card-lake img').src;
            this.loadStockImage(stockPath);
        };
    }
    
    loadSourceImage(file) {
        const reader = new FileReader();
        reader.onload = (e) => {
            this.originalImage = e.target.result;
            this.setStep(2);
            this.initCropper();
        };
        reader.readAsDataURL(file);
    }
    
    loadStockImage(url) {
        // Fetch stock image and convert to dataURL to prevent cross-origin issues on Canvas crop
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0);
            this.originalImage = canvas.toDataURL('image/jpeg');
            this.setStep(2);
            this.initCropper();
        };
        img.src = url;
    }
    
    // ==========================================
    // STEP 3: CROP & FILTER PREPARATION WORKSPACE
    // ==========================================
    
    setupPrepView() {
        // Quick rotates
        let rotationAngle = 0;
        document.getElementById('btn-rotate-ccw').onclick = () => {
            rotationAngle = (rotationAngle - 90) % 360;
            this.updateCropperRender();
        };
        document.getElementById('btn-rotate-cw').onclick = () => {
            rotationAngle = (rotationAngle + 90) % 360;
            this.updateCropperRender();
        };
        
        // Precision slider
        const sliderRotate = document.getElementById('adj-rotate-fine');
        sliderRotate.oninput = (e) => {
            document.getElementById('val-rotate-fine').innerText = e.target.value;
            this.updateCropperRender();
        };
        
        // Aspect ratio options
        document.querySelectorAll('[data-ratio]').forEach(btn => {
            btn.onclick = () => {
                document.querySelectorAll('[data-ratio]').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                
                const ratio = btn.getAttribute('data-ratio');
                if (this.cropperInstance) {
                    if (ratio === 'free') {
                        this.cropperInstance.setAspect(null);
                    } else {
                        this.cropperInstance.setAspect(ratio);
                    }
                }
            };
        });
        
        // Filters shelf
        document.querySelectorAll('.filter-card').forEach(card => {
            card.onclick = () => {
                document.querySelectorAll('.filter-card').forEach(c => c.classList.remove('active'));
                card.classList.add('active');
                this.updateCropperRender();
            };
        });
        
        // Manual adjustment sliders
        const brightness = document.getElementById('adj-brightness');
        const contrast = document.getElementById('adj-contrast');
        const saturation = document.getElementById('adj-saturation');
        
        [brightness, contrast, saturation].forEach(slider => {
            slider.oninput = (e) => {
                document.getElementById(`val-${slider.id.split('-')[1]}`).innerText = e.target.value;
                this.updateCropperRender();
            };
        });
        
        // Ingest Cancel
        document.getElementById('btn-prep-cancel').onclick = () => {
            this.originalImage = null;
            this.setStep(1);
        };
        
        // Ingest Done (Crop and Apply Filters, save to cutout gallery)
        document.getElementById('btn-prep-done').onclick = async () => {
            if (!this.cropperInstance) return;
            
            const filter = document.querySelector('.filter-card.active').getAttribute('data-filter');
            const rot = parseInt(sliderRotate.value) + rotationAngle;
            
            const adj = {
                brightness: parseInt(brightness.value),
                contrast: parseInt(contrast.value),
                saturation: parseInt(saturation.value)
            };
            
            const croppedBase64 = await this.cropperInstance.crop(rot, filter, adj);
            this.addCutoutToLibrary(croppedBase64);
            
            // Go to canvas layout editor step
            this.setStep(3);
        };
    }
    
    initCropper() {
        const container = document.getElementById('cropper-container');
        this.cropperInstance = new CustomCropper(container, this.originalImage, (coords) => {
            // Callback on crop select coordinates
        });
        
        // Default to Keychain 2:3 ratio
        setTimeout(() => {
            const activeRatioBtn = document.querySelector('[data-ratio].active');
            if (activeRatioBtn) {
                this.cropperInstance.setAspect(activeRatioBtn.getAttribute('data-ratio'));
            }
        }, 100);
        
        // Reset inputs
        document.getElementById('adj-rotate-fine').value = 0;
        document.getElementById('val-rotate-fine').innerText = '0';
        document.getElementById('adj-brightness').value = 100;
        document.getElementById('val-brightness').innerText = '100';
        document.getElementById('adj-contrast').value = 100;
        document.getElementById('val-contrast').innerText = '100';
        document.getElementById('adj-saturation').value = 100;
        document.getElementById('val-saturation').innerText = '100';
        
        // Reset filter
        document.querySelectorAll('.filter-card').forEach(c => c.classList.remove('active'));
        document.querySelector('.filter-card[data-filter="none"]').classList.add('active');
    }
    
    updateCropperRender() {
        if (!this.cropperInstance || !this.cropperInstance.img) return;
        
        // Live preview filters on the crop viewport image
        const filter = document.querySelector('.filter-card.active').getAttribute('data-filter');
        let filterString = '';
        if (filter && filter !== 'none') {
            const filtersMap = {
                'bright': 'brightness(1.2)',
                'vivid': 'saturate(1.6) contrast(1.1)',
                'warm': 'sepia(0.2) saturate(1.3) hue-rotate(-10deg)',
                'dark': 'brightness(0.7) contrast(1.2)',
                'monochrome': 'grayscale(1)',
                'sepia': 'sepia(1)',
                'vintage': 'sepia(0.5) contrast(0.9) brightness(0.95)',
                'cinematic': 'contrast(1.3) saturate(1.1) brightness(0.9)',
                'sunset': 'saturate(1.8) hue-rotate(-15deg) sepia(0.1)'
            };
            filterString += (filtersMap[filter] || '') + ' ';
        }
        
        const b = document.getElementById('adj-brightness').value;
        const c = document.getElementById('adj-contrast').value;
        const s = document.getElementById('adj-saturation').value;
        filterString += `brightness(${b}%) contrast(${c}%) saturate(${s}%)`;
        
        this.cropperInstance.img.style.filter = filterString;
        
        // Apply rotation
        const fineRot = parseInt(document.getElementById('adj-rotate-fine').value);
        this.cropperInstance.img.style.transform = `rotate(${fineRot}deg)`;
    }
    
    // ==========================================
    // STEP 4: COLLAGE CANVAS STUDIO VIEW
    // ==========================================
    
    setupStudioView() {
        // Ingest imports from sidebar gallery
        document.getElementById('btn-import-direct').onclick = () => {
            document.getElementById('file-input').click();
        };
        
        // Bottom toolbar actions
        document.getElementById('btn-tool-text').onclick = () => this.addTextLayer();
        document.getElementById('btn-tool-draw').onclick = () => this.toggleDrawMode();
        // Setup Social Creation Modal
        const socialPickerOverlay = document.getElementById('social-picker-overlay');
        const socialPickerGrid = document.getElementById('social-picker-grid');
        const modalHandle = document.getElementById('modal-social-handle');
        const modalLabel = document.getElementById('modal-social-label');
        const modalColor = document.getElementById('modal-social-color');
        const modalColorHex = document.getElementById('modal-social-color-hex');
        const modalCanvas = document.getElementById('modal-preview-canvas');
        const modalCtx = modalCanvas ? modalCanvas.getContext('2d') : null;
        const btnSubmitSocial = document.getElementById('btn-submit-add-social');
        const btnCloseSocial = document.getElementById('btn-close-social-picker');
        const btnCloseSocialX = document.getElementById('btn-close-social-picker-x');

        let selectedPlatform = 'instagram';

        const updateModalLivePreview = () => {
            if (!modalCtx || !modalCanvas) return;
            modalCtx.clearRect(0, 0, modalCanvas.width, modalCanvas.height);
            const previewCard = {
                platform: selectedPlatform,
                label: (modalLabel && modalLabel.value) ? modalLabel.value : 'LINK',
                handle: (modalHandle && modalHandle.value) ? modalHandle.value : '@username',
                color: (modalColor && modalColor.value) ? modalColor.value : '#ff2d87',
                glow: 120,
                x: 5,
                y: 3,
                width: 310,
                height: 54,
                rotation: 0,
                opacity: 1
            };
            this.drawSocialCard(modalCtx, previewCard);
        };

        const selectModalPlatform = (key) => {
            selectedPlatform = key;
            const preset = SOCIAL_PRESETS[key] || SOCIAL_PRESETS.instagram;
            
            if (modalLabel) modalLabel.value = preset.name;
            if (modalColor) modalColor.value = preset.color;
            if (modalColorHex) modalColorHex.value = preset.color;

            // Smart placeholder for ID / Channel Name
            if (modalHandle) {
                if (key === 'youtube') {
                    modalHandle.placeholder = 'e.g. Channel Name or @youtube_handle';
                } else if (key === 'whatsapp' || key === 'contact') {
                    modalHandle.placeholder = 'e.g. +91 98765 43210';
                } else if (key === 'email') {
                    modalHandle.placeholder = 'e.g. name@example.com';
                } else if (key === 'linkedin') {
                    modalHandle.placeholder = 'e.g. linkedin.com/in/username';
                } else if (key === 'snapchat') {
                    modalHandle.placeholder = 'e.g. snapchat_username';
                } else {
                    modalHandle.placeholder = 'e.g. @' + key + '_id';
                }
            }

            // Update button active borders in grid
            document.querySelectorAll('.modal-platform-btn').forEach(btn => {
                const btnKey = btn.getAttribute('data-platform');
                const btnPreset = SOCIAL_PRESETS[btnKey];
                if (btnKey === key) {
                    btn.style.border = `2px solid #ffffff`;
                    btn.style.background = (btnPreset ? btnPreset.color : 'var(--red)');
                    btn.style.boxShadow = '4px 4px 0 #000000';
                    btn.style.transform = 'skew(-6deg) translate(-2px, -2px)';
                } else {
                    btn.style.border = `2px solid #333333`;
                    btn.style.background = '#111111';
                    btn.style.boxShadow = '2px 2px 0 #000000';
                    btn.style.transform = 'skew(-6deg)';
                }
            });

            updateModalLivePreview();
        };

        // Populate Platform Grid in Creation Modal
        if (socialPickerGrid && socialPickerGrid.children.length === 0) {
            Object.keys(SOCIAL_PRESETS).forEach(key => {
                const preset = SOCIAL_PRESETS[key];
                const btn = document.createElement('button');
                btn.className = 'btn btn-secondary modal-platform-btn';
                btn.setAttribute('data-platform', key);
                btn.style.display = 'flex';
                btn.style.flexDirection = 'column';
                btn.style.alignItems = 'center';
                btn.style.padding = '8px 4px';
                btn.style.gap = '5px';
                btn.style.border = `2px solid #333333`;
                btn.style.background = '#111111';
                btn.style.cursor = 'pointer';
                btn.style.borderRadius = '0px';
                btn.style.transform = 'skew(-6deg)';
                btn.style.boxShadow = '2px 2px 0 #000000';
                btn.style.transition = 'all 0.15s';
                
                btn.innerHTML = `
                    <div style="width: 22px; height: 22px; border-radius: 0; background: ${preset.color}; display: flex; align-items: center; justify-content: center; color: #fff; font-weight: bold; font-size: 12px; font-family: 'Anton', Impact, sans-serif; border: 1px solid #000;">
                        ${(preset.shortName || preset.name).charAt(0)}
                    </div>
                    <span style="font-size: 11px; color: #eee; font-family: 'Anton', Impact, sans-serif; letter-spacing: 0.5px;">${preset.shortName || preset.name.split(' ')[0]}</span>
                `;

                btn.onclick = (e) => {
                    e.preventDefault();
                    selectModalPlatform(key);
                };
                socialPickerGrid.appendChild(btn);
            });
        }

        // Live input updates
        [modalHandle, modalLabel].forEach(inp => {
            if (inp) inp.addEventListener('input', updateModalLivePreview);
        });

        if (modalColor && modalColorHex) {
            modalColor.addEventListener('input', (e) => {
                modalColorHex.value = e.target.value;
                updateModalLivePreview();
            });
            modalColorHex.addEventListener('input', (e) => {
                modalColor.value = e.target.value;
                updateModalLivePreview();
            });
        }

        // Open Modal
        document.getElementById('btn-tool-social').onclick = () => {
            socialPickerOverlay.style.display = 'flex';
            selectModalPlatform(selectedPlatform);
            setTimeout(() => {
                if (modalHandle) {
                    modalHandle.focus();
                    modalHandle.select();
                }
            }, 60);
        };

        // Close Modal
        const closeModal = () => {
            socialPickerOverlay.style.display = 'none';
        };
        if (btnCloseSocial) btnCloseSocial.onclick = closeModal;
        if (btnCloseSocialX) btnCloseSocialX.onclick = closeModal;

        // Submit and Add Social Card to Canvas
        if (btnSubmitSocial) {
            btnSubmitSocial.onclick = () => {
                const handle = (modalHandle && modalHandle.value.trim()) ? modalHandle.value.trim() : '@your_channel';
                const label = (modalLabel && modalLabel.value.trim()) ? modalLabel.value.trim() : 'LINK';
                const color = modalColor ? modalColor.value : '#ff2d87';
                
                this.addSocialCardLayer({
                    platform: selectedPlatform,
                    handle: handle,
                    label: label,
                    color: color,
                    glow: 120
                });
                
                closeModal();
            };
        }
        
        document.getElementById('btn-tool-image').onclick = () => {
            document.getElementById('direct-file-input').click();
        };
        document.getElementById('direct-file-input').onchange = (e) => {
            if (e.target.files && e.target.files[0]) {
                const reader = new FileReader();
                reader.onload = (ev) => {
                    this.addImageLayer(ev.target.result);
                };
                reader.readAsDataURL(e.target.files[0]);
            }
        };
        
        // Auto Cutout trigger
        document.getElementById('btn-tool-cutout').onclick = () => {
            const activeLayer = this.getSelectedLayer();
            if (activeLayer && activeLayer.type === 'image') {
                this.performAutoCutout(activeLayer);
            } else {
                alert('Please select an Image layer to use the Auto Cutout tool!');
            }
        };
        
        // Image Cutout Refine from Right panel
        document.getElementById('btn-img-cutout-refine').onclick = () => {
            const activeLayer = this.getSelectedLayer();
            if (activeLayer && activeLayer.type === 'image') {
                this.performAutoCutout(activeLayer);
            }
        };
        
        // Floating transformer action keys (Duplicate, Delete, Scissors)
        document.getElementById('btn-float-duplicate').onclick = () => this.duplicateSelectedLayer();
        document.getElementById('btn-float-delete').onclick = () => this.deleteSelectedLayer();
        document.getElementById('btn-float-cutout').onclick = () => {
            const activeLayer = this.getSelectedLayer();
            if (activeLayer && activeLayer.type === 'image') {
                this.performAutoCutout(activeLayer);
            }
        };
        
        // Undo / Redo Click Bindings
        document.getElementById('btn-undo').onclick = () => this.undo();
        document.getElementById('btn-redo').onclick = () => this.redo();
        
        // Export actions -> Open Interactive Output Showcase
        document.getElementById('btn-export-png').onclick = () => this.openOutputModal();
        document.getElementById('btn-export-top').onclick = () => this.openOutputModal();
        
        // Image properties events
        const imgOpacity = document.getElementById('img-opacity');
        imgOpacity.oninput = (e) => {
            document.getElementById('val-img-opacity').innerText = e.target.value;
            const activeLayer = this.getSelectedLayer();
            if (activeLayer && activeLayer.type === 'image') {
                activeLayer.opacity = parseInt(e.target.value) / 100;
                this.drawCanvas();
            }
        };
        
        document.getElementById('btn-img-flip-h').onclick = () => {
            const activeLayer = this.getSelectedLayer();
            if (activeLayer && activeLayer.type === 'image') {
                activeLayer.flipH = !activeLayer.flipH;
                this.drawCanvas();
                this.pushHistory();
            }
        };
        document.getElementById('btn-img-flip-v').onclick = () => {
            const activeLayer = this.getSelectedLayer();
            if (activeLayer && activeLayer.type === 'image') {
                activeLayer.flipV = !activeLayer.flipV;
                this.drawCanvas();
                this.pushHistory();
            }
        };
        
        // Text Properties Events
        const textVal = document.getElementById('text-val');
        textVal.oninput = (e) => {
            const activeLayer = this.getSelectedLayer();
            if (activeLayer && activeLayer.type === 'text') {
                activeLayer.text = e.target.value;
                this.drawCanvas();
            }
        };
        textVal.onchange = () => this.pushHistory();
        
        const textFont = document.getElementById('text-font');
        textFont.onchange = (e) => {
            const activeLayer = this.getSelectedLayer();
            if (activeLayer && activeLayer.type === 'text') {
                activeLayer.font = e.target.value;
                this.drawCanvas();
                this.pushHistory();
            }
        };
        
        const textColor = document.getElementById('text-color');
        const textColorHex = document.getElementById('text-color-hex');
        textColor.oninput = (e) => {
            textColorHex.value = e.target.value;
            const activeLayer = this.getSelectedLayer();
            if (activeLayer && activeLayer.type === 'text') {
                activeLayer.color = e.target.value;
                this.drawCanvas();
            }
        };
        textColor.onchange = () => this.pushHistory();
        textColorHex.onchange = (e) => {
            textColor.value = e.target.value;
            const activeLayer = this.getSelectedLayer();
            if (activeLayer && activeLayer.type === 'text') {
                activeLayer.color = e.target.value;
                this.drawCanvas();
                this.pushHistory();
            }
        };
        
        const textSize = document.getElementById('text-size');
        textSize.oninput = (e) => {
            document.getElementById('val-text-size').innerText = e.target.value;
            const activeLayer = this.getSelectedLayer();
            if (activeLayer && activeLayer.type === 'text') {
                activeLayer.size = parseInt(e.target.value);
                this.drawCanvas();
            }
        };
        textSize.onchange = () => this.pushHistory();
        
        document.getElementById('btn-text-bold').onclick = () => {
            const activeLayer = this.getSelectedLayer();
            if (activeLayer && activeLayer.type === 'text') {
                activeLayer.bold = !activeLayer.bold;
                this.drawCanvas();
                this.pushHistory();
            }
        };
        document.getElementById('btn-text-italic').onclick = () => {
            const activeLayer = this.getSelectedLayer();
            if (activeLayer && activeLayer.type === 'text') {
                activeLayer.italic = !activeLayer.italic;
                this.drawCanvas();
                this.pushHistory();
            }
        };
        
        const aligns = { 'left': 'btn-text-align-left', 'center': 'btn-text-align-center', 'right': 'btn-text-align-right' };
        Object.entries(aligns).forEach(([align, btnId]) => {
            document.getElementById(btnId).onclick = () => {
                const activeLayer = this.getSelectedLayer();
                if (activeLayer && activeLayer.type === 'text') {
                    activeLayer.align = align;
                    this.drawCanvas();
                    this.pushHistory();
                }
            };
        });
        
        // Brush Tools Properties Events
        const drawColor = document.getElementById('draw-color');
        const drawColorHex = document.getElementById('draw-color-hex');
        drawColor.oninput = (e) => {
            drawColorHex.value = e.target.value;
            this.brushColor = e.target.value;
        };
        drawColorHex.onchange = (e) => {
            drawColor.value = e.target.value;
            this.brushColor = e.target.value;
        };
        
        const drawSize = document.getElementById('draw-size');
        drawSize.oninput = (e) => {
            document.getElementById('val-draw-size').innerText = e.target.value;
            this.brushSize = parseInt(e.target.value);
        };
        
        const drawOpacity = document.getElementById('draw-opacity');
        drawOpacity.oninput = (e) => {
            document.getElementById('val-draw-opacity').innerText = e.target.value;
            this.brushOpacity = parseInt(e.target.value) / 100;
        };
        
        document.getElementById('btn-draw-clear').onclick = () => {
            // Find drawing layer and clear its strokes
            const drawLayer = this.layers.find(l => l.type === 'draw');
            if (drawLayer) {
                drawLayer.paths = [];
                this.drawCanvas();
                this.pushHistory();
            }
        };
        
        // Social Card Properties Events
        const socialPlatform = document.getElementById('social-platform');
        socialPlatform.onchange = (e) => {
            const activeLayer = this.getSelectedLayer();
            if (activeLayer && activeLayer.type === 'social') {
                const presetKey = e.target.value;
                const preset = SOCIAL_PRESETS[presetKey] || SOCIAL_PRESETS.instagram;
                activeLayer.platform = presetKey;
                activeLayer.label = preset.name;
                activeLayer.handle = preset.handle;
                activeLayer.color = preset.color;
                activeLayer.name = `${preset.name} Card`;
                
                document.getElementById('social-label').value = preset.name;
                document.getElementById('social-handle').value = preset.handle;
                document.getElementById('social-color').value = preset.color;
                document.getElementById('social-color-hex').value = preset.color;
                
                this.drawCanvas();
                this.renderLayersList();
                this.pushHistory();
            }
        };
        
        const socialHandle = document.getElementById('social-handle');
        socialHandle.oninput = (e) => {
            const activeLayer = this.getSelectedLayer();
            if (activeLayer && activeLayer.type === 'social') {
                activeLayer.handle = e.target.value;
                this.drawCanvas();
            }
        };
        socialHandle.onchange = () => this.pushHistory();
        
        const socialLabel = document.getElementById('social-label');
        socialLabel.oninput = (e) => {
            const activeLayer = this.getSelectedLayer();
            if (activeLayer && activeLayer.type === 'social') {
                activeLayer.label = e.target.value;
                this.drawCanvas();
            }
        };
        socialLabel.onchange = () => this.pushHistory();
        
        const socialColor = document.getElementById('social-color');
        const socialColorHex = document.getElementById('social-color-hex');
        socialColor.oninput = (e) => {
            socialColorHex.value = e.target.value;
            const activeLayer = this.getSelectedLayer();
            if (activeLayer && activeLayer.type === 'social') {
                activeLayer.color = e.target.value;
                this.drawCanvas();
            }
        };
        socialColor.onchange = () => this.pushHistory();
        socialColorHex.onchange = (e) => {
            socialColor.value = e.target.value;
            const activeLayer = this.getSelectedLayer();
            if (activeLayer && activeLayer.type === 'social') {
                activeLayer.color = e.target.value;
                this.drawCanvas();
                this.pushHistory();
            }
        };
        
        const socialGlow = document.getElementById('social-glow');
        if (socialGlow) {
            socialGlow.oninput = (e) => {
                document.getElementById('val-social-glow').innerText = e.target.value;
                const activeLayer = this.getSelectedLayer();
                if (activeLayer && activeLayer.type === 'social') {
                    activeLayer.glow = parseInt(e.target.value);
                    this.drawCanvas();
                }
            };
            socialGlow.onchange = () => this.pushHistory();
        }
        
        const socialOpacity = document.getElementById('social-opacity');
        socialOpacity.oninput = (e) => {
            document.getElementById('val-social-opacity').innerText = e.target.value;
            const activeLayer = this.getSelectedLayer();
            if (activeLayer && activeLayer.type === 'social') {
                activeLayer.opacity = parseInt(e.target.value) / 100;
                this.drawCanvas();
            }
        };
        socialOpacity.onchange = () => this.pushHistory();

        document.getElementById('btn-social-copy-test').onclick = () => {
            const activeLayer = this.getSelectedLayer();
            if (activeLayer && activeLayer.type === 'social' && activeLayer.handle) {
                this.copyLayerHandle(activeLayer);
            }
        };

        const btnSocialRedirectTest = document.getElementById('btn-social-redirect-test');
        if (btnSocialRedirectTest) {
            btnSocialRedirectTest.onclick = () => {
                const activeLayer = this.getSelectedLayer();
                if (activeLayer && activeLayer.type === 'social') {
                    const url = this.getSocialRedirectUrl(activeLayer.platform, activeLayer.handle);
                    window.open(url, '_blank');
                }
            };
        }

        // Close Output Modal Buttons
        const btnCloseOutput = document.getElementById('btn-close-output-modal');
        if (btnCloseOutput) btnCloseOutput.onclick = () => this.closeOutputModal();
        const btnCloseOutputBottom = document.getElementById('btn-close-output-modal-bottom');
        if (btnCloseOutputBottom) btnCloseOutputBottom.onclick = () => this.closeOutputModal();

        // Download format buttons inside Output Modal
        const btnDlHtml = document.getElementById('btn-download-interactive-html');
        if (btnDlHtml) btnDlHtml.onclick = () => this.downloadInteractiveHtml();
        const btnDlSvg = document.getElementById('btn-download-interactive-svg');
        if (btnDlSvg) btnDlSvg.onclick = () => this.downloadInteractiveSvg();
        const btnDlPng = document.getElementById('btn-download-clean-png');
        if (btnDlPng) btnDlPng.onclick = () => this.exportPNG();
    }

    // ==========================================
    // AUTHENTICATION & PAGE PUBLISHING
    // ==========================================

    setupAuthAndPublish() {
        const btnOpenAuth = document.getElementById('btn-open-auth');
        const btnCloseAuthX = document.getElementById('btn-close-auth-x');
        const btnGuest = document.getElementById('btn-auth-guest');
        const btnLogout = document.getElementById('btn-header-logout');
        const tabLogin = document.getElementById('auth-tab-login');
        const tabRegister = document.getElementById('auth-tab-register');
        const authForm = document.getElementById('auth-form');

        if (btnOpenAuth) btnOpenAuth.onclick = () => this.openAuthModal('login');
        if (btnCloseAuthX) btnCloseAuthX.onclick = () => this.closeAuthModal(true);
        if (btnGuest) btnGuest.onclick = () => this.closeAuthModal(true);
        if (btnLogout) btnLogout.onclick = () => this.logoutUser();
        if (tabLogin) tabLogin.onclick = () => this.setAuthMode('login');
        if (tabRegister) tabRegister.onclick = () => this.setAuthMode('register');
        if (authForm) {
            authForm.onsubmit = (e) => {
                e.preventDefault();
                this.submitAuthForm();
            };
        }

        const btnPublishSidebar = document.getElementById('btn-publish-page');
        const btnPublishModal = document.getElementById('btn-modal-publish-page');
        if (btnPublishSidebar) btnPublishSidebar.onclick = () => this.publishCurrentPage();
        if (btnPublishModal) btnPublishModal.onclick = () => this.publishCurrentPage();

        // Personal / Professional Profile Mode Switchers
        document.querySelectorAll('[data-profile-mode]').forEach(btn => {
            btn.addEventListener('click', () => {
                const mode = btn.getAttribute('data-profile-mode');
                this.switchProfileMode(mode);
            });
        });

        // Live QR Scan Alert Popup Action Buttons
        const btnPro = document.getElementById('btn-scan-share-professional');
        const btnPers = document.getElementById('btn-scan-share-personal');
        const btnDeny = document.getElementById('btn-scan-deny');
        if (btnPro) btnPro.onclick = () => this.respondToScan('professional');
        if (btnPers) btnPers.onclick = () => this.respondToScan('personal');
        if (btnDeny) btnDeny.onclick = () => this.respondToScan('deny');
    }

    hasAnyPublishedPage() {
        return !!(this.publishedPages.personal || this.publishedPages.professional);
    }

    getActivePublishedPage() {
        return this.publishedPages[this.activeProfileMode] || null;
    }

    async switchProfileMode(mode) {
        const nextMode = mode === 'professional' ? 'professional' : 'personal';
        if (nextMode === this.activeProfileMode) return;

        // Save current unsaved draft in memory before switching
        this.draftLayersByMode[this.activeProfileMode] = this.serializeCanvasLayers();
        this.activeProfileMode = nextMode;

        this.updateAuthUI();

        // Restore draft or fetch published page for target mode
        const draft = this.draftLayersByMode[nextMode];
        if (Array.isArray(draft)) {
            this.applyCanvasStateLayers(draft);
        } else if (this.currentUser && this.publishedPages[nextMode]) {
            await this.loadMySavedPage(nextMode);
        } else {
            this.layers = [];
            this.selectedLayerId = null;
            this.showInspector('none');
            this.drawCanvas();
            this.renderLayersList();
            this.pushHistory();
        }

        // Refresh output showcase preview if open
        const outputOverlay = document.getElementById('output-showcase-overlay');
        if (outputOverlay && outputOverlay.style.display === 'flex') {
            this.openOutputModal();
        }
    }

    applyCanvasStateLayers(savedLayers) {
        this.layers = savedLayers.map(layer => {
            if (layer.type === 'image' && layer.imgSrc) {
                const img = new Image();
                img.onload = () => this.drawCanvas();
                img.src = layer.imgSrc;
                return { ...layer, imgObj: img };
            }
            return { ...layer };
        });
        this.selectedLayerId = null;
        this.showInspector('none');
        this.drawCanvas();
        this.renderLayersList();
        this.pushHistory();
    }

    setAuthMode(mode) {
        this.authMode = mode === 'register' ? 'register' : 'login';
        const tabLogin = document.getElementById('auth-tab-login');
        const tabRegister = document.getElementById('auth-tab-register');
        const displayGroup = document.getElementById('auth-displayname-group');
        const submitBtn = document.getElementById('btn-auth-submit');
        const passInput = document.getElementById('auth-password');
        const errBox = document.getElementById('auth-error-msg');

        if (tabLogin) tabLogin.classList.toggle('active', this.authMode === 'login');
        if (tabRegister) tabRegister.classList.toggle('active', this.authMode === 'register');
        if (displayGroup) displayGroup.style.display = this.authMode === 'register' ? 'block' : 'none';
        if (submitBtn) submitBtn.textContent = this.authMode === 'register' ? 'CREATE ACCOUNT ➔' : 'LOGIN ➔';
        if (passInput) passInput.autocomplete = this.authMode === 'register' ? 'new-password' : 'current-password';
        if (errBox) errBox.style.display = 'none';
    }

    openAuthModal(mode = 'login') {
        this.setAuthMode(mode);
        const overlay = document.getElementById('auth-modal-overlay');
        if (overlay) overlay.style.display = 'flex';
        const userInput = document.getElementById('auth-username');
        if (userInput) setTimeout(() => userInput.focus(), 50);
    }

    closeAuthModal(dismissedAsGuest = false) {
        if (dismissedAsGuest) {
            sessionStorage.setItem('guest_dismissed', '1');
        }
        const overlay = document.getElementById('auth-modal-overlay');
        if (overlay) overlay.style.display = 'none';
    }

    async submitAuthForm() {
        const username = (document.getElementById('auth-username')?.value || '').trim();
        const password = document.getElementById('auth-password')?.value || '';
        const displayName = (document.getElementById('auth-display-name')?.value || '').trim();
        const errBox = document.getElementById('auth-error-msg');
        const submitBtn = document.getElementById('btn-auth-submit');

        if (errBox) errBox.style.display = 'none';
        if (submitBtn) submitBtn.disabled = true;

        try {
            const endpoint = this.authMode === 'register' ? '/api/auth/register' : '/api/auth/login';
            const payload = this.authMode === 'register'
                ? { username, password, display_name: displayName }
                : { username, password };

            const res = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (!res.ok) {
                if (errBox) {
                    errBox.textContent = data.error || 'Authentication failed.';
                    errBox.style.display = 'block';
                }
                return;
            }

            this.currentUser = data.user;
            this.publishedPages = data.pages || { personal: data.page || null, professional: null };
            if (data.companion && data.companion.mochi) {
                this.companionMochi = data.companion.mochi;
            }
            this.updateAuthUI();
            this.closeAuthModal(false);
            this.startScanPolling();
            this.showToast(`🔑 Welcome, @${this.currentUser.username}!`);

            if (this.pendingActionAfterAuth) {
                const fn = this.pendingActionAfterAuth;
                this.pendingActionAfterAuth = null;
                await fn();
            } else if (this.getActivePublishedPage() && this.layers.length === 0) {
                await this.loadMySavedPage(this.activeProfileMode);
            } else if (!this.getActivePublishedPage() && this.publishedPages.professional && this.layers.length === 0) {
                await this.switchProfileMode('professional');
            }
        } catch (err) {
            if (errBox) {
                errBox.textContent = 'Network error: ' + err.message;
                errBox.style.display = 'block';
            }
        } finally {
            if (submitBtn) submitBtn.disabled = false;
        }
    }

    async checkAuthSession(urlParams) {
        try {
            const res = await fetch('/api/auth/me');
            if (!res.ok) return;
            const data = await res.json();
            if (data.authenticated) {
                this.currentUser = data.user;
                this.publishedPages = data.pages || { personal: data.page || null, professional: null };
                if (data.companion && data.companion.mochi) {
                    this.companionMochi = data.companion.mochi;
                }
                this.updateAuthUI();
                this.startScanPolling();
                if (urlParams.get('demo') !== 'social' && this.layers.length === 0) {
                    if (this.publishedPages[this.activeProfileMode]) {
                        await this.loadMySavedPage(this.activeProfileMode);
                    } else if (this.publishedPages.professional) {
                        await this.switchProfileMode('professional');
                    }
                }
            } else {
                this.updateAuthUI();
                this.stopScanPolling();
                const hasUrlMode = urlParams.get('step') || urlParams.get('demo') || urlParams.get('modal');
                if (!hasUrlMode && !sessionStorage.getItem('guest_dismissed')) {
                    this.openAuthModal('login');
                }
            }
        } catch (err) {
            console.warn('Auth session check failed:', err);
        }
    }

    async logoutUser() {
        try {
            await fetch('/api/auth/logout', { method: 'POST' });
        } catch (e) {}
        this.stopScanPolling();
        this.currentUser = null;
        this.publishedPages = { personal: null, professional: null };
        this.draftLayersByMode = { personal: null, professional: null };
        this.companionMochi = null;
        this.mochiDraft = null;
        this.mochiSourceDataUrl = null;
        this.updateAuthUI();
        this.showToast('Logged out.');
    }

    updateAuthUI() {
        const pill = document.getElementById('header-user-pill');
        const nameEl = document.getElementById('header-username');
        const btnLogin = document.getElementById('btn-open-auth');
        const btnLogout = document.getElementById('btn-header-logout');
        const btnMyPage = document.getElementById('btn-header-my-page');
        const sidebarBox = document.getElementById('sidebar-publish-status');
        const sidebarLink = document.getElementById('sidebar-publish-link');
        const sidebarBadge = document.getElementById('sidebar-publish-badge');
        const modalLinkRow = document.getElementById('modal-publish-link-row');
        const modalLink = document.getElementById('modal-publish-link');
        const titleInput = document.getElementById('publish-title-input');
        const btnPubSidebar = document.getElementById('btn-publish-page');
        const btnPubModal = document.getElementById('btn-modal-publish-page');

        const isPro = this.activeProfileMode === 'professional';
        const modeWord = isPro ? 'PROFESSIONAL' : 'PERSONAL';
        document.querySelectorAll('[data-profile-mode]').forEach(btn => {
            btn.classList.toggle('active', btn.getAttribute('data-profile-mode') === this.activeProfileMode);
        });
        if (btnPubSidebar) btnPubSidebar.textContent = `☁️ PUBLISH ${modeWord} PAGE`;
        if (btnPubModal) btnPubModal.innerHTML = `<span>☁️</span> Publish / Update ${isPro ? 'Professional' : 'Personal'} Page`;
        if (sidebarBadge) sidebarBadge.textContent = modeWord;

        const activePage = this.getActivePublishedPage();

        if (this.currentUser) {
            if (pill) pill.style.display = 'inline-flex';
            if (nameEl) nameEl.textContent = `@${this.currentUser.username}`;
            if (btnLogin) btnLogin.style.display = 'none';
            if (btnLogout) btnLogout.style.display = 'inline-flex';

            if (titleInput) {
                titleInput.value = (activePage && activePage.title)
                    || `${this.currentUser.display_name} (${isPro ? 'Professional' : 'Personal'})`;
            }

            if (activePage && activePage.page_path) {
                const publicQrUrl = `${window.location.origin}${activePage.page_path}`;
                const previewUrl = `${activePage.page_path}?preview=${this.activeProfileMode}`;
                if (btnMyPage) {
                    btnMyPage.href = previewUrl;
                    btnMyPage.style.display = 'inline-flex';
                }
                if (sidebarBox && sidebarLink) {
                    sidebarBox.style.display = 'block';
                    sidebarLink.href = previewUrl;
                    sidebarLink.textContent = publicQrUrl;
                }
                if (modalLinkRow && modalLink) {
                    modalLinkRow.style.display = 'block';
                    modalLink.href = previewUrl;
                    modalLink.textContent = `${publicQrUrl} (${isPro ? 'Professional' : 'Personal'} Preview)`;
                }
            } else {
                if (btnMyPage) btnMyPage.style.display = 'none';
                if (sidebarBox) sidebarBox.style.display = 'none';
                if (modalLinkRow) modalLinkRow.style.display = 'none';
            }
        } else {
            if (pill) pill.style.display = 'none';
            if (btnLogin) btnLogin.style.display = 'inline-flex';
            if (btnLogout) btnLogout.style.display = 'none';
            if (btnMyPage) btnMyPage.style.display = 'none';
            if (sidebarBox) sidebarBox.style.display = 'none';
            if (modalLinkRow) modalLinkRow.style.display = 'none';
        }
    }

    serializeCanvasLayers() {
        return this.layers.map(layer => {
            const copy = { ...layer };
            delete copy.imgObj;
            if (copy.type === 'draw' && Array.isArray(copy.paths)) {
                copy.paths = copy.paths.map(p => ({
                    ...p,
                    points: (p.points || []).map(pt => ({ x: pt.x, y: pt.y }))
                }));
            }
            return copy;
        });
    }

    async loadMySavedPage(profileType = null) {
        const mode = profileType === 'professional' ? 'professional' : (profileType === 'personal' ? 'personal' : this.activeProfileMode);
        try {
            const res = await fetch(`/api/pages/mine?profile_type=${encodeURIComponent(mode)}`);
            if (!res.ok) return;
            const data = await res.json();
            if (!data.exists || !data.page) return;

            const savedLayers = Array.isArray(data.page.canvas_state) ? data.page.canvas_state : [];
            if (savedLayers.length === 0) return;

            this.draftLayersByMode[mode] = savedLayers;
            if (mode !== this.activeProfileMode) return;

            this.applyCanvasStateLayers(savedLayers);
            this.updateAuthUI();
            this.setStep(3);
            this.showToast(`📂 Loaded your ${mode} KeyChain page!`);
        } catch (err) {
            console.warn('Failed to load saved page:', err);
        }
    }

    async publishCurrentPage(opts = {}) {
        if (!this.currentUser) {
            this.pendingActionAfterAuth = () => this.publishCurrentPage(opts);
            this.openAuthModal('login');
            this.showToast('Please log in to publish your page.');
            return false;
        }

        try {
            const mode = this.activeProfileMode;
            const exportCanvas = this.compileExportCanvas();
            const imageData = exportCanvas.toDataURL('image/png');
            const titleInput = document.getElementById('publish-title-input');
            const activePage = this.getActivePublishedPage();

            const title = (titleInput && titleInput.value.trim())
                || (activePage && activePage.title)
                || `${this.currentUser.display_name} (${mode})`;

            const hotspots = this.layers
                .filter(l => l.visible && l.type === 'social')
                .map(l => ({
                    id: l.id,
                    platform: l.platform || 'custom',
                    label: l.label || 'LINK',
                    handle: l.handle || '',
                    redirect_url: this.getSocialRedirectUrl(l.platform, l.handle),
                    color: l.color || '#ff2d87',
                    x: l.x,
                    y: l.y,
                    width: l.width,
                    height: l.height,
                    rotation: l.rotation || 0,
                    copied: !!l.copied
                }));

            const serialized = this.serializeCanvasLayers();
            this.draftLayersByMode[mode] = serialized;

            const res = await fetch('/api/pages/save', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    profile_type: mode,
                    title,
                    qr_label: `@${this.currentUser.username}`,
                    image_data: imageData,
                    hotspots,
                    canvas_state: serialized
                })
            });

            const data = await res.json();
            if (!res.ok) {
                this.showToast(data.error || 'Failed to publish page.');
                return false;
            }

            this.publishedPages = data.pages || { ...this.publishedPages, [mode]: data.page };
            this.updateAuthUI();
            if (!opts.silentIfUnchanged) {
                this.showToast(`☁️ Published ${mode} page!`);
            }
            return true;
        } catch (err) {
            this.showToast('Publish error: ' + err.message);
            return false;
        }
    }

    // ==========================================
    // LIVE QR SCAN APPROVAL GATE
    // ==========================================

    startScanPolling() {
        this.stopScanPolling();
        if (!this.currentUser) return;
        this.pollPendingScans();
        this.scanPollTimer = setInterval(() => this.pollPendingScans(), 1500);
    }

    stopScanPolling() {
        if (this.scanPollTimer) {
            clearInterval(this.scanPollTimer);
            this.scanPollTimer = null;
        }
    }

    playScanChime() {
        try {
            const AudioCtx = window.AudioContext || window.webkitAudioContext;
            if (!AudioCtx) return;
            const ctx = new AudioCtx();
            const now = ctx.currentTime;
            [660, 880].forEach((freq, i) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.type = 'sine';
                osc.frequency.value = freq;
                gain.gain.setValueAtTime(0.08, now + i * 0.11);
                gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.11 + 0.14);
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.start(now + i * 0.11);
                osc.stop(now + i * 0.11 + 0.15);
            });
        } catch (e) {}
    }

    async pollPendingScans() {
        if (!this.currentUser) return;
        try {
            const res = await fetch('/api/scans/pending', { cache: 'no-store' });
            if (!res.ok) return;
            const data = await res.json();
            const list = data.pending || [];

            if (list.length === 0) {
                if (this.activeScanId) {
                    this.activeScanId = null;
                    const overlay = document.getElementById('scan-alert-overlay');
                    if (overlay) overlay.style.display = 'none';
                }
                return;
            }

            const nextScan = list.find(s => !this.handledScanIds.has(s.scan_id));
            if (!nextScan) return;

            if (this.activeScanId !== nextScan.scan_id) {
                this.activeScanId = nextScan.scan_id;
                this.showScanAlertModal(nextScan, data.has_personal, data.has_professional);
            }
        } catch (e) {}
    }

    showScanAlertModal(scan, hasPersonal, hasPro) {
        const overlay = document.getElementById('scan-alert-overlay');
        const deviceEl = document.getElementById('scan-alert-device');
        const errBox = document.getElementById('scan-alert-error');
        const btnPro = document.getElementById('btn-scan-share-professional');
        const btnPers = document.getElementById('btn-scan-share-personal');
        const proBadge = document.getElementById('scan-pro-badge');
        const persBadge = document.getElementById('scan-personal-badge');

        if (deviceEl) deviceEl.textContent = scan.scanner_info || 'Mobile QR Scanner';
        if (errBox) errBox.style.display = 'none';

        if (btnPro) btnPro.disabled = !hasPro;
        if (btnPers) btnPers.disabled = !hasPersonal;
        if (proBadge) proBadge.textContent = hasPro ? 'PUBLISHED' : 'NOT PUBLISHED';
        if (persBadge) persBadge.textContent = hasPersonal ? 'PUBLISHED' : 'NOT PUBLISHED';

        if (overlay) {
            overlay.style.display = 'flex';
            this.playScanChime();
        }
    }

    async respondToScan(choice) {
        if (!this.activeScanId) return;
        const scanId = this.activeScanId;
        const errBox = document.getElementById('scan-alert-error');
        const overlay = document.getElementById('scan-alert-overlay');

        try {
            const res = await fetch(`/api/scans/${encodeURIComponent(scanId)}/decide`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ choice })
            });
            const data = await res.json();
            if (!res.ok) {
                if (errBox) {
                    errBox.textContent = data.error || 'Could not apply choice.';
                    errBox.style.display = 'block';
                }
                return;
            }

            this.handledScanIds.add(scanId);
            this.activeScanId = null;
            if (overlay) overlay.style.display = 'none';

            if (choice === 'professional') {
                this.showToast('💼 Shared your Professional Page!');
            } else if (choice === 'personal') {
                this.showToast('✨ Shared your Personal Page!');
            } else {
                this.showToast('🚫 Scan declined — page not shared.');
            }
        } catch (err) {
            if (errBox) {
                errBox.textContent = 'Network error: ' + err.message;
                errBox.style.display = 'block';
            }
        }
    }

    // ========================================================
    // 0.96" OLED (128x64) 1-BIT PIXEL-ART MOCHI FORGE
    // ========================================================

    getCompanionMochi() {
        if (this.companionMochi && this.companionMochi.oled_idle_open_b64 && this.companionMochi.oled_idle_w === 128) {
            return this.companionMochi;
        }
        return null;
    }

    setupMochiQuiz() {
        if (!window.MochiEngine) return;
        this.mochiActiveMood = 0;
        this.mochiOledTint = 'white';
        this.mochiPendingName = 'MOCHI';

        const btnOpen = document.getElementById('btn-open-mochi-quiz');
        const btnClose = document.getElementById('btn-close-mochi-quiz');
        const btnCloseX = document.getElementById('btn-close-mochi-quiz-x');
        const btnSubmit = document.getElementById('btn-mochi-submit');
        const btnCopyPrompt = document.getElementById('btn-mochi-copy-prompt');
        const btnSaveSync = document.getElementById('btn-mochi-save-and-sync');
        const dropZone = document.getElementById('mochi-drop-zone');
        const fileInput = document.getElementById('mochi-file-input');
        const stageCanvas = document.getElementById('mochi-2d-canvas');

        if (btnOpen) btnOpen.onclick = () => this.openMochiQuiz();
        if (btnClose) btnClose.onclick = () => this.closeMochiQuiz();
        if (btnCloseX) btnCloseX.onclick = () => this.closeMochiQuiz();
        if (btnSaveSync) btnSaveSync.onclick = () => this.saveCompanion(true);

        if (btnCopyPrompt) {
            const magicPrompt = [
                'Create a detailed 5x5 pixel-art sprite sheet (25 equal square panels arranged in 5 rows by 5 columns with clean pure-black spacing between every character, NO grid lines, NO borders, NO text, NO labels, NO numbers) of the character in this image redrawn as an expressive, adorable 1-bit monochrome pixel-art chibi pet for a 128x64 0.96-inch OLED screen.',
                'Style: pure pitch-black (#000000) background, crisp flat pure-white (#FFFFFF) fills with rich, sharp 1-pixel black manga ink details (distinct hair strands, bangs, eyelashes, nose dot, expressive mouths/smiles, cheek blush ticks, collar & sleeve folds) and pure-black outfits/glasses with crisp 1-pixel white rim outlines and lens highlights. Cute oversized chibi head, tiny stubby body, consistent character size and proportions in all 25 panels. Strictly pure black and pure white pixels only, zero gray, zero dithering.',
                'Row 1 (left to right):',
                '1. IDLE: Looking forward, detailed sparkling eyes (or iconic glasses with shine), tiny nose dot, gentle relaxed smile.',
                '2. HALF BLINK: Same calm pose as #1 with eyelids halfway lowered.',
                '3. BLINK: Same calm pose as #1 with both eyes peacefully closed in soft curved blink lines.',
                '4. LOOK LEFT: Curious glance slightly left, slight head tilt, playful small smile.',
                '5. LOOK RIGHT: Curious glance slightly right, slight head tilt, cheeky smile.',
                'Row 2 (left to right):',
                '6. WINK: Playful wink (one eye closed \'>\', one eye open), cute confident grin.',
                '7. SMILE: Big joyful beaming open smile (:D), happy \'^ ^\' eyes, cute cheek blush marks.',
                '8. LAUGH: Laughing happily with \'> <\' squeezed eyes, wide open laugh, joyful bouncy shoulders.',
                '9. WAVE 1: Friendly greeting with one little hand raised waving tilted left and warm smile.',
                '10. WAVE 2: Same friendly greeting with the raised waving hand tilted right.',
                'Row 3 (left to right):',
                '11. CHEER 1: Both little arms raised high cheering excitedly, sparkly eyes.',
                '12. CHEER 2: Joyful mini-jump cheer pose with tiny stars around head.',
                '13. SURPRISED: Big wide surprised eyes, tiny \'O\' mouth, shocked cute pose.',
                '14. LOVE 1: Adoring heart-shaped eyes, rosy cheek blush ticks, sweet smile.',
                '15. LOVE 2: Shy affectionate pose hugging self with heart eyes and tiny floating hearts.',
                'Row 4 (left to right):',
                '16. PETTED 1: Blissful purring face, cozy closed \'u u\' happy eyes, blush marks.',
                '17. PETTED 2: Leaning happily into head pats with cute \':3\' cat smile and sparkles.',
                '18. DANCE 1: Grooving dance pose leaning left with happy smirk and tiny music note.',
                '19. DANCE 2: Grooving dance pose leaning right with joyful grin and tiny music note.',
                '20. THINK: Curious head tilt, little hand on chin, pondering \'o\' mouth.',
                'Row 5 (left to right):',
                '21. DIZZY 1: Dizzy chibi leaning left with bold swirling \'@ @\' spiral eyes, squiggly mouth, tiny stars.',
                '22. DIZZY 2: Dizzy chibi leaning right with swirling \'@ @\' eyes, woozy tongue-out mouth, orbiting stars.',
                '23. SLEEPY: Drowsy half-closed eyes, tiny sleepy yawn.',
                '24. ZZZ: Peaceful sleeping chibi with closed eyes, tiny sleep bubble and floating \'z\'.',
                '25. GRIEVE/COMFORT: Deeply comforting chibi with big glistening teary eyes, falling teardrop, soft empathetic smile, holding a glowing white pixel heart.'
            ].join('\n');
            btnCopyPrompt.onclick = async () => {
                try {
                    await navigator.clipboard.writeText(magicPrompt);
                    const old = btnCopyPrompt.textContent;
                    btnCopyPrompt.textContent = '✅ COPIED! PASTE IN GEMINI / CHATGPT';
                    setTimeout(() => { btnCopyPrompt.textContent = old; }, 2200);
                    this.showToast('📋 Copied 5×5 (25-Pose) Chibi Prompt! Paste it + your character photo into Gemini or ChatGPT.');
                } catch (e) {
                    window.prompt('Copy this 5×5 Chibi Pet prompt:', magicPrompt);
                }
            };
        }

        if (btnSubmit) {
            btnSubmit.onclick = () => {
                if (!this.mochiSourceDataUrl) return;
                this.generateMochiFromSource(this.mochiSourceDataUrl);
            };
        }

        const btnPet = document.getElementById('btn-mochi-pet');
        const btnSmile = document.getElementById('btn-mochi-smile');
        const btnDizzy = document.getElementById('btn-mochi-dizzy');
        const btnComfort = document.getElementById('btn-mochi-comfort');
        if (btnPet) {
            btnPet.onclick = () => {
                if (!this.mochi2DStage) return;
                const res = this.mochi2DStage.pet();
                const bondEl = document.getElementById('mochi-pet-bond');
                if (bondEl) bondEl.textContent = `♥ Bond ${res.bond}`;
                this.updatePetSpeechUI(9);
                if (this.esp32 && this.esp32.isConnected) {
                    this.esp32.sendLine('SET_MOOD|9|3000').catch(() => {});
                }
            };
        }
        if (btnSmile) {
            btnSmile.onclick = () => {
                if (!this.mochi2DStage) return;
                this.mochi2DStage.trigger(1, 3000);
                this.updatePetSpeechUI(1);
                if (this.esp32 && this.esp32.isConnected) {
                    this.esp32.sendLine('SET_MOOD|1|3000').catch(() => {});
                }
            };
        }
        if (btnDizzy) {
            btnDizzy.onclick = () => {
                if (!this.mochi2DStage) return;
                this.mochi2DStage.dizzy();
                this.updatePetSpeechUI(10);
                if (this.esp32 && this.esp32.isConnected) {
                    this.esp32.sendLine('SET_MOOD|10|3200').catch(() => {});
                }
            };
        }
        if (btnComfort) {
            btnComfort.onclick = () => {
                if (!this.mochi2DStage) return;
                this.mochi2DStage.comfortMe();
                this.updatePetSpeechUI(8);
                if (this.esp32 && this.esp32.isConnected) {
                    this.esp32.sendLine('SET_MOOD|8|6000').catch(() => {});
                }
            };
        }

        if (dropZone && fileInput) {
            dropZone.onclick = () => fileInput.click();
            fileInput.onchange = (e) => {
                if (e.target.files && e.target.files[0]) {
                    this.handleMochiFile(e.target.files[0]);
                    fileInput.value = '';
                }
            };
            dropZone.addEventListener('dragover', (e) => {
                e.preventDefault();
                dropZone.classList.add('dragover');
            });
            dropZone.addEventListener('dragleave', () => dropZone.classList.remove('dragover'));
            dropZone.addEventListener('drop', (e) => {
                e.preventDefault();
                dropZone.classList.remove('dragover');
                if (e.dataTransfer.files && e.dataTransfer.files[0]) {
                    this.handleMochiFile(e.dataTransfer.files[0]);
                }
            });
        }

        if (stageCanvas && window.MochiEngine.Mochi2DStage) {
            this.mochi2DStage = new window.MochiEngine.Mochi2DStage(stageCanvas);

            // Spot-based petting: head = happy head-pats (9), chest/heart = grieve/comfort with you (8)
            stageCanvas.addEventListener('click', (e) => {
                if (!this.mochiDraft && !this.getCompanionMochi()) return;
                const rect = stageCanvas.getBoundingClientRect();
                const oledX = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 128;
                const oledY = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 64;
                const res = this.mochi2DStage.petAt(oledX, oledY);
                const bondEl = document.getElementById('mochi-pet-bond');
                if (bondEl) bondEl.textContent = `♥ Bond ${res.bond}`;
                this.updatePetSpeechUI(res.mood);
                if (this.esp32 && this.esp32.isConnected) {
                    this.esp32.sendLine(`SET_MOOD|${res.mood}|4000`).catch(() => {});
                }
            });

            // Swing/shake mouse back-and-forth across the pet -> act dizzy!
            let lastX = null;
            let lastDir = 0;
            let flips = 0;
            let lastFlipAt = 0;
            stageCanvas.addEventListener('mousemove', (e) => {
                if (!this.mochiDraft && !this.getCompanionMochi()) return;
                const now = performance.now();
                if (now - lastFlipAt > 750) flips = 0;
                if (lastX !== null) {
                    const dx = e.clientX - lastX;
                    if (Math.abs(dx) > 6) {
                        const dir = dx > 0 ? 1 : -1;
                        if (lastDir && dir !== lastDir) {
                            flips += 1;
                            lastFlipAt = now;
                            if (flips >= 5) {
                                flips = 0;
                                this.mochi2DStage.dizzy();
                                this.updatePetSpeechUI(10);
                                if (this.esp32 && this.esp32.isConnected) {
                                    this.esp32.sendLine('SET_MOOD|10|3200').catch(() => {});
                                }
                            }
                        }
                        lastDir = dir;
                    }
                }
                lastX = e.clientX;
            });
        }
    }

    setMochiProgress(visible, pct = 0, label = '') {
        const wrap = document.getElementById('mochi-progress-wrap');
        const bar = document.getElementById('mochi-progress-bar');
        const lbl = document.getElementById('mochi-progress-label');
        const pctEl = document.getElementById('mochi-progress-pct');
        if (!wrap) return;
        wrap.style.display = visible ? 'block' : 'none';
        if (bar) bar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
        if (lbl && label) lbl.textContent = label;
        if (pctEl) pctEl.textContent = `${Math.round(pct)}%`;
    }

    updatePetSpeechUI(moodId) {
        const el = document.getElementById('mochi-pet-speech');
        if (!el || !window.MochiEngine || !window.MochiEngine.PET_SPEECH) return;
        const line = window.MochiEngine.PET_SPEECH[moodId] || window.MochiEngine.PET_SPEECH[0];
        el.textContent = `"${line}"`;
    }

    openMochiQuiz() {
        const overlay = document.getElementById('mochi-quiz-overlay');
        const errBox = document.getElementById('mochi-quiz-error');
        if (!overlay || !window.MochiEngine) return;
        if (errBox) errBox.style.display = 'none';
        this.setMochiProgress(false, 0, '');

        const existing = this.getCompanionMochi();
        this.mochiDraft = existing ? JSON.parse(JSON.stringify(existing)) : null;
        this.applyMochiDraftToUI();
        overlay.style.display = 'flex';

        if (this.mochi2DStage) {
            this.mochi2DStage.setTint('white');
            this.mochi2DStage.setViewMode('idle');
            this.mochi2DStage.start();
        }
    }

    closeMochiQuiz() {
        if (this.mochi2DStage) this.mochi2DStage.stop();
        if (this.mochiPreviewTimer) {
            clearInterval(this.mochiPreviewTimer);
            this.mochiPreviewTimer = null;
        }
        const overlay = document.getElementById('mochi-quiz-overlay');
        if (overlay) overlay.style.display = 'none';
    }

    applyMochiDraftToUI() {
        const m = this.mochiDraft;
        const emptyHint = document.getElementById('mochi-stage-empty');
        const btnSaveSync = document.getElementById('btn-mochi-save-and-sync');
        const badgeEl = document.getElementById('mochi-oled-res-badge');
        const strip = document.getElementById('mochi-frames-strip');

        if (m && m.oled_idle_open_b64) {
            if (emptyHint) emptyHint.style.display = 'none';
            if (btnSaveSync) btnSaveSync.disabled = false;
            const frameCount = (Array.isArray(m.oled_frames_b64) && m.oled_frames_b64.length) || (m.has_multi_ai_frames ? 4 : 1);
            if (badgeEl) badgeEl.textContent = `${m.name || 'MOCHI'} · ${frameCount > 1 ? `${frameCount} POSES` : '128×64'}`;
            if (this.mochi2DStage) {
                this.mochi2DStage.loadMochi(m);
            }
            if (strip) {
                const pngs = Array.isArray(m.frames_png) && m.frames_png.length > 1
                    ? m.frames_png
                    : (m.has_multi_ai_frames && m.frame_open_png
                        ? [m.frame_open_png, m.frame_happy_png || m.frame_open_png, m.frame_dizzy_png || m.frame_open_png, m.frame_comfort_png || m.frame_open_png]
                        : []);
                const metas = Array.isArray(m.frame_meta) && m.frame_meta.length === pngs.length
                    ? m.frame_meta
                    : [
                        { label: 'IDLE', mood: 0 },
                        { label: 'SMILE', mood: 1 },
                        { label: 'DIZZY', mood: 10 },
                        { label: 'GRIEVE', mood: 8 }
                    ];
                if (pngs.length > 1) {
                    strip.innerHTML = '';
                    strip.style.gridTemplateColumns = pngs.length === 36 ? 'repeat(6, 1fr)' : (pngs.length === 25 ? 'repeat(5, 1fr)' : 'repeat(4, 1fr)');
                    pngs.forEach((src, idx) => {
                        const meta = metas[idx] || { label: `F${idx + 1}`, mood: 0 };
                        const cell = document.createElement('button');
                        cell.type = 'button';
                        cell.title = `Preview ${meta.label}`;
                        cell.style.cssText = 'text-align:center;background:#000;border:1px solid #334155;padding:2px;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:1px;';
                        cell.innerHTML = `<img src="${src}" alt="${meta.label}" style="width:100%;height:34px;object-fit:contain;image-rendering:pixelated;display:block;"><span style="font-size:8.5px;color:#cbd5e1;font-family:var(--font-heading);letter-spacing:0.3px;">${meta.label}</span>`;
                        cell.onclick = () => {
                            if (!this.mochi2DStage) return;
                            this.mochi2DStage.trigger(meta.mood || 0, 3200);
                            this.updatePetSpeechUI(meta.mood || 0);
                            if (this.esp32 && this.esp32.isConnected) {
                                this.esp32.sendLine(`SET_MOOD|${meta.mood || 0}|3200`).catch(() => {});
                            }
                        };
                        strip.appendChild(cell);
                    });
                    strip.style.display = 'grid';
                } else {
                    strip.innerHTML = '';
                    strip.style.display = 'none';
                }
            }
        } else {
            if (emptyHint) emptyHint.style.display = 'flex';
            if (btnSaveSync) btnSaveSync.disabled = true;
            if (badgeEl) badgeEl.textContent = '128×64';
            if (strip) strip.style.display = 'none';
            if (this.mochi2DStage) {
                this.mochi2DStage.loadMochi(null);
            }
        }
    }

    handleMochiFile(file) {
        const reader = new FileReader();
        reader.onload = (ev) => {
            this.mochiSourceDataUrl = ev.target.result;
            const stem = (file.name || 'MOCHI').replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9 _-]+/g, '').trim().slice(0, 12).toUpperCase();
            this.mochiPendingName = stem || 'MOCHI';

            const placeholder = document.getElementById('mochi-drop-placeholder');
            const previewWrap = document.getElementById('mochi-selected-preview-wrap');
            const previewImg = document.getElementById('mochi-selected-preview');
            const fnameEl = document.getElementById('mochi-selected-filename');
            const btnSubmit = document.getElementById('btn-mochi-submit');

            if (placeholder) placeholder.style.display = 'none';
            if (previewImg) previewImg.src = this.mochiSourceDataUrl;
            if (previewWrap) previewWrap.style.display = 'flex';
            if (fnameEl) fnameEl.textContent = `${file.name} · Click Submit Image below`;
            if (btnSubmit) btnSubmit.disabled = false;
            this.setMochiProgress(false, 0, '');
        };
        reader.readAsDataURL(file);
    }

    async generateMochiFromSource(dataUrl) {
        const errBox = document.getElementById('mochi-quiz-error');
        const btnSubmit = document.getElementById('btn-mochi-submit');
        const geminiKeyInput = document.getElementById('mochi-gemini-key');

        if (errBox) errBox.style.display = 'none';
        if (btnSubmit) btnSubmit.disabled = true;

        this.setMochiProgress(true, 22, 'Reading chibi image...');
        const timer1 = setTimeout(() => this.setMochiProgress(true, 58, 'Slicing emotions & stripping background...'), 200);
        const timer2 = setTimeout(() => this.setMochiProgress(true, 86, 'Packing 128×64 bitmaps for 0.96" OLED...'), 450);

        try {
            const payload = {
                image: dataUrl,
                name: this.mochiPendingName || 'MOCHI',
                style: 'sheet_2x2'
            };

            const res = await fetch('/api/mochi/generate', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await res.json();
            clearTimeout(timer1);
            clearTimeout(timer2);

            if (!res.ok) {
                throw new Error(data.error || 'Failed to generate Chibi Pet.');
            }

            this.setMochiProgress(true, 100, 'Ready! Click "Put on ESP32" to sync.');
            this.mochiDraft = data.mochi;
            this.applyMochiDraftToUI();
            if (this.mochi2DStage) this.mochi2DStage.trigger(5, 2600);
            this.updatePetSpeechUI(5);
            this.showToast(`👾 ${data.mochi.name} is ready with animations & emotions!`);
        } catch (err) {
            clearTimeout(timer1);
            clearTimeout(timer2);
            this.setMochiProgress(false, 0, '');
            if (errBox) {
                errBox.textContent = err.message;
                errBox.style.display = 'block';
            }
        } finally {
            if (btnSubmit) btnSubmit.disabled = false;
        }
    }

    renderMochiQuizCanvas() {
        if (this.mochi2DStage) this.mochi2DStage.renderNow();
    }

    async saveCompanion(openEsp32After = false) {
        const errBox = document.getElementById('mochi-quiz-error');
        if (errBox) errBox.style.display = 'none';

        const draft = this.mochiDraft || this.getCompanionMochi();
        if (!draft || !draft.oled_idle_open_b64) {
            if (errBox) {
                errBox.textContent = 'Please drop a character image first so we can generate its 128×64 OLED blinking Mochi.';
                errBox.style.display = 'block';
            }
            return;
        }

        if (!this.currentUser) {
            this.companionMochi = draft;
            this.pendingActionAfterAuth = () => this.saveCompanion(openEsp32After);
            this.closeMochiQuiz();
            this.openAuthModal('login');
            this.showToast('Log in to save your 0.96" OLED Mochi!');
            return;
        }

        try {
            const res = await fetch('/api/companion', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ mochi: draft })
            });
            const data = await res.json();
            if (!res.ok) {
                if (errBox) {
                    errBox.textContent = data.error || 'Could not save Mochi.';
                    errBox.style.display = 'block';
                }
                return;
            }

            this.companionMochi = data.mochi;
            this.closeMochiQuiz();
            this.showToast(`👾 Saved ${data.mochi.name} (128×64 0.96" OLED Mochi)!`);

            if (openEsp32After && this.esp32) {
                this.esp32.openModal();
            }
        } catch (err) {
            if (errBox) {
                errBox.textContent = 'Network error: ' + err.message;
                errBox.style.display = 'block';
            }
        }
    }
    
    addCutoutToLibrary(base64) {
        this.cutouts.push(base64);
        
        // Add to Sidebar Cutouts Library UI
        const gallery = document.getElementById('cutouts-gallery');
        const idx = this.cutouts.length - 1;
        
        const item = document.createElement('div');
        item.className = 'gallery-item';
        item.setAttribute('data-idx', idx);
        
        const img = document.createElement('img');
        img.src = base64;
        item.appendChild(img);
        
        // Add cutout to canvas on click (always read latest cutout from library)
        item.onclick = (e) => {
            if (e.target.classList.contains('gallery-item-scissors')) return;
            this.addImageLayer(this.cutouts[idx]);
        };
        
        // Auto Cutout action button on card
        const scissors = document.createElement('div');
        scissors.className = 'gallery-item-scissors';
        scissors.innerHTML = '✂️';
        scissors.title = 'Auto Cutout Subject';
        scissors.onclick = (e) => {
            e.stopPropagation();
            this.performAutoCutoutFromLib(this.cutouts[idx], idx);
        };
        item.appendChild(scissors);
        
        gallery.appendChild(item);
    }
    
    // ==========================================
    // CANVAS INTERACTIVE LAYER MANAGEMENT
    // ==========================================
    
    addImageLayer(src, name = 'Image Layer') {
        const img = new Image();
        img.src = src;
        img.onload = () => {
            // Scale image to fit keychain canvas width
            const cW = this.canvas.width;
            const cH = this.canvas.height;
            
            let w = img.width;
            let h = img.height;
            const maxW = cW * 0.7;
            const maxH = cH * 0.7;
            
            const ratio = w / h;
            if (w > maxW) {
                w = maxW;
                h = w / ratio;
            }
            if (h > maxH) {
                h = maxH;
                w = h * ratio;
            }
            
            const newLayer = {
                id: 'layer_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
                type: 'image',
                name: name,
                imgSrc: src,
                imgObj: img,
                x: (cW - w) / 2,
                y: (cH - h) / 2,
                width: w,
                height: h,
                rotation: 0,
                opacity: 1,
                flipH: false,
                flipV: false,
                visible: true,
                locked: false
            };
            
            this.layers.push(newLayer);
            this.selectedLayerId = newLayer.id;
            this.showInspector('image');
            this.drawCanvas();
            this.renderLayersList();
            this.pushHistory();
        };
    }
    
    addTextLayer() {
        const cW = this.canvas.width;
        const cH = this.canvas.height;
        
        const newLayer = {
            id: 'layer_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
            type: 'text',
            name: 'Text Layer',
            text: 'Keychain',
            font: 'Outfit',
            size: 36,
            color: '#a855f7',
            bold: true,
            italic: false,
            align: 'center',
            x: cW / 2,
            y: cH / 2,
            width: 140, // rough text box size
            height: 40,
            rotation: 0,
            opacity: 1,
            visible: true,
            locked: false
        };
        
        this.layers.push(newLayer);
        this.selectedLayerId = newLayer.id;
        this.showInspector('text');
        this.drawCanvas();
        this.renderLayersList();
        this.pushHistory();
    }
    
    addSocialCardLayer(opts = {}) {
        const cW = this.canvas.width;
        const cH = this.canvas.height;
        
        let platform = typeof opts === 'string' ? opts : (opts.platform || 'instagram');
        const preset = SOCIAL_PRESETS[platform] || SOCIAL_PRESETS.instagram;
        
        const label = (opts && opts.label) ? opts.label : preset.name;
        const handle = (opts && opts.handle) ? opts.handle : preset.handle;
        const color = (opts && opts.color) ? opts.color : preset.color;
        const glow = (opts && opts.glow !== undefined) ? opts.glow : 120;
        
        const newLayer = {
            id: 'layer_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
            type: 'social',
            name: `${label} Card`,
            platform: platform,
            label: label,
            handle: handle,
            color: color,
            glow: glow,
            x: (cW - 310) / 2,
            y: (cH - 54) / 2,
            width: 310,
            height: 54,
            rotation: 0,
            opacity: 1,
            visible: true,
            locked: false
        };
        
        this.layers.push(newLayer);
        this.selectedLayerId = newLayer.id;
        this.showInspector('social');
        this.drawCanvas();
        this.renderLayersList();
        this.pushHistory();
    }

    drawSocialCard(ctx, layer) {
        // Automatically upgrade legacy narrow cards to full comfortable width (310px)
        if (layer.width && layer.width < 290) {
            const oldW = layer.width;
            layer.width = 310;
            if (layer.x !== undefined) {
                layer.x = Math.max(8, layer.x - (310 - oldW) / 2);
            }
        }

        ctx.save();
        ctx.translate(layer.x + layer.width / 2, layer.y + layer.height / 2);
        ctx.rotate(layer.rotation);
        ctx.globalAlpha = layer.opacity;

        const w = layer.width;
        const h = layer.height;
        const halfW = w / 2;
        const halfH = h / 2;
        const r = halfH;
        const glowFactor = (layer.glow !== undefined ? layer.glow : 120) / 100;
        const brandColor = layer.color || '#ff2d87';

        // 1. Pill Path Generator
        const makePillPath = () => {
            ctx.beginPath();
            if (ctx.roundRect) {
                ctx.roundRect(-halfW, -halfH, w, h, r);
            } else {
                ctx.arc(-halfW + r, 0, r, Math.PI / 2, Math.PI * 1.5);
                ctx.lineTo(halfW - r, -halfH);
                ctx.arc(halfW - r, 0, r, Math.PI * 1.5, Math.PI / 2);
                ctx.closePath();
            }
        };

        // 2. Translucent Frosted Dark Glass Pill Background
        makePillPath();
        ctx.fillStyle = 'rgba(12, 14, 20, 0.90)';
        ctx.fill();

        // 3. Subtle Inner Ambient Glow / Tint from edges
        if (glowFactor > 0) {
            ctx.save();
            makePillPath();
            ctx.clip();
            const innerGlowGrad = ctx.createRadialGradient(0, 0, halfW * 0.4, 0, 0, halfW);
            innerGlowGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
            innerGlowGrad.addColorStop(1, brandColor.startsWith('#') ? (brandColor + '20') : 'rgba(255, 255, 255, 0.08)');
            ctx.fillStyle = innerGlowGrad;
            ctx.fill();
            ctx.restore();
        }

        // 4. Multi-Layer High-Intensity Electric Neon Glow & Colored Border
        if (glowFactor > 0) {
            // Pass A: Wide soft ambient aura (atmospheric outer bloom)
            ctx.save();
            makePillPath();
            ctx.shadowColor = brandColor;
            ctx.shadowBlur = Math.round(28 * glowFactor);
            ctx.strokeStyle = brandColor;
            ctx.lineWidth = 3.6;
            ctx.stroke();
            ctx.restore();

            // Pass B: Intense focused glow
            ctx.save();
            makePillPath();
            ctx.shadowColor = brandColor;
            ctx.shadowBlur = Math.round(14 * glowFactor);
            ctx.strokeStyle = brandColor;
            ctx.lineWidth = 2.4;
            ctx.stroke();
            ctx.restore();
        }

        // Pass C: Bright, sharp core filament stroke
        makePillPath();
        ctx.shadowColor = brandColor;
        ctx.shadowBlur = Math.round(4 * glowFactor);
        ctx.strokeStyle = brandColor;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.shadowBlur = 0; // reset shadow for crisp internal contents

        // 5. Platform Icon on Left
        const iconCenterX = -halfW + r;
        const iconCenterY = 0;
        const iconRadius = 14;

        this.drawSocialIcon(ctx, layer.platform, iconCenterX, iconCenterY, iconRadius, brandColor);

        // 6. Copy Action Pill Badge on Right
        const copyBadgeW = layer.copied ? 68 : 52;
        const copyBadgeH = 26;
        const copyBadgeX = halfW - copyBadgeW - 12;
        const copyBadgeY = -copyBadgeH / 2;

        // 7. Text Content in Center (Guaranteed zero collision/crop before Copy badge)
        const textX = -halfW + r * 2 + 10;
        const maxTextW = Math.max(30, copyBadgeX - textX - 10);
        
        // Line 1: Title Label (Small caps, brand color, bold, tracking)
        let labelFontSize = 9.5;
        ctx.fillStyle = brandColor;
        ctx.font = `700 ${labelFontSize}px "Outfit", sans-serif`;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        const labelText = (layer.label || 'LINK').toUpperCase();
        while (ctx.measureText(labelText).width > maxTextW && labelFontSize > 7) {
            labelFontSize -= 0.5;
            ctx.font = `700 ${labelFontSize}px "Outfit", sans-serif`;
        }
        ctx.fillText(labelText, textX, -halfH + 11, maxTextW);

        // Line 2: Contact Handle / Number / URL (Bright clean white, bold)
        let handleFontSize = 12.5;
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 ${handleFontSize}px "Inter", sans-serif`;
        ctx.textBaseline = 'bottom';
        const handleText = layer.handle || '@username';
        while (ctx.measureText(handleText).width > maxTextW && handleFontSize > 8) {
            handleFontSize -= 0.5;
            ctx.font = `700 ${handleFontSize}px "Inter", sans-serif`;
        }
        ctx.fillText(handleText, textX, halfH - 10, maxTextW);

        // Draw Copy Action Pill Badge
        ctx.save();
        ctx.beginPath();
        if (ctx.roundRect) {
            ctx.roundRect(copyBadgeX, copyBadgeY, copyBadgeW, copyBadgeH, 13);
        } else {
            ctx.rect(copyBadgeX, copyBadgeY, copyBadgeW, copyBadgeH);
        }

        if (layer.copied) {
            ctx.fillStyle = 'rgba(0, 230, 118, 0.28)';
            ctx.fill();
            ctx.strokeStyle = '#00e676';
            ctx.lineWidth = 1.4;
            ctx.stroke();

            // "Copied!" Text
            ctx.fillStyle = '#00e676';
            ctx.font = '700 11px "Inter", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('✓ Copied!', copyBadgeX + copyBadgeW / 2, 0);
        } else {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
            ctx.lineWidth = 1;
            ctx.stroke();

            // Copy Text
            ctx.fillStyle = '#ffffff';
            ctx.font = '600 10.5px "Inter", sans-serif';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'middle';
            ctx.fillText('Copy', copyBadgeX + 8, 0);

            // Modern Crisp Double-Sheet Copy Icon
            const iconX = copyBadgeX + 35;
            const iconY = -5;
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.2;
            ctx.strokeRect(iconX, iconY, 7, 8.5);
            ctx.fillStyle = 'rgba(255,255,255,0.2)';
            ctx.fillRect(iconX + 2, iconY + 2, 7, 8.5);
            ctx.strokeRect(iconX + 2, iconY + 2, 7, 8.5);
        }
        ctx.restore();

        ctx.restore();
    }

    drawSocialIcon(ctx, platform, x, y, r, color) {
        ctx.save();
        
        if (platform === 'instagram') {
            // Authentic multi-stop Instagram gradient
            const grad = ctx.createLinearGradient(x - r, y + r, x + r, y - r);
            grad.addColorStop(0, '#ffd52c');
            grad.addColorStop(0.3, '#fd1d1d');
            grad.addColorStop(0.7, '#d62976');
            grad.addColorStop(1, '#833ab4');
            
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fillStyle = grad;
            ctx.fill();
            
            // White Camera
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1.6;
            if (ctx.roundRect) {
                ctx.beginPath();
                ctx.roundRect(x - 6.5, y - 6.5, 13, 13, 3.5);
                ctx.stroke();
            } else {
                ctx.strokeRect(x - 6.5, y - 6.5, 13, 13);
            }
            ctx.beginPath();
            ctx.arc(x, y, 3.2, 0, Math.PI * 2);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(x + 3.8, y - 3.8, 1, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.fill();
        } else if (platform === 'whatsapp') {
            // WhatsApp Vibrant Green Badge
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fillStyle = '#25d366';
            ctx.fill();
            
            // Crisp White Speech Bubble with pointer tail
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(x, y - 0.5, 7.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.moveTo(x - 5, y + 4);
            ctx.lineTo(x - 7.5, y + 8);
            ctx.lineTo(x - 2, y + 6.5);
            ctx.closePath();
            ctx.fill();
            
            // Green Phone Handset
            ctx.fillStyle = '#25d366';
            ctx.font = 'bold 9.5px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('📞', x + 0.2, y - 0.2);
        } else if (platform === 'snapchat') {
            // Snapchat Vibrant Yellow Badge
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fillStyle = '#ffd600';
            ctx.fill();
            
            // Crisp White Ghost Silhouette with outline
            ctx.fillStyle = '#ffffff';
            ctx.strokeStyle = '#000000';
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.arc(x, y - 3.5, 4, Math.PI, 0); // Head
            ctx.bezierCurveTo(x + 4, y + 1, x + 7, y + 1.5, x + 6.5, y + 3.5); // Right arm
            ctx.bezierCurveTo(x + 5, y + 4, x + 3.5, y + 4, x + 3, y + 6); // Right body
            ctx.bezierCurveTo(x + 1.5, y + 5.2, x, y + 6.2, x - 1.5, y + 5.2); // Base
            ctx.bezierCurveTo(x - 3, y + 6, x - 3.5, y + 4, x - 5, y + 4); // Left body
            ctx.bezierCurveTo(x - 7, y + 1.5, x - 4, y + 1, x - 4, y - 3.5); // Left arm
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
        } else if (platform === 'discord') {
            // Discord Blurple Badge
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fillStyle = '#5865f2';
            ctx.fill();
            
            // White Discord Controller Face
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(x, y, 7.5, 0, Math.PI * 2);
            ctx.fill();
            // Eyes
            ctx.fillStyle = '#5865f2';
            ctx.beginPath();
            ctx.arc(x - 3, y, 1.8, 0, Math.PI * 2);
            ctx.arc(x + 3, y, 1.8, 0, Math.PI * 2);
            ctx.fill();
        } else if (platform === 'linkedin') {
            // LinkedIn Electric Blue Badge
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fillStyle = '#0077b5';
            ctx.fill();
            
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 12.5px "Inter", sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('in', x, y + 0.5);
        } else if (platform === 'email') {
            // White circle with 4-color Google/Gmail M (matching reference screenshot)
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fillStyle = '#ffffff';
            ctx.fill();
            
            const mLeft = x - 5.5;
            const mRight = x + 5.5;
            const mTop = y - 4.5;
            
            // Red center V
            ctx.fillStyle = '#ea4335';
            ctx.beginPath();
            ctx.moveTo(mLeft + 2, mTop);
            ctx.lineTo(x, y);
            ctx.lineTo(mRight - 2, mTop);
            ctx.lineTo(x, y + 2.5);
            ctx.closePath();
            ctx.fill();
            
            // Blue left bar
            ctx.fillStyle = '#4285f4';
            ctx.fillRect(mLeft, mTop, 2.5, 9);
            
            // Green right bar
            ctx.fillStyle = '#34a853';
            ctx.fillRect(mRight - 2.5, mTop, 2.5, 9);
            
            // Yellow right shoulder
            ctx.fillStyle = '#fbbc05';
            ctx.fillRect(mRight - 2.5, mTop, 2.5, 3.5);
        } else if (platform === 'twitter') {
            // Black circle with white 𝕏
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fillStyle = '#000000';
            ctx.fill();
            ctx.strokeStyle = '#333333';
            ctx.lineWidth = 1;
            ctx.stroke();
            
            ctx.fillStyle = '#ffffff';
            ctx.font = 'bold 12px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('𝕏', x, y);
        } else if (platform === 'tiktok') {
            // Black circle with cyan/magenta note
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fillStyle = '#010101';
            ctx.fill();
            
            ctx.fillStyle = '#00f2fe';
            ctx.beginPath();
            ctx.arc(x - 1, y + 2, 2.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillRect(x + 0.5, y - 5, 1.8, 7);
            
            ctx.fillStyle = '#fe2c55';
            ctx.beginPath();
            ctx.arc(x, y + 3, 2.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillRect(x + 1.5, y - 4, 1.8, 7);
        } else if (platform === 'youtube') {
            // Red circle with white triangle
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fillStyle = '#ff0000';
            ctx.fill();
            
            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.moveTo(x - 3, y - 4.5);
            ctx.lineTo(x + 4.5, y);
            ctx.lineTo(x - 3, y + 4.5);
            ctx.closePath();
            ctx.fill();
        } else if (platform === 'spotify') {
            // Spotify Green with dark soundwaves
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fillStyle = '#1db954';
            ctx.fill();
            
            ctx.strokeStyle = '#121212';
            ctx.lineWidth = 1.6;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.arc(x, y + 4, 7, -Math.PI * 0.8, -Math.PI * 0.2);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(x, y + 5, 5, -Math.PI * 0.8, -Math.PI * 0.2);
            ctx.stroke();
        } else if (platform === 'contact') {
            // Emerald Save Contact / Phone Card Badge
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fillStyle = color || '#10b981';
            ctx.fill();

            ctx.fillStyle = '#ffffff';
            ctx.beginPath();
            ctx.arc(x, y - 3.2, 3.2, 0, Math.PI * 2);
            ctx.fill();
            ctx.beginPath();
            ctx.arc(x, y + 6.5, 5.5, Math.PI, 0);
            ctx.fill();
        } else {
            // Custom generic link badge
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fillStyle = color || '#a855f7';
            ctx.fill();
            
            ctx.font = '11px sans-serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText('🔗', x, y);
        }
        
        ctx.restore();
    }
    
    // Lazy initialisation of Draw Layer
    getOrCreateDrawLayer() {
        let drawLayer = this.layers.find(l => l.type === 'draw');
        if (!drawLayer) {
            drawLayer = {
                id: 'layer_draw_global',
                type: 'draw',
                name: 'Brush Drawing',
                paths: [],
                visible: true,
                locked: false
            };
            this.layers.push(drawLayer);
        }
        return drawLayer;
    }
    
    toggleDrawMode() {
        this.isDrawMode = !this.isDrawMode;
        const btn = document.getElementById('btn-tool-draw');
        if (this.isDrawMode) {
            btn.classList.add('active');
            this.selectedLayerId = 'layer_draw_global';
            this.showInspector('draw');
            this.canvas.style.cursor = 'crosshair';
        } else {
            btn.classList.remove('active');
            this.selectedLayerId = null;
            this.showInspector('none');
            this.canvas.style.cursor = 'default';
        }
        this.drawCanvas();
    }
    
    getSelectedLayer() {
        return this.layers.find(l => l.id === this.selectedLayerId);
    }
    
    duplicateSelectedLayer() {
        const layer = this.getSelectedLayer();
        if (!layer || layer.type === 'draw') return;
        
        const clone = {
            ...layer,
            id: 'layer_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
            name: `${layer.name} (Copy)`,
            x: layer.x + 20,
            y: layer.y + 20
        };
        
        this.layers.push(clone);
        this.selectedLayerId = clone.id;
        this.drawCanvas();
        this.renderLayersList();
        this.pushHistory();
    }
    
    deleteSelectedLayer() {
        const idx = this.layers.findIndex(l => l.id === this.selectedLayerId);
        if (idx !== -1) {
            this.layers.splice(idx, 1);
            this.selectedLayerId = null;
            this.showInspector('none');
            this.drawCanvas();
            this.renderLayersList();
            this.pushHistory();
        }
    }
    
    // ==========================================
    // AUTOMATIC BACKGROUND REMOVAL WORKFLOW
    // ==========================================
    
    performAutoCutout(layer) {
        const overlay = document.getElementById('loading-overlay');
        overlay.style.display = 'flex';
        
        fetch('/api/cutout', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ image: layer.imgSrc })
        })
        .then(res => {
            if (!res.ok) throw new Error('Server returned error status: ' + res.status);
            return res.json();
        })
        .then(data => {
            overlay.style.display = 'none';
            if (data.error) {
                alert('Auto Cutout failed: ' + data.error);
                return;
            }
            
            layer.imgSrc = data.image;
            layer.isCutout = true; // Flag to draw white outline
            const newImgObj = new Image();
            newImgObj.onload = () => {
                layer.imgObj = newImgObj;
                this.drawCanvas();
                this.renderLayersList();
                this.pushHistory();
                this.showToast(data.method === 'rembg' ? '✂️ AI Cutout complete!' : '✂️ Cutout applied (fallback mode).');
            };
            newImgObj.src = data.image;
        })
        .catch(err => {
            overlay.style.display = 'none';
            alert('Auto Cutout error: ' + err.message);
        });
    }
    
    performAutoCutoutFromLib(base64, libIndex) {
        const overlay = document.getElementById('loading-overlay');
        overlay.style.display = 'flex';
        
        fetch('/api/cutout', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ image: base64 })
        })
        .then(res => {
            if (!res.ok) throw new Error('Server returned error status: ' + res.status);
            return res.json();
        })
        .then(data => {
            overlay.style.display = 'none';
            if (data.error) {
                alert('Auto Cutout failed: ' + data.error);
                return;
            }
            
            this.cutouts[libIndex] = data.image;
            const item = document.querySelector(`.gallery-item[data-idx="${libIndex}"] img`);
            if (item) item.src = data.image;
            
            // Add as new layer and mark it as cutout for glowing border
            const img = new Image();
            img.src = data.image;
            img.onload = () => {
                const cW = this.canvas.width;
                const cH = this.canvas.height;
                let w = img.width;
                let h = img.height;
                const maxW = cW * 0.7;
                const maxH = cH * 0.7;
                const ratio = w / h;
                if (w > maxW) { w = maxW; h = w / ratio; }
                if (h > maxH) { h = maxH; w = h * ratio; }
                
                const newLayer = {
                    id: 'layer_' + Date.now() + '_' + Math.floor(Math.random() * 1000),
                    type: 'image',
                    name: 'Auto Cutout',
                    imgSrc: data.image,
                    imgObj: img,
                    x: (cW - w) / 2,
                    y: (cH - h) / 2,
                    width: w,
                    height: h,
                    rotation: 0,
                    opacity: 1,
                    flipH: false,
                    flipV: false,
                    visible: true,
                    locked: false,
                    isCutout: true // Mark as cutout
                };
                this.layers.push(newLayer);
                this.selectedLayerId = newLayer.id;
                this.showInspector('image');
                this.drawCanvas();
                this.renderLayersList();
                this.pushHistory();
            };
        })
        .catch(err => {
            overlay.style.display = 'none';
            alert('Auto Cutout error: ' + err.message);
        });
    }
    
    // ==========================================
    // CANVAS EVENTS & TRANSFORMATION LOGIC
    // ==========================================
    
    setupCanvasEvents() {
        this.canvas.addEventListener('mousedown', (e) => this.handlePointerDown(e));
        this.canvas.addEventListener('touchstart', (e) => this.handlePointerDown(e), { passive: false });
        
        this.canvas.addEventListener('mousemove', (e) => {
            if (this.isDrawMode || this.isDragging || this.isScaling || this.isRotating) return;
            const coords = this.getPointerCoords(e);
            let hoverCopy = false;
            for (let i = this.layers.length - 1; i >= 0; i--) {
                const layer = this.layers[i];
                if (layer.visible && layer.type === 'social' && this.isPointInsideCopyBadge(coords, layer)) {
                    hoverCopy = true;
                    break;
                }
            }
            if (hoverCopy) {
                this.canvas.style.cursor = 'pointer';
            } else if (!this.isDrawMode) {
                const activeLayer = this.getSelectedLayer();
                if (activeLayer && this.getHandleAtCoords(coords, activeLayer)) {
                    this.canvas.style.cursor = 'grab';
                } else if (activeLayer && this.isPointInsideLayer(coords, activeLayer)) {
                    this.canvas.style.cursor = 'move';
                } else {
                    this.canvas.style.cursor = 'default';
                }
            }
        });

        window.addEventListener('mousemove', (e) => this.handlePointerMove(e));
        window.addEventListener('touchmove', (e) => this.handlePointerMove(e), { passive: false });
        
        window.addEventListener('mouseup', () => this.handlePointerUp());
        window.addEventListener('touchend', () => this.handlePointerUp());
    }
    
    getPointerCoords(e) {
        const rect = this.canvas.getBoundingClientRect();
        let clientX, clientY;
        if (e.touches && e.touches.length > 0) {
            clientX = e.touches[0].clientX;
            clientY = e.touches[0].clientY;
        } else {
            clientX = e.clientX;
            clientY = e.clientY;
        }
        
        // Scale factors for Canvas bounds vs DOM bounds
        const scaleX = this.canvas.width / rect.width;
        const scaleY = this.canvas.height / rect.height;
        
        return {
            x: (clientX - rect.left) * scaleX,
            y: (clientY - rect.top) * scaleY
        };
    }
    
    handlePointerDown(e) {
        if (e.target !== this.canvas) return;
        const coords = this.getPointerCoords(e);
        
        // 1. Draw mode intercept
        if (this.isDrawMode) {
            const drawLayer = this.getOrCreateDrawLayer();
            this.currentBrushPath = {
                color: this.brushColor,
                size: this.brushSize,
                opacity: this.brushOpacity,
                points: [{ x: coords.x, y: coords.y }]
            };
            drawLayer.paths.push(this.currentBrushPath);
            return;
        }
        
        // 2. Transformer controls handle hit detection
        const activeLayer = this.getSelectedLayer();
        if (activeLayer && activeLayer.type !== 'draw' && !activeLayer.locked) {
            const handle = this.getHandleAtCoords(coords, activeLayer);
            if (handle) {
                e.preventDefault();
                this.activeHandle = handle;
                this.initialTransform = {
                    x: activeLayer.x,
                    y: activeLayer.y,
                    w: activeLayer.width,
                    h: activeLayer.height,
                    rot: activeLayer.rotation
                };
                this.dragOffset = coords;
                
                if (handle === 'rot') this.isRotating = true;
                else this.isScaling = true;
                
                return;
            }
        }
        
        // 3. Body hit detection to select or drag layers
        let hitLayer = null;
        // Search in reverse order to click top layers first
        for (let i = this.layers.length - 1; i >= 0; i--) {
            const layer = this.layers[i];
            if (layer.type === 'draw' || !layer.visible) continue;
            
            if (this.isPointInsideLayer(coords, layer)) {
                hitLayer = layer;
                break;
            }
        }
        
        if (hitLayer) {
            e.preventDefault();
            this.selectedLayerId = hitLayer.id;
            this.showInspector(hitLayer.type);
            this.renderLayersList();
            
            // Check if user clicked specifically on the "Copy" button inside a social card
            if (hitLayer.type === 'social' && this.isPointInsideCopyBadge(coords, hitLayer)) {
                this.copyLayerHandle(hitLayer);
                this.drawCanvas();
                return; // Do not drag card
            }
            
            if (!hitLayer.locked) {
                this.isDragging = true;
                this.dragOffset = {
                    x: coords.x - hitLayer.x,
                    y: coords.y - hitLayer.y
                };
            }
            this.drawCanvas();
        } else {
            // Deselect layer
            this.selectedLayerId = null;
            this.showInspector('none');
            this.renderLayersList();
            this.drawCanvas();
        }
    }
    
    handlePointerMove(e) {
        if (!this.isDrawMode && !this.isDragging && !this.isScaling && !this.isRotating) return;
        e.preventDefault();
        
        const coords = this.getPointerCoords(e);
        const activeLayer = this.getSelectedLayer();
        
        // Brush Drawing paths
        if (this.isDrawMode && this.currentBrushPath) {
            this.currentBrushPath.points.push({ x: coords.x, y: coords.y });
            this.drawCanvas();
            return;
        }
        
        if (!activeLayer) return;
        
        // Move dragging
        if (this.isDragging) {
            activeLayer.x = coords.x - this.dragOffset.x;
            activeLayer.y = coords.y - this.dragOffset.y;
            this.drawCanvas();
        }
        
        // Free rotate
        else if (this.isRotating) {
            const centerX = activeLayer.x + activeLayer.width / 2;
            const centerY = activeLayer.y + activeLayer.height / 2;
            
            const dx = coords.x - centerX;
            const dy = coords.y - centerY;
            
            // Calculate angle and snap slightly near cardinal divisions
            let angle = Math.atan2(dy, dx) - Math.PI / 2;
            const deg = (angle * 180) / Math.PI;
            
            activeLayer.rotation = angle;
            this.drawCanvas();
        }
        
        // Corner scaling
        else if (this.isScaling) {
            const h = this.activeHandle;
            const init = this.initialTransform;
            
            const dx = coords.x - this.dragOffset.x;
            const dy = coords.y - this.dragOffset.y;
            
            // For simple scaling, let's compute delta scaling relative to center
            const centerX = init.x + init.w / 2;
            const centerY = init.y + init.h / 2;
            
            const initDist = Math.hypot(this.dragOffset.x - centerX, this.dragOffset.y - centerY);
            const currDist = Math.hypot(coords.x - centerX, coords.y - centerY);
            
            const scale = currDist / initDist;
            
            const minSize = 20;
            const newW = init.w * scale;
            const newH = init.h * scale;
            
            if (newW > minSize && newH > minSize) {
                activeLayer.width = newW;
                activeLayer.height = newH;
                // keep centered
                activeLayer.x = centerX - newW / 2;
                activeLayer.y = centerY - newH / 2;
            }
            this.drawCanvas();
        }
    }
    
    handlePointerUp() {
        if (this.isDrawMode && this.currentBrushPath) {
            this.currentBrushPath = null;
            this.pushHistory();
        }
        
        if (this.isDragging || this.isScaling || this.isRotating) {
            this.isDragging = false;
            this.isScaling = false;
            this.isRotating = false;
            this.activeHandle = null;
            this.pushHistory();
        }
    }
    
    // Check if click coordinates is inside layer bounding box
    isPointInsideLayer(pt, layer) {
        // Simple bounding box with rotation handling
        const cx = layer.x + layer.width / 2;
        const cy = layer.y + layer.height / 2;
        
        // Translate point to origin rotation
        const dx = pt.x - cx;
        const dy = pt.y - cy;
        
        const cos = Math.cos(-layer.rotation);
        const sin = Math.sin(-layer.rotation);
        
        const rx = dx * cos - dy * sin;
        const ry = dx * sin + dy * cos;
        
        return (rx >= -layer.width / 2 && rx <= layer.width / 2 &&
                ry >= -layer.height / 2 && ry <= layer.height / 2);
    }

    // Check if click/hover coordinates is inside the "Copy" pill badge of a social card
    isPointInsideCopyBadge(pt, layer) {
        if (layer.type !== 'social') return false;
        
        const cx = layer.x + layer.width / 2;
        const cy = layer.y + layer.height / 2;
        
        const dx = pt.x - cx;
        const dy = pt.y - cy;
        
        const cos = Math.cos(-layer.rotation);
        const sin = Math.sin(-layer.rotation);
        
        const rx = dx * cos - dy * sin;
        const ry = dx * sin + dy * cos;
        
        const halfW = layer.width / 2;
        const copyBadgeW = layer.copied ? 68 : 52;
        const copyBadgeH = 26;
        const copyBadgeX = halfW - copyBadgeW - 12;
        const minX = copyBadgeX - 4;
        const maxX = copyBadgeX + copyBadgeW + 4;
        const minY = -copyBadgeH / 2 - 4;
        const maxY = copyBadgeH / 2 + 4;
        
        return (rx >= minX && rx <= maxX && ry >= minY && ry <= maxY);
    }

    copyLayerHandle(layer) {
        if (!layer || !layer.handle) return;
        
        const handleText = layer.handle;
        const onSuccess = () => {
            layer.copied = true;
            this.drawCanvas();
            this.showToast(`📋 Copied "${handleText}" to clipboard!`);
            
            if (this.copyTimeout) clearTimeout(this.copyTimeout);
            this.copyTimeout = setTimeout(() => {
                layer.copied = false;
                this.drawCanvas();
            }, 1800);
        };

        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(handleText).then(onSuccess).catch(() => {
                this.fallbackCopyText(handleText, onSuccess);
            });
        } else {
            this.fallbackCopyText(handleText, onSuccess);
        }
    }

    fallbackCopyText(text, onSuccess) {
        const textArea = document.createElement('textarea');
        textArea.value = text;
        textArea.style.position = 'fixed';
        textArea.style.opacity = '0';
        document.body.appendChild(textArea);
        textArea.select();
        try {
            document.execCommand('copy');
            if (onSuccess) onSuccess();
        } catch (e) {
            alert(`Copy failed: ${e}`);
        }
        document.body.removeChild(textArea);
    }

    showToast(msg) {
        const toast = document.getElementById('canvas-toast');
        if (!toast) return;
        toast.innerText = msg;
        toast.style.display = 'block';
        toast.style.opacity = '1';
        
        if (this.toastTimeout) clearTimeout(this.toastTimeout);
        this.toastTimeout = setTimeout(() => {
            toast.style.opacity = '0';
            setTimeout(() => { toast.style.display = 'none'; }, 300);
        }, 2200);
    }
    
    // Transformer Handle hit detection
    getHandleAtCoords(pt, layer) {
        const cx = layer.x + layer.width / 2;
        const cy = layer.y + layer.height / 2;
        
        // Translate point to local space relative to center
        const dx = pt.x - cx;
        const dy = pt.y - cy;
        
        const cos = Math.cos(-layer.rotation);
        const sin = Math.sin(-layer.rotation);
        
        const rx = dx * cos - dy * sin;
        const ry = dx * sin + dy * cos;
        
        const halfW = layer.width / 2;
        const halfH = layer.height / 2;
        
        const handleSize = 10; // Pixel radius
        
        // 1. Rotation handle: top center, offset
        const rotY = -halfH - 24;
        if (Math.hypot(rx, ry - rotY) <= handleSize) return 'rot';
        
        // 2. Corner handles
        if (Math.hypot(rx + halfW, ry + halfH) <= handleSize) return 'tl';
        if (Math.hypot(rx - halfW, ry + halfH) <= handleSize) return 'tr';
        if (Math.hypot(rx + halfW, ry - halfH) <= handleSize) return 'bl';
        if (Math.hypot(rx - halfW, ry - halfH) <= handleSize) return 'br';
        
        return null;
    }
    
    // ==========================================
    // CANVAS COMPILER RENDERING ENGINE
    // ==========================================
    
    drawCanvas() {
        this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        
        // Render layers in stack order
        this.layers.forEach(layer => {
            if (!layer.visible) return;
            
            this.ctx.save();
            
            if (layer.type === 'image') {
                this.ctx.translate(layer.x + layer.width / 2, layer.y + layer.height / 2);
                this.ctx.rotate(layer.rotation);
                
                // Opacity
                this.ctx.globalAlpha = layer.opacity;
                
                // Flip
                const scaleX = layer.flipH ? -1 : 1;
                const scaleY = layer.flipV ? -1 : 1;
                this.ctx.scale(scaleX, scaleY);
                
                // Draw Glowing border around transparent cutout (Image 4 glow effect)
                if (layer.isCutout) {
                    this.ctx.shadowColor = '#ffffff';
                    this.ctx.shadowBlur = 10;
                    this.ctx.shadowOffsetX = 0;
                    this.ctx.shadowOffsetY = 0;
                }
                
                this.ctx.drawImage(
                    layer.imgObj,
                    -layer.width / 2, -layer.height / 2,
                    layer.width, layer.height
                );
            }
            
            else if (layer.type === 'text') {
                this.ctx.translate(layer.x, layer.y);
                this.ctx.rotate(layer.rotation);
                this.ctx.globalAlpha = layer.opacity;
                
                let fontStyle = '';
                if (layer.italic) fontStyle += 'italic ';
                if (layer.bold) fontStyle += 'bold ';
                
                this.ctx.font = `${fontStyle}${layer.size}px "${layer.font}"`;
                this.ctx.fillStyle = layer.color;
                this.ctx.textAlign = layer.align;
                this.ctx.textBaseline = 'middle';
                
                // Wrap text if contains multiple lines
                const lines = layer.text.split('\n');
                const lineHeight = layer.size * 1.2;
                lines.forEach((line, i) => {
                    this.ctx.fillText(line, 0, i * lineHeight - ((lines.length - 1) * lineHeight) / 2);
                });
            }
            
            else if (layer.type === 'draw') {
                // Freehand brush strokes
                layer.paths.forEach(path => {
                    if (path.points.length < 2) return;
                    
                    this.ctx.beginPath();
                    this.ctx.strokeStyle = path.color;
                    this.ctx.lineWidth = path.size;
                    this.ctx.lineCap = 'round';
                    this.ctx.lineJoin = 'round';
                    this.ctx.globalAlpha = path.opacity;
                    
                    this.ctx.moveTo(path.points[0].x, path.points[0].y);
                    for (let i = 1; i < path.points.length; i++) {
                        this.ctx.lineTo(path.points[i].x, path.points[i].y);
                    }
                    this.ctx.stroke();
                });
            }
            
            else if (layer.type === 'social') {
                this.drawSocialCard(this.ctx, layer);
            }
            
            this.ctx.restore();
        });
        
        // Draw selected layer transformer guide frames (purple outline handles - Image 5)
        const activeLayer = this.getSelectedLayer();
        if (activeLayer && activeLayer.type !== 'draw' && !activeLayer.locked) {
            this.drawTransformer(activeLayer);
            
            // Show bottom floating controller bar
            const floatingBar = document.getElementById('layer-floating-bar');
            floatingBar.style.display = 'flex';
        } else {
            document.getElementById('layer-floating-bar').style.display = 'none';
        }
    }
    
    drawTransformer(layer) {
        const cx = layer.x + layer.width / 2;
        const cy = layer.y + layer.height / 2;
        
        this.ctx.save();
        this.ctx.translate(cx, cy);
        this.ctx.rotate(layer.rotation);
        
        const halfW = layer.width / 2;
        const halfH = layer.height / 2;
        
        // Draw bounding box
        this.ctx.strokeStyle = '#a855f7'; // Purple accents
        this.ctx.lineWidth = 2.5;
        this.ctx.strokeRect(-halfW, -halfH, layer.width, layer.height);
        
        // Draw rotation line
        this.ctx.beginPath();
        this.ctx.moveTo(0, -halfH);
        this.ctx.lineTo(0, -halfH - 24);
        this.ctx.strokeStyle = '#a855f7';
        this.ctx.lineWidth = 2;
        this.ctx.stroke();
        
        // Corner and rotation point circles
        const drawHandle = (x, y, isRot = false) => {
            this.ctx.beginPath();
            this.ctx.arc(x, y, isRot ? 6 : 5, 0, Math.PI * 2);
            this.ctx.fillStyle = '#ffffff';
            this.ctx.strokeStyle = '#a855f7';
            this.ctx.lineWidth = 2;
            this.ctx.fill();
            this.ctx.stroke();
        };
        
        // Corner handles
        drawHandle(-halfW, -halfH);
        drawHandle(halfW, -halfH);
        drawHandle(-halfW, halfH);
        drawHandle(halfW, halfH);
        
        // Rot handle
        drawHandle(0, -halfH - 24, true);
        
        this.ctx.restore();
    }
    
    // ==========================================
    // UI HUD INTERACTION / INSPECTOR / LAYERS PANEL
    // ==========================================
    
    showInspector(type) {
        // Hide all inspector blocks
        document.getElementById('inspector-none').style.display = 'none';
        document.getElementById('inspector-image').style.display = 'none';
        document.getElementById('inspector-text').style.display = 'none';
        document.getElementById('inspector-draw').style.display = 'none';
        document.getElementById('inspector-social').style.display = 'none';
        
        const activeLayer = this.getSelectedLayer();
        
        if (type === 'image' && activeLayer) {
            document.getElementById('inspector-image').style.display = 'block';
            document.getElementById('img-opacity').value = Math.round(activeLayer.opacity * 100);
            document.getElementById('val-img-opacity').innerText = Math.round(activeLayer.opacity * 100);
        } else if (type === 'text' && activeLayer) {
            document.getElementById('inspector-text').style.display = 'block';
            document.getElementById('text-val').value = activeLayer.text;
            document.getElementById('text-font').value = activeLayer.font;
            document.getElementById('text-color').value = activeLayer.color;
            document.getElementById('text-color-hex').value = activeLayer.color;
            document.getElementById('text-size').value = activeLayer.size;
            document.getElementById('val-text-size').innerText = activeLayer.size;
        } else if (type === 'social' && activeLayer) {
            document.getElementById('inspector-social').style.display = 'block';
            document.getElementById('social-platform').value = activeLayer.platform || 'instagram';
            document.getElementById('social-handle').value = activeLayer.handle || '';
            document.getElementById('social-label').value = activeLayer.label || '';
            document.getElementById('social-color').value = activeLayer.color || '#ff2d87';
            document.getElementById('social-color-hex').value = activeLayer.color || '#ff2d87';
            const glowVal = activeLayer.glow !== undefined ? activeLayer.glow : 120;
            document.getElementById('social-glow').value = glowVal;
            document.getElementById('val-social-glow').innerText = glowVal;
            const opVal = Math.round((activeLayer.opacity !== undefined ? activeLayer.opacity : 1) * 100);
            document.getElementById('social-opacity').value = opVal;
            document.getElementById('val-social-opacity').innerText = opVal;
        } else if (type === 'draw') {
            document.getElementById('inspector-draw').style.display = 'block';
        } else {
            document.getElementById('inspector-none').style.display = 'block';
        }
    }
    
    renderLayersList() {
        const container = document.getElementById('layers-stack');
        container.innerHTML = '';
        
        // Render in reverse to show top layer first (matching overlay stacks)
        for (let i = this.layers.length - 1; i >= 0; i--) {
            const layer = this.layers[i];
            const activeClass = layer.id === this.selectedLayerId ? 'active' : '';
            
            const div = document.createElement('div');
            div.className = `layer-item ${activeClass}`;
            div.onclick = () => {
                this.selectedLayerId = layer.id;
                this.isDrawMode = false;
                document.getElementById('btn-tool-draw').classList.remove('active');
                this.showInspector(layer.type);
                this.drawCanvas();
                this.renderLayersList();
            };
            
            // Icon identifier
            let icon = '🖼️';
            if (layer.type === 'text') icon = '✍️';
            else if (layer.type === 'draw') icon = '🎨';
            else if (layer.type === 'social') icon = '🔗';
            
            // HTML content (including ▲/▼ reordering controls)
            div.innerHTML = `
                <div class="layer-info">
                    <span class="layer-type-icon">${icon}</span>
                    <span class="layer-name" title="${layer.name}">${layer.name}</span>
                </div>
                <div class="layer-actions">
                    <button class="layer-btn" onclick="window.app.moveLayerUp('${layer.id}', event)" title="Move Layer Up" ${i === this.layers.length - 1 ? 'style="opacity: 0.2; pointer-events: none;"' : ''}>▲</button>
                    <button class="layer-btn" onclick="window.app.moveLayerDown('${layer.id}', event)" title="Move Layer Down" ${i === 0 ? 'style="opacity: 0.2; pointer-events: none;"' : ''}>▼</button>
                    <button class="layer-btn" onclick="window.app.toggleLayerLock('${layer.id}', event)" title="Lock layer">${layer.locked ? '🔒' : '🔓'}</button>
                    <button class="layer-btn" onclick="window.app.toggleLayerVisible('${layer.id}', event)" title="Toggle visibility">${layer.visible ? '👁️' : '🕶️'}</button>
                    <button class="layer-btn delete" onclick="window.app.deleteLayerById('${layer.id}', event)" title="Delete Layer">🗑️</button>
                </div>
            `;
            container.appendChild(div);
        }
    }
    
    moveLayerUp(id, e) {
        if (e) e.stopPropagation();
        const index = this.layers.findIndex(l => l.id === id);
        if (index !== -1 && index < this.layers.length - 1) {
            const temp = this.layers[index];
            this.layers[index] = this.layers[index + 1];
            this.layers[index + 1] = temp;
            this.drawCanvas();
            this.renderLayersList();
            this.pushHistory();
        }
    }
    
    moveLayerDown(id, e) {
        if (e) e.stopPropagation();
        const index = this.layers.findIndex(l => l.id === id);
        if (index !== -1 && index > 0) {
            const temp = this.layers[index];
            this.layers[index] = this.layers[index - 1];
            this.layers[index - 1] = temp;
            this.drawCanvas();
            this.renderLayersList();
            this.pushHistory();
        }
    }
    
    // Quick helper bindings for Layers DOM
    toggleLayerLock(id, e) {
        e.stopPropagation();
        const layer = this.layers.find(l => l.id === id);
        if (layer) {
            layer.locked = !layer.locked;
            this.drawCanvas();
            this.renderLayersList();
            this.pushHistory();
        }
    }
    
    toggleLayerVisible(id, e) {
        e.stopPropagation();
        const layer = this.layers.find(l => l.id === id);
        if (layer) {
            layer.visible = !layer.visible;
            this.drawCanvas();
            this.renderLayersList();
            this.pushHistory();
        }
    }
    
    deleteLayerById(id, e) {
        e.stopPropagation();
        const idx = this.layers.findIndex(l => l.id === id);
        if (idx !== -1) {
            this.layers.splice(idx, 1);
            if (this.selectedLayerId === id) {
                this.selectedLayerId = null;
                this.showInspector('none');
            }
            this.drawCanvas();
            this.renderLayersList();
            this.pushHistory();
        }
    }
    
    // ==========================================
    // UNDO / REDO CONTROLLERS
    // ==========================================
    
    pushHistory() {
        // Drop redo states if we are inserting new history branch
        if (this.historyIndex < this.history.length - 1) {
            this.history.splice(this.historyIndex + 1);
        }
        
        // Deep copy layers state
        const layersCopy = this.layers.map(layer => {
            if (layer.type === 'draw') {
                return {
                    ...layer,
                    paths: layer.paths.map(path => ({
                        ...path,
                        points: path.points.map(pt => ({ ...pt }))
                    }))
                };
            } else {
                return { ...layer };
            }
        });
        
        this.history.push(layersCopy);
        this.historyIndex++;
        this.updateUndoRedoButtons();
    }
    
    undo() {
        if (this.historyIndex > 0) {
            this.historyIndex--;
            this.restoreHistoryState();
        }
    }
    
    redo() {
        if (this.historyIndex < this.history.length - 1) {
            this.historyIndex++;
            this.restoreHistoryState();
        }
    }
    
    restoreHistoryState() {
        const state = this.history[this.historyIndex];
        
        // Re-construct layer objects
        this.layers = state.map(layer => {
            if (layer.type === 'image') {
                const img = new Image();
                img.src = layer.imgSrc;
                return {
                    ...layer,
                    imgObj: img
                };
            }
            return { ...layer };
        });
        
        // Make sure selected ID still exists in loaded stack
        if (this.selectedLayerId && !this.layers.some(l => l.id === this.selectedLayerId)) {
            this.selectedLayerId = null;
            this.showInspector('none');
        }
        
        this.drawCanvas();
        this.renderLayersList();
        this.updateUndoRedoButtons();
    }
    
    updateUndoRedoButtons() {
        document.getElementById('btn-undo').disabled = this.historyIndex <= 0;
        document.getElementById('btn-redo').disabled = this.historyIndex >= this.history.length - 1;
    }
    
    // ==========================================
    // CANVAS COMPILE & EXPORTER
    // ==========================================
    
    compileExportCanvas() {
        // Compiles current collage layers into a high resolution transparent PNG,
        // specifically excluding bounding box lines and handles.
        const exportCanvas = document.createElement('canvas');
        exportCanvas.width = this.canvas.width;
        exportCanvas.height = this.canvas.height;
        const eCtx = exportCanvas.getContext('2d');
        
        // Render exactly like drawCanvas but without Transformer elements and selected borders
        this.layers.forEach(layer => {
            if (!layer.visible) return;
            
            eCtx.save();
            
            if (layer.type === 'image') {
                eCtx.translate(layer.x + layer.width / 2, layer.y + layer.height / 2);
                eCtx.rotate(layer.rotation);
                eCtx.globalAlpha = layer.opacity;
                
                const scaleX = layer.flipH ? -1 : 1;
                const scaleY = layer.flipV ? -1 : 1;
                eCtx.scale(scaleX, scaleY);
                
                if (layer.isCutout) {
                    eCtx.shadowColor = '#ffffff';
                    eCtx.shadowBlur = 10;
                    eCtx.shadowOffsetX = 0;
                    eCtx.shadowOffsetY = 0;
                }
                
                eCtx.drawImage(
                    layer.imgObj,
                    -layer.width / 2, -layer.height / 2,
                    layer.width, layer.height
                );
            }
            
            else if (layer.type === 'text') {
                eCtx.translate(layer.x, layer.y);
                eCtx.rotate(layer.rotation);
                eCtx.globalAlpha = layer.opacity;
                
                let fontStyle = '';
                if (layer.italic) fontStyle += 'italic ';
                if (layer.bold) fontStyle += 'bold ';
                
                eCtx.font = `${fontStyle}${layer.size}px "${layer.font}"`;
                eCtx.fillStyle = layer.color;
                eCtx.textAlign = layer.align;
                eCtx.textBaseline = 'middle';
                
                const lines = layer.text.split('\n');
                const lineHeight = layer.size * 1.2;
                lines.forEach((line, i) => {
                    eCtx.fillText(line, 0, i * lineHeight - ((lines.length - 1) * lineHeight) / 2);
                });
            }
            
            else if (layer.type === 'draw') {
                layer.paths.forEach(path => {
                    if (path.points.length < 2) return;
                    
                    eCtx.beginPath();
                    eCtx.strokeStyle = path.color;
                    eCtx.lineWidth = path.size;
                    eCtx.lineCap = 'round';
                    eCtx.lineJoin = 'round';
                    eCtx.globalAlpha = path.opacity;
                    
                    eCtx.moveTo(path.points[0].x, path.points[0].y);
                    for (let i = 1; i < path.points.length; i++) {
                        eCtx.lineTo(path.points[i].x, path.points[i].y);
                    }
                    eCtx.stroke();
                });
            }
            
            else if (layer.type === 'social') {
                this.drawSocialCard(eCtx, layer);
            }
            
            eCtx.restore();
        });
        
        return exportCanvas;
    }

    exportPNG() {
        const exportCanvas = this.compileExportCanvas();
        const dataUrl = exportCanvas.toDataURL('image/png');
        const link = document.createElement('a');
        link.download = 'keychain_design_' + Date.now() + '.png';
        link.href = dataUrl;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        this.showToast('🖼️ Downloaded Transparent PNG!');
    }

    // ==========================================
    // INTERACTIVE OUTPUT & MULTI-FORMAT EXPORTER
    // ==========================================

    getSocialRedirectUrl(platform, handle) {
        if (!handle) return '#';
        let h = handle.trim();
        if (h.startsWith('http://') || h.startsWith('https://')) {
            return h;
        }
        
        const p = (platform || 'custom').toLowerCase();
        switch (p) {
            case 'instagram': {
                const clean = h.replace(/^@/, '').trim();
                return `https://www.instagram.com/${clean}/`;
            }
            case 'youtube': {
                if (h.startsWith('@')) {
                    return `https://www.youtube.com/${h}`;
                } else if (h.includes('channel/') || h.includes('user/')) {
                    return `https://www.youtube.com/${h.replace(/^www\./, '')}`;
                } else {
                    return `https://www.youtube.com/@${h.replace(/^@/, '')}`;
                }
            }
            case 'spotify': {
                if (h.includes('spotify.com/')) {
                    return `https://${h.replace(/^https?:\/\//, '')}`;
                }
                return `https://open.spotify.com/search/${encodeURIComponent(h)}`;
            }
            case 'whatsapp': {
                const digits = h.replace(/[^0-9]/g, '');
                return `https://wa.me/${digits || h}`;
            }
            case 'contact': {
                const contactName = (this.currentUser && (this.currentUser.display_name || this.currentUser.username)) || 'KeyChain Contact';
                return `/api/contact.vcf?phone=${encodeURIComponent(h)}&name=${encodeURIComponent(contactName)}`;
            }
            case 'discord': {
                if (h.includes('discord.gg/') || h.includes('discord.com/')) {
                    return `https://${h.replace(/^https?:\/\//, '')}`;
                }
                return `https://discord.com/users/${encodeURIComponent(h)}`;
            }
            case 'linkedin': {
                if (h.includes('linkedin.com/')) {
                    return `https://${h.replace(/^https?:\/\//, '')}`;
                }
                return `https://www.linkedin.com/in/${encodeURIComponent(h)}`;
            }
            case 'email': {
                return `mailto:${h.replace(/^mailto:/, '')}`;
            }
            case 'twitter': {
                const clean = h.replace(/^@/, '').trim();
                return `https://x.com/${clean}`;
            }
            case 'tiktok': {
                const clean = h.replace(/^@/, '').trim();
                return `https://www.tiktok.com/@${clean}`;
            }
            case 'snapchat': {
                const clean = h.replace(/^@/, '').trim();
                return `https://www.snapchat.com/add/${encodeURIComponent(clean)}`;
            }
            default: {
                if (h.includes('.')) {
                    return `https://${h}`;
                }
                return `https://www.google.com/search?q=${encodeURIComponent(h)}`;
            }
        }
    }

    openOutputModal() {
        const overlay = document.getElementById('output-showcase-overlay');
        const imgDisplay = document.getElementById('output-display-img');
        const hotspotsContainer = document.getElementById('output-hotspots-container');
        const cardsList = document.getElementById('output-cards-list');
        
        if (!overlay || !imgDisplay) return;

        // Display modal immediately
        overlay.style.display = 'flex';

        try {
            // 1. Render clean canvas without bounding boxes
            const exportCanvas = this.compileExportCanvas();
            const dataUrl = exportCanvas.toDataURL('image/png');
            this.currentExportDataUrl = dataUrl;
            imgDisplay.src = dataUrl;

        // 2. Clear previous hotspots and card list
        if (hotspotsContainer) hotspotsContainer.innerHTML = '';
        if (cardsList) cardsList.innerHTML = '';

        // Scale factor: canvas is 400x600, display container is 340x510 (scale = 340/400 = 0.85)
        const scale = 340 / 400;

        const socialLayers = this.layers.filter(l => l.visible && l.type === 'social');

        if (socialLayers.length === 0) {
            if (cardsList) {
                cardsList.innerHTML = '<div style="color: #888; font-size: 13px; text-align: center; padding: 16px;">No social link cards found on canvas. Add one using the bottom toolbar!</div>';
            }
        } else {
            socialLayers.forEach(layer => {
                const redirectUrl = this.getSocialRedirectUrl(layer.platform, layer.handle);
                
                // A. Live Hotspot Overlay on top of image
                if (hotspotsContainer) {
                    const hs = document.createElement('div');
                    hs.className = 'output-card-hotspot';
                    hs.style.position = 'absolute';
                    hs.style.left = `${layer.x * scale}px`;
                    hs.style.top = `${layer.y * scale}px`;
                    hs.style.width = `${layer.width * scale}px`;
                    hs.style.height = `${layer.height * scale}px`;
                    hs.style.transform = `rotate(${layer.rotation}rad)`;
                    hs.style.transformOrigin = 'center center';
                    hs.style.borderRadius = `${(layer.height / 2) * scale}px`;
                    hs.style.boxSizing = 'border-box';
                    hs.style.zIndex = '20';
                    hs.style.transition = 'all 0.15s ease';

                    // 1. Clickable Card Link (redirects to platform or opens native contact save)
                    const linkArea = document.createElement('a');
                    linkArea.href = redirectUrl;
                    if (layer.platform === 'contact') {
                        linkArea.title = `Save ${layer.handle} to Contacts`;
                    } else {
                        linkArea.target = '_blank';
                        linkArea.title = `Redirect to ${layer.label || 'Link'}: ${layer.handle}`;
                    }
                    linkArea.style.position = 'absolute';
                    linkArea.style.left = '0';
                    linkArea.style.top = '0';
                    linkArea.style.width = `calc(100% - ${62 * scale}px)`;
                    linkArea.style.height = '100%';
                    linkArea.style.cursor = 'pointer';
                    linkArea.style.textDecoration = 'none';
                    linkArea.style.borderRadius = `${(layer.height / 2) * scale}px 0 0 ${(layer.height / 2) * scale}px`;

                    linkArea.onmouseenter = () => {
                        hs.style.boxShadow = `0 0 16px ${layer.color || '#ff2d87'}, 0 0 4px #ffffff`;
                        hs.style.background = 'rgba(255, 255, 255, 0.08)';
                    };
                    linkArea.onmouseleave = () => {
                        hs.style.boxShadow = 'none';
                        hs.style.background = 'transparent';
                    };

                    // 2. Clickable Copy Button
                    const copyBtn = document.createElement('button');
                    const copyW = (layer.copied ? 68 : 52) * scale;
                    const copyH = 26 * scale;
                    copyBtn.title = `Copy "${layer.handle}" to clipboard`;
                    copyBtn.style.position = 'absolute';
                    copyBtn.style.right = `${12 * scale}px`;
                    copyBtn.style.top = `calc(50% - ${copyH / 2}px)`;
                    copyBtn.style.width = `${copyW}px`;
                    copyBtn.style.height = `${copyH}px`;
                    copyBtn.style.borderRadius = `${copyH / 2}px`;
                    copyBtn.style.background = 'transparent';
                    copyBtn.style.border = 'none';
                    copyBtn.style.cursor = 'pointer';
                    copyBtn.style.outline = 'none';
                    copyBtn.style.transition = 'transform 0.1s ease';

                    copyBtn.onmouseenter = () => {
                        copyBtn.style.transform = 'scale(1.1)';
                        copyBtn.style.background = 'rgba(255, 255, 255, 0.2)';
                    };
                    copyBtn.onmouseleave = () => {
                        copyBtn.style.transform = 'scale(1)';
                        copyBtn.style.background = 'transparent';
                    };

                    copyBtn.onclick = (e) => {
                        e.stopPropagation();
                        e.preventDefault();
                        this.copyLayerHandle(layer);
                    };

                    hs.appendChild(linkArea);
                    hs.appendChild(copyBtn);
                    hotspotsContainer.appendChild(hs);
                }

                // B. Detected Card Row in Right Panel
                if (cardsList) {
                    const row = document.createElement('div');
                    row.style.display = 'flex';
                    row.style.alignItems = 'center';
                    row.style.justifyContent = 'space-between';
                    row.style.padding = '8px 12px';
                    row.style.background = '#111111';
                    row.style.border = '2px solid var(--fg)';
                    row.style.boxShadow = '3px 3px 0 #000000';
                    row.style.gap = '8px';

                    row.innerHTML = `
                        <div style="display: flex; align-items: center; gap: 8px; min-width: 0; flex: 1;">
                            <span style="font-family: var(--font-heading); font-size: 13px; color: ${layer.color || 'var(--red)'}; letter-spacing: 0.5px;">${(layer.label || 'LINK').toUpperCase()}</span>
                            <span style="font-size: 13px; color: #ffffff; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;">${layer.handle}</span>
                        </div>
                        <div style="display: flex; gap: 6px; flex-shrink: 0;">
                            <a href="${redirectUrl}" ${layer.platform === 'contact' ? '' : 'target="_blank"'} class="btn btn-secondary btn-sm" style="font-size: 11px; padding: 4px 10px; text-decoration: none; border-color: var(--fg);" title="${layer.platform === 'contact' ? 'Save Contact' : 'Open Platform'}">${layer.platform === 'contact' ? 'SAVE 📇' : 'VISIT ↗'}</a>
                            <button class="btn btn-primary btn-sm btn-copy-card-row" style="font-size: 11px; padding: 4px 10px;" title="Copy Handle">COPY 📋</button>
                        </div>
                    `;

                    row.querySelector('.btn-copy-card-row').onclick = () => {
                        this.copyLayerHandle(layer);
                    };

                    cardsList.appendChild(row);
                }
            });
        }
    } catch (err) {
        console.error('Error generating output showcase:', err);
    }
    }

    closeOutputModal() {
        const overlay = document.getElementById('output-showcase-overlay');
        if (overlay) overlay.style.display = 'none';
    }

    downloadInteractiveHtml() {
        const exportCanvas = this.compileExportCanvas();
        const dataUrl = exportCanvas.toDataURL('image/png');
        const htmlContent = this.generateInteractiveHtml(dataUrl);
        this.downloadFile(`keychain_interactive_${Date.now()}.html`, htmlContent, 'text/html');
        this.showToast('🌐 Downloaded Interactive Web Card (.html)!');
    }

    downloadInteractiveSvg() {
        const exportCanvas = this.compileExportCanvas();
        const dataUrl = exportCanvas.toDataURL('image/png');
        const svgContent = this.generateInteractiveSvg(dataUrl);
        this.downloadFile(`keychain_interactive_${Date.now()}.svg`, svgContent, 'image/svg+xml');
        this.showToast('⚡ Downloaded Interactive Vector Image (.svg)!');
    }

    generateInteractiveHtml(pngDataUrl) {
        const socialLayers = this.layers.filter(l => l.visible && l.type === 'social');
        
        const hotspotsHtml = socialLayers.map(layer => {
            const redirectUrl = this.getSocialRedirectUrl(layer.platform, layer.handle);
            const copyBadgeW = layer.copied ? 68 : 52;
            
            return `
            <div class="card-hotspot" style="
                position: absolute;
                left: ${layer.x}px;
                top: ${layer.y}px;
                width: ${layer.width}px;
                height: ${layer.height}px;
                transform: rotate(${layer.rotation}rad);
                transform-origin: center center;
                border-radius: ${layer.height / 2}px;
                box-sizing: border-box;
                z-index: 20;
            ">
                <!-- Redirection Link to Platform -->
                <a href="${redirectUrl}" ${layer.platform === 'contact' ? '' : 'target="_blank"'} class="card-link" title="${layer.platform === 'contact' ? 'Save ' + layer.handle + ' to Contacts' : 'Open ' + (layer.label || 'Link') + ' (' + layer.handle + ')'}" style="
                    position: absolute;
                    left: 0;
                    top: 0;
                    width: calc(100% - ${copyBadgeW + 18}px);
                    height: 100%;
                    border-radius: ${layer.height / 2}px 0 0 ${layer.height / 2}px;
                    cursor: pointer;
                    text-decoration: none;
                    display: block;
                "></a>
                <!-- Copy Button -->
                <button class="card-copy-btn" onclick="copyHandle('${layer.handle.replace(/'/g, "\\'")}', this)" title="Copy ${layer.handle}" style="
                    position: absolute;
                    right: 12px;
                    top: calc(50% - 13px);
                    width: ${copyBadgeW}px;
                    height: 26px;
                    border-radius: 13px;
                    background: transparent;
                    border: none;
                    cursor: pointer;
                    outline: none;
                "></button>
            </div>`;
        }).join('\n');

        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>KeyChain Studio · Interactive Card</title>
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Anton&family=Barlow:wght@500;700&display=swap">
    <style>
        body {
            margin: 0;
            background: #0a0a0a;
            color: #ffffff;
            font-family: 'Barlow', system-ui, sans-serif;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            min-height: 100vh;
            padding: 20px;
            box-sizing: border-box;
        }
        .header-title {
            font-family: 'Anton', Impact, sans-serif;
            font-size: 28px;
            transform: skew(-6deg);
            color: #ffffff;
            text-shadow: 3px 3px 0 #e60012, 5px 5px 0 #000000;
            margin-bottom: 20px;
            text-align: center;
            letter-spacing: 1px;
        }
        .keychain-container {
            position: relative;
            width: 400px;
            height: 600px;
            background: rgba(18, 18, 22, 0.95);
            border-radius: 36px;
            border: 4px solid #ffffff;
            box-shadow: 10px 10px 0 #e60012, 16px 16px 0 #000000;
            overflow: hidden;
        }
        .keychain-image {
            width: 400px;
            height: 600px;
            display: block;
        }
        .card-hotspot:hover {
            box-shadow: 0 0 20px rgba(230, 0, 18, 0.7);
        }
        .card-link:hover {
            background: rgba(255, 255, 255, 0.08);
        }
        .card-copy-btn:hover {
            background: rgba(255, 255, 255, 0.22) !important;
            transform: scale(1.08);
        }
        #toast {
            position: fixed;
            bottom: 30px;
            background: #e60012;
            color: #ffffff;
            font-family: 'Anton', sans-serif;
            font-size: 16px;
            letter-spacing: 0.5px;
            padding: 10px 24px;
            border: 2px solid #000000;
            box-shadow: 4px 4px 0 #000000;
            transform: skew(-8deg);
            display: none;
            z-index: 1000;
        }
    </style>
</head>
<body>
    <div class="header-title">KEYCHAIN STUDIO · INTERACTIVE OUTPUT</div>
    <div class="keychain-container">
        <img src="${pngDataUrl}" alt="KeyChain Design" class="keychain-image">
        ${hotspotsHtml}
    </div>
    <div id="toast"></div>
    <script>
        function copyHandle(text, btn) {
            navigator.clipboard.writeText(text).then(() => {
                const toast = document.getElementById('toast');
                toast.textContent = '✓ COPIED: ' + text;
                toast.style.display = 'block';
                setTimeout(() => { toast.style.display = 'none'; }, 2200);
            });
        }
    </script>
</body>
</html>`;
    }

    generateInteractiveSvg(pngDataUrl) {
        const socialLayers = this.layers.filter(l => l.visible && l.type === 'social');
        
        const svgElements = socialLayers.map(layer => {
            const redirectUrl = this.getSocialRedirectUrl(layer.platform, layer.handle);
            const copyBadgeW = layer.copied ? 68 : 52;
            const bodyW = Math.max(30, layer.width - copyBadgeW - 16);
            const copyX = layer.x + layer.width - copyBadgeW - 12;
            const copyY = layer.y + (layer.height - 26) / 2;
            
            return `
            <!-- Card Platform Redirection Area -->
            <a href="${redirectUrl}" target="_blank">
                <rect x="${layer.x}" y="${layer.y}" width="${bodyW}" height="${layer.height}" rx="${layer.height/2}" fill="transparent" style="cursor: pointer;">
                    <title>Redirect to ${layer.label} (${layer.handle})</title>
                </rect>
            </a>
            <!-- Card Copy Button Area -->
            <g onclick="navigator.clipboard.writeText('${layer.handle.replace(/'/g, "\\'")}'); alert('Copied: ${layer.handle.replace(/'/g, "\\'")}');" style="cursor: pointer;">
                <rect x="${copyX}" y="${copyY}" width="${copyBadgeW}" height="26" rx="13" fill="transparent">
                    <title>Copy ${layer.handle}</title>
                </rect>
            </g>`;
        }).join('\n');

        return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 400 600" width="400" height="600">
    <image href="${pngDataUrl}" width="400" height="600"/>
    ${svgElements}
</svg>`;
    }

    downloadFile(filename, content, mimeType) {
        const blob = new Blob([content], { type: mimeType });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.download = filename;
        link.href = url;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    }
}

// Global Mount
function initApp() {
    if (!window.app) {
        window.app = new AppController();
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
} else {
    initApp();
}
window.addEventListener('load', initApp);
