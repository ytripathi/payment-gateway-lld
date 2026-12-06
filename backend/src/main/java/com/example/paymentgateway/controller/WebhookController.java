package com.example.paymentgateway.controller;

import com.example.paymentgateway.dto.PaymentResponse;
import com.example.paymentgateway.dto.WebhookRequest;
import com.example.paymentgateway.service.PaymentService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/v1/webhooks")
@CrossOrigin(origins = "*")
@RequiredArgsConstructor
public class WebhookController {

    private final PaymentService paymentService;

    @PostMapping("/bank")
    public ResponseEntity<PaymentResponse> handleBankWebhook(@RequestBody WebhookRequest request) {
        return ResponseEntity.ok(paymentService.processWebhook(request));
    }
}
