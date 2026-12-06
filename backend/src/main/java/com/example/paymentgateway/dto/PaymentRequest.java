package com.example.paymentgateway.dto;

import lombok.Data;
import java.util.Map;

@Data
public class PaymentRequest {
    private String merchantId;
    private Long amount;
    private String currency;
    private String paymentMethod;
    private Map<String, String> paymentDetails;
}
