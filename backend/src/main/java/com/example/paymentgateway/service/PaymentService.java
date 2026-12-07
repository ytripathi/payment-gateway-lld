package com.example.paymentgateway.service;

import com.example.paymentgateway.dto.PaymentRequest;
import com.example.paymentgateway.dto.PaymentResponse;
import com.example.paymentgateway.dto.WebhookRequest;
import com.example.paymentgateway.exception.IdempotencyConflictException;
import com.example.paymentgateway.model.Transaction;
import com.example.paymentgateway.model.TransactionStatus;
import com.example.paymentgateway.pattern.adapter.PaymentProviderAdapter;
import com.example.paymentgateway.pattern.state.TransactionState;
import com.example.paymentgateway.pattern.state.TransactionStateFactory;
import com.example.paymentgateway.pattern.strategy.PaymentStrategy;
import com.example.paymentgateway.pattern.strategy.PaymentStrategyFactory;
import com.example.paymentgateway.repository.TransactionRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.Optional;
import java.util.UUID;

@Slf4j
@Service
@RequiredArgsConstructor
public class PaymentService {

    private final TransactionRepository transactionRepository;
    private final PaymentStrategyFactory strategyFactory;
    private final TransactionStateFactory stateFactory;
    private final PaymentProviderAdapter bankAdapter;
    private final LedgerService ledgerService;

    @Transactional
    public PaymentResponse initiatePayment(String idempotencyKey, PaymentRequest request) {
        validatePaymentRequest(idempotencyKey, request);
        String requestHash = computeRequestHash(request);

        // 1. Idempotency Check: Return cached response if payload matches, or reject with 409 Conflict if mismatched
        Optional<Transaction> existingTx = transactionRepository.findByIdempotencyKey(idempotencyKey);
        if (existingTx.isPresent()) {
            Transaction existing = existingTx.get();
            if (!existing.getRequestHash().equals(requestHash)) {
                log.warn("[Idempotency] Conflict for key={}: payload fingerprint mismatch.", idempotencyKey);
                throw new IdempotencyConflictException(
                        "Idempotency-Key '" + idempotencyKey + "' was already used with different payment parameters"
                );
            }
            log.info("[Idempotency] Duplicate request detected for key={}. Returning cached response.", idempotencyKey);
            return PaymentResponse.fromEntity(existing);
        }

        // 2. Strategy Pattern: Validate & tokenize payment details
        PaymentStrategy strategy = strategyFactory.getStrategy(request.getPaymentMethod());
        strategy.validate(request.getPaymentDetails());
        String paymentToken = strategy.tokenizeOrFormat(request.getPaymentDetails());

        // 3. Create Transaction in INITIATED state
        Transaction tx = Transaction.builder()
                .idempotencyKey(idempotencyKey)
                .requestHash(requestHash)
                .merchantId(request.getMerchantId())
                .amount(request.getAmount())
                .currency(request.getCurrency().toUpperCase())
                .paymentMethod(request.getPaymentMethod().toUpperCase())
                .status(TransactionStatus.INITIATED)
                .build();
        tx = transactionRepository.save(tx);

        // 4. Adapter Pattern: Submit to external Bank / PSP
        String pspRef = bankAdapter.submitPayment(tx, paymentToken);
        tx.setPspReferenceId(pspRef);

        // 5. State Pattern: Transition INITIATED -> PENDING
        TransactionState currentState = stateFactory.getState(tx.getStatus());
        currentState.markPending(tx);
        tx = transactionRepository.save(tx);

        return PaymentResponse.fromEntity(tx);
    }

    @Transactional
    public PaymentResponse processWebhook(WebhookRequest webhook) {
        if (webhook == null || webhook.getTransactionId() == null) {
            throw new IllegalArgumentException("Webhook transactionId is required");
        }
        Transaction tx = transactionRepository.findById(webhook.getTransactionId())
                .orElseThrow(() -> new IllegalArgumentException("Transaction not found: " + webhook.getTransactionId()));

        // Idempotent webhook handling: ignore if already finalized
        if (tx.getStatus() == TransactionStatus.SUCCESS || tx.getStatus() == TransactionStatus.FAILED) {
            log.info("[Webhook] Transaction {} already in terminal/settled state {}", tx.getId(), tx.getStatus());
            return PaymentResponse.fromEntity(tx);
        }

        TransactionState currentState = stateFactory.getState(tx.getStatus());
        if (webhook.getPspReferenceId() != null) {
            tx.setPspReferenceId(webhook.getPspReferenceId());
        }

        if ("SUCCESS".equalsIgnoreCase(webhook.getStatus())) {
            currentState.markSuccess(tx);
            ledgerService.recordPaymentSettlement(tx);
        } else {
            currentState.markFailed(tx);
        }

        tx = transactionRepository.save(tx);
        return PaymentResponse.fromEntity(tx);
    }

    @Transactional
    public PaymentResponse refundPayment(UUID transactionId) {
        Transaction tx = transactionRepository.findById(transactionId)
                .orElseThrow(() -> new IllegalArgumentException("Transaction not found: " + transactionId));

        // State Pattern enforces that ONLY 'SUCCESS' transactions can be refunded
        TransactionState currentState = stateFactory.getState(tx.getStatus());
        currentState.markRefunded(tx);

        bankAdapter.initiateRefund(tx);
        ledgerService.recordRefundSettlement(tx);

        tx = transactionRepository.save(tx);
        return PaymentResponse.fromEntity(tx);
    }

    private void validatePaymentRequest(String idempotencyKey, PaymentRequest request) {
        if (idempotencyKey == null || idempotencyKey.isBlank()) {
            throw new IllegalArgumentException("Idempotency-Key header is required");
        }
        if (request == null) {
            throw new IllegalArgumentException("Payment request body is required");
        }
        if (request.getMerchantId() == null || request.getMerchantId().isBlank()) {
            throw new IllegalArgumentException("merchantId is required");
        }
        if (request.getAmount() == null || request.getAmount() <= 0) {
            throw new IllegalArgumentException("Payment amount must be greater than zero");
        }
        if (request.getCurrency() == null || request.getCurrency().isBlank()) {
            throw new IllegalArgumentException("currency is required");
        }
        if (request.getPaymentMethod() == null || request.getPaymentMethod().isBlank()) {
            throw new IllegalArgumentException("paymentMethod is required");
        }
    }

    private String computeRequestHash(PaymentRequest request) {
        String canonical = String.join("|",
                request.getMerchantId().trim(),
                String.valueOf(request.getAmount()),
                request.getCurrency().trim().toUpperCase(),
                request.getPaymentMethod().trim().toUpperCase()
        );
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            return HexFormat.of().formatHex(digest.digest(canonical.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to hash payment request", ex);
        }
    }
}
