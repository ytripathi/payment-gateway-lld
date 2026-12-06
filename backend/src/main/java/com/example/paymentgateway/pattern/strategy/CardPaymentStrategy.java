package com.example.paymentgateway.pattern.strategy;

import org.springframework.stereotype.Component;
import java.util.Map;

@Component
public class CardPaymentStrategy implements PaymentStrategy {
    @Override
    public String getSupportedMethod() {
        return "CARD";
    }

    @Override
    public void validate(Map<String, String> details) {
        String cardNumber = details.get("cardNumber");
        String cvv = details.get("cvv");
        if (cardNumber == null || cardNumber.length() < 12) {
            throw new IllegalArgumentException("Invalid card number");
        }
        if (cvv == null || cvv.length() != 3) {
            throw new IllegalArgumentException("Invalid CVV");
        }
    }

    @Override
    public String tokenizeOrFormat(Map<String, String> details) {
        String cardNumber = details.get("cardNumber");
        String last4 = cardNumber.substring(cardNumber.length() - 4);
        return "tok_card_" + last4;
    }
}
