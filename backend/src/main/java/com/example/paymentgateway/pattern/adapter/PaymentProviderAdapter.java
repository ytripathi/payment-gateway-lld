package com.example.paymentgateway.pattern.adapter;

import com.example.paymentgateway.model.Transaction;

public interface PaymentProviderAdapter {
    String submitPayment(Transaction transaction, String paymentToken);
    boolean initiateRefund(Transaction transaction);
}
