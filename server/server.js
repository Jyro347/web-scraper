const express = require('express');
const cors = require('cors');
const axios = require('axios');
const path = require('path');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../client')));

const keywordsData = JSON.parse(
  fs.readFileSync(path.join(__dirname, 'data', 'keywords.json'), 'utf8')
);

const activeDownloads = new Map();

app.get('/api/keywords/:keyword', (req, res) => {
  try {
    const keyword = req.params.keyword.toLowerCase();
    const urls = keywordsData[keyword];
    
    if (!urls || urls.length === 0) {
      return res.status(404).json({ 
        error: 'Ссылки не найдены',
        message: `Для ключевого слова "${keyword}" не найдено сохранённых ссылок`
      });
    }
    
    res.json({ keyword, urls });
  } catch (error) {
    res.status(500).json({ 
      error: 'Внутренняя ошибка сервера',
      message: 'Не удалось получить список ссылок'
    });
  }
});

app.get('/api/keywords', (req, res) => {
  try {
    const keywords = Object.keys(keywordsData);
    res.json({ keywords });
  } catch (error) {
    res.status(500).json({ 
      error: 'Внутренняя ошибка сервера',
      message: 'Не удалось получить список ключевых слов'
    });
  }
});

app.get('/api/download-progress/:downloadId', (req, res) => {
  const { downloadId } = req.params;
  const download = activeDownloads.get(downloadId);
  
  if (!download) {
    return res.json({ progress: 0, downloadedSize: 0, totalSize: 0 });
  }
  
  res.json({
    progress: download.totalSize > 0 ? Math.round((download.downloadedSize / download.totalSize) * 100) : 0,
    downloadedSize: download.downloadedSize,
    totalSize: download.totalSize
  });
});

app.get('/api/download', async (req, res) => {
  const { url } = req.query;
  
  if (!url) {
    return res.status(400).json({ 
      error: 'Не указана ссылка',
      message: 'Параметр ссылки обязателен'
    });
  }

  const downloadId = Date.now().toString();
  
  activeDownloads.set(downloadId, {
    downloadedSize: 0,
    totalSize: 0,
    url: url
  });
  
  try {
    const response = await axios({
      method: 'get',
      url: url,
      responseType: 'arraybuffer',
      timeout: 30000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; WebScraper/1.0)'
      },
      onDownloadProgress: (progressEvent) => {
        const download = activeDownloads.get(downloadId);
        if (download) {
          download.downloadedSize = progressEvent.loaded;
          download.totalSize = progressEvent.total || progressEvent.loaded;
        }
      }
    });

    const download = activeDownloads.get(downloadId);
    if (download) {
      download.downloadedSize = response.data.length;
      download.totalSize = response.data.length;
    }

    const contentType = response.headers['content-type'] || 'text/html';
    res.setHeader('Content-Type', contentType);
    res.setHeader('X-Download-ID', downloadId);
    res.send(response.data);
    
  } catch (error) {
    console.error('Ошибка загрузки:', error.message);
    
    if (error.code === 'ECONNABORTED') {
      return res.status(408).json({ 
        error: 'Превышено время ожидания',
        message: 'Превышено время ожидания загрузки'
      });
    }
    
    if (error.response) {
      return res.status(error.response.status).json({ 
        error: 'Ошибка HTTP',
        message: `Сервер вернул код ${error.response.status}`
      });
    }
    
    res.status(500).json({ 
      error: 'Ошибка загрузки',
      message: error.message || 'Не удалось загрузить содержимое'
    });
  } finally {
    setTimeout(() => {
      activeDownloads.delete(downloadId);
    }, 60000);
  }
});

app.use((err, req, res, next) => {
  console.error('Необработанная ошибка:', err);
  res.status(500).json({ 
    error: 'Внутренняя ошибка сервера',
    message: 'Произошла непредвиденная ошибка'
  });
});

app.listen(PORT, () => {
  console.log(`Сервер запущен на http://localhost:${PORT}`);
  console.log(`Доступные ключевые слова: ${Object.keys(keywordsData).join(', ')}`);
});