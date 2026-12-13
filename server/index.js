const express = require('express');
const cors = require('cors');
const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const fs = require('fs');
const path = require('path');

const app = express();
const db = new Database(path.join(__dirname, 'placementhub.db'));
const SECRET = process.env.JWT_SECRET || 'change-this-secret-before-deployment';
const uploadDir = path.join(__dirname, 'uploads');
fs.mkdirSync(uploadDir, { recursive: true });
app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Core schema. CREATE TABLE IF NOT EXISTS keeps existing installations intact.
db.exec(`
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, password TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS companies(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, name TEXT NOT NULL, website TEXT DEFAULT '', industry TEXT DEFAULT '', FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS applications(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, company_id INTEGER, company TEXT NOT NULL, role TEXT NOT NULL, location TEXT DEFAULT '', package TEXT DEFAULT '', status TEXT DEFAULT 'Applied', applied_date TEXT DEFAULT (date('now')), deadline TEXT DEFAULT '', job_link TEXT DEFAULT '', notes TEXT DEFAULT '', FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS interviews(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, application_id INTEGER, round TEXT NOT NULL, date TEXT NOT NULL, time TEXT DEFAULT '', mode TEXT DEFAULT 'Online', result TEXT DEFAULT 'Upcoming', notes TEXT DEFAULT '', FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE, FOREIGN KEY(application_id) REFERENCES applications(id) ON DELETE SET NULL);
CREATE TABLE IF NOT EXISTS events(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, title TEXT NOT NULL, date TEXT NOT NULL, type TEXT DEFAULT 'Deadline', notes TEXT DEFAULT '', FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS notes(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, application_id INTEGER, title TEXT NOT NULL, content TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now')), FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE, FOREIGN KEY(application_id) REFERENCES applications(id) ON DELETE SET NULL);
CREATE TABLE IF NOT EXISTS resumes(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, name TEXT NOT NULL, original_name TEXT NOT NULL, stored_name TEXT NOT NULL, mime_type TEXT NOT NULL, size INTEGER NOT NULL, created_at TEXT DEFAULT (datetime('now')), FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS student_profiles(user_id INTEGER PRIMARY KEY, cgpa REAL, backlogs INTEGER DEFAULT 0, branch TEXT DEFAULT '', tenth_percent REAL, twelfth_percent REAL, graduation_year INTEGER, updated_at TEXT DEFAULT (datetime('now')), FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS company_criteria(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, company_name TEXT NOT NULL, min_cgpa REAL, max_backlogs INTEGER, eligible_branches TEXT DEFAULT '', min_tenth REAL, min_twelfth REAL, graduation_year INTEGER, notes TEXT DEFAULT '', created_at TEXT DEFAULT (datetime('now')), FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE);
CREATE TABLE IF NOT EXISTS reminders(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, application_id INTEGER, title TEXT NOT NULL, remind_at TEXT NOT NULL, notes TEXT DEFAULT '', notified_at TEXT, created_at TEXT DEFAULT (datetime('now')), FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE, FOREIGN KEY(application_id) REFERENCES applications(id) ON DELETE SET NULL);
`);

function auth(req, res, next) {
  const h = req.headers.authorization || '';
  try { req.user = jwt.verify(h.replace(/^Bearer /, ''), SECRET); next(); }
  catch { return res.status(401).json({ error: 'Please log in again.' }); }
}

app.post('/api/register', (req, res) => {
  const { name, email, password } = req.body;
  if (!name || !email || !password || password.length < 6) return res.status(400).json({ error: 'Enter your name, a valid email and a password of at least 6 characters.' });
  try {
    const normalizedEmail = email.toLowerCase().trim();
    const info = db.prepare('INSERT INTO users(name,email,password) VALUES(?,?,?)').run(name.trim(), normalizedEmail, bcrypt.hashSync(password, 10));
    const user = { id: info.lastInsertRowid, name: name.trim(), email: normalizedEmail };
    res.json({ token: jwt.sign(user, SECRET), user });
  } catch { res.status(409).json({ error: 'An account with this email already exists.' }); }
});
app.post('/api/login', (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE email=?').get((req.body.email || '').toLowerCase().trim());
  if (!u || !bcrypt.compareSync(req.body.password || '', u.password)) return res.status(401).json({ error: 'Incorrect email or password.' });
  const user = { id: u.id, name: u.name, email: u.email };
  res.json({ token: jwt.sign(user, SECRET), user });
});
app.get('/api/me', auth, (req, res) => res.json(req.user));

const resources = {
  applications: { table: 'applications', fields: ['company','role','location','package','status','applied_date','deadline','job_link','notes'], required: ['company','role'] },
  interviews: { table: 'interviews', fields: ['application_id','round','date','time','mode','result','notes'], required: ['round','date'] },
  events: { table: 'events', fields: ['title','date','type','notes'], required: ['title','date'] },
  notes: { table: 'notes', fields: ['application_id','title','content'], required: ['title'] },
  companies: { table: 'companies', fields: ['name','website','industry'], required: ['name'] }
};
for (const [key, cfg] of Object.entries(resources)) {
  app.get('/api/' + key, auth, (req, res) => res.json(db.prepare(`SELECT * FROM ${cfg.table} WHERE user_id=? ORDER BY id DESC`).all(req.user.id)));
  app.post('/api/' + key, auth, (req, res) => {
    for (const f of cfg.required) if (!req.body[f]) return res.status(400).json({ error: `${f} is required.` });
    const fields = cfg.fields.filter(f => req.body[f] !== undefined);
    const vals = fields.map(f => req.body[f]);
    const q = db.prepare(`INSERT INTO ${cfg.table}(user_id,${fields.join(',')}) VALUES(?,${fields.map(() => '?').join(',')})`);
    const info = q.run(req.user.id, ...vals);
    res.json(db.prepare(`SELECT * FROM ${cfg.table} WHERE id=?`).get(info.lastInsertRowid));
  });
  app.put('/api/' + key + '/:id', auth, (req, res) => {
    const fields = cfg.fields.filter(f => req.body[f] !== undefined);
    if (!fields.length) return res.status(400).json({ error: 'No fields to update.' });
    const info = db.prepare(`UPDATE ${cfg.table} SET ${fields.map(f => f + '=?').join(',')} WHERE id=? AND user_id=?`).run(...fields.map(f => req.body[f]), req.params.id, req.user.id);
    if (!info.changes) return res.status(404).json({ error: 'Record not found.' });
    res.json({ success: true });
  });
  app.delete('/api/' + key + '/:id', auth, (req, res) => {
    const info = db.prepare(`DELETE FROM ${cfg.table} WHERE id=? AND user_id=?`).run(req.params.id, req.user.id);
    res.json({ success: !!info.changes });
  });
}

// Resume manager: allow PDF, DOC and DOCX files only, up to 10 MB.
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadDir),
  filename: (_req, file, cb) => cb(null, `${Date.now()}-${Math.random().toString(36).slice(2)}${path.extname(file.originalname).toLowerCase()}`)
});
const resumeUpload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowed = ['.pdf', '.doc', '.docx'];
    if (!allowed.includes(ext)) return cb(new Error('Only PDF, DOC and DOCX files are supported.'));
    cb(null, true);
  }
});
app.get('/api/resumes', auth, (req, res) => res.json(db.prepare('SELECT id,name,original_name,mime_type,size,created_at FROM resumes WHERE user_id=? ORDER BY id DESC').all(req.user.id)));
app.post('/api/resumes', auth, (req, res) => {
  resumeUpload.single('resume')(req, res, err => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Resume must be 10 MB or smaller.' : err.message });
    if (!req.file) return res.status(400).json({ error: 'Choose a resume file to upload.' });
    const name = (req.body.name || path.parse(req.file.originalname).name).trim().slice(0, 100);
    const info = db.prepare('INSERT INTO resumes(user_id,name,original_name,stored_name,mime_type,size) VALUES(?,?,?,?,?,?)')
      .run(req.user.id, name || 'Resume', req.file.originalname, req.file.filename, req.file.mimetype, req.file.size);
    res.json(db.prepare('SELECT id,name,original_name,mime_type,size,created_at FROM resumes WHERE id=?').get(info.lastInsertRowid));
  });
});
app.get('/api/resumes/:id/download', auth, (req, res) => {
  const r = db.prepare('SELECT * FROM resumes WHERE id=? AND user_id=?').get(req.params.id, req.user.id);
  if (!r) return res.status(404).json({ error: 'Resume not found.' });
  res.download(path.join(uploadDir, r.stored_name), r.original_name);
});
app.delete('/api/resumes/:id', auth, (req, res) => {
  const r = db.prepare('SELECT * FROM resumes WHERE id=? AND user_id=?').get(req.params.id, req.user.id);
  if (!r) return res.status(404).json({ error: 'Resume not found.' });
  try { fs.unlinkSync(path.join(uploadDir, r.stored_name)); } catch {}
  db.prepare('DELETE FROM resumes WHERE id=? AND user_id=?').run(req.params.id, req.user.id);
  res.json({ success: true });
});

// Student's academic profile and company-specific placement requirements.
app.get('/api/profile', auth, (req, res) => res.json(db.prepare('SELECT * FROM student_profiles WHERE user_id=?').get(req.user.id) || {}));
app.put('/api/profile', auth, (req, res) => {
  const p = req.body;
  const numberOrNull = v => v === '' || v === undefined || v === null ? null : Number(v);
  db.prepare(`INSERT INTO student_profiles(user_id,cgpa,backlogs,branch,tenth_percent,twelfth_percent,graduation_year,updated_at)
    VALUES(@user_id,@cgpa,@backlogs,@branch,@tenth_percent,@twelfth_percent,@graduation_year,datetime('now'))
    ON CONFLICT(user_id) DO UPDATE SET cgpa=excluded.cgpa,backlogs=excluded.backlogs,branch=excluded.branch,tenth_percent=excluded.tenth_percent,twelfth_percent=excluded.twelfth_percent,graduation_year=excluded.graduation_year,updated_at=datetime('now')`)
    .run({ user_id: req.user.id, cgpa: numberOrNull(p.cgpa), backlogs: numberOrNull(p.backlogs) ?? 0, branch: (p.branch || '').trim(), tenth_percent: numberOrNull(p.tenth_percent), twelfth_percent: numberOrNull(p.twelfth_percent), graduation_year: numberOrNull(p.graduation_year) });
  res.json(db.prepare('SELECT * FROM student_profiles WHERE user_id=?').get(req.user.id));
});
app.get('/api/criteria', auth, (req, res) => res.json(db.prepare('SELECT * FROM company_criteria WHERE user_id=? ORDER BY id DESC').all(req.user.id)));
app.post('/api/criteria', auth, (req, res) => {
  const p = req.body;
  if (!p.company_name?.trim()) return res.status(400).json({ error: 'Company name is required.' });
  const info = db.prepare(`INSERT INTO company_criteria(user_id,company_name,min_cgpa,max_backlogs,eligible_branches,min_tenth,min_twelfth,graduation_year,notes) VALUES(?,?,?,?,?,?,?,?,?)`)
    .run(req.user.id, p.company_name.trim(), p.min_cgpa === '' ? null : p.min_cgpa ?? null, p.max_backlogs === '' ? null : p.max_backlogs ?? null, p.eligible_branches || '', p.min_tenth === '' ? null : p.min_tenth ?? null, p.min_twelfth === '' ? null : p.min_twelfth ?? null, p.graduation_year === '' ? null : p.graduation_year ?? null, p.notes || '');
  res.json(db.prepare('SELECT * FROM company_criteria WHERE id=?').get(info.lastInsertRowid));
});
app.put('/api/criteria/:id', auth, (req, res) => {
  const fields = ['company_name','min_cgpa','max_backlogs','eligible_branches','min_tenth','min_twelfth','graduation_year','notes'].filter(k => req.body[k] !== undefined);
  if (!fields.length) return res.status(400).json({ error: 'No fields to update.' });
  const info = db.prepare(`UPDATE company_criteria SET ${fields.map(k => `${k}=?`).join(',')} WHERE id=? AND user_id=?`).run(...fields.map(k => req.body[k] === '' ? null : req.body[k]), req.params.id, req.user.id);
  if (!info.changes) return res.status(404).json({ error: 'Company criteria not found.' });
  res.json({ success: true });
});
app.delete('/api/criteria/:id', auth, (req, res) => {
  const info = db.prepare('DELETE FROM company_criteria WHERE id=? AND user_id=?').run(req.params.id, req.user.id);
  res.json({ success: !!info.changes });
});

// In-app reminders. notified_at prevents the same due reminder being emitted repeatedly.
app.get('/api/reminders', auth, (req, res) => res.json(db.prepare(`SELECT r.*, a.company, a.role FROM reminders r LEFT JOIN applications a ON a.id=r.application_id WHERE r.user_id=? ORDER BY r.remind_at ASC`).all(req.user.id)));
app.post('/api/reminders', auth, (req, res) => {
  const { title, remind_at, application_id, notes } = req.body;
  if (!title?.trim() || !remind_at) return res.status(400).json({ error: 'Reminder title and date/time are required.' });
  if (application_id && !db.prepare('SELECT id FROM applications WHERE id=? AND user_id=?').get(application_id, req.user.id)) return res.status(400).json({ error: 'Select one of your own applications.' });
  const info = db.prepare('INSERT INTO reminders(user_id,application_id,title,remind_at,notes) VALUES(?,?,?,?,?)').run(req.user.id, application_id || null, title.trim(), remind_at, notes || '');
  res.json(db.prepare('SELECT * FROM reminders WHERE id=?').get(info.lastInsertRowid));
});
app.put('/api/reminders/:id', auth, (req, res) => {
  const fields = ['application_id','title','remind_at','notes'].filter(k => req.body[k] !== undefined);
  if (!fields.length) return res.status(400).json({ error: 'No fields to update.' });
  const info = db.prepare(`UPDATE reminders SET ${fields.map(k => `${k}=?`).join(',')},notified_at=NULL WHERE id=? AND user_id=?`).run(...fields.map(k => req.body[k] === '' ? null : req.body[k]), req.params.id, req.user.id);
  if (!info.changes) return res.status(404).json({ error: 'Reminder not found.' });
  res.json({ success: true });
});
app.post('/api/reminders/:id/notified', auth, (req, res) => {
  db.prepare("UPDATE reminders SET notified_at=datetime('now') WHERE id=? AND user_id=?").run(req.params.id, req.user.id);
  res.json({ success: true });
});
app.delete('/api/reminders/:id', auth, (req, res) => {
  const info = db.prepare('DELETE FROM reminders WHERE id=? AND user_id=?').run(req.params.id, req.user.id);
  res.json({ success: !!info.changes });
});

app.get('/api/dashboard', auth, (req, res) => {
  const a = db.prepare('SELECT * FROM applications WHERE user_id=?').all(req.user.id);
  const i = db.prepare('SELECT * FROM interviews WHERE user_id=? ORDER BY date LIMIT 5').all(req.user.id);
  const e = db.prepare("SELECT * FROM events WHERE user_id=? AND date>=date('now') ORDER BY date LIMIT 5").all(req.user.id);
  const count = s => a.filter(x => x.status === s).length;
  res.json({ total:a.length, interviews:i.length, offers:count('Offered'), rejected:count('Rejected'), applications:a, upcomingInterviews:i, upcomingEvents:e, byStatus:['Applied','Assessment','Interview','Offered','Rejected'].map(status=>({name:status,value:count(status)})), monthly:[] });
});

app.use(express.static(path.join(__dirname, '../dist')));
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found' });
  res.sendFile(path.join(__dirname, '../dist/index.html'));
});
const PORT = process.env.PORT || 4000;
app.listen(PORT, () => console.log(`PlacementHub API running on http://localhost:${PORT}`));
