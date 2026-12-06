package com.example.paymentgateway.pattern.state;

import com.example.paymentgateway.model.Transaction;
import com.example.paymentgateway.model.TransactionStatus;

public class PendingState implements TransactionState {
    @Override
    public void markSuccess(Transaction tx) {
        tx.setStatus(TransactionStatus.SUCCESS);
    }

    @Override
    public void markFailed(Transaction tx) {
        tx.setStatus(TransactionStatus.FAILED);
    }
}
