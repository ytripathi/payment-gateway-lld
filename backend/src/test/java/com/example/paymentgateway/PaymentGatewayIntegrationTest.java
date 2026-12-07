package com.example.paymentgateway;

import com.example.paymentgateway.dto.PaymentRequest;
import com.example.paymentgateway.dto.PaymentResponse;
import com.example.paymentgateway.dto.WebhookRequest;
import com.example.paymentgateway.model.LedgerEntry;
import com.example.paymentgateway.model.TransactionStatus;
import com.example.paymentgateway.repository.LedgerRepository;
import com.example.paymentgateway.repository.TransactionRepository;
import com.example.paymentgateway.service.PaymentService;
import com.example.paymentgateway.service.WebhookSignatureService;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.util.List;
import java.util.Map;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
class PaymentGatewayIntegrationTest {

    @Autowired
    private WebApplicationContext webApplicationContext;

    @Autowired
    private PaymentService paymentService;

    @Autowired
    private WebhookSignatureService webhookSignatureService;

    @Autowired
    private TransactionRepository transactionRepository;

    @Autowired
    private LedgerRepository ledgerRepository;

    private MockMvc mockMvc;

    @BeforeEach
    void setUp() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webApplicationContext).build();
        ledgerRepository.deleteAll();
        transactionRepository.deleteAll();
    }

    @Test
    void fullPaymentSettlementAndDoubleEntryLedgerInvariant() throws Exception {
        String idempotencyKey = UUID.randomUUID().toString();
        PaymentResponse initiated = paymentService.initiatePayment(idempotencyKey, validCardRequest(150000L));

        assertThat(initiated.getStatus()).isEqualTo(TransactionStatus.PENDING);
        assertThat(initiated.getPspReferenceId()).startsWith("PSP_");

        WebhookRequest webhook = new WebhookRequest();
        webhook.setTransactionId(initiated.getTransactionId());
        webhook.setPspReferenceId("PSP_BANK_001");
        webhook.setStatus("SUCCESS");
        String validSignature = webhookSignatureService.computeSignature(webhook);

        mockMvc.perform(post("/api/v1/webhooks/bank")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-Webhook-Signature", validSignature)
                        .content("""
                                {
                                  "transactionId": "%s",
                                  "pspReferenceId": "PSP_BANK_001",
                                  "status": "SUCCESS"
                                }
                                """.formatted(initiated.getTransactionId())))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("SUCCESS"));

        List<LedgerEntry> entries = ledgerRepository.findByTransactionId(initiated.getTransactionId());
        assertThat(entries).hasSize(2);

        long totalDebits = entries.stream()
                .filter(e -> e.getType() == LedgerEntry.EntryType.DEBIT)
                .mapToLong(LedgerEntry::getAmount)
                .sum();
        long totalCredits = entries.stream()
                .filter(e -> e.getType() == LedgerEntry.EntryType.CREDIT)
                .mapToLong(LedgerEntry::getAmount)
                .sum();
        assertThat(totalDebits).isEqualTo(150000L);
        assertThat(totalCredits).isEqualTo(150000L);

        mockMvc.perform(get("/api/v1/payments/{id}/ledger", initiated.getTransactionId()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(2));
    }

    @Test
    void idempotencyReplayReturnsSameTransactionWithoutDoubleCharge() {
        String key = UUID.randomUUID().toString();
        PaymentResponse first = paymentService.initiatePayment(key, validCardRequest(250000L));
        PaymentResponse second = paymentService.initiatePayment(key, validCardRequest(250000L));

        assertThat(second.getTransactionId()).isEqualTo(first.getTransactionId());
        assertThat(transactionRepository.count()).isEqualTo(1);
    }

    @Test
    void idempotencyKeyWithDifferentPayloadReturns409Conflict() throws Exception {
        String key = UUID.randomUUID().toString();
        paymentService.initiatePayment(key, validCardRequest(100000L));

        mockMvc.perform(post("/api/v1/payments")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("Idempotency-Key", key)
                        .content("""
                                {
                                  "merchantId": "MERCH_001",
                                  "amount": 999900,
                                  "currency": "INR",
                                  "paymentMethod": "CARD",
                                  "paymentDetails": {
                                    "cardNumber": "4111222233334444",
                                    "expiry": "12/28",
                                    "cvv": "123"
                                  }
                                }
                                """))
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").value("Conflict"));
    }

    @Test
    void strategyValidationRejectsInvalidUpiAndNegativeAmount() throws Exception {
        mockMvc.perform(post("/api/v1/payments")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("Idempotency-Key", UUID.randomUUID().toString())
                        .content("""
                                {
                                  "merchantId": "MERCH_001",
                                  "amount": 50000,
                                  "currency": "INR",
                                  "paymentMethod": "UPI",
                                  "paymentDetails": { "upiId": "invalid-upi-no-at" }
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Invalid UPI ID format (expected user@bank)"));

        mockMvc.perform(post("/api/v1/payments")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("Idempotency-Key", UUID.randomUUID().toString())
                        .content("""
                                {
                                  "merchantId": "MERCH_001",
                                  "amount": 0,
                                  "currency": "INR",
                                  "paymentMethod": "UPI",
                                  "paymentDetails": { "upiId": "user@okaxis" }
                                }
                                """))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Payment amount must be greater than zero"));
    }

    @Test
    void statePatternBlocksRefundOnPendingAndAllowsRefundOnSuccess() throws Exception {
        PaymentResponse pendingTx = paymentService.initiatePayment(UUID.randomUUID().toString(), validCardRequest(80000L));

        // PENDING -> REFUNDED must be rejected
        mockMvc.perform(post("/api/v1/payments/{id}/refund", pendingTx.getTransactionId()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Cannot transition to REFUNDED from PENDING"));

        // Settle via webhook: PENDING -> SUCCESS
        WebhookRequest approve = new WebhookRequest();
        approve.setTransactionId(pendingTx.getTransactionId());
        approve.setPspReferenceId("PSP_OK");
        approve.setStatus("SUCCESS");
        paymentService.processWebhook(approve);

        // SUCCESS -> REFUNDED must succeed and record reversing ledger entries
        mockMvc.perform(post("/api/v1/payments/{id}/refund", pendingTx.getTransactionId()))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("REFUNDED"));

        List<LedgerEntry> entries = ledgerRepository.findByTransactionId(pendingTx.getTransactionId());
        assertThat(entries).hasSize(4);

        // REFUNDED -> REFUNDED must be rejected (terminal state)
        mockMvc.perform(post("/api/v1/payments/{id}/refund", pendingTx.getTransactionId()))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.message").value("Cannot transition to REFUNDED from REFUNDED"));
    }

    @Test
    void webhookRejectsMissingOrTamperedHmacSignatureWith401() throws Exception {
        PaymentResponse pendingTx = paymentService.initiatePayment(UUID.randomUUID().toString(), validCardRequest(50000L));
        String body = """
                {
                  "transactionId": "%s",
                  "pspReferenceId": "PSP_TAMPER",
                  "status": "SUCCESS"
                }
                """.formatted(pendingTx.getTransactionId());

        // Missing header -> 401
        mockMvc.perform(post("/api/v1/webhooks/bank")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(body))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.message").value("Missing X-Webhook-Signature header"));

        // Tampered header -> 401
        mockMvc.perform(post("/api/v1/webhooks/bank")
                        .contentType(MediaType.APPLICATION_JSON)
                        .header("X-Webhook-Signature", "deadbeef_invalid_signature")
                        .content(body))
                .andExpect(status().isUnauthorized())
                .andExpect(jsonPath("$.message").value("Invalid HMAC-SHA256 webhook signature"));
    }

    @Test
    void duplicateWebhookAfterSettlementIsIdempotent() {
        PaymentResponse pendingTx = paymentService.initiatePayment(UUID.randomUUID().toString(), validCardRequest(90000L));

        WebhookRequest successWebhook = new WebhookRequest();
        successWebhook.setTransactionId(pendingTx.getTransactionId());
        successWebhook.setPspReferenceId("PSP_1");
        successWebhook.setStatus("SUCCESS");
        PaymentResponse settled = paymentService.processWebhook(successWebhook);
        assertThat(settled.getStatus()).isEqualTo(TransactionStatus.SUCCESS);

        WebhookRequest staleFailedWebhook = new WebhookRequest();
        staleFailedWebhook.setTransactionId(pendingTx.getTransactionId());
        staleFailedWebhook.setPspReferenceId("PSP_2");
        staleFailedWebhook.setStatus("FAILED");
        PaymentResponse afterReplay = paymentService.processWebhook(staleFailedWebhook);

        assertThat(afterReplay.getStatus()).isEqualTo(TransactionStatus.SUCCESS);
        assertThat(ledgerRepository.findByTransactionId(pendingTx.getTransactionId())).hasSize(2);
    }

    private PaymentRequest validCardRequest(Long amount) {
        PaymentRequest req = new PaymentRequest();
        req.setMerchantId("MERCH_001");
        req.setAmount(amount);
        req.setCurrency("INR");
        req.setPaymentMethod("CARD");
        req.setPaymentDetails(Map.of(
                "cardNumber", "4111222233334444",
                "expiry", "12/28",
                "cvv", "123"
        ));
        return req;
    }
}
