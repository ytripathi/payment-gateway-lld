package com.example.paymentgateway.controller;

import com.example.paymentgateway.dto.PaymentResponse;
import com.example.paymentgateway.dto.WebhookRequest;
import com.example.paymentgateway.service.PaymentService;
import com.example.paymentgateway.service.WebhookSignatureService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/webhooks")
@CrossOrigin(origins = "*")
@RequiredArgsConstructor
public class WebhookController {

    private final PaymentService paymentService;
    private final WebhookSignatureService webhookSignatureService;

    @PostMapping("/bank")
    public ResponseEntity<PaymentResponse> handleBankWebhook(
            @RequestHeader(value = "X-Webhook-Signature", required = false) String signature,
            @RequestBody WebhookRequest request) {
        webhookSignatureService.verifyOrThrow(request, signature);
        return ResponseEntity.ok(paymentService.processWebhook(request));
    }
}
