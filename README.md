# CampusIQ — Smart Campus Management System

## Project Overview

CampusIQ is an AI-based smart campus management application for classroom attendance, timetable management, and campus crowd analytics.

## Main Features

- Administrator, Faculty, Student, and Campus Monitor roles
- Role-specific login screens and dashboards
- Timetable-based attendance management (planned)
- CCTV-based attendance verification (planned)
- Campus crowd monitoring and peak-hour analysis (planned)
- Reports and activity logs (planned)

## Technology Stack

- Frontend: Next.js, React, TypeScript, Tailwind CSS
- Backend: Python, FastAPI, Uvicorn
- Database: To be integrated
- AI and computer vision: To be integrated

## Project Structure

```text
smart-campus/
├── backend/
│   └── app/
│       └── main.py
├── frontend/
│   └── app/
│       ├── page.tsx
│       ├── globals.css
│       └── layout.tsx
├── ai/
├── database/
├── docs/
└── README.md
```

## Run the Frontend

```bash
cd ~/smart-campus/frontend
npm run dev
```

Open http://localhost:3000.

## Run the Backend

Open a separate Terminal tab:

```bash
cd ~/smart-campus/backend
source .venv/bin/activate
python -m uvicorn app.main:app --reload --port 8001
```

Open http://localhost:8001 to check the API.

API documentation: http://localhost:8001/docs

## Current Development Status

The frontend is a prototype. Login currently accepts any non-empty email and password; it does not authenticate users against a server.

The backend provides basic API endpoints. Database integration, secure authentication, attendance processing, CCTV integration, and AI crowd analytics remain to be developed.

## Development Roadmap

1. Complete the frontend screens.
2. Connect the frontend to the FastAPI backend.
3. Design the database and user roles.
4. Implement secure authentication.
5. Develop timetable-based attendance workflows.
6. Evaluate computer-vision models.
7. Develop crowd analytics and reports.
8. Test accuracy, privacy, security, and performance.
