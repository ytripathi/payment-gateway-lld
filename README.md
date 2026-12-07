# 💳 Payment Gateway — Low-Level Design (LLD) Sandbox

[![CI — Backend Tests & Frontend Build](https://github.com/ytripathi/payment-gateway-lld/actions/workflows/ci.yml/badge.svg)](https://github.com/ytripathi/payment-gateway-lld/actions/workflows/ci.yml)
[![Deploy Frontend to GitHub Pages](https://github.com/ytripathi/payment-gateway-lld/actions/workflows/deploy.yml/badge.svg)](https://github.com/ytripathi/payment-gateway-lld/actions/workflows/deploy.yml)
[![Live Demo](https://img.shields.io/badge/Live_Demo-GitHub_Pages-2563eb?style=flat&logo=github)](https://ytripathi.github.io/payment-gateway-lld/)
![Java 21](https://img.shields.io/badge/Java-21-orange?style=flat)
![Spring Boot 4.2](https://img.shields.io/badge/Spring_Boot-4.2-6db33f?style=flat)
![React 19](https://img.shields.io/badge/React-19-61dafb?style=flat)

A full-stack **Payment Gateway Low-Level Design (LLD)** implementation built with **Spring Boot (Java 21)** and an interactive **React + Vite** sandbox dashboard. Designed to demonstrate production payment-system primitives: **Idempotency with payload fingerprinting**, **Strategy Pattern**, **State Pattern**, **Adapter Pattern**, **HMAC-SHA256 Webhook verification**, **Optimistic Locking**, and a **Double-Entry Accounting Ledger**.

👉 **[Try the Live Interactive Sandbox](https://ytripathi.github.io/payment-gateway-lld/)** *(instant browser sandbox with 1-click LLD scenarios, live State Machine visualizer, and Double-Entry Balance Sheet)*

---

## Architecture & Design Patterns

| Pattern / Concept | Purpose | Implementation |
| :--- | :--- | :--- |
| **Idempotency + Conflict Check** | Prevents duplicate charges on network retries (`200` cached replay) and rejects reused keys with different payment parameters via SHA-256 request fingerprinting (`409 Conflict`). | [`PaymentService.java`](backend/src/main/java/com/example/paymentgateway/service/PaymentService.java), [`Transaction.java`](backend/src/main/java/com/example/paymentgateway/model/Transaction.java) |
| **Strategy Pattern** | Encapsulates payment-method-specific validation and tokenization (`CARD`, `UPI`) resolved dynamically without `if/else` chains. | [`PaymentStrategy.java`](backend/src/main/java/com/example/paymentgateway/pattern/strategy/PaymentStrategy.java), [`PaymentStrategyFactory.java`](backend/src/main/java/com/example/paymentgateway/pattern/strategy/PaymentStrategyFactory.java) |
| **State Pattern** | Enforces legal transaction lifecycle transitions at the domain layer (`PENDING → REFUNDED` or terminal mutations throw `400 Bad Request`). | [`TransactionState.java`](backend/src/main/java/com/example/paymentgateway/pattern/state/TransactionState.java), [`TransactionStateFactory.java`](backend/src/main/java/com/example/paymentgateway/pattern/state/TransactionStateFactory.java) |
| **Adapter Pattern** | Decouples core orchestration from external Bank / PSP APIs. | [`PaymentProviderAdapter.java`](backend/src/main/java/com/example/paymentgateway/pattern/adapter/PaymentProviderAdapter.java), [`MockBankAdapter.java`](backend/src/main/java/com/example/paymentgateway/pattern/adapter/MockBankAdapter.java) |
| **HMAC-SHA256 Webhooks** | Verifies `X-Webhook-Signature` using constant-time `MessageDigest.isEqual` (`401 Unauthorized` on missing/tampered signatures) and handles duplicate callbacks idempotently. | [`WebhookSignatureService.java`](backend/src/main/java/com/example/paymentgateway/service/WebhookSignatureService.java), [`WebhookController.java`](backend/src/main/java/com/example/paymentgateway/controller/WebhookController.java) |
| **Double-Entry Ledger** | Records balanced `DEBIT` and `CREDIT` pairs between `CUSTOMER_CLEARING_POOL` and `merchantId` on every settlement and refund (`∑ Debits === ∑ Credits`). | [`LedgerService.java`](backend/src/main/java/com/example/paymentgateway/service/LedgerService.java), [`LedgerEntry.java`](backend/src/main/java/com/example/paymentgateway/model/LedgerEntry.java) |
| **Optimistic Locking** | Guards concurrent updates on `Transaction` rows via JPA `@Version` and returns `409 Conflict` via global exception handling. | [`Transaction.java`](backend/src/main/java/com/example/paymentgateway/model/Transaction.java), [`GlobalExceptionHandler.java`](backend/src/main/java/com/example/paymentgateway/controller/GlobalExceptionHandler.java) |

---

## System Diagrams

### 1. Async Payment, Signed Webhook & Double-Entry Ledger Flow

```mermaid
sequenceDiagram
    autonumber
    participant Client as Checkout UI / Client
    participant API as PaymentController
    participant Service as PaymentService
    participant Strategy as PaymentStrategy
    participant Adapter as MockBankAdapter
    participant Bank as External Bank / PSP
    participant Webhook as WebhookController
    participant Ledger as LedgerService

    Client->>API: POST /api/v1/payments (Idempotency-Key)
    API->>Service: initiatePayment(key, request)
    Service->>Service: Compute SHA-256 requestHash & check idempotency
    alt Duplicate key + same hash
        Service-->>Client: 200 OK (Cached PaymentResponse)
    else Duplicate key + different hash
        Service-->>Client: 409 Conflict (IdempotencyConflictException)
    else New request
        Service->>Strategy: validate() & tokenizeOrFormat()
        Service->>Service: Persist Transaction (INITIATED)
        Service->>Adapter: submitPayment(tx, token)
        Adapter-->>Service: pspReferenceId
        Service->>Service: State transition INITIATED -> PENDING
        Service-->>Client: 200 OK (PENDING)
    end

    Bank->>Webhook: POST /api/v1/webhooks/bank (X-Webhook-Signature)
    Webhook->>Webhook: Verify HMAC-SHA256 signature (401 if invalid)
    Webhook->>Service: processWebhook(payload)
    Service->>Service: State transition PENDING -> SUCCESS
    Service->>Ledger: recordPaymentSettlement (DEBIT customer, CREDIT merchant)
    Webhook-->>Bank: 200 OK (SUCCESS)
```

### 2. Transaction State Machine

```mermaid
stateDiagram-v2
    [*] --> INITIATED: Create Transaction
    INITIATED --> PENDING: submitPayment() via Adapter
    PENDING --> SUCCESS: Signed Webhook (SUCCESS) + Ledger Settlement
    PENDING --> FAILED: Signed Webhook (FAILED)
    SUCCESS --> REFUNDED: refundPayment() + Reversing Ledger Entries
    FAILED --> [*]
    REFUNDED --> [*]
```

### 3. Backend Component Composition

```mermaid
flowchart LR
    PC["PaymentController"] --> PS["PaymentService"]
    WC["WebhookController"] --> WS["WebhookSignatureService (HMAC-SHA256)"]
    WC --> PS

    PS --> SF["PaymentStrategyFactory"]
    SF --> CS["CardPaymentStrategy"]
    SF --> US["UpiPaymentStrategy"]

    PS --> TSF["TransactionStateFactory"]
    TSF --> STATES["Initiated / Pending / Success / Terminal"]

    PS --> BA["PaymentProviderAdapter (MockBankAdapter)"]
    PS --> LS["LedgerService (Double-Entry)"]
    PS --> TR["TransactionRepository (JPA + @Version)"]
    LS --> LR["LedgerRepository"]
```

---

## API Reference

| Endpoint | Method | Required Headers | Responses |
| :--- | :--- | :--- | :--- |
| `/api/v1/payments` | `POST` | `Idempotency-Key` | `200 OK` (new or cached), `400 Bad Request` (validation), `409 Conflict` (key reused with different payload) |
| `/api/v1/webhooks/bank` | `POST` | `X-Webhook-Signature` | `200 OK` (settled or idempotent replay), `401 Unauthorized` (missing/invalid HMAC), `400 Bad Request` |
| `/api/v1/payments/{id}/refund` | `POST` | — | `200 OK` (`REFUNDED`), `400 Bad Request` (blocked by State Pattern if not `SUCCESS`) |
| `/api/v1/payments/{id}/ledger` | `GET` | — | `200 OK` (list of `DEBIT` / `CREDIT` ledger entries for the transaction) |

### Quick `curl` Walkthrough

**1. Initiate a payment (amount in smallest currency unit, e.g. `150000` paise = INR 1500.00):**
```bash
curl -X POST http://localhost:8080/api/v1/payments \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: order-demo-001" \
  -d '{
    "merchantId": "MERCH_001",
    "amount": 150000,
    "currency": "INR",
    "paymentMethod": "UPI",
    "paymentDetails": { "upiId": "user@okaxis" }
  }'
```

**2. Send an HMAC-SHA256 signed bank webhook:**
```bash
TX_ID="<transactionId-from-step-1>"
SIG=$(printf "%s:PSP_BANK_001:SUCCESS" "$TX_ID" \
  | openssl dgst -sha256 -hmac "whsec_payment_gateway_lld_demo" \
  | awk '{print $2}')

curl -X POST http://localhost:8080/api/v1/webhooks/bank \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Signature: $SIG" \
  -d "{\"transactionId\":\"$TX_ID\",\"pspReferenceId\":\"PSP_BANK_001\",\"status\":\"SUCCESS\"}"
```

**3. Inspect the Double-Entry Ledger or trigger a refund:**
```bash
curl http://localhost:8080/api/v1/payments/$TX_ID/ledger
curl -X POST http://localhost:8080/api/v1/payments/$TX_ID/refund
```

---

## Project Structure

```text
.
├── .github/workflows/
│   ├── ci.yml          # Automated Java 21 JUnit tests + React lint & build
│   └── deploy.yml      # Auto-deploys frontend to GitHub Pages on push to main
├── backend/            # Spring Boot 4.2 + Java 21 + JPA + H2 + Dockerfile
└── frontend/           # React 19 + Vite interactive LLD sandbox UI
```

---

## Running Locally & Testing

### 1. Run Backend Tests (JUnit 5 + MockMvc)
```bash
cd backend
./mvnw test
```
Covers end-to-end payment settlement, double-entry ledger balance invariants, idempotency replay, `409` idempotency conflicts, strategy validation, state machine transition guards, HMAC-SHA256 `401` rejections, and duplicate webhook idempotency.

### 2. Start the Spring Boot Backend
```bash
cd backend
./mvnw spring-boot:run
```
- API: `http://localhost:8080`
- H2 Console: `http://localhost:8080/h2-console` (`jdbc:h2:mem:paymentdb`, user `sa`, empty password)

### 3. Start the React Frontend
```bash
cd frontend
npm install
npm run dev
```
- UI: `http://localhost:5173` (connects to `http://localhost:8080/api/v1` automatically on `localhost`, with a 1-click toggle to Browser Sandbox Mode).

---

## Deploying the Backend (Optional)

A production multi-stage [`backend/Dockerfile`](backend/Dockerfile) is included for Cloud Run, Render, or Railway:
```bash
docker build -t payment-gateway-backend ./backend
docker run -p 8080:8080 -e WEBHOOK_SECRET=your_secret payment-gateway-backend
```
To connect the GitHub Pages frontend to your hosted backend, set the GitHub Actions repository variable `VITE_API_BASE_URL=https://<your-backend-host>/api/v1` and re-run the deploy workflow.
