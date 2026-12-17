# Hotel & Restaurant Management System

Modular monolith implementation following the client's approved architecture.

## Monorepo Structure

- `packages/shared` (`@hrms/shared`): Canonical role codes, permission codes, DTO interfaces, and security constants.
- `apps/api` (`@hrms/api`): NestJS + TypeScript + Prisma + PostgreSQL + Redis + Socket.IO modular monolith backend.
- `apps/web` (`@hrms/web`): Next.js + TypeScript + Tailwind CSS Admin & Operations portal.
- `docker-compose.yml`: PostgreSQL 18 and Redis 7 services for containerized environments.

## Quick Start

1. Copy `.env.example` to `.env` and configure `DATABASE_URL`, `REDIS_URL`, `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`, and optional `SEED_ADMIN_*` variables.
2. Install dependencies: `npm install`
3. Build shared types and generate Prisma Client:
   - `npm --workspace=@hrms/shared run build`
   - `npm run prisma:generate`
4. Apply database migrations:
   - `npm --workspace=@hrms/api run prisma:deploy`
5. Seed permissions, roles, and initial organization/manager (if `SEED_ADMIN_*` is configured):
   - `npm run prisma:seed`
6. Start backend & web apps:
   - `npm run dev:api`
   - `npm run dev:web`
