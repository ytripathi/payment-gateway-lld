package com.example.paymentgateway.service;

import com.example.paymentgateway.model.LedgerEntry;
import com.example.paymentgateway.model.LedgerEntry.EntryType;
import com.example.paymentgateway.model.Transaction;
import com.example.paymentgateway.repository.LedgerRepository;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import java.util.List;

@Slf4j
@Service
@RequiredArgsConstructor
public class LedgerService {

    private final LedgerRepository ledgerRepository;

    public void recordPaymentSettlement(Transaction tx) {
        LedgerEntry debitCustomer = LedgerEntry.builder()
                .transactionId(tx.getId())
                .accountId("CUSTOMER_CLEARING_POOL")
                .type(EntryType.DEBIT)
                .amount(tx.getAmount())
                .build();

        LedgerEntry creditMerchant = LedgerEntry.builder()
                .transactionId(tx.getId())
                .accountId(tx.getMerchantId())
                .type(EntryType.CREDIT)
                .amount(tx.getAmount())
                .build();

        ledgerRepository.saveAll(List.of(debitCustomer, creditMerchant));
        log.info("[Ledger] Recorded settlement for tx={}: DEBIT CUSTOMER_CLEARING_POOL {}, CREDIT {} {}",
                tx.getId(), tx.getAmount(), tx.getMerchantId(), tx.getAmount());
    }

    public void recordRefundSettlement(Transaction tx) {
        LedgerEntry debitMerchant = LedgerEntry.builder()
                .transactionId(tx.getId())
                .accountId(tx.getMerchantId())
                .type(EntryType.DEBIT)
                .amount(tx.getAmount())
                .build();

        LedgerEntry creditCustomer = LedgerEntry.builder()
                .transactionId(tx.getId())
                .accountId("CUSTOMER_CLEARING_POOL")
                .type(EntryType.CREDIT)
                .amount(tx.getAmount())
                .build();

        ledgerRepository.saveAll(List.of(debitMerchant, creditCustomer));
        log.info("[Ledger] Recorded refund for tx={}: DEBIT {} {}, CREDIT CUSTOMER_CLEARING_POOL {}",
                tx.getId(), tx.getMerchantId(), tx.getAmount(), tx.getAmount());
    }
}
