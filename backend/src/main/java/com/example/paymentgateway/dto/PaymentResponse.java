package com.example.paymentgateway.dto;

import com.example.paymentgateway.model.Transaction;
import com.example.paymentgateway.model.TransactionStatus;
import lombok.Builder;
import lombok.Data;
import java.util.UUID;

@Data
@Builder
public class PaymentResponse {
    private UUID transactionId;
    private String idempotencyKey;
    private String merchantId;
    private Long amount;
    private String currency;
    private String paymentMethod;
    private TransactionStatus status;
    private String pspReferenceId;

    public static PaymentResponse fromEntity(Transaction tx) {
        return PaymentResponse.builder()
                .transactionId(tx.getId())
                .idempotencyKey(tx.getIdempotencyKey())
                .merchantId(tx.getMerchantId())
                .amount(tx.getAmount())
                .currency(tx.getCurrency())
                .paymentMethod(tx.getPaymentMethod())
                .status(tx.getStatus())
                .pspReferenceId(tx.getPspReferenceId())
                .build();
    }
}
