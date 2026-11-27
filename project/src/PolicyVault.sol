// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Permit} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Permit.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {InvoiceEscrow} from "./InvoiceEscrow.sol";

interface IERC3009Receiver {
    function receiveWithAuthorization(
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external;
}

contract PolicyVault is Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    struct Session {
        address agentSigner;
        uint256 totalCap;
        uint256 perTxCap;
        uint256 expiry;
        uint256 spent;
        bool revoked;
        bool active;
    }

    address public immutable token;
    address public escrow;

    mapping(address => bool) public payeeAllowed;

    Session private _session;
    address[] private _payees;

    event SessionCreated(address indexed agentSigner, uint256 totalCap, uint256 perTxCap, uint256 expiry);
    event SessionRevoked(address indexed agentSigner);
    event EscrowApproved(address indexed escrow);
    event Funded(address indexed from, uint256 amount);
    event Withdrawn(address indexed to, uint256 amount);
    event TokenRescued(address indexed token, address indexed to, uint256 amount);
    event InvoicePaid(bytes32 indexed invoiceId, address indexed payee, uint256 amount, uint256 spent);
    event DecisionLogged(
        bytes32 indexed invoiceId,
        bytes32 indexed decisionHash,
        uint8 outcome,
        address indexed agentSigner,
        uint256 timestamp
    );

    error ZeroAddress();
    error ZeroAmount();
    error SessionExists();
    error NoActiveSession();
    error SessionExpired();
    error SessionIsRevoked();
    error NotAgent();
    error NotPayee();
    error ExceedsPerTxCap();
    error ExceedsTotalCap();
    error NotEscrow();
    error EscrowAlreadySet();
    error InsufficientBalance();
    error CannotRescueVaultToken();
    error OwnershipRenounceDisabled();

    constructor(IERC20 token_) Ownable(msg.sender) {
        if (address(token_) == address(0)) revert ZeroAddress();
        token = address(token_);
    }

    function createSession(
        address agentSigner_,
        uint256 totalCap_,
        uint256 perTxCap_,
        uint256 expiry_,
        address[] calldata payees_
    ) external onlyOwner {
        if (agentSigner_ == address(0)) revert ZeroAddress();
        if (totalCap_ == 0 || perTxCap_ == 0) revert ZeroAmount();
        if (perTxCap_ > totalCap_) revert ExceedsPerTxCap();
        if (expiry_ <= block.timestamp) revert SessionExpired();
        if (_session.active && block.timestamp <= _session.expiry) revert SessionExists();

        for (uint256 i = 0; i < _payees.length; ++i) {
            payeeAllowed[_payees[i]] = false;
        }
        delete _payees;

        for (uint256 i = 0; i < payees_.length; ++i) {
            address payee = payees_[i];
            if (payee == address(0)) revert ZeroAddress();
            if (!payeeAllowed[payee]) {
                payeeAllowed[payee] = true;
                _payees.push(payee);
            }
        }

        _session = Session({
            agentSigner: agentSigner_,
            totalCap: totalCap_,
            perTxCap: perTxCap_,
            expiry: expiry_,
            spent: 0,
            revoked: false,
            active: true
        });

        emit SessionCreated(agentSigner_, totalCap_, perTxCap_, expiry_);
    }

    function revokeSession() external onlyOwner {
        if (!_session.active) revert NoActiveSession();
        _session.revoked = true;
        _session.active = false;
        emit SessionRevoked(_session.agentSigner);
    }

    function approveEscrow(address escrow_) external onlyOwner {
        if (escrow_ == address(0)) revert ZeroAddress();
        if (escrow != address(0)) revert EscrowAlreadySet();
        escrow = escrow_;
        emit EscrowApproved(escrow_);
    }

    function fund(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        emit Funded(msg.sender, amount);
    }

    function fundWithPermit(uint256 amount, uint256 deadline, uint8 v, bytes32 r, bytes32 s) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        if (IERC20(token).allowance(msg.sender, address(this)) < amount) {
            try IERC20Permit(token).permit(msg.sender, address(this), amount, deadline, v, r, s) {} catch {}
        }
        IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        emit Funded(msg.sender, amount);
    }

    function fundWithAuthorization(
        address from,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external nonReentrant {
        if (from == address(0)) revert ZeroAddress();
        if (value == 0) revert ZeroAmount();
        IERC3009Receiver(token).receiveWithAuthorization(
            from, address(this), value, validAfter, validBefore, nonce, v, r, s
        );
        emit Funded(from, value);
    }

    function withdraw(address to, uint256 amount) external onlyOwner nonReentrant {
        if (to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        if (amount > IERC20(token).balanceOf(address(this))) revert InsufficientBalance();
        IERC20(token).safeTransfer(to, amount);
        emit Withdrawn(to, amount);
    }

    function rescueERC20(address token_, address to, uint256 amount) external onlyOwner nonReentrant {
        if (token_ == address(0) || to == address(0)) revert ZeroAddress();
        if (amount == 0) revert ZeroAmount();
        if (token_ == token) revert CannotRescueVaultToken();
        IERC20(token_).safeTransfer(to, amount);
        emit TokenRescued(token_, to, amount);
    }

    function payInvoice(address escrow_, bytes32 invoiceId, address payee, uint256 amount)
        external
        nonReentrant
    {
        Session storage current = _session;
        _validateSession(current);
        if (msg.sender != current.agentSigner) revert NotAgent();
        if (!payeeAllowed[payee]) revert NotPayee();
        if (amount == 0) revert ZeroAmount();
        if (amount > current.perTxCap) revert ExceedsPerTxCap();
        if (amount > current.totalCap - current.spent) revert ExceedsTotalCap();
        if (escrow == address(0) || escrow_ != escrow) revert NotEscrow();

        current.spent += amount;
        IERC20(token).forceApprove(escrow_, amount);
        InvoiceEscrow(escrow_).fundInvoice(invoiceId, msg.sender, payee, amount);
        emit InvoicePaid(invoiceId, payee, amount, current.spent);
    }

    function logDecision(bytes32 invoiceId, bytes32 decisionHash, uint8 outcome) external {
        Session storage current = _session;
        _validateSession(current);
        if (msg.sender != current.agentSigner) revert NotAgent();
        emit DecisionLogged(invoiceId, decisionHash, outcome, msg.sender, block.timestamp);
    }

    function session() external view returns (Session memory) {
        return _session;
    }

    function remainingCap() external view returns (uint256) {
        if (_session.revoked || !_session.active || block.timestamp > _session.expiry) return 0;
        return _session.totalCap - _session.spent;
    }

    function renounceOwnership() public pure override {
        revert OwnershipRenounceDisabled();
    }

    function isPayeeAllowed(address payee) external view returns (bool) {
        return payeeAllowed[payee];
    }

    function _validateSession(Session storage current) private view {
        if (current.revoked) revert SessionIsRevoked();
        if (!current.active) revert NoActiveSession();
        if (block.timestamp > current.expiry) revert SessionExpired();
    }
}
