package com.example.paymentgateway.pattern.state;

import com.example.paymentgateway.model.TransactionStatus;
import org.springframework.stereotype.Component;

@Component
public class TransactionStateFactory {
    public TransactionState getState(TransactionStatus status) {
        return switch (status) {
            case INITIATED -> new InitiatedState();
            case PENDING -> new PendingState();
            case SUCCESS -> new SuccessState();
            case FAILED, REFUNDED -> new TerminalState();
        };
    }
}
