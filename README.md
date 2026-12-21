
# CineNova — Cinema Booking System

> Final Project — Web Application Development — University of Science, Vietnam National University Ho Chi Minh City (HCMUS).

![React](https://img.shields.io/badge/React-Frontend-61DAFB?logo=react&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-Backend-339933?logo=node.js&logoColor=white)
![Express](https://img.shields.io/badge/Express-REST_API-000000?logo=express)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-Database-4169E1?logo=postgresql&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white)
![Vercel](https://img.shields.io/badge/Vercel-Frontend-000000?logo=vercel)
![Render](https://img.shields.io/badge/Render-Backend-46E3B7?logo=render&logoColor=white)

CineNova is an online cinema ticket booking system designed for guests, registered customers, and cinema operations personnel.

The system supports the complete cinema booking lifecycle, including movie catalog management, cinema and auditorium management, showtime scheduling, seat selection, ticket booking, simulated payments, QR ticket issuance, ticket lookup, cancellation, check-in, and operational reporting.

## 1. Live Demo

| Resource | URL |
| --- | --- |
| **Main website — Vercel** | [cinenova-cinema-booking.vercel.app](https://cinenova-cinema-booking.vercel.app/) |
| Alternative website — Render | [cinema-booking-staging.onrender.com](https://cinema-booking-staging.onrender.com/) |
| API documentation — Swagger UI | [API Documentation](https://cinema-booking-staging.onrender.com/docs/) |
| API health check | [Health Check](https://cinenova-cinema-booking.vercel.app/api/v1/health) |
| API readiness check | [Readiness Check](https://cinenova-cinema-booking.vercel.app/api/v1/ready) |
| Local Docker demo | [http://localhost:56173](http://localhost:56173) |

### Environment Overview

| Environment | Available functionality |
| --- | --- |
| **Cloud Preview** | Browse movies, cinemas, movie details, showtimes, seat maps, and estimated ticket prices. |
| **Local Docker** | Run the complete integrated system with Core, Payment, Notification, PostgreSQL, and Mailpit, supporting full business workflow demonstrations. |

The Cloud Preview operates in read-only mode to maintain a safe public demonstration environment. Account registration, authentication, seat reservation, booking, payment, ticket issuance, and administrative operations are demonstrated through the local Docker environment.

All payments are simulated. No real financial transactions are processed. Local email delivery is handled through the Mailpit SMTP sandbox.

## 2. Key Features

### 2.1. User Roles

| Role | Responsibilities and functionality |
| --- | --- |
| **Guest** | Browse movies, cinemas, and showtimes; book tickets without an account; retrieve and cancel tickets through appropriate verification mechanisms. |
| **Customer** | Register, verify email, sign in, manage personal information, book tickets, complete simulated payments, receive QR tickets, view booking history, and cancel eligible bookings. |
| **Admin** | Manage movies, cinemas, auditoriums, seats, ticket pricing, concession combos, and system configuration. |
| **Manager** | Manage showtimes and monitor operational performance, revenue, ticket sales, and occupancy within the assigned scope. |
| **Staff** | Retrieve ticket information and perform ticket check-in within the assigned cinema scope. |

### 2.2. Integrated Business Workflows

1. **System administration:** Configure cinema infrastructure, movie catalogs, pricing, and operational data.
2. **Customer authentication:** Register an account, verify email, sign in, and manage customer information.
3. **Customer booking:** Select a showtime, reserve seats, create a booking, complete simulated payment, and receive QR tickets.
4. **Guest booking:** Book tickets without an account and retrieve tickets through OTP verification.
5. **Cinema operations:** Manage showtimes, validate tickets, perform check-in, and monitor operational reports.

Additional workflows include booking cancellation, simulated refunds, seat release, password recovery, and email notifications.

## 3. Technology Stack

| Layer | Technologies |
| --- | --- |
| Frontend | React, Vite, React Router |
| Backend | Node.js, Express, REST API |
| Database | PostgreSQL 17 |
| Authentication and authorization | JWT, OTP, Role-Based Access Control (RBAC) |
| Payment | Payment Service, Payment Simulator |
| Notification | Notification Service, SMTP, Mailpit |
| API documentation | OpenAPI, Swagger UI, Redocly |
| Testing | Vitest, Playwright |
| Containerization | Docker, Docker Compose |
| CI/CD | GitHub Actions |
| Cloud hosting | Vercel, Render |

## 4. System Architecture

### 4.1. Integrated Architecture — Local Docker

```mermaid
flowchart TD
    U["Guest / Customer / Admin / Manager / Staff"]

    U --> F["React SPA"]

    F --> C["Core REST API"]
    F --> P["Payment REST API"]

    C <-->|Service Authentication| P
    C -->|Service Authentication| N["Notification REST API"]

    C --> B[("PostgreSQL - Business Database")]
    P --> B

    N --> D[("PostgreSQL - Notification Database")]
    N --> M["Mailpit - SMTP Sandbox"]
```

The integrated system consists of three independently running backend services.

| Component | Responsibility |
| --- | --- |
| **Core Service** | Authentication, authorization, movie catalog management, cinema management, showtime scheduling, seat management, bookings, and tickets. |
| **Payment Service** | Simulated payment processing, transaction state management, and simulated refunds. |
| **Notification Service** | Email notifications, OTP delivery, and electronic ticket delivery. |
| **Business Database** | Stores Core and Payment business data using separate runtime database roles. |
| **Notification Database** | Stores notification-related data independently from the business database. |
| **Mailpit** | Provides a local SMTP sandbox for inspecting demonstration emails without sending real messages. |

The services use internal authentication mechanisms and database permissions aligned with their respective responsibilities.

The frontend communicates with backend APIs and does not directly access databases or receive database credentials.

### 4.2. Cloud Deployment Architecture

```mermaid
flowchart LR
    U["Web Browser"]
    V["Vercel - React SPA"]
    R["Render - Core API Preview"]
    D[("Render PostgreSQL")]

    U -->|HTTPS| V
    V -->|HTTPS API Proxy| R
    R -->|Database Connection| D
```

The frontend is deployed on Vercel Hobby. API requests are forwarded over HTTPS to the Render Free backend, which connects to the existing PostgreSQL database.

The Cloud Preview exposes only permitted public functionality. Payment and Notification services are not independently deployed in the current cloud environment.

Both environments use the same deployed application source revision, with environment-specific configuration and functionality restrictions.

### Architecture Documentation

- [System Architecture](docs/architecture.md)
- [Database Design](docs/database.md)
- [Service Authentication](docs/d12-service-auth.md)
- [Deployment Guide](docs/deployment.md)

## 5. Getting Started

### 5.1. Prerequisites

Ensure that the following tools are installed:

- Git.
- Node.js `22.22.0` or later.
- Docker Desktop or Docker Engine with Linux containers.
- Docker Compose `2.24.4` or later.

### 5.2. Clone the Repository

```bash
git clone https://github.com/trnt-pyu/Cinema-Booking-System.git
cd Cinema-Booking-System
```

To reproduce the exact application revision deployed to the cloud:

```bash
git checkout --detach 1af7d19d605b1932a2a94540de73d851c7695c59
```

### 5.3. Start the Complete Demo Environment

Start Docker and execute the following command from the repository root:

```bash
node deploy/demo/recording.mjs start
```

The demo script uses a dedicated Docker Compose project named `cinema-d10-recording` and handles:

- Container builds and service startup.
- Database initialization and migrations.
- Local authentication key generation.
- Demo catalog initialization.
- Demo account provisioning.
- Service readiness verification.

No manual `.env` configuration or cloud credentials are required for the default demo environment.

### 5.4. Local Service Endpoints

| Service | URL |
| --- | --- |
| Frontend | http://localhost:56173 |
| Core API readiness | http://localhost:56000/api/v1/ready |
| Payment API readiness | http://localhost:56001/api/v1/ready |
| Mailpit Web UI | http://localhost:56825 |

PostgreSQL, the Notification REST API, and SMTP are not published directly to the host in the default demo configuration.

### 5.5. Demo Accounts

The demo environment provisions six accounts covering administrative, managerial, operational, and customer roles.

| Role | Email |
| --- | --- |
| Admin | `admin@cinenova-demo.example.invalid` |
| Manager — Ho Chi Minh City | `manager.sg@cinenova-demo.example.invalid` |
| Manager — Hanoi | `manager.hn@cinenova-demo.example.invalid` |
| Staff — Ho Chi Minh City | `staff.sg@cinenova-demo.example.invalid` |
| Staff — Hanoi | `staff.hn@cinenova-demo.example.invalid` |
| Customer | `customer@cinenova-demo.example.invalid` |

Account passwords are generated locally and stored outside the repository at:

```text
~/.cinema-d10-recording/accounts.json
```

Do not commit, publicly share, or expose the contents of this file in screenshots or demonstration recordings.

For detailed account information and authorization scopes, refer to the [Demo Runbook](deploy/demo/README.md).

### 5.6. Manage the Demo Environment

Check service status:

```bash
node deploy/demo/recording.mjs status
```

Stop the demo environment:

```bash
node deploy/demo/recording.mjs stop
```

Stopping the environment preserves its databases, persistent data, and generated keys.

Do not use `docker compose down -v` unless intentionally resetting the data of the corresponding environment.

### 5.7. Standard Development Environment

In addition to the dedicated demo environment, the default development stack can be started with:

```bash
docker compose up --build -d --wait
```

| Service | Default URL |
| --- | --- |
| Frontend | http://localhost:5173 |
| Core API | http://localhost:3000 |
| Payment API | http://localhost:3001 |
| Mailpit | http://localhost:8025 |

Docker Compose automatically combines `docker-compose.yml` and `docker-compose.override.yml` when no explicit `-f` option is provided.

It is not necessary to run every Docker Compose configuration in the repository simultaneously.

## 6. Repository Structure

```text
Cinema-Booking-System/
├── .github/
│   └── workflows/                  # GitHub Actions workflows
├── backend/                        # Core, Payment, and Notification APIs
├── deploy/                         # Deployment and demo configuration
├── docs/                           # Architecture, API, security, and evidence
├── e2e/                            # End-to-end tests
├── frontend/                       # React single-page application
├── scripts/                        # Project automation and utility scripts
├── shared/                         # Shared components and validation
├── docker-compose.yml              # Base Docker Compose configuration
├── docker-compose.override.yml     # Default integrated local environment
├── docker-compose.staging.yml      # Cloud Preview rehearsal
├── docker-compose.e2e.yml          # Isolated E2E environment
├── docker-compose.e2e-integrated.yml
├── docker-compose.d06.mailpit.yml
├── docker-compose.notification.yml
├── docker-compose.restricted.yml
├── redocly.yaml                    # OpenAPI validation configuration
└── README.md
```

### Docker Compose and QA Configurations

| Configuration | Purpose |
| --- | --- |
| `docker-compose.yml` | Base infrastructure and service configuration. |
| `docker-compose.override.yml` | Integrated local environment, including database initialization, local secrets, and Mailpit. |
| `docker-compose.staging.yml` | Isolated rehearsal of the Cloud Preview deployment image. |
| `docker-compose.e2e.yml` | Dedicated end-to-end testing environment. |
| `docker-compose.e2e-integrated.yml` | Overlay for integrated end-to-end testing against the local stack. |
| `docker-compose.d06.mailpit.yml` | SMTP sandbox configuration for D06 ticket-related testing. |
| `docker-compose.notification.yml` | Isolated Notification Service integration testing. |
| `docker-compose.restricted.yml` | Verification of restricted database permissions and service isolation. |
| `deploy/demo/compose.recording.yml` | Overlay for the dedicated demonstration environment. |
| `redocly.yaml` | OpenAPI specification validation and linting configuration. |

These configurations are intentionally separated to isolate development, demonstration, integration testing, security verification, and deployment rehearsal environments.

## 7. Testing and Quality Assurance

The project uses automated testing and continuous integration to verify application functionality, API contracts, security controls, and deployment readiness.

### 7.1. Backend Testing

From the repository root:

```bash
cd backend
npm ci
npm run lint
npm run test:ci
```

### 7.2. Frontend Testing

From the repository root:

```bash
cd frontend
npm ci
npm run lint
npm run test:ci
npm run build
```

Some integration test suites require a dedicated test database and supporting services to be configured before execution.

### 7.3. End-to-End Testing

Playwright is used to verify integrated business workflows within isolated QA environments.

The automated testing scope includes:

- Authentication and role-based access control.
- Movie catalog, cinema, auditorium, and showtime management.
- Seat selection, reservation, and booking.
- Simulated payments and ticket issuance.
- Guest ticket lookup, cancellation, and simulated refunds.
- Notification delivery and ticket check-in.
- Operational reporting.
- Internal service authentication.
- Database permission enforcement.
- Cloud Preview restrictions and deployment readiness.
- API contract validation.

Tests that modify data must not be executed against the public Cloud Preview database or the dedicated demonstration database.

### 7.4. Continuous Integration

GitHub Actions provides automated verification for application changes, integration workflows, deployment rehearsal, and technical compliance.

The deployed application revision completed all eight associated GitHub Actions workflows successfully before cloud deployment.

For detailed test commands, results, and supporting evidence:

- [GitHub Actions](https://github.com/trnt-pyu/Cinema-Booking-System/actions)
- [Testing Guide](docs/testing.md)
- [D10 QA Infrastructure](docs/d10-qa-infrastructure.md)
- [D10 Test Evidence](docs/evidence/D-10/README.md)

## 8. Security

The system implements security controls across the frontend, backend services, databases, and deployment environments.

### Authentication and Authorization

- JWT-based user authentication.
- OTP-based verification for supported workflows.
- Role-Based Access Control (RBAC).
- Authorization based on assigned operational scopes.
- Internal service-to-service authentication.

### Application and Data Security

- Input validation and request verification.
- Restricted database permissions using separate runtime roles.
- Isolation of database and Notification Service endpoints.
- Management of secrets and credentials outside source control.
- HTTPS communication in the cloud environment.
- Server-side restrictions on public Cloud Preview API access.

### Security Documentation

- [Security — D09](docs/d09-security.md)
- [Service Integration — D11/D12](docs/d11-d12-independent-acceptance.md)
- [Requirements Traceability — D13](docs/d13-requirements-traceability.md)

<!-- D08-STAGING-BEGIN -->
## 9. Cloud Deployment

### 9.1. Deployment Information

| Property | Value |
| --- | --- |
| Source branch | `main` |
| Deployed revision | [`1af7d19`](https://github.com/trnt-pyu/Cinema-Booking-System/commit/1af7d19d605b1932a2a94540de73d851c7695c59) |
| Frontend hosting | Vercel Hobby |
| Backend hosting | Render Free |
| Database | Render PostgreSQL 17 Free |
| Deployment mode | Cloud Preview — Read-only |
| Deployment pull request | [PR #186](https://github.com/trnt-pyu/Cinema-Booking-System/pull/186) |

The Vercel frontend and Render backend were deployed from the same application source revision after successful CI verification.

### 9.2. Deployment Verification

| Verification item | Result |
| --- | --- |
| Vercel frontend deployment | Successful |
| Render backend deployment | Successful |
| PostgreSQL connectivity | Verified |
| Public HTTPS access | Verified |
| API health and readiness | Verified |
| Movie catalog, cinemas, and showtimes | Verified |
| Movie posters, detail pages, and seat maps | Verified |
| Seat selection and estimated ticket pricing | Verified |
| API forwarding through Vercel | Verified |
| Direct navigation to supported frontend routes | Verified |
| Private API access restrictions | Verified |
| Internal and unknown API routes | Appropriate JSON error responses |

The cloud database was upgraded through a controlled migration and catalog initialization process. Existing data was preserved, and automatic migration and seeding flags were disabled after verification.

### 9.3. Deployment Scope and Limitations

The current cloud environment is a public, read-only demonstration and is not a complete production deployment.

The following functionality is not enabled or fully validated in the current cloud environment:

- Account registration and authentication workflows.
- Seat reservation and booking transactions.
- Payment processing and refund workflows.
- Independent Payment and Notification Service deployment.
- Cloud SMTP delivery.
- Full cloud-based integration of all three backend services.

These integrated workflows are supported by the local Docker environment.

The cloud infrastructure uses free hosting plans. Availability is subject to provider resource limits, service suspension policies, and database expiration.

### 9.4. Deployment Documentation

- [Deployment Guide](docs/deployment.md)
- [Cloud Preview Evidence](docs/evidence/D-08/README.md)
- [Demo and Deployment Runbook](deploy/demo/README.md)
<!-- D08-STAGING-END -->

## 10. Project Documentation

| Document | Description |
| --- | --- |
| [Project Requirements](docs/requirements.md) | Functional and technical project requirements. |
| [System Architecture](docs/architecture.md) | System components, service boundaries, and architectural design. |
| [Database Design](docs/database.md) | Database structure, relationships, and data management. |
| [API Contract](docs/api-contract.md) | API conventions, endpoints, and request/response contracts. |
| [OpenAPI Specification](docs/openapi.yaml) | Machine-readable REST API specification. |
| [Deployment Guide](docs/deployment.md) | Deployment configuration and operational procedures. |
| [Testing Guide](docs/testing.md) | Testing strategy, execution instructions, and verification scope. |
| [Demo Runbook](deploy/demo/README.md) | Demonstration environment setup and operational instructions. |
| [S08 Catalog](docs/evidence/S-08/README.md) | Demo movie catalog and supporting evidence. |
| [Media Attribution](docs/evidence/S-08/media.json) | Movie poster, image, and trailer source information. |
| [B12 Demo Accounts](docs/evidence/B-12/README.md) | Demo account configuration and verification evidence. |
| [Team Roles](docs/roles.md) | Team responsibilities and task ownership. |
| [Final PDF Report](docs/final-report/CineNova-Final-Report.pdf) | Compiled 22-page A4 final project report (reproducible build in `docs/final-report/`). |
| [S-06 Final Handover](docs/evidence/S-06/final-report-handoff.md) | Consolidated Issue `#48` handover matrix, verified 107-PR stats, and open external gates. |
| [Submission Form Checklist](docs/evidence/S-06/submission-form-checklist.md) | Copy-ready pack for Google Form submission and 5-criterion self-assessment. |

## 11. Development Workflow and Contributions

The project follows a collaborative development workflow based on GitHub Issues, feature branches, Pull Requests, cross-review, and automated continuous integration.

Development activities are organized around assigned responsibilities, documented acceptance criteria, implementation evidence, and review feedback.

### Project Resources

- [Team Roles and Responsibilities](docs/roles.md)
- [Contribution Guidelines](docs/contributing.md)
- [Code Owners](.github/CODEOWNERS)
- [GitHub Issues](https://github.com/trnt-pyu/Cinema-Booking-System/issues)
- [Pull Requests](https://github.com/trnt-pyu/Cinema-Booking-System/pulls)
- [GitHub Actions](https://github.com/trnt-pyu/Cinema-Booking-System/actions)

## 12. Academic Use

CineNova was developed for educational, research, and demonstration purposes as part of the Web Application Development course at HCMUS.

Cinema configurations, showtimes, bookings, and transactions are used for demonstration purposes. The application does not provide commercial ticketing services or process real financial transactions.

---

**CineNova — Cinema Booking System**

Web Application Development · HCMUS · 2026
