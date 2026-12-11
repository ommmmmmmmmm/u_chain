class CustomCropper {
    constructor(containerEl, imageSrc, onCropChange) {
        this.container = containerEl;
        this.imageSrc = imageSrc;
        this.onCropChange = onCropChange;
        
        this.cropBox = { x: 10, y: 10, w: 80, h: 80 }; // Percentage values
        this.isDragging = false;
        this.isResizing = false;
        this.activeHandle = null;
        this.dragStart = { x: 0, y: 0 };
        this.cropStart = { x: 0, y: 0, w: 0, h: 0 };
        
        this.init();
    }
    
    init() {
        this.container.innerHTML = '';
        this.container.style.position = 'relative';
        this.container.style.overflow = 'hidden';
        this.container.style.userSelect = 'none';
        
        // Image element
        this.img = document.createElement('img');
        this.img.src = this.imageSrc;
        this.img.style.width = '100%';
        this.img.style.height = '100%';
        this.img.style.objectFit = 'contain';
        this.img.style.display = 'block';
        this.img.onload = () => this.layout();
        
        this.container.appendChild(this.img);
        
        // Overlay wrapper
        this.overlay = document.createElement('div');
        this.overlay.className = 'crop-overlay';
        this.overlay.style.position = 'absolute';
        this.overlay.style.top = '0';
        this.overlay.style.left = '0';
        this.overlay.style.width = '100%';
        this.overlay.style.height = '100%';
        this.overlay.style.pointerEvents = 'none';
        this.container.appendChild(this.overlay);
        
        // Draggable Crop Box
        this.boxEl = document.createElement('div');
        this.boxEl.className = 'crop-box';
        this.boxEl.style.position = 'absolute';
        this.boxEl.style.border = '2px dashed #a855f7';
        this.boxEl.style.boxShadow = '0 0 0 9999px rgba(0, 0, 0, 0.6)';
        this.boxEl.style.cursor = 'move';
        this.boxEl.style.pointerEvents = 'auto';
        this.container.appendChild(this.boxEl);
        
        // Drag events
        this.boxEl.addEventListener('mousedown', (e) => this.startDrag(e));
        this.boxEl.addEventListener('touchstart', (e) => this.startDrag(e), { passive: false });
        
        // Resize handles
        const handles = ['tl', 'tr', 'bl', 'br', 't', 'b', 'l', 'r'];
        handles.forEach(h => {
            const handle = document.createElement('div');
            handle.className = `crop-handle handle-${h}`;
            handle.style.position = 'absolute';
            handle.style.width = '12px';
            handle.style.height = '12px';
            handle.style.backgroundColor = '#a855f7';
            handle.style.border = '1px solid #ffffff';
            handle.style.borderRadius = '50%';
            
            // Cursor styling
            if (h === 'tl' || h === 'br') handle.style.cursor = 'nwse-resize';
            else if (h === 'tr' || h === 'bl') handle.style.cursor = 'nesw-resize';
            else if (h === 't' || h === 'b') handle.style.cursor = 'ns-resize';
            else handle.style.cursor = 'ew-resize';
            
            // Position handles
            if (h.includes('t')) handle.style.top = '-6px';
            if (h.includes('b')) handle.style.bottom = '-6px';
            if (h.includes('l')) handle.style.left = '-6px';
            if (h.includes('r')) handle.style.right = '-6px';
            if (h === 't' || h === 'b') handle.style.left = 'calc(50% - 6px)';
            if (h === 'l' || h === 'r') handle.style.top = 'calc(50% - 6px)';
            
            handle.addEventListener('mousedown', (e) => {
                e.stopPropagation();
                this.startResize(e, h);
            });
            handle.addEventListener('touchstart', (e) => {
                e.stopPropagation();
                this.startResize(e, h);
            }, { passive: false });
            
            this.boxEl.appendChild(handle);
        });
        
        window.addEventListener('mousemove', (e) => this.move(e));
        window.addEventListener('touchmove', (e) => this.move(e), { passive: false });
        window.addEventListener('mouseup', () => this.end());
        window.addEventListener('touchend', () => this.end());
        window.addEventListener('resize', () => this.layout());
    }
    
    layout() {
        if (!this.img || !this.img.complete) return;
        
        // Find actual image bounds inside container due to object-fit: contain
        const cWidth = this.container.clientWidth;
        const cHeight = this.container.clientHeight;
        const iWidth = this.img.naturalWidth;
        const iHeight = this.img.naturalHeight;
        
        const imgRatio = iWidth / iHeight;
        const conRatio = cWidth / cHeight;
        
        if (imgRatio > conRatio) {
            this.imgWidth = cWidth;
            this.imgHeight = cWidth / imgRatio;
            this.imgLeft = 0;
            this.imgTop = (cHeight - this.imgHeight) / 2;
        } else {
            this.imgHeight = cHeight;
            this.imgWidth = cHeight * imgRatio;
            this.imgLeft = (cWidth - this.imgWidth) / 2;
            this.imgTop = 0;
        }
        
        this.updateUI();
    }
    
    updateUI() {
        // Clamp and convert percentage to pixels
        const left = this.imgLeft + (this.cropBox.x / 100) * this.imgWidth;
        const top = this.imgTop + (this.cropBox.y / 100) * this.imgHeight;
        const width = (this.cropBox.w / 100) * this.imgWidth;
        const height = (this.cropBox.h / 100) * this.imgHeight;
        
        this.boxEl.style.left = `${left}px`;
        this.boxEl.style.top = `${top}px`;
        this.boxEl.style.width = `${width}px`;
        this.boxEl.style.height = `${height}px`;
        
        if (this.onCropChange) {
            this.onCropChange(this.getCropData());
        }
    }
    
    getEventCoords(e) {
        if (e.touches && e.touches.length > 0) {
            return { x: e.touches[0].clientX, y: e.touches[0].clientY };
        }
        return { x: e.clientX, y: e.clientY };
    }
    
    startDrag(e) {
        e.preventDefault();
        this.isDragging = true;
        const coords = this.getEventCoords(e);
        this.dragStart = coords;
        this.cropStart = { ...this.cropBox };
    }
    
    startResize(e, handle) {
        e.preventDefault();
        this.isResizing = true;
        this.activeHandle = handle;
        const coords = this.getEventCoords(e);
        this.dragStart = coords;
        this.cropStart = { ...this.cropBox };
    }
    
    move(e) {
        if (!this.isDragging && !this.isResizing) return;
        e.preventDefault();
        
        const coords = this.getEventCoords(e);
        const dx = ((coords.x - this.dragStart.x) / this.imgWidth) * 100;
        const dy = ((coords.y - this.dragStart.y) / this.imgHeight) * 100;
        
        if (this.isDragging) {
            let nextX = this.cropStart.x + dx;
            let nextY = this.cropStart.y + dy;
            
            // Bounds check
            if (nextX < 0) nextX = 0;
            if (nextY < 0) nextY = 0;
            if (nextX + this.cropStart.w > 100) nextX = 100 - this.cropStart.w;
            if (nextY + this.cropStart.h > 100) nextY = 100 - this.cropStart.h;
            
            this.cropBox.x = nextX;
            this.cropBox.y = nextY;
        } else if (this.isResizing) {
            const h = this.activeHandle;
            let nextX = this.cropStart.x;
            let nextY = this.cropStart.y;
            let nextW = this.cropStart.w;
            let nextH = this.cropStart.h;
            
            // horizontal resize
            if (h.includes('l')) {
                nextX = this.cropStart.x + dx;
                nextW = this.cropStart.w - dx;
                if (nextX < 0) {
                    nextW += nextX;
                    nextX = 0;
                }
            }
            if (h.includes('r')) {
                nextW = this.cropStart.w + dx;
                if (nextX + nextW > 100) nextW = 100 - nextX;
            }
            
            // vertical resize
            if (h.includes('t')) {
                nextY = this.cropStart.y + dy;
                nextH = this.cropStart.h - dy;
                if (nextY < 0) {
                    nextH += nextY;
                    nextY = 0;
                }
            }
            if (h.includes('b')) {
                nextH = this.cropStart.h + dy;
                if (nextY + nextH > 100) nextH = 100 - nextY;
            }
            
            // Minimum size (10%)
            if (nextW >= 10) {
                this.cropBox.x = nextX;
                this.cropBox.w = nextW;
            }
            if (nextH >= 10) {
                this.cropBox.y = nextY;
                this.cropBox.h = nextH;
            }
        }
        
        this.updateUI();
    }
    
    end() {
        this.isDragging = false;
        this.isResizing = false;
        this.activeHandle = null;
    }
    
    setAspect(ratio) {
        // Adapt cropbox to fit an aspect ratio
        if (!ratio) return;
        
        // Convert to numerical ratio
        let rVal = 1;
        if (ratio === '2:3') rVal = 2/3;
        else if (ratio === '3:4') rVal = 3/4;
        else if (ratio === '1:1') rVal = 1;
        else if (ratio === '16:9') rVal = 16/9;
        
        const currentImgRatio = this.imgWidth / this.imgHeight;
        
        let newW, newH;
        if (rVal > currentImgRatio) {
            // Box is wider than image
            newW = 90;
            newH = (newW / rVal) * currentImgRatio;
        } else {
            // Box is taller than image
            newH = 90;
            newW = (newH * rVal) / currentImgRatio;
        }
        
        this.cropBox = {
            x: (100 - newW) / 2,
            y: (100 - newH) / 2,
            w: newW,
            h: newH
        };
        this.updateUI();
    }
    
    getCropData() {
        // Return coordinates relative to the natural image size (original size)
        if (!this.img) return null;
        const naturalWidth = this.img.naturalWidth;
        const naturalHeight = this.img.naturalHeight;
        
        return {
            x: Math.round((this.cropBox.x / 100) * naturalWidth),
            y: Math.round((this.cropBox.y / 100) * naturalHeight),
            width: Math.round((this.cropBox.w / 100) * naturalWidth),
            height: Math.round((this.cropBox.h / 100) * naturalHeight)
        };
    }
    
    // Perform crop and return base64
    crop(rotation = 0, filter = 'none', adjustment = { brightness: 100, contrast: 100, saturation: 100 }) {
        return new Promise((resolve) => {
            const cropData = this.getCropData();
            if (!cropData) return resolve(this.imageSrc);
            
            const tempImg = new Image();
            tempImg.src = this.imageSrc;
            tempImg.onload = () => {
                const canvas = document.createElement('canvas');
                const ctx = canvas.getContext('2d');
                
                // Crop size
                canvas.width = cropData.width;
                canvas.height = cropData.height;
                
                // Set filters & adjustments on canvas if any
                let filterString = '';
                if (filter && filter !== 'none') {
                    // Map filter names to CSS equivalents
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
                
                // Manual adjustments
                if (adjustment) {
                    filterString += `brightness(${adjustment.brightness}%) contrast(${adjustment.contrast}%) saturate(${adjustment.saturation}%)`;
                }
                
                ctx.filter = filterString.trim() || 'none';
                
                // Apply rotation and draw
                // To rotate a cropped portion correctly:
                // We draw the original image shifted, rotate around canvas center
                ctx.save();
                
                if (rotation === 0) {
                    ctx.drawImage(
                        tempImg,
                        cropData.x, cropData.y, cropData.width, cropData.height,
                        0, 0, cropData.width, cropData.height
                    );
                } else {
                    // Rotate handling:
                    // If rotated, the bounds might swap, but since we crop FIRST in the UI:
                    // The UI cropping box is defined on the CURRENT display (which is rotated already).
                    // In our app.js we will keep track of rotation. The cleanest way is to draw the image rotated
                    // on a temporary canvas FIRST, then crop that canvas.
                    // This is 100% robust and prevents complex coordinate math!
                    // Let's implement this "rotated first, then cropped" flow:
                    const rotCanvas = document.createElement('canvas');
                    const rotCtx = rotCanvas.getContext('2d');
                    
                    const angleRad = (rotation * Math.PI) / 180;
                    const sin = Math.abs(Math.sin(angleRad));
                    const cos = Math.abs(Math.cos(angleRad));
                    
                    rotCanvas.width = tempImg.width * cos + tempImg.height * sin;
                    rotCanvas.height = tempImg.width * sin + tempImg.height * cos;
                    
                    rotCtx.translate(rotCanvas.width / 2, rotCanvas.height / 2);
                    rotCtx.rotate(angleRad);
                    rotCtx.drawImage(tempImg, -tempImg.width / 2, -tempImg.height / 2);
                    
                    // Now crop from this rotated canvas
                    ctx.drawImage(
                        rotCanvas,
                        cropData.x, cropData.y, cropData.width, cropData.height,
                        0, 0, cropData.width, cropData.height
                    );
                }
                
                ctx.restore();
                
                resolve(canvas.toDataURL('image/png'));
            };
        });
    }
}
