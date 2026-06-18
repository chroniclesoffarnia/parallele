// ── Theme ──────────────────────────────────────────────────────────────────
const themeToggle = document.getElementById('theme-toggle');
const savedTheme = localStorage.getItem('theme') || 'light';
if (savedTheme === 'dark') applyDark();

themeToggle.addEventListener('click', () => {
  if (document.documentElement.dataset.theme === 'dark') {
    document.documentElement.removeAttribute('data-theme');
    themeToggle.textContent = '🌙';
    localStorage.setItem('theme', 'light');
  } else {
    applyDark();
  }
});

function applyDark() {
  document.documentElement.dataset.theme = 'dark';
  themeToggle.textContent = '☀️';
  localStorage.setItem('theme', 'dark');
}

// ── Tabs ───────────────────────────────────────────────────────────────────
let activeTab = 'text';
document.querySelectorAll('.tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    activeTab = btn.dataset.tab;
    document.getElementById('pane-' + activeTab).classList.add('active');
  });
});

// ── Language labels ────────────────────────────────────────────────────────
const langDir = document.getElementById('lang-dir');
const colLeft = document.getElementById('col-left');
const colRight = document.getElementById('col-right');

langDir.addEventListener('change', updateColHeaders);

function updateColHeaders() {
  const [from, to] = langDir.value.split('|');
  colLeft.textContent  = from === 'en' ? 'English' : 'Français';
  colRight.textContent = to   === 'fr' ? 'Français' : 'English';
}

// ── Photo upload ───────────────────────────────────────────────────────────
const photoInput    = document.getElementById('photo-input');
const photoPreviews = document.getElementById('photo-previews');
const photoZone     = document.getElementById('photo-zone');
const ocrStatus     = document.getElementById('ocr-status');
let pendingFiles    = [];

photoInput.addEventListener('change', () => handleFiles(Array.from(photoInput.files)));

photoZone.addEventListener('dragover', e => { e.preventDefault(); photoZone.style.borderColor = 'var(--accent)'; });
photoZone.addEventListener('dragleave', () => { photoZone.style.borderColor = ''; });
photoZone.addEventListener('drop', e => {
  e.preventDefault();
  photoZone.style.borderColor = '';
  handleFiles(Array.from(e.dataTransfer.files).filter(f => f.type.startsWith('image/')));
});

function handleFiles(files) {
  pendingFiles = files.slice(0, 4);
  photoPreviews.innerHTML = '';
  pendingFiles.forEach(file => {
    const img = document.createElement('img');
    img.className = 'photo-thumb';
    img.src = URL.createObjectURL(file);
    photoPreviews.appendChild(img);
  });
  ocrStatus.textContent = pendingFiles.length > 0
    ? `${pendingFiles.length} image${pendingFiles.length > 1 ? 's' : ''} ready — click Translate to extract text`
    : '';
}

// ── Clear ──────────────────────────────────────────────────────────────────
document.getElementById('clear-btn').addEventListener('click', () => {
  document.getElementById('text-input').value = '';
  document.getElementById('url-input').value  = '';
  photoInput.value = '';
  pendingFiles = [];
  photoPreviews.innerHTML = '';
  ocrStatus.textContent   = '';
  showEmpty();
  hideError();
});

// ── Translate ──────────────────────────────────────────────────────────────
document.getElementById('translate-btn').addEventListener('click', runTranslate);

async function runTranslate() {
  hideError();

  const [from, to] = langDir.value.split('|');

  if (activeTab === 'text') {
    const raw = document.getElementById('text-input').value.trim();
    if (!raw) return showError('Please paste some text first.');
    await translateText(raw, from, to, 'pasted text');

  } else if (activeTab === 'url') {
    const url = document.getElementById('url-input').value.trim();
    if (!url) return showError('Please enter a URL.');
    await translateUrl(url, from, to);

  } else if (activeTab === 'photos') {
    if (pendingFiles.length === 0) return showError('Please upload at least one photo.');
    await translatePhotos(pendingFiles, from, to);
  }
}

// ── Translate: pasted text ─────────────────────────────────────────────────
async function translateText(raw, from, to, sourceLabel) {
  const segments = splitSegments(raw);
  if (segments.length === 0) return showError('No text found.');

  setLoading(true);
  try {
    const translated = await callTranslateApi(segments, from, to);
    renderResults(segments, translated, sourceLabel, from, to);
  } catch (err) {
    showError(err.message);
  } finally {
    setLoading(false);
  }
}

// ── Translate: URL ─────────────────────────────────────────────────────────
async function translateUrl(url, from, to) {
  setLoading(true);
  try {
    const res = await fetch('/api/fetch-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url }),
    });
    const data = await res.json();
    if (data.error) throw new Error(data.error);

    const cleaned = cleanJinaText(data.text);
    const segments = splitSegments(cleaned);
    if (segments.length === 0) throw new Error('Could not extract text from that URL.');

    const translated = await callTranslateApi(segments, from, to);
    const hostname = new URL(url).hostname.replace('www.', '');
    renderResults(segments, translated, hostname, from, to);
  } catch (err) {
    showError('Could not fetch that URL: ' + err.message);
  } finally {
    setLoading(false);
  }
}

// ── Translate: photos (Tesseract OCR) ─────────────────────────────────────
async function translatePhotos(files, from, to) {
  setLoading(true);
  ocrStatus.textContent = 'Extracting text from images…';

  try {
    const worker = await Tesseract.createWorker(from === 'en' ? 'eng' : 'fra', 1, {
      logger: m => {
        if (m.status === 'recognizing text') {
          ocrStatus.textContent = `Reading page… ${Math.round(m.progress * 100)}%`;
        }
      },
    });

    const allText = [];
    for (let i = 0; i < files.length; i++) {
      ocrStatus.textContent = `Reading page ${i + 1} of ${files.length}…`;
      const { data: { text } } = await worker.recognize(files[i]);
      allText.push(text.trim());
    }
    await worker.terminate();

    ocrStatus.textContent = 'Translating…';
    const combined = allText.join('\n\n');
    const segments = splitSegments(combined);
    if (segments.length === 0) throw new Error('Could not read any text from the images. Try a clearer photo.');

    const translated = await callTranslateApi(segments, from, to);
    ocrStatus.textContent = '';
    renderResults(segments, translated, `${files.length} photo${files.length > 1 ? 's' : ''}`, from, to);
  } catch (err) {
    ocrStatus.textContent = '';
    showError('OCR failed: ' + err.message);
  } finally {
    setLoading(false);
  }
}

// ── API call ───────────────────────────────────────────────────────────────
async function callTranslateApi(segments, from, to) {
  const res = await fetch('/api/translate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ segments, from, to }),
  });
  const data = await res.json();
  if (data.error) throw new Error('Translation failed: ' + data.error);
  if (!data.translated || data.translated.length !== segments.length) {
    throw new Error('Unexpected response from translation service.');
  }
  return data.translated;
}

// ── Text helpers ───────────────────────────────────────────────────────────
function splitSegments(text) {
  // Split on blank lines (paragraphs / stanzas)
  return text
    .split(/\n{2,}/)
    .map(s => s.trim())
    .filter(s => s.length > 0);
}

function cleanJinaText(text) {
  // Jina wraps content in markdown; strip the header metadata block and nav noise
  return text
    .replace(/^(Title:.*\n|URL Source:.*\n|Markdown Content:.*\n)+/gim, '')
    .replace(/\[.*?\]\(.*?\)/g, match => match.replace(/\[(.+?)\]\(.+?\)/, '$1')) // strip link URLs
    .trim();
}

// ── Render results ─────────────────────────────────────────────────────────
function renderResults(origSegments, translatedSegments, source, from, to) {
  updateColHeaders();

  document.getElementById('results-title').textContent = '';
  document.getElementById('source-badge').textContent  = '✦ ' + source;
  document.getElementById('results-count').textContent =
    `${origSegments.length} segment${origSegments.length !== 1 ? 's' : ''}`;

  const container = document.getElementById('segments-container');
  container.innerHTML = '';

  origSegments.forEach((orig, i) => {
    const row = document.createElement('div');
    row.className = 'segment-row';

    const left  = document.createElement('div');
    left.className  = 'segment';
    left.textContent = orig;

    const right = document.createElement('div');
    right.className  = 'segment';
    right.textContent = translatedSegments[i] || '';

    row.appendChild(left);
    row.appendChild(right);
    container.appendChild(row);
  });

  document.getElementById('empty-state').style.display = 'none';
  document.getElementById('results').style.display     = 'block';
  document.getElementById('results').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ── UI helpers ─────────────────────────────────────────────────────────────
function setLoading(on) {
  document.getElementById('loading-bar').classList.toggle('visible', on);
  document.getElementById('translate-btn').disabled = on;
  document.getElementById('translate-btn').textContent = on ? 'Translating…' : 'Translate →';
}

function showError(msg) {
  const el = document.getElementById('error-banner');
  el.textContent = msg;
  el.classList.add('visible');
}

function hideError() {
  document.getElementById('error-banner').classList.remove('visible');
}

function showEmpty() {
  document.getElementById('empty-state').style.display = 'block';
  document.getElementById('results').style.display     = 'none';
}
