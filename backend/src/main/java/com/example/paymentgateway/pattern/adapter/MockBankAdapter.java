package com.example.paymentgateway.pattern.adapter;

import com.example.paymentgateway.model.Transaction;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Component;
import java.util.UUID;

@Slf4j
@Component
public class MockBankAdapter implements PaymentProviderAdapter {

    @Override
    public String submitPayment(Transaction transaction, String paymentToken) {
        // Simulate sending an async request to an external Bank / PSP
        String pspRef = "PSP_" + UUID.randomUUID().toString().substring(0, 8).toUpperCase();
        log.info("[MockBankAdapter] Submitted tx={} with token={} -> Assigned pspRef={}",
                transaction.getId(), paymentToken, pspRef);
        return pspRef;
    }

    @Override
    public boolean initiateRefund(Transaction transaction) {
        log.info("[MockBankAdapter] Refund processed at bank for tx={} (pspRef={})",
                transaction.getId(), transaction.getPspReferenceId());
        return true;
    }
}
