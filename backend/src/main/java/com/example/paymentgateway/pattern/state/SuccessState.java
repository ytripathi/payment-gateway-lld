package com.example.paymentgateway.pattern.state;

import com.example.paymentgateway.model.Transaction;
import com.example.paymentgateway.model.TransactionStatus;

public class SuccessState implements TransactionState {
    @Override
    public void markRefunded(Transaction tx) {
        tx.setStatus(TransactionStatus.REFUNDED);
    }
}
