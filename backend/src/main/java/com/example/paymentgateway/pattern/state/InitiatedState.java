package com.example.paymentgateway.pattern.state;

import com.example.paymentgateway.model.Transaction;
import com.example.paymentgateway.model.TransactionStatus;

public class InitiatedState implements TransactionState {
    @Override
    public void markPending(Transaction tx) {
        tx.setStatus(TransactionStatus.PENDING);
    }

    @Override
    public void markFailed(Transaction tx) {
        tx.setStatus(TransactionStatus.FAILED);
    }
}
