package com.example.paymentgateway.pattern.strategy;

import org.springframework.stereotype.Component;
import java.util.Map;

@Component
public class UpiPaymentStrategy implements PaymentStrategy {
    @Override
    public String getSupportedMethod() {
        return "UPI";
    }

    @Override
    public void validate(Map<String, String> details) {
        String upiId = details.get("upiId");
        if (upiId == null || !upiId.contains("@")) {
            throw new IllegalArgumentException("Invalid UPI ID format (expected user@bank)");
        }
    }

    @Override
    public String tokenizeOrFormat(Map<String, String> details) {
        return "upi_vpa_" + details.get("upiId");
    }
}
