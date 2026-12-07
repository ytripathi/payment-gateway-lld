package com.example.paymentgateway.service;

import com.example.paymentgateway.dto.WebhookRequest;
import com.example.paymentgateway.exception.InvalidWebhookSignatureException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.HexFormat;

@Service
public class WebhookSignatureService {

    private static final String HMAC_ALGORITHM = "HmacSHA256";

    private final byte[] secretBytes;

    public WebhookSignatureService(
            @Value("${payment.webhook.secret:whsec_payment_gateway_lld_demo}") String webhookSecret) {
        this.secretBytes = webhookSecret.getBytes(StandardCharsets.UTF_8);
    }

    public String computeSignature(WebhookRequest request) {
        String canonicalPayload = buildCanonicalPayload(request);
        try {
            Mac mac = Mac.getInstance(HMAC_ALGORITHM);
            mac.init(new SecretKeySpec(secretBytes, HMAC_ALGORITHM));
            byte[] digest = mac.doFinal(canonicalPayload.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (Exception ex) {
            throw new IllegalStateException("Failed to compute HMAC-SHA256 webhook signature", ex);
        }
    }

    public void verifyOrThrow(WebhookRequest request, String providedSignature) {
        if (providedSignature == null || providedSignature.isBlank()) {
            throw new InvalidWebhookSignatureException("Missing X-Webhook-Signature header");
        }
        String expected = computeSignature(request);
        boolean valid = MessageDigest.isEqual(
                expected.getBytes(StandardCharsets.UTF_8),
                providedSignature.trim().toLowerCase().getBytes(StandardCharsets.UTF_8)
        );
        if (!valid) {
            throw new InvalidWebhookSignatureException("Invalid HMAC-SHA256 webhook signature");
        }
    }

    private String buildCanonicalPayload(WebhookRequest request) {
        String txId = request.getTransactionId() != null ? request.getTransactionId().toString() : "";
        String pspRef = request.getPspReferenceId() != null ? request.getPspReferenceId() : "";
        String status = request.getStatus() != null ? request.getStatus().toUpperCase() : "";
        return txId + ":" + pspRef + ":" + status;
    }
}
