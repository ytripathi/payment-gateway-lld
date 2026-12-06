package com.example.paymentgateway.pattern.strategy;

import java.util.Map;

public interface PaymentStrategy {
    String getSupportedMethod();
    void validate(Map<String, String> paymentDetails);
    String tokenizeOrFormat(Map<String, String> paymentDetails);
}
