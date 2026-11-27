// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

contract InvoiceEscrow is ReentrancyGuard {
    using SafeERC20 for IERC20;

    enum Status {
        Open,
        Funded,
        Released,
        Refunded,
        Disputed,
        Cancelled
    }

    struct Invoice {
        bytes32 invoiceId;
        address payee;
        uint256 amount;
        uint256 dueTimestamp;
        uint256 fundedAt;
        uint256 challengeDeadline;
        Status status;
    }

    uint256 public constant CHALLENGE_PERIOD = 3 days;

    IERC20 public immutable token;
    address public immutable vault;
    address public immutable payer;

    mapping(bytes32 => Invoice) public invoices;

    event InvoiceCreated(bytes32 indexed invoiceId, address indexed payee, uint256 amount, uint256 dueTimestamp);
    event InvoiceFunded(
        bytes32 indexed invoiceId, address indexed agent, address indexed payee, uint256 amount, uint256 fundedAt
    );
    event InvoiceReleased(bytes32 indexed invoiceId, address indexed payee, uint256 amount);
    event InvoiceDisputed(bytes32 indexed invoiceId);
    event DisputeResolved(bytes32 indexed invoiceId, bool releaseToPayee);
    event InvoiceRefunded(bytes32 indexed invoiceId, uint256 amount);
    event InvoiceCancelled(bytes32 indexed invoiceId);

    error ZeroAddress();
    error ZeroAmount();
    error InvoiceExists();
    error InvoiceNotFound();
    error InvoiceExpired();
    error NotVault();
    error NotPayer();
    error WrongState();
    error PayeeMismatch();
    error AmountMismatch();
    error ChallengeNotEnded();
    error NotDue();

    constructor(IERC20 token_, address vault_, address payer_) {
        if (address(token_) == address(0) || vault_ == address(0) || payer_ == address(0)) {
            revert ZeroAddress();
        }
        token = token_;
        vault = vault_;
        payer = payer_;
    }

    function createInvoice(bytes32 invoiceId, address payee, uint256 amount, uint256 dueTimestamp) external {
        if (msg.sender != payer) revert NotPayer();
        if (invoices[invoiceId].payee != address(0)) revert InvoiceExists();
        if (payee == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        if (dueTimestamp <= block.timestamp) revert NotDue();

        invoices[invoiceId] = Invoice({
            invoiceId: invoiceId,
            payee: payee,
            amount: amount,
            dueTimestamp: dueTimestamp,
            fundedAt: 0,
            challengeDeadline: 0,
            status: Status.Open
        });
        emit InvoiceCreated(invoiceId, payee, amount, dueTimestamp);
    }

    function cancelInvoice(bytes32 invoiceId) external {
        if (msg.sender != payer) revert NotPayer();
        Invoice storage invoice = _existingInvoice(invoiceId);
        if (invoice.status != Status.Open) revert WrongState();
        invoice.status = Status.Cancelled;
        emit InvoiceCancelled(invoiceId);
    }

    function fundInvoice(bytes32 invoiceId, address agent, address payee, uint256 amount)
        external
        nonReentrant
    {
        if (msg.sender != vault) revert NotVault();
        Invoice storage invoice = _existingInvoice(invoiceId);
        if (invoice.status != Status.Open) revert WrongState();
        if (invoice.payee != payee) revert PayeeMismatch();
        if (invoice.amount != amount) revert AmountMismatch();
        if (block.timestamp > invoice.dueTimestamp) revert InvoiceExpired();

        invoice.status = Status.Funded;
        invoice.fundedAt = block.timestamp;
        invoice.challengeDeadline = block.timestamp + CHALLENGE_PERIOD;
        token.safeTransferFrom(vault, address(this), amount);
        emit InvoiceFunded(invoiceId, agent, payee, amount, invoice.fundedAt);
    }

    function confirmDelivery(bytes32 invoiceId) external nonReentrant {
        if (msg.sender != payer) revert NotPayer();
        Invoice storage invoice = _existingInvoice(invoiceId);
        if (invoice.status != Status.Funded) revert WrongState();
        _release(invoice);
    }

    function releaseAfterChallenge(bytes32 invoiceId) external nonReentrant {
        Invoice storage invoice = _existingInvoice(invoiceId);
        if (invoice.status != Status.Funded) revert WrongState();
        if (block.timestamp < invoice.challengeDeadline) revert ChallengeNotEnded();
        if (block.timestamp > invoice.dueTimestamp) revert InvoiceExpired();
        _release(invoice);
    }

    function raiseDispute(bytes32 invoiceId) external {
        if (msg.sender != payer) revert NotPayer();
        Invoice storage invoice = _existingInvoice(invoiceId);
        if (invoice.status != Status.Funded) revert WrongState();
        invoice.status = Status.Disputed;
        emit InvoiceDisputed(invoiceId);
    }

    function resolveDispute(bytes32 invoiceId, bool releaseToPayee) external nonReentrant {
        if (msg.sender != payer) revert NotPayer();
        Invoice storage invoice = _existingInvoice(invoiceId);
        if (invoice.status != Status.Disputed) revert WrongState();

        if (releaseToPayee) {
            _release(invoice);
        } else {
            _refund(invoice);
        }
        emit DisputeResolved(invoiceId, releaseToPayee);
    }

    function refundAfterTimeout(bytes32 invoiceId) external nonReentrant {
        Invoice storage invoice = _existingInvoice(invoiceId);
        if (invoice.status != Status.Funded) revert WrongState();
        if (block.timestamp <= invoice.dueTimestamp) revert NotDue();
        _refund(invoice);
    }

    function _existingInvoice(bytes32 invoiceId) internal view returns (Invoice storage invoice) {
        invoice = invoices[invoiceId];
        if (invoice.payee == address(0)) revert InvoiceNotFound();
    }

    function _release(Invoice storage invoice) internal {
        invoice.status = Status.Released;
        token.safeTransfer(invoice.payee, invoice.amount);
        emit InvoiceReleased(invoice.invoiceId, invoice.payee, invoice.amount);
    }

    function _refund(Invoice storage invoice) internal {
        invoice.status = Status.Refunded;
        token.safeTransfer(vault, invoice.amount);
        emit InvoiceRefunded(invoice.invoiceId, invoice.amount);
    }
}
