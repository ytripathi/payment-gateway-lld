package com.example.paymentgateway.dto;

import lombok.Data;
import java.util.UUID;

@Data
public class WebhookRequest {
    private UUID transactionId;
    private String pspReferenceId;
    private String status;
}
