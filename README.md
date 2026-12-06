# Payment Gateway — Low-Level Design (LLD) Sandbox

A full-stack Payment Gateway Low-Level Design implementation featuring a **Spring Boot (Java 21)** backend and a **React + Vite** interactive sandbox UI.

**Live Demo:** https://ytripathi.github.io/payment-gateway-lld/

## Design Patterns & Concepts Implemented

- **Idempotency (`Idempotency-Key`):** Prevents duplicate charges on retries by returning the cached transaction for repeated keys.
- **Strategy Pattern (`PaymentStrategy`):** Encapsulates payment method validation and tokenization (`CardPaymentStrategy`, `UpiPaymentStrategy`) resolved via `PaymentStrategyFactory`.
- **State Pattern (`TransactionState`):** Enforces valid transaction lifecycle transitions (`INITIATED → PENDING → SUCCESS / FAILED`, and `SUCCESS → REFUNDED`), rejecting invalid state transitions such as refunding a `PENDING` or `FAILED` payment.
- **Adapter Pattern (`PaymentProviderAdapter`):** Decouples core payment orchestration from external Bank/PSP integrations (`MockBankAdapter`).
- **Async Webhook Processing (`/api/v1/webhooks/bank`):** Idempotent handling of asynchronous bank callbacks.
- **Double-Entry Ledger (`LedgerService`):** Records balanced `DEBIT` and `CREDIT` entries for both settlements and refunds (`GET /api/v1/payments/{id}/ledger`).

## Project Structure

```text
.
├── backend/    # Spring Boot 4.2 + Java 21 + H2 in-memory DB + JPA
└── frontend/   # React 19 + Vite interactive checkout & log viewer
```

> The GitHub Pages deployment runs in **Interactive Browser Sandbox Mode** (mirroring the Spring Boot LLD logic client-side for instant zero-cold-start demos). When run locally—or when `VITE_API_BASE_URL` is configured—the frontend connects directly to the Spring Boot API.

## Running Locally

### 1. Start the Spring Boot Backend
```bash
cd backend
./mvnw spring-boot:run
```
Backend runs at `http://localhost:8080` (H2 Console at `http://localhost:8080/h2-console`).

### 2. Start the React Frontend
```bash
cd frontend
npm install
npm run dev
```
Frontend runs at `http://localhost:5173`.

## Deploying the Backend (Optional)

A production multi-stage [`backend/Dockerfile`](backend/Dockerfile) is included for deploying the Java 21 service to Cloud Run, Render, or Railway. Once deployed, add a GitHub Actions repository variable `VITE_API_BASE_URL=https://<your-backend-host>/api/v1` and re-run the deploy workflow to connect the live site to your hosted backend.
