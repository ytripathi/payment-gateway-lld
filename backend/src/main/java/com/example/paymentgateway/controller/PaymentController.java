package com.example.paymentgateway.controller;

import com.example.paymentgateway.dto.PaymentRequest;
import com.example.paymentgateway.dto.PaymentResponse;
import com.example.paymentgateway.model.LedgerEntry;
import com.example.paymentgateway.repository.LedgerRepository;
import com.example.paymentgateway.service.PaymentService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.UUID;

@RestController
@RequestMapping("/api/v1/payments")
@CrossOrigin(origins = "*")
@RequiredArgsConstructor
public class PaymentController {

    private final PaymentService paymentService;
    private final LedgerRepository ledgerRepository;

    @PostMapping
    public ResponseEntity<PaymentResponse> initiatePayment(
            @RequestHeader("Idempotency-Key") String idempotencyKey,
            @RequestBody PaymentRequest request) {
        return ResponseEntity.ok(paymentService.initiatePayment(idempotencyKey, request));
    }

    @PostMapping("/{transactionId}/refund")
    public ResponseEntity<PaymentResponse> refundPayment(@PathVariable UUID transactionId) {
        return ResponseEntity.ok(paymentService.refundPayment(transactionId));
    }

    @GetMapping("/{transactionId}/ledger")
    public ResponseEntity<List<LedgerEntry>> getLedgerEntries(@PathVariable UUID transactionId) {
        return ResponseEntity.ok(ledgerRepository.findByTransactionId(transactionId));
    }
}
