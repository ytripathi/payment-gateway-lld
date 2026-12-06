package com.example.paymentgateway.pattern.state;

import com.example.paymentgateway.model.Transaction;

public interface TransactionState {
    default void markPending(Transaction tx) {
        throw new IllegalStateException("Cannot transition to PENDING from " + tx.getStatus());
    }
    default void markSuccess(Transaction tx) {
        throw new IllegalStateException("Cannot transition to SUCCESS from " + tx.getStatus());
    }
    default void markFailed(Transaction tx) {
        throw new IllegalStateException("Cannot transition to FAILED from " + tx.getStatus());
    }
    default void markRefunded(Transaction tx) {
        throw new IllegalStateException("Cannot transition to REFUNDED from " + tx.getStatus());
    }
}
