# PlacementHub

A full-stack placement application tracker built with React, Vite, Express and SQLite.

## Requirements
- Node.js 18 or newer
- npm

## Features
- Preloaded demo account and showcase data (`npm run seed:demo`)
- Student registration and login (bcrypt password hashing, JWT sessions)
- Application CRUD and status pipeline
- Company directory
- Interview scheduling and results
- Calendar of interviews, events and application deadlines
- Placement analytics and charts
- Preparation notes
- Resume manager with PDF/DOC/DOCX uploads (10 MB maximum)
- Academic profile and company eligibility checker
- Custom application reminders with in-app/browser notifications while the app is open
- Responsive desktop and mobile layout

## Notes
- This project is configured for local development. Before public deployment, set a strong `JWT_SECRET`, use HTTPS, configure CORS for your deployment origin, and add rate limiting and input validation.
- The default JWT secret is for local development only.
- Browser reminder notifications require notification permission and PlacementHub to remain open. Overdue reminders remain visible in the Reminders page when you return.
- Resume uploads are private to the signed-in account and can be downloaded or deleted from the Resume Manager.
- Sample records are not preloaded; create an account and add your own placement data.
