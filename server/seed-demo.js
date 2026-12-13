const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const fs = require('fs');
const path = require('path');
const db = new Database(path.join(__dirname, 'placementhub.db'));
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
const uploads = path.join(__dirname, 'uploads');
fs.mkdirSync(uploads, { recursive: true });
const email = 'demo@placementhub.local';
let user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
if (!user) {
  const info = db.prepare('INSERT INTO users(name,email,password) VALUES(?,?,?)').run('Aarav Sharma', email, bcrypt.hashSync('Placement123', 10));
  user = { id: info.lastInsertRowid };
} else {
  db.prepare('UPDATE users SET name=?,password=? WHERE id=?').run('Aarav Sharma', bcrypt.hashSync('Placement123', 10), user.id);
}
const uid = user.id;
if (db.prepare('SELECT COUNT(*) n FROM applications WHERE user_id=?').get(uid).n > 0) {
  console.log('Demo data already exists; skipping to avoid duplicates.');
  console.log('Login: demo@placementhub.local / Placement123'); db.close(); process.exit(0);
}
const day = n => { const d = new Date(); d.setDate(d.getDate()+n); return d.toISOString().slice(0,10); };
const stamp = (n,t='10:00') => `${day(n)}T${t}`;
function pdf(lines) {
  const esc=s=>s.replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)');
  const stream=`BT /F1 18 Tf 50 780 Td (${esc(lines[0])}) Tj /F1 11 Tf 0 -30 Td (${esc(lines[1])}) Tj 0 -22 Td (${esc(lines[2])}) Tj 0 -22 Td (${esc(lines[3])}) Tj ET`;
  const objs=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',`<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream`];
  let out='%PDF-1.4\n', offsets=[0];
  objs.forEach((o,i)=>{offsets.push(Buffer.byteLength(out));out+=`${i+1} 0 obj\n${o}\nendobj\n`;});
  const xref=Buffer.byteLength(out); out+=`xref\n0 ${objs.length+1}\n0000000000 65535 f \n`;
  for(let i=1;i<offsets.length;i++) out+=`${String(offsets[i]).padStart(10,'0')} 00000 n \n`;
  return Buffer.from(out+`trailer\n<< /Size ${objs.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`,'binary');
}
const tx=db.transaction(()=>{
  const companies=[['Google','https://careers.google.com','Technology'],['Microsoft','https://careers.microsoft.com','Technology'],['Amazon','https://www.amazon.jobs','E-commerce / Cloud'],['Infosys','https://www.infosys.com/careers','IT Services'],['Deloitte','https://www.deloitte.com/careers','Consulting'],['Flipkart','https://www.flipkartcareers.com','E-commerce']];
  const cids={}, ic=db.prepare('INSERT INTO companies(user_id,name,website,industry) VALUES(?,?,?,?)');
  companies.forEach(c=>cids[c[0]]=ic.run(uid,...c).lastInsertRowid);
  const apps=[
    ['Google','Software Engineering Intern','Bengaluru','₹12 LPA','Interview',-28,12,'Passed OA; revise graphs and system design basics.'],
    ['Microsoft','Explore Intern','Hyderabad','₹18 LPA','Assessment',-18,8,'Online assessment scheduled; focus on arrays and strings.'],
    ['Amazon','SDE Intern','Bengaluru','₹16 LPA','Applied',-9,15,'Application submitted. Prepare leadership principles.'],
    ['Infosys','Specialist Programmer','Mysuru','₹9.5 LPA','Offered',-45,-5,'Offer received. Review joining documentation.'],
    ['Deloitte','Analyst','Bengaluru','₹7.5 LPA','Rejected',-35,-20,'Rejected after technical round.'],
    ['Flipkart','Graduate Engineer Trainee','Bengaluru','₹14 LPA','Interview',-14,5,'Technical interview round 1 upcoming.'],
    ['Atlassian','Associate Software Engineer','Remote','₹20 LPA','Applied',-4,20,'Tailored resume submitted.'],
    ['Wipro','Project Engineer','Bengaluru','₹6.5 LPA','Rejected',-50,-30,'Did not clear aptitude cutoff.']
  ];
  const aids={}, ia=db.prepare(`INSERT INTO applications(user_id,company_id,company,role,location,package,status,applied_date,deadline,job_link,notes) VALUES(?,?,?,?,?,?,?,?,?,?,?)`);
  apps.forEach(([co,role,loc,pkg,status,applied,deadline,note])=>aids[co]=ia.run(uid,cids[co]||null,co,role,loc,pkg,status,day(applied),day(deadline),`https://careers.example/${co.toLowerCase()}`,note).lastInsertRowid);
  const ii=db.prepare('INSERT INTO interviews(user_id,application_id,round,date,time,mode,result,notes) VALUES(?,?,?,?,?,?,?,?)');
  [[aids.Google,'Technical Round 1',day(3),'11:00','Online','Upcoming','DSA: graphs, trees and complexity analysis.'],[aids.Flipkart,'Technical Round 1',day(6),'14:30','Online','Upcoming','Discuss projects, problem solving and OOP.'],[aids.Microsoft,'Online Assessment',day(1),'09:00','Online','Upcoming','Two coding questions; test your setup.'],[aids.Deloitte,'Technical Interview',day(-22),'15:00','Online','Completed','Covered SQL joins and project discussion.'],[aids.Infosys,'HR Discussion',day(-7),'12:00','In person','Completed','Offer and location preferences discussed.']].forEach(x=>ii.run(uid,...x));
  const ie=db.prepare('INSERT INTO events(user_id,title,date,type,notes) VALUES(?,?,?,?,?)');
  [['Microsoft online assessment',day(1),'Assessment','Complete before the deadline.'],['Google technical interview',day(3),'Interview','Join 10 minutes early.'],['Flipkart technical interview',day(6),'Interview','Review project architecture and DSA.'],['Amazon application deadline',day(15),'Deadline','Submit supporting documents.'],['Placement cell resume review',day(8),'Other','Bring latest resume PDF.']].forEach(x=>ie.run(uid,...x));
  const inn=db.prepare('INSERT INTO notes(user_id,application_id,title,content) VALUES(?,?,?,?)');
  [[aids.Google,'Google technical preparation','Revise BFS/DFS, shortest paths, binary trees, and time/space complexity. Prepare a concise final-year project explanation.'],[aids.Flipkart,'Flipkart interview experience','Expect DSA plus project deep dive. Explain trade-offs and edge cases before coding.'],[aids.Amazon,'Amazon leadership principles','Prepare STAR examples for Customer Obsession, Ownership, Learn and Be Curious, and Deliver Results.'],[null,'Weekly preparation plan','Mon/Wed: DSA. Tue/Thu: DBMS and OS. Friday: aptitude. Weekend: mock interview and resume updates.']].forEach(x=>inn.run(uid,...x));
  db.prepare('INSERT INTO student_profiles(user_id,cgpa,backlogs,branch,tenth_percent,twelfth_percent,graduation_year) VALUES(?,?,?,?,?,?,?)').run(uid,8.7,0,'Computer Science and Engineering',92,89,2027);
  const cr=db.prepare('INSERT INTO company_criteria(user_id,company_name,min_cgpa,max_backlogs,eligible_branches,min_tenth,min_twelfth,graduation_year,notes) VALUES(?,?,?,?,?,?,?,?,?)');
  [['Google',7,0,'Computer Science, Information Technology, Electronics',60,60,2027],['Microsoft',7.5,0,'Computer Science, Information Technology',70,70,2027],['Infosys',6,0,'All branches',60,60,2027],['Deloitte',7,0,'Computer Science, Information Technology, Electronics',65,65,2027],['Sample Restricted Role',9,0,'Computer Science',90,90,2027]].forEach(x=>cr.run(uid,...x,'Illustrative demo criteria; verify official job postings.'));
  const ir=db.prepare('INSERT INTO reminders(user_id,application_id,title,remind_at,notes) VALUES(?,?,?,?,?)');
  [[aids.Microsoft,'Complete Microsoft online assessment',stamp(1,'08:00'),'Review instructions and test your setup.'],[aids.Google,'Prepare for Google technical interview',stamp(2,'18:00'),'Revise graphs and do a mock interview.'],[aids.Flipkart,'Flipkart interview tomorrow',stamp(5,'19:00'),'Prepare project walkthrough and questions.'],[aids.Amazon,'Check Amazon application status',stamp(10),'Check careers portal for an update.']].forEach(x=>ir.run(uid,...x));
  const rs=[['Software Engineering Resume','Aarav_Sharma_SWE_Resume.pdf',['Aarav Sharma','Software Engineering Resume','Skills: Java, Python, JavaScript, SQL, React','Projects: PlacementHub, Smart Attendance System']],['Frontend Developer Resume','Aarav_Sharma_Frontend_Resume.pdf',['Aarav Sharma','Frontend Developer Resume','Skills: React, JavaScript, HTML, CSS, TypeScript','Projects: PlacementHub, Student Dashboard']],['Data Analyst Resume','Aarav_Sharma_Data_Resume.pdf',['Aarav Sharma','Data Analyst Resume','Skills: Python, SQL, Excel, Power BI, Statistics','Projects: Sales Analysis, Placement Insights']]];
  const insr=db.prepare('INSERT INTO resumes(user_id,name,original_name,stored_name,mime_type,size) VALUES(?,?,?,?,?,?)');
  rs.forEach(([name,original,lines])=>{const stored=`demo-${uid}-${original}`,file=path.join(uploads,stored);if(!fs.existsSync(file))fs.writeFileSync(file,pdf(lines));insr.run(uid,name,original,stored,'application/pdf',fs.statSync(file).size);});
});
tx();
console.log('Demo data created.');
console.log('Email: demo@placementhub.local');
console.log('Password: Placement123');
db.close();
