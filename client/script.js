class WebScraperApp {
    constructor() {
        this.currentKeyword = '';
        this.urls = [];
        this.selectedUrl = '';
        this.downloadController = null;
        this.progressInterval = null;
        this.currentDownloadId = null;
        this.savedContent = this.loadSavedContent();
        
        this.initElements();
        this.initEventListeners();
        this.loadAvailableKeywords();
        this.renderSavedContent();
    }

    initElements() {
        this.keywordInput = document.getElementById('keywordInput');
        this.searchBtn = document.getElementById('searchBtn');
        this.availableKeywordsSpan = document.getElementById('availableKeywords');
        this.errorSection = document.getElementById('errorSection');
        this.errorMessage = document.querySelector('.error-message');
        this.urlsSection = document.getElementById('urlsSection');
        this.urlsList = document.getElementById('urlsList');
        this.downloadSection = document.getElementById('downloadSection');
        this.progressFill = document.getElementById('progressFill');
        this.progressPercentage = document.getElementById('progressPercentage');
        this.progressSize = document.getElementById('progressSize');
        this.cancelDownloadBtn = document.getElementById('cancelDownloadBtn');
        this.savedContentList = document.getElementById('savedContentList');
        this.viewerSection = document.getElementById('viewerSection');
        this.viewerTitle = document.getElementById('viewerTitle');
        this.viewerContent = document.getElementById('viewerContent');
        this.closeViewerBtn = document.getElementById('closeViewerBtn');
    }

    initEventListeners() {
        this.searchBtn.addEventListener('click', () => this.searchUrls());
        this.keywordInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') this.searchUrls();
        });
        this.cancelDownloadBtn.addEventListener('click', () => this.cancelDownload());
        this.closeViewerBtn.addEventListener('click', () => this.closeViewer());
        
        document.addEventListener('click', (e) => {
            if (e.target.classList.contains('viewer-overlay')) {
                this.closeViewer();
            }
        });
    }

    showError(message, type = 'error') {
        this.errorSection.style.display = 'block';
        this.errorMessage.textContent = message;
        this.errorSection.className = `error-section error-${type}`;
        
        setTimeout(() => {
            this.errorSection.style.display = 'none';
        }, 5000);
    }

    hideError() {
        this.errorSection.style.display = 'none';
    }

    async loadAvailableKeywords() {
        try {
            const response = await fetch('/api/keywords');
            const data = await response.json();
            
            if (data.keywords && data.keywords.length > 0) {
                this.availableKeywordsSpan.textContent = data.keywords.join(', ');
            }
        } catch (error) {
            console.error('Не удалось загрузить ключевые слова:', error);
            this.availableKeywordsSpan.textContent = 'Не удалось загрузить ключевые слова';
        }
    }

    async searchUrls() {
        const keyword = this.keywordInput.value.trim();
        
        if (!keyword) {
            this.showError('Пожалуйста, введите ключевое слово');
            return;
        }

        this.hideError();
        this.urlsSection.style.display = 'none';
        this.downloadSection.style.display = 'none';
        
        try {
            const response = await fetch(`/api/keywords/${encodeURIComponent(keyword)}`);
            const data = await response.json();
            
            if (!response.ok) {
                throw new Error(data.message || 'Не удалось получить ссылки');
            }
            
            this.currentKeyword = keyword;
            this.urls = data.urls;
            this.renderUrls();
            
        } catch (error) {
            this.showError(error.message || 'Не удалось выполнить поиск ссылок');
        }
    }

    renderUrls() {
        if (!this.urls || this.urls.length === 0) {
            this.urlsSection.style.display = 'none';
            return;
        }

        this.urlsList.innerHTML = this.urls.map((url, index) => `
            <div class="url-item" data-url="${url}" data-index="${index}">
                <span class="url-text">${url}</span>
                <button class="download-btn" data-url="${url}">Загрузить</button>
            </div>
        `).join('');

        this.urlsList.querySelectorAll('.download-btn').forEach(btn => {
            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                const url = btn.dataset.url;
                this.selectAndDownload(url);
            });
        });

        this.urlsList.querySelectorAll('.url-item').forEach(item => {
            item.addEventListener('click', () => {
                const url = item.dataset.url;
                this.selectUrl(url);
            });
        });

        this.urlsSection.style.display = 'block';
    }

    selectUrl(url) {
        this.selectedUrl = url;
        
        this.urlsList.querySelectorAll('.url-item').forEach(item => {
            item.classList.remove('selected');
            if (item.dataset.url === url) {
                item.classList.add('selected');
            }
        });
    }

    selectAndDownload(url) {
        this.selectUrl(url);
        this.downloadContent(url);
    }

    async downloadContent(url) {
        if (this.downloadController) {
            this.downloadController.abort();
        }
        if (this.progressInterval) {
            clearInterval(this.progressInterval);
        }

        this.downloadController = new AbortController();
        this.downloadSection.style.display = 'block';
        this.updateProgress(0, 0, 0);

        try {
            const response = await fetch(`/api/download?url=${encodeURIComponent(url)}`, {
                signal: this.downloadController.signal
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.message || `Ошибка HTTP ${response.status}: ${response.statusText}`);
            }

            this.currentDownloadId = response.headers.get('X-Download-ID');
            
            if (this.currentDownloadId) {
                this.startProgressPolling();
            }

            const arrayBuffer = await response.arrayBuffer();
            const decoder = new TextDecoder('utf-8');
            const text = decoder.decode(arrayBuffer);
            
            this.stopProgressPolling();
            
            const contentLength = parseInt(response.headers.get('content-length')) || arrayBuffer.byteLength;
            this.saveContent(url, text, contentLength);
            this.downloadSection.style.display = 'none';
            
        } catch (error) {
            this.stopProgressPolling();
            if (error.name === 'AbortError') {
                console.log('Загрузка отменена');
            } else {
                this.showError(`Ошибка загрузки: ${error.message}`);
                this.downloadSection.style.display = 'none';
            }
        } finally {
            this.downloadController = null;
            this.currentDownloadId = null;
        }
    }

    startProgressPolling() {
        this.progressInterval = setInterval(async () => {
            if (!this.currentDownloadId) return;
            
            try {
                const response = await fetch(`/api/download-progress/${this.currentDownloadId}`);
                const data = await response.json();
                this.updateProgress(data.progress, data.downloadedSize, data.totalSize);
            } catch (error) {
                console.error('Ошибка получения прогресса:', error);
            }
        }, 200);
    }

    stopProgressPolling() {
        if (this.progressInterval) {
            clearInterval(this.progressInterval);
            this.progressInterval = null;
        }
    }

    updateProgress(progress, downloadedSize, totalSize) {
        this.progressFill.style.width = `${Math.min(progress, 100)}%`;
        this.progressPercentage.textContent = `${progress}%`;
        
        const downloadedKB = (downloadedSize / 1024).toFixed(1);
        const totalKB = totalSize > 0 ? (totalSize / 1024).toFixed(1) : '?';
        this.progressSize.textContent = `${downloadedKB} КБ / ${totalKB} КБ`;
    }

    cancelDownload() {
        if (this.downloadController) {
            this.downloadController.abort();
            this.stopProgressPolling();
            this.downloadSection.style.display = 'none';
        }
    }

    saveContent(url, content, size) {
        const contentItem = {
            id: Date.now().toString(),
            url: url,
            title: this.extractTitle(content) || url,
            content: content,
            size: size,
            timestamp: new Date().toISOString()
        };

        this.savedContent.unshift(contentItem);
        
        if (this.savedContent.length > 10) {
            this.savedContent = this.savedContent.slice(0, 10);
        }

        this.saveToLocalStorage();
        this.renderSavedContent();
    }

    extractTitle(html) {
        const match = html.match(/<title[^>]*>([^<]+)<\/title>/i);
        return match ? match[1].trim() : null;
    }

    saveToLocalStorage() {
        try {
            localStorage.setItem('savedContent', JSON.stringify(this.savedContent));
        } catch (error) {
            console.error('Не удалось сохранить в локальное хранилище:', error);
            this.showError('Не удалось сохранить контент. Возможно, хранилище переполнено.');
        }
    }

    loadSavedContent() {
        try {
            const saved = localStorage.getItem('savedContent');
            return saved ? JSON.parse(saved) : [];
        } catch (error) {
            console.error('Не удалось загрузить сохраненный контент:', error);
            return [];
        }
    }

    renderSavedContent() {
        if (!this.savedContent || this.savedContent.length === 0) {
            this.savedContentList.innerHTML = '<p class="empty-state">Нет сохранённого контента. Найдите ключевое слово и загрузите содержимое!</p>';
            return;
        }

        this.savedContentList.innerHTML = this.savedContent.map(item => `
            <div class="content-item" data-id="${item.id}">
                <div class="content-title">${this.escapeHtml(item.title)}</div>
                <div class="content-meta">
                    ${this.formatDate(item.timestamp)}<br>
                    ${this.formatSize(item.size)}
                </div>
            </div>
        `).join('');

        this.savedContentList.querySelectorAll('.content-item').forEach(item => {
            item.addEventListener('click', () => {
                const contentId = item.dataset.id;
                this.viewSavedContent(contentId);
            });
        });
    }

    viewSavedContent(contentId) {
        const content = this.savedContent.find(item => item.id === contentId);
        if (!content) return;

        this.viewerTitle.textContent = content.title;
        this.viewerContent.innerHTML = content.content;
        
        const overlay = document.createElement('div');
        overlay.className = 'viewer-overlay';
        document.body.appendChild(overlay);
        
        this.viewerSection.style.display = 'flex';
        this.viewerSection.dataset.overlay = 'true';
    }

    closeViewer() {
        this.viewerSection.style.display = 'none';
        
        const overlay = document.querySelector('.viewer-overlay');
        if (overlay) {
            overlay.remove();
        }
    }

    formatDate(timestamp) {
        const date = new Date(timestamp);
        return date.toLocaleString('ru-RU');
    }

    formatSize(bytes) {
        if (bytes === 0) return '0 Байт';
        const k = 1024;
        const sizes = ['Байт', 'КБ', 'МБ', 'ГБ'];
        const i = Math.floor(Math.log(bytes) / Math.log(k));
        return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
}

document.addEventListener('DOMContentLoaded', () => {
    new WebScraperApp();
});