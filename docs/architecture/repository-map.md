# Repository Map

The repository is an npm workspace with a React/Vite frontend and an Express/MongoDB backend.

```text
.
├── backend/
│   ├── config/                 # Environment, MongoDB, logging, error tracking
│   ├── controllers/            # Authentication, customer, product
│   ├── middleware/             # Auth, role gates, validation, resilience
│   ├── models/                 # Mongoose models
│   ├── routes/                 # Domain routers; adminRoutes.js composes routes/admin/*
│   │   └── admin/              # Uploads, analytics, catalog, bookings, people, support
│   ├── services/               # Notifications, email, OTP, sockets, dashboard, media
│   ├── scripts/                # dev/, migrations/, ops/, load/
│   └── tests/                  # Vitest and Supertest suites
├── frontend/
│   ├── public/                 # Served assets
│   ├── scripts/                # API contract and bundle checks
│   ├── src/
│   │   ├── admin/              # Admin workspace, screens, controls, queries
│   │   ├── portals/            # Customer, technician, support, admin entry points
│   │   ├── shared/             # API client, routing, sockets, validation, utilities
│   │   ├── components/         # Auth, icons, loading and shared UI
│   │   └── styles/             # Token, shared, and role-specific CSS
│   └── tests/                  # Playwright specs and visual snapshot fixtures
├── docs/
│   ├── api/                    # API references
│   ├── architecture/           # Backend, frontend, and repository maps
│   ├── deploy/                 # Hosting, deployment, monitoring
│   ├── design/                 # UI and design references
│   ├── qa/                     # Test instructions, inventory, QA summaries
│   ├── roadmap/                # Future work
│   └── setup/                  # Email and media setup
├── scripts/                    # Workspace development helpers
├── package.json                # Workspace scripts and runtime versions
├── README.md                   # Setup and contributor entry point
└── DESIGN.md                   # Design tokens and visual rules
```

`node_modules/`, build output, Playwright reports/results, auth state, and runtime uploads are generated or local data and are gitignored. Only the intentional Playwright snapshot fixtures are tracked.

For implementation detail, see [backend architecture](backend.md) and [frontend architecture](frontend.md).
