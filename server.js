// server.js (no admin auth — local testing only)
const express = require('express');
const multer = require('multer');
const helmet = require('helmet');
const fs = require('fs');
const path = require('path');
const bodyParser = require('body-parser');

const app = express();
const PORT = process.env.PORT || 3000;

// Security headers
app.use(helmet());
// Serve static files from current folder
app.use(express.static(path.join(__dirname)));
app.use(bodyParser.json());

// multer memory storage
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 300 * 1024 * 1024 } });

function ensureDir(dir) {
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function appendJsonLine(file, obj) {
  ensureDir(path.dirname(file));
  fs.appendFileSync(file, JSON.stringify(obj) + '\n', 'utf8');
}

// POST /consent: logs consent
app.post('/consent', (req, res) => {
  try {
    const rec = {
      timestamp: new Date().toISOString(),
      ip: req.headers['x-forwarded-for'] || req.socket.remoteAddress || '',
      userAgent: req.headers['user-agent'] || '',
      body: req.body
    };
    appendJsonLine(path.join(__dirname, 'data', 'consents.jsonl'), rec);
    res.json({ ok: true });
  } catch (e) {
    console.error('Consent log error', e);
    res.status(500).send('error');
  }
});

// POST /upload: receives video & photo/snapshot
app.post('/upload', upload.fields([{ name: 'video' }, { name: 'photo' }, { name: 'snapshot' }]), (req, res) => {
  try {
    const files = req.files || {};
    if (!files.video && !files.photo && !files.snapshot) {
      return res.status(400).send('No files uploaded');
    }

    ensureDir(path.join(__dirname, 'uploads'));
    const id = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2,8);
    const saved = {};

    if (files.video && files.video[0]) {
      const ext = files.video[0].mimetype && files.video[0].mimetype.includes('video') ? '.webm' : path.extname(files.video[0].originalname) || '.bin';
      const out = path.join(__dirname, 'uploads', id + ext);
      fs.writeFileSync(out, files.video[0].buffer);
      saved.video = path.basename(out);
    }
    if (files.photo && files.photo[0]) {
      const out = path.join(__dirname, 'uploads', id + '.jpg');
      fs.writeFileSync(out, files.photo[0].buffer);
      saved.photo = path.basename(out);
    }
    if (files.snapshot && files.snapshot[0]) {
      const out = path.join(__dirname, 'uploads', id + '.jpg');
      fs.writeFileSync(out, files.snapshot[0].buffer);
      saved.snapshot = path.basename(out);
    }

    // parse optional consent payload
    let consent = {};
    try { consent = JSON.parse(req.body.consent || '{}'); } catch (e) { consent = { raw: req.body.consent }; }

    const meta = {
      id,
      saved,
      mimetypes: {
        video: files.video && files.video[0] ? files.video[0].mimetype : null,
        photo: files.photo && files.photo[0] ? files.photo[0].mimetype : (files.snapshot && files.snapshot[0] ? files.snapshot[0].mimetype : null)
      },
      size: {
        video: files.video && files.video[0] ? files.video[0].size : 0,
        photo: files.photo && files.photo[0] ? files.photo[0].size : (files.snapshot && files.snapshot[0] ? files.snapshot[0].size : 0)
      },
      timestamp: new Date().toISOString(),
      ip: req.headers['x-forwarded-for'] || req.socket.remoteAddress || '',
      userAgent: req.headers['user-agent'] || '',
      consent
    };

    appendJsonLine(path.join(__dirname, 'data', 'uploads.jsonl'), meta);
    res.json({ ok:true, id, saved });
  } catch (err) {
    console.error('Upload error:', err);
    res.status(500).send('Upload error');
  }
});

// ADMIN ROUTES (UNPROTECTED FOR LOCAL TESTING)

// POST /admin/list  — returns list of files in uploads/
app.post('/admin/list', bodyParser.json(), (req, res) => {
  try {
    const uploadDir = path.join(__dirname, 'uploads');
    if (!fs.existsSync(uploadDir)) return res.json({ ok:true, files: [] });
    const files = fs.readdirSync(uploadDir).map(name => {
      const p = path.join(uploadDir, name);
      return { name, size: fs.statSync(p).size, mtime: fs.statSync(p).mtime.toISOString() };
    });
    res.json({ ok:true, files });
  } catch (e) {
    console.error('admin list error', e);
    res.status(500).json({ ok:false, error:'server error' });
  }
});

// GET /admin/download?file=FILENAME — downloads the file
app.get('/admin/download', (req, res) => {
  const file = req.query.file;
  if (!file) return res.status(400).send('missing file');
  const p = path.join(__dirname, 'uploads', path.basename(file));
  if (!fs.existsSync(p)) return res.status(404).send('not found');
  res.download(p);
});

// POST /admin/delete — delete file by name (body { file })
app.post('/admin/delete', bodyParser.json(), (req, res) => {
  try {
    const file = (req.body && req.body.file) || '';
    if (!file) return res.status(400).json({ ok:false, error:'missing file' });
    const p = path.join(__dirname, 'uploads', path.basename(file));
    if (fs.existsSync(p)) fs.unlinkSync(p);
    appendJsonLine(path.join(__dirname, 'data', 'deletions.jsonl'), { file, timestamp: new Date().toISOString() });
    res.json({ ok:true });
  } catch (e) {
    console.error('Delete error', e);
    res.status(500).json({ ok:false, error:'delete failed' });
  }
});

// Serve admin UI
app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'admin.html'));
});

app.listen(PORT, ()=>console.log(`Server running on http://localhost:${PORT}`));
