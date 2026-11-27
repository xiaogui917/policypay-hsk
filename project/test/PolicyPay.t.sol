// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {PolicyVault} from "../src/PolicyVault.sol";
import {InvoiceEscrow} from "../src/InvoiceEscrow.sol";
import {MockUSD8} from "../src/mocks/MockUSD8.sol";
import {MockPolicyUSD8} from "../src/mocks/MockPolicyUSD8.sol";
import {Signing} from "./Signing.sol";

contract ReentrantPayee {
    InvoiceEscrow public immutable escrow;
    bytes32 public immutable invoiceId;

    constructor(InvoiceEscrow escrow_, bytes32 invoiceId_) {
        escrow = escrow_;
        invoiceId = invoiceId_;
    }

    receive() external payable {
        escrow.confirmDelivery(invoiceId);
    }
}

contract PolicyPayTest is Test {
    MockPolicyUSD8 internal token;
    PolicyVault internal vault;
    InvoiceEscrow internal escrow;

    address internal payer;
    uint256 internal payerKey;
    address internal agent = makeAddr("agent");
    address internal payee = makeAddr("payee");
    address internal relayer = makeAddr("relayer");
    address internal attacker = makeAddr("attacker");

    uint256 internal constant TOTAL_CAP = 80e6;
    uint256 internal constant PER_TX_CAP = 40e6;
    uint256 internal constant SESSION_LENGTH = 30 days;
    bytes32 internal constant INVOICE = keccak256("invoice-1");

    bytes32 internal constant PERMIT_TYPEHASH =
        keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)");

    function setUp() public {
        (payer, payerKey) = makeAddrAndKey("payer");
        token = new MockPolicyUSD8();
        vm.prank(payer);
        vault = new PolicyVault(IERC20(address(token)));
        escrow = new InvoiceEscrow(IERC20(address(token)), address(vault), payer);

        address[] memory payees = new address[](1);
        payees[0] = payee;
        vm.startPrank(payer);
        vault.approveEscrow(address(escrow));
        vault.createSession(agent, TOTAL_CAP, PER_TX_CAP, block.timestamp + SESSION_LENGTH, payees);
        vm.stopPrank();
        token.mint(payer, 1_000_000e6);
    }

    // ---------- signature and workflow helpers ----------

    function _signPermit(uint256 amount, uint256 deadline) internal view returns (uint8 v, bytes32 r, bytes32 s) {
        bytes32 structHash = keccak256(
            abi.encode(
                PERMIT_TYPEHASH, payer, address(vault), amount, token.nonces(payer), deadline
            )
        );
        return vm.sign(payerKey, keccak256(abi.encodePacked("\x19\x01", token.DOMAIN_SEPARATOR(), structHash)));
    }

    function _signReceive(uint256 amount, uint256 validBefore, bytes32 nonce)
        internal
        view
        returns (uint8 v, bytes32 r, bytes32 s)
    {
        Signing.Auth memory auth = Signing.Auth({
            from: payer,
            to: address(vault),
            value: amount,
            validAfter: 0,
            validBefore: validBefore,
            nonce: nonce
        });
        return Signing.signReceive(vm, payerKey, token.DOMAIN_SEPARATOR(), auth);
    }

    function _fundPermit(uint256 amount) internal {
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(amount, block.timestamp + 1 hours);
        vm.prank(payer);
        vault.fundWithPermit(amount, block.timestamp + 1 hours, v, r, s);
    }

    function _createInvoice(bytes32 invoiceId, address payee_, uint256 amount, uint256 dueTimestamp) internal {
        vm.prank(payer);
        escrow.createInvoice(invoiceId, payee_, amount, dueTimestamp);
    }

    function _pay(bytes32 invoiceId, address payee_, uint256 amount) internal {
        vm.prank(agent);
        vault.payInvoice(address(escrow), invoiceId, payee_, amount);
    }

    function _createAndPay(bytes32 invoiceId, address payee_, uint256 amount, uint256 dueTimestamp) internal {
        _createInvoice(invoiceId, payee_, amount, dueTimestamp);
        _pay(invoiceId, payee_, amount);
    }

    function _invoice(bytes32 invoiceId) internal view returns (InvoiceEscrow.Invoice memory) {
        (
            bytes32 id,
            address payee_,
            uint256 amount,
            uint256 dueTimestamp,
            uint256 fundedAt,
            uint256 challengeDeadline,
            InvoiceEscrow.Status status
        ) = escrow.invoices(invoiceId);
        return InvoiceEscrow.Invoice(id, payee_, amount, dueTimestamp, fundedAt, challengeDeadline, status);
    }

    function _freshSession(address payee_) internal {
        address[] memory payees = new address[](1);
        payees[0] = payee_;
        vm.prank(payer);
        vault.createSession(agent, TOTAL_CAP, PER_TX_CAP, block.timestamp + SESSION_LENGTH, payees);
    }

    // ---------- session and vault funding ----------

    function test_createSession_setsPolicyAndAllowlist() public {
        PolicyVault.Session memory s = vault.session();
        assertEq(s.agentSigner, agent);
        assertEq(s.totalCap, TOTAL_CAP);
        assertEq(s.perTxCap, PER_TX_CAP);
        assertEq(s.expiry, block.timestamp + SESSION_LENGTH);
        assertEq(s.spent, 0);
        assertTrue(s.active);
        assertFalse(s.revoked);
        assertTrue(vault.isPayeeAllowed(payee));
        assertFalse(vault.isPayeeAllowed(attacker));
        assertEq(vault.remainingCap(), TOTAL_CAP);
        assertEq(vault.owner(), payer);
        assertEq(token.allowance(address(vault), address(escrow)), 0);

        _fundPermit(TOTAL_CAP);
        _createAndPay(INVOICE, payee, 10e6, block.timestamp + 4 days);
        assertEq(token.allowance(address(vault), address(escrow)), 0);
    }

    function test_createSession_replacesOldAllowlistAfterRevoke() public {
        vm.prank(payer);
        vault.revokeSession();
        _freshSession(attacker);

        assertFalse(vault.isPayeeAllowed(payee));
        assertTrue(vault.isPayeeAllowed(attacker));
        assertEq(vault.session().spent, 0);
        assertFalse(vault.session().revoked);
    }

    function test_createSession_revertsWhileActive() public {
        address[] memory payees = new address[](1);
        payees[0] = payee;
        vm.prank(payer);
        vm.expectRevert(PolicyVault.SessionExists.selector);
        vault.createSession(agent, TOTAL_CAP, PER_TX_CAP, block.timestamp + 1 days, payees);
    }

    function test_createSession_validatesInputs() public {
        address[] memory payees = new address[](1);
        payees[0] = payee;
        vm.startPrank(payer);

        vm.expectRevert(PolicyVault.ZeroAddress.selector);
        vault.createSession(address(0), TOTAL_CAP, PER_TX_CAP, block.timestamp + 1 days, payees);
        vm.expectRevert(PolicyVault.ZeroAmount.selector);
        vault.createSession(agent, 0, PER_TX_CAP, block.timestamp + 1 days, payees);
        vm.expectRevert(PolicyVault.ZeroAmount.selector);
        vault.createSession(agent, TOTAL_CAP, 0, block.timestamp + 1 days, payees);
        vm.expectRevert(PolicyVault.ExceedsPerTxCap.selector);
        vault.createSession(agent, 1e6, 2e6, block.timestamp + 1 days, payees);
        vm.expectRevert(PolicyVault.SessionExpired.selector);
        vault.createSession(agent, TOTAL_CAP, PER_TX_CAP, block.timestamp, payees);
        vm.stopPrank();
    }

    function test_revokeSession_blocksPaymentAndDecisionLogging() public {
        _createInvoice(INVOICE, payee, 1e6, block.timestamp + 4 days);
        vm.prank(payer);
        vault.revokeSession();

        assertTrue(vault.session().revoked);
        assertFalse(vault.session().active);
        vm.prank(agent);
        vm.expectRevert(PolicyVault.SessionIsRevoked.selector);
        vault.payInvoice(address(escrow), INVOICE, payee, 1e6);
        vm.prank(agent);
        vm.expectRevert(PolicyVault.SessionIsRevoked.selector);
        vault.logDecision(INVOICE, keccak256("reason"), 1);
    }

    function test_logDecision_emitsReasonHashAndOutcome() public {
        bytes32 reasonHash = keccak256("off-chain decision JSON");
        vm.expectEmit(true, true, true, true, address(vault));
        emit PolicyVault.DecisionLogged(INVOICE, reasonHash, 2, agent, block.timestamp);
        vm.prank(agent);
        vault.logDecision(INVOICE, reasonHash, 2);
    }

    function test_logDecision_revertsWhenExpired() public {
        vm.warp(block.timestamp + SESSION_LENGTH + 1);
        vm.prank(agent);
        vm.expectRevert(PolicyVault.SessionExpired.selector);
        vault.logDecision(INVOICE, keccak256("reason"), 1);
    }

    function test_fundWithPermit_movesFundsAndConsumesNonce() public {
        uint256 amount = 25e6;
        uint256 nonceBefore = token.nonces(payer);
        _fundPermit(amount);

        assertEq(token.balanceOf(address(vault)), amount);
        assertEq(token.balanceOf(payer), 1_000_000e6 - amount);
        assertEq(token.nonces(payer), nonceBefore + 1);
        assertEq(token.allowance(payer, address(vault)), 0);
    }

    function test_fundWithAuthorization_usesV2DomainAndCreditsVault() public {
        bytes32 expectedDomain = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("tUSD8"),
                keccak256("2"),
                block.chainid,
                address(token)
            )
        );
        assertEq(token.DOMAIN_SEPARATOR(), expectedDomain);

        uint256 amount = 30e6;
        uint256 validBefore = block.timestamp + 1 hours;
        bytes32 nonce = keccak256("fund-3009");
        (uint8 v, bytes32 r, bytes32 s) = _signReceive(amount, validBefore, nonce);
        vm.prank(relayer);
        vault.fundWithAuthorization(payer, amount, 0, validBefore, nonce, v, r, s);

        assertEq(token.balanceOf(address(vault)), amount);
        assertEq(token.balanceOf(payer), 1_000_000e6 - amount);
        assertTrue(token.authorizationState(payer, nonce));
    }

    function test_fundWithAuthorization_replayReverts() public {
        uint256 amount = 10e6;
        uint256 validBefore = block.timestamp + 1 hours;
        bytes32 nonce = keccak256("replay-me");
        (uint8 v, bytes32 r, bytes32 s) = _signReceive(amount, validBefore, nonce);
        vault.fundWithAuthorization(payer, amount, 0, validBefore, nonce, v, r, s);

        vm.expectRevert(MockUSD8.AuthorizationUsedAlready.selector);
        vault.fundWithAuthorization(payer, amount, 0, validBefore, nonce, v, r, s);
        assertEq(token.balanceOf(address(vault)), amount);
    }

    // ---------- invoice happy paths ----------

    function test_fundInvoice_pullsFromVaultAndStartsChallenge() public {
        _fundPermit(TOTAL_CAP);
        _createInvoice(INVOICE, payee, 10e6, block.timestamp + 4 days);
        _pay(INVOICE, payee, 10e6);

        InvoiceEscrow.Invoice memory invoice = _invoice(INVOICE);
        assertEq(uint256(invoice.status), uint256(InvoiceEscrow.Status.Funded));
        assertEq(invoice.fundedAt, block.timestamp);
        assertEq(invoice.challengeDeadline, block.timestamp + 3 days);
        assertEq(token.balanceOf(address(vault)), TOTAL_CAP - 10e6);
        assertEq(token.balanceOf(address(escrow)), 10e6);
        assertEq(vault.session().spent, 10e6);
        assertEq(vault.remainingCap(), TOTAL_CAP - 10e6);
    }

    function test_confirmDelivery_releasesToPayee() public {
        _fundPermit(TOTAL_CAP);
        _createAndPay(INVOICE, payee, 10e6, block.timestamp + 4 days);
        vm.prank(payer);
        escrow.confirmDelivery(INVOICE);

        assertEq(uint256(_invoice(INVOICE).status), uint256(InvoiceEscrow.Status.Released));
        assertEq(token.balanceOf(payee), 10e6);
        assertEq(token.balanceOf(address(escrow)), 0);
        assertEq(token.balanceOf(address(vault)), TOTAL_CAP - 10e6);
    }

    function test_releaseAfterChallenge_allowsAnyoneAtDeadline() public {
        _fundPermit(TOTAL_CAP);
        _createAndPay(INVOICE, payee, 10e6, block.timestamp + 4 days);
        vm.warp(_invoice(INVOICE).challengeDeadline);
        vm.prank(relayer);
        escrow.releaseAfterChallenge(INVOICE);

        assertEq(uint256(_invoice(INVOICE).status), uint256(InvoiceEscrow.Status.Released));
        assertEq(token.balanceOf(payee), 10e6);
        assertEq(token.balanceOf(address(escrow)), 0);
    }

    function test_dispute_resolveToPayee() public {
        _fundPermit(TOTAL_CAP);
        _createAndPay(INVOICE, payee, 10e6, block.timestamp + 4 days);
        vm.startPrank(payer);
        escrow.raiseDispute(INVOICE);
        assertEq(uint256(_invoice(INVOICE).status), uint256(InvoiceEscrow.Status.Disputed));
        escrow.resolveDispute(INVOICE, true);
        vm.stopPrank();

        assertEq(uint256(_invoice(INVOICE).status), uint256(InvoiceEscrow.Status.Released));
        assertEq(token.balanceOf(payee), 10e6);
        assertEq(token.balanceOf(address(escrow)), 0);
    }

    function test_dispute_resolveBackToVault() public {
        _fundPermit(TOTAL_CAP);
        _createAndPay(INVOICE, payee, 10e6, block.timestamp + 4 days);
        vm.startPrank(payer);
        escrow.raiseDispute(INVOICE);
        escrow.resolveDispute(INVOICE, false);
        vm.stopPrank();

        assertEq(uint256(_invoice(INVOICE).status), uint256(InvoiceEscrow.Status.Refunded));
        assertEq(token.balanceOf(payee), 0);
        assertEq(token.balanceOf(address(escrow)), 0);
        assertEq(token.balanceOf(address(vault)), TOTAL_CAP);
    }

    function test_refundAfterTimeout_requiresDueThenRefunds() public {
        _fundPermit(TOTAL_CAP);
        uint256 due = block.timestamp + 4 days;
        _createAndPay(INVOICE, payee, 10e6, due);

        vm.warp(block.timestamp + 3 days);
        vm.expectRevert(InvoiceEscrow.NotDue.selector);
        escrow.refundAfterTimeout(INVOICE);

        vm.warp(due + 1);
        vm.prank(relayer);
        escrow.refundAfterTimeout(INVOICE);
        assertEq(uint256(_invoice(INVOICE).status), uint256(InvoiceEscrow.Status.Refunded));
        assertEq(token.balanceOf(address(escrow)), 0);
        assertEq(token.balanceOf(address(vault)), TOTAL_CAP);
    }

    function test_refundAfterTimeout_succeedsRightAfterDueEvenIfChallengeOpen() public {
        _fundPermit(TOTAL_CAP);
        uint256 due = block.timestamp + 2 days;
        _createAndPay(INVOICE, payee, 10e6, due);

        vm.warp(due + 1);
        assertLt(block.timestamp, _invoice(INVOICE).challengeDeadline);
        vm.expectEmit(true, false, false, true, address(escrow));
        emit InvoiceEscrow.InvoiceRefunded(INVOICE, 10e6);
        vm.prank(relayer);
        escrow.refundAfterTimeout(INVOICE);

        assertEq(uint256(_invoice(INVOICE).status), uint256(InvoiceEscrow.Status.Refunded));
        assertEq(token.balanceOf(address(escrow)), 0);
        assertEq(token.balanceOf(address(vault)), TOTAL_CAP);
    }

    function test_releaseAfterChallenge_revertsAfterDueAndRefundWins() public {
        _fundPermit(TOTAL_CAP);
        uint256 due = block.timestamp + 2 days;
        _createAndPay(INVOICE, payee, 10e6, due);

        vm.warp(_invoice(INVOICE).challengeDeadline);
        assertGt(block.timestamp, due);
        vm.prank(payee);
        vm.expectRevert(InvoiceEscrow.InvoiceExpired.selector);
        escrow.releaseAfterChallenge(INVOICE);

        vm.prank(relayer);
        escrow.refundAfterTimeout(INVOICE);
        assertEq(uint256(_invoice(INVOICE).status), uint256(InvoiceEscrow.Status.Refunded));
        assertEq(token.balanceOf(payee), 0);
        assertEq(token.balanceOf(address(escrow)), 0);
        assertEq(token.balanceOf(address(vault)), TOTAL_CAP);
    }

    function test_fundInvoice_revertsAfterDue() public {
        _fundPermit(TOTAL_CAP);
        uint256 due = block.timestamp + 1 days;
        _createInvoice(INVOICE, payee, 10e6, due);

        vm.warp(due + 1);
        vm.prank(agent);
        vm.expectRevert(InvoiceEscrow.InvoiceExpired.selector);
        vault.payInvoice(address(escrow), INVOICE, payee, 10e6);

        assertEq(vault.session().spent, 0);
        assertEq(uint256(_invoice(INVOICE).status), uint256(InvoiceEscrow.Status.Open));
        assertEq(token.balanceOf(address(vault)), TOTAL_CAP);
        assertEq(token.balanceOf(address(escrow)), 0);
        assertEq(token.allowance(address(vault), address(escrow)), 0);
    }

    function test_cancelInvoice_enforcesPayerAndOpenState() public {
        _fundPermit(TOTAL_CAP);
        _createInvoice(INVOICE, payee, 10e6, block.timestamp + 4 days);

        vm.prank(attacker);
        vm.expectRevert(InvoiceEscrow.NotPayer.selector);
        escrow.cancelInvoice(INVOICE);

        vm.expectEmit(true, false, false, false, address(escrow));
        emit InvoiceEscrow.InvoiceCancelled(INVOICE);
        vm.prank(payer);
        escrow.cancelInvoice(INVOICE);

        assertEq(uint256(_invoice(INVOICE).status), uint256(InvoiceEscrow.Status.Cancelled));
        assertEq(_invoice(INVOICE).payee, payee);

        vm.prank(agent);
        vm.expectRevert(InvoiceEscrow.WrongState.selector);
        vault.payInvoice(address(escrow), INVOICE, payee, 10e6);

        vm.prank(payer);
        vm.expectRevert(InvoiceEscrow.WrongState.selector);
        escrow.cancelInvoice(INVOICE);
        assertEq(vault.session().spent, 0);
        assertEq(token.balanceOf(address(vault)), TOTAL_CAP);
    }

    function test_withdraw_recoversRefundsAndRejectsUnauthorizedOrExcessAmounts() public {
        _fundPermit(TOTAL_CAP);
        uint256 due = block.timestamp + 2 days;
        _createAndPay(INVOICE, payee, 10e6, due);
        vm.warp(due + 1);
        escrow.refundAfterTimeout(INVOICE);
        assertEq(token.balanceOf(address(vault)), TOTAL_CAP);

        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, attacker));
        vault.withdraw(attacker, 1e6);

        vm.prank(payer);
        vm.expectRevert(PolicyVault.InsufficientBalance.selector);
        vault.withdraw(payer, TOTAL_CAP + 1);

        vm.expectEmit(true, false, false, true, address(vault));
        emit PolicyVault.Withdrawn(payer, TOTAL_CAP);
        vm.prank(payer);
        vault.withdraw(payer, TOTAL_CAP);

        assertEq(token.balanceOf(address(vault)), 0);
        assertEq(token.balanceOf(payer), 1_000_000e6);

        vm.prank(payer);
        vm.expectRevert(PolicyVault.InsufficientBalance.selector);
        vault.withdraw(payer, 1);
    }

    function test_rescueERC20_recoversOtherTokensButNotVaultToken() public {
        MockPolicyUSD8 otherToken = new MockPolicyUSD8();
        otherToken.mint(address(vault), 50e6);

        vm.expectEmit(true, true, false, true, address(vault));
        emit PolicyVault.TokenRescued(address(otherToken), payer, 50e6);
        vm.prank(payer);
        vault.rescueERC20(address(otherToken), payer, 50e6);

        assertEq(otherToken.balanceOf(address(vault)), 0);
        assertEq(otherToken.balanceOf(payer), 50e6);

        token.mint(address(vault), 5e6);
        vm.prank(payer);
        vm.expectRevert(PolicyVault.CannotRescueVaultToken.selector);
        vault.rescueERC20(address(token), payer, 5e6);
        assertEq(token.balanceOf(address(vault)), 5e6);
    }

    function test_fund_usesExistingAllowance() public {
        uint256 amount = 20e6;
        vm.startPrank(payer);
        token.approve(address(vault), amount);
        vm.expectEmit(true, false, false, true, address(vault));
        emit PolicyVault.Funded(payer, amount);
        vault.fund(amount);
        vm.stopPrank();

        assertEq(token.balanceOf(address(vault)), amount);
        assertEq(token.balanceOf(payer), 1_000_000e6 - amount);
        assertEq(token.allowance(payer, address(vault)), 0);
    }

    function test_fundWithPermit_recoversWhenPermitIsFrontRun() public {
        uint256 amount = 25e6;
        uint256 deadline = block.timestamp + 1 hours;
        uint256 nonceBefore = token.nonces(payer);
        (uint8 v, bytes32 r, bytes32 s) = _signPermit(amount, deadline);

        vm.prank(attacker);
        token.permit(payer, address(vault), amount, deadline, v, r, s);
        assertEq(token.allowance(payer, address(vault)), amount);
        assertEq(token.nonces(payer), nonceBefore + 1);

        vm.prank(payer);
        vault.fundWithPermit(amount, deadline, v, r, s);

        assertEq(token.balanceOf(address(vault)), amount);
        assertEq(token.balanceOf(payer), 1_000_000e6 - amount);
        assertEq(token.allowance(payer, address(vault)), 0);
        assertEq(token.nonces(payer), nonceBefore + 1);
    }

    function test_createSession_allowsReplacementAfterNaturalExpiry() public {
        vm.warp(vault.session().expiry + 1);
        assertEq(vault.remainingCap(), 0);

        _freshSession(attacker);

        assertTrue(vault.session().active);
        assertFalse(vault.session().revoked);
        assertEq(vault.session().spent, 0);
        assertFalse(vault.isPayeeAllowed(payee));
        assertTrue(vault.isPayeeAllowed(attacker));
        assertEq(vault.remainingCap(), TOTAL_CAP);
    }

    function test_remainingCap_returnsZeroWhenRevokedOrExpired() public {
        assertEq(vault.remainingCap(), TOTAL_CAP);

        vm.prank(payer);
        vault.revokeSession();
        assertEq(vault.remainingCap(), 0);

        _freshSession(payee);
        assertEq(vault.remainingCap(), TOTAL_CAP);
        vm.warp(vault.session().expiry + 1);
        assertEq(vault.remainingCap(), 0);
    }

    function test_ownership_usesTwoStepAndDisablesRenounce() public {
        vm.prank(payer);
        vm.expectRevert(PolicyVault.OwnershipRenounceDisabled.selector);
        vault.renounceOwnership();

        vm.prank(payer);
        vault.transferOwnership(attacker);
        assertEq(vault.owner(), payer);
        assertEq(vault.pendingOwner(), attacker);

        vm.prank(attacker);
        vault.acceptOwnership();
        assertEq(vault.owner(), attacker);
        assertEq(vault.pendingOwner(), address(0));
    }

    // ---------- required policy and escrow reverts ----------

    function test_payInvoice_revertsAbovePerTxCap() public {
        _fundPermit(TOTAL_CAP);
        _createInvoice(INVOICE, payee, PER_TX_CAP + 1, block.timestamp + 4 days);
        vm.prank(agent);
        vm.expectRevert(PolicyVault.ExceedsPerTxCap.selector);
        vault.payInvoice(address(escrow), INVOICE, payee, PER_TX_CAP + 1);
        assertEq(vault.session().spent, 0);
    }

    function test_payInvoice_revertsAboveTotalCapAfterAccumulation() public {
        _fundPermit(TOTAL_CAP);
        _createAndPay(keccak256("invoice-a"), payee, PER_TX_CAP, block.timestamp + 4 days);
        _createAndPay(keccak256("invoice-b"), payee, PER_TX_CAP, block.timestamp + 4 days);
        assertEq(vault.session().spent, TOTAL_CAP);

        _createInvoice(keccak256("invoice-c"), payee, 1, block.timestamp + 4 days);
        vm.prank(agent);
        vm.expectRevert(PolicyVault.ExceedsTotalCap.selector);
        vault.payInvoice(address(escrow), keccak256("invoice-c"), payee, 1);
        assertEq(vault.session().spent, TOTAL_CAP);
    }

    function test_payInvoice_revertsWhenSessionExpired() public {
        uint256 expiry = vault.session().expiry;
        _createInvoice(INVOICE, payee, 1e6, expiry + 2 days);
        vm.warp(expiry + 1);
        vm.prank(agent);
        vm.expectRevert(PolicyVault.SessionExpired.selector);
        vault.payInvoice(address(escrow), INVOICE, payee, 1e6);
    }

    function test_payInvoice_revertsForNonAllowlistedPayee() public {
        _createInvoice(INVOICE, attacker, 1e6, block.timestamp + 4 days);
        vm.prank(agent);
        vm.expectRevert(PolicyVault.NotPayee.selector);
        vault.payInvoice(address(escrow), INVOICE, attacker, 1e6);
    }

    function test_payInvoice_revertsForNonAgent() public {
        _createInvoice(INVOICE, payee, 1e6, block.timestamp + 4 days);
        vm.prank(attacker);
        vm.expectRevert(PolicyVault.NotAgent.selector);
        vault.payInvoice(address(escrow), INVOICE, payee, 1e6);
    }

    function test_payInvoice_revertsForWrongEscrowAndZeroAmount() public {
        _createInvoice(INVOICE, payee, 1e6, block.timestamp + 4 days);
        vm.prank(agent);
        vm.expectRevert(PolicyVault.NotEscrow.selector);
        vault.payInvoice(attacker, INVOICE, payee, 1e6);
        vm.prank(agent);
        vm.expectRevert(PolicyVault.ZeroAmount.selector);
        vault.payInvoice(address(escrow), INVOICE, payee, 0);
    }

    function test_fundInvoice_revertsOnSecondFundingAndRestoresSpent() public {
        _fundPermit(TOTAL_CAP);
        _createAndPay(INVOICE, payee, 10e6, block.timestamp + 4 days);

        vm.prank(agent);
        vm.expectRevert(InvoiceEscrow.WrongState.selector);
        vault.payInvoice(address(escrow), INVOICE, payee, 10e6);
        assertEq(vault.session().spent, 10e6);
        assertEq(token.balanceOf(address(escrow)), 10e6);
    }

    function test_createInvoice_revertsOnDuplicateId() public {
        _createInvoice(INVOICE, payee, 10e6, block.timestamp + 4 days);
        vm.prank(payer);
        vm.expectRevert(InvoiceEscrow.InvoiceExists.selector);
        escrow.createInvoice(INVOICE, payee, 10e6, block.timestamp + 5 days);
    }

    function test_releaseAfterChallenge_revertsBeforeDeadline() public {
        _fundPermit(TOTAL_CAP);
        _createAndPay(INVOICE, payee, 10e6, block.timestamp + 4 days);
        vm.warp(_invoice(INVOICE).challengeDeadline - 1);
        vm.expectRevert(InvoiceEscrow.ChallengeNotEnded.selector);
        escrow.releaseAfterChallenge(INVOICE);
        assertEq(uint256(_invoice(INVOICE).status), uint256(InvoiceEscrow.Status.Funded));
    }

    function test_fundInvoice_revertsOnWrongAmount() public {
        _fundPermit(TOTAL_CAP);
        _createInvoice(INVOICE, payee, 10e6, block.timestamp + 4 days);
        vm.prank(agent);
        vm.expectRevert(InvoiceEscrow.AmountMismatch.selector);
        vault.payInvoice(address(escrow), INVOICE, payee, 11e6);
        assertEq(vault.session().spent, 0);
        assertEq(uint256(_invoice(INVOICE).status), uint256(InvoiceEscrow.Status.Open));
    }

    function test_fundInvoice_revertsOnWrongPayee() public {
        vm.prank(payer);
        vault.revokeSession();
        address[] memory payees = new address[](2);
        payees[0] = payee;
        payees[1] = attacker;
        vm.prank(payer);
        vault.createSession(agent, TOTAL_CAP, PER_TX_CAP, block.timestamp + SESSION_LENGTH, payees);

        _fundPermit(TOTAL_CAP);
        _createInvoice(INVOICE, payee, 10e6, block.timestamp + 4 days);
        vm.prank(agent);
        vm.expectRevert(InvoiceEscrow.PayeeMismatch.selector);
        vault.payInvoice(address(escrow), INVOICE, attacker, 10e6);
    }

    function test_fundInvoice_revertsForVaultImpostor() public {
        _createInvoice(INVOICE, payee, 10e6, block.timestamp + 4 days);
        vm.prank(attacker);
        vm.expectRevert(InvoiceEscrow.NotVault.selector);
        escrow.fundInvoice(INVOICE, attacker, payee, 10e6);
        assertEq(uint256(_invoice(INVOICE).status), uint256(InvoiceEscrow.Status.Open));
    }

    function test_terminalInvoice_cannotMoveFundsAgain() public {
        _fundPermit(TOTAL_CAP);
        _createAndPay(INVOICE, payee, 10e6, block.timestamp + 4 days);
        vm.prank(payer);
        escrow.confirmDelivery(INVOICE);

        vm.expectRevert(InvoiceEscrow.WrongState.selector);
        escrow.releaseAfterChallenge(INVOICE);
        vm.expectRevert(InvoiceEscrow.WrongState.selector);
        escrow.refundAfterTimeout(INVOICE);
        vm.prank(payer);
        vm.expectRevert(InvoiceEscrow.WrongState.selector);
        escrow.raiseDispute(INVOICE);
        assertEq(token.balanceOf(payee), 10e6);
        assertEq(token.balanceOf(address(escrow)), 0);
    }

    // ---------- access control and constructor coverage ----------

    function test_accessControl_rejectsUnauthorizedCallers() public {
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, attacker));
        vault.revokeSession();
        vm.prank(attacker);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, attacker));
        vault.approveEscrow(attacker);

        _createInvoice(INVOICE, payee, 1e6, block.timestamp + 4 days);
        vm.prank(attacker);
        vm.expectRevert(InvoiceEscrow.NotPayer.selector);
        escrow.createInvoice(keccak256("other"), payee, 1e6, block.timestamp + 4 days);
        vm.prank(attacker);
        vm.expectRevert(InvoiceEscrow.NotPayer.selector);
        escrow.confirmDelivery(INVOICE);
    }

    function test_approveEscrow_rejectsZeroAndSecondApproval() public {
        vm.prank(payer);
        vm.expectRevert(PolicyVault.ZeroAddress.selector);
        vault.approveEscrow(address(0));
        vm.prank(payer);
        vm.expectRevert(PolicyVault.EscrowAlreadySet.selector);
        vault.approveEscrow(attacker);
        assertEq(vault.escrow(), address(escrow));
    }

    function test_constructors_rejectZeroAddresses() public {
        vm.expectRevert(PolicyVault.ZeroAddress.selector);
        new PolicyVault(IERC20(address(0)));
        vm.expectRevert(InvoiceEscrow.ZeroAddress.selector);
        new InvoiceEscrow(IERC20(address(0)), address(vault), payer);
        vm.expectRevert(InvoiceEscrow.ZeroAddress.selector);
        new InvoiceEscrow(IERC20(address(token)), address(0), payer);
        vm.expectRevert(InvoiceEscrow.ZeroAddress.selector);
        new InvoiceEscrow(IERC20(address(token)), address(vault), address(0));
    }

    function test_createInvoice_validatesInputsAndExistence() public {
        vm.startPrank(payer);
        vm.expectRevert(InvoiceEscrow.ZeroAddress.selector);
        escrow.createInvoice(INVOICE, address(0), 1e6, block.timestamp + 1 days);
        vm.expectRevert(InvoiceEscrow.ZeroAmount.selector);
        escrow.createInvoice(INVOICE, payee, 0, block.timestamp + 1 days);
        vm.expectRevert(InvoiceEscrow.NotDue.selector);
        escrow.createInvoice(INVOICE, payee, 1e6, block.timestamp);
        vm.stopPrank();

        vm.expectRevert(InvoiceEscrow.InvoiceNotFound.selector);
        escrow.releaseAfterChallenge(INVOICE);
    }

    // ---------- reentrancy ----------

    function test_confirmDelivery_blocksTokenCallbackReentrancy() public {
        vm.prank(payer);
        vault.revokeSession();
        _fundPermit(TOTAL_CAP);

        ReentrantPayee malicious = new ReentrantPayee(escrow, INVOICE);
        address[] memory payees = new address[](1);
        payees[0] = address(malicious);
        vm.prank(payer);
        vault.createSession(agent, TOTAL_CAP, PER_TX_CAP, block.timestamp + SESSION_LENGTH, payees);

        _createAndPay(INVOICE, address(malicious), 10e6, block.timestamp + 4 days);
        token.setTransferCallbackTarget(address(malicious));
        vm.prank(payer);
        vm.expectRevert(ReentrancyGuard.ReentrancyGuardReentrantCall.selector);
        escrow.confirmDelivery(INVOICE);

        assertEq(uint256(_invoice(INVOICE).status), uint256(InvoiceEscrow.Status.Funded));
        assertEq(token.balanceOf(address(escrow)), 10e6);
        assertEq(token.balanceOf(address(malicious)), 0);

        token.setTransferCallbackTarget(address(0));
        vm.prank(payer);
        escrow.confirmDelivery(INVOICE);
        assertEq(uint256(_invoice(INVOICE).status), uint256(InvoiceEscrow.Status.Released));
        assertEq(token.balanceOf(address(malicious)), 10e6);
    }

    // ---------- fuzz boundaries ----------

    function testFuzz_payInvoice_perTxBoundary(uint256 amount) public {
        amount = bound(amount, 0, PER_TX_CAP + 1);
        _fundPermit(TOTAL_CAP);
        _createInvoice(INVOICE, payee, amount == 0 ? 1 : amount, block.timestamp + 4 days);

        if (amount == 0) {
            vm.prank(agent);
            vm.expectRevert(PolicyVault.ZeroAmount.selector);
            vault.payInvoice(address(escrow), INVOICE, payee, 0);
        } else if (amount > PER_TX_CAP) {
            vm.prank(agent);
            vm.expectRevert(PolicyVault.ExceedsPerTxCap.selector);
            vault.payInvoice(address(escrow), INVOICE, payee, amount);
        } else {
            _pay(INVOICE, payee, amount);
            assertEq(vault.session().spent, amount);
            assertEq(token.balanceOf(address(escrow)), amount);
        }
    }

    function testFuzz_payInvoice_expiryBoundary(uint256 lifetimeSeed, uint256 elapsedSeed) public {
        uint256 start = block.timestamp;
        uint256 lifetime = bound(lifetimeSeed, 1, SESSION_LENGTH);
        uint256 elapsed = bound(elapsedSeed, 0, SESSION_LENGTH + 1);
        uint256 expiry = start + lifetime;

        vm.prank(payer);
        vault.revokeSession();
        address[] memory payees = new address[](1);
        payees[0] = payee;
        vm.prank(payer);
        vault.createSession(agent, TOTAL_CAP, PER_TX_CAP, expiry, payees);

        _fundPermit(TOTAL_CAP);
        _createInvoice(INVOICE, payee, 1e6, start + 60 days);
        vm.warp(start + elapsed);

        if (block.timestamp <= expiry) {
            _pay(INVOICE, payee, 1e6);
            assertEq(vault.session().spent, 1e6);
        } else {
            vm.prank(agent);
            vm.expectRevert(PolicyVault.SessionExpired.selector);
            vault.payInvoice(address(escrow), INVOICE, payee, 1e6);
            assertEq(vault.session().spent, 0);
        }
    }

    function testFuzz_payInvoice_accumulatedTotalCap(uint256 firstSeed, uint256 secondSeed, uint256 thirdSeed)
        public
    {
        uint256 first = bound(firstSeed, 1, PER_TX_CAP);
        uint256 second = bound(secondSeed, 1, PER_TX_CAP);
        _fundPermit(TOTAL_CAP);
        _createAndPay(keccak256("fuzz-first"), payee, first, block.timestamp + 4 days);
        _createInvoice(keccak256("fuzz-second"), payee, second, block.timestamp + 4 days);

        if (second > TOTAL_CAP - first) {
            vm.prank(agent);
            vm.expectRevert(PolicyVault.ExceedsTotalCap.selector);
            vault.payInvoice(address(escrow), keccak256("fuzz-second"), payee, second);
            assertEq(vault.session().spent, first);
            return;
        }

        _pay(keccak256("fuzz-second"), payee, second);
        uint256 remaining = TOTAL_CAP - first - second;
        uint256 third = bound(thirdSeed, 1, PER_TX_CAP);
        _createInvoice(keccak256("fuzz-third"), payee, third, block.timestamp + 4 days);
        if (third > remaining) {
            vm.prank(agent);
            vm.expectRevert(PolicyVault.ExceedsTotalCap.selector);
            vault.payInvoice(address(escrow), keccak256("fuzz-third"), payee, third);
        } else {
            _pay(keccak256("fuzz-third"), payee, third);
        }

        uint256 spent = vault.session().spent;
        assertLe(spent, TOTAL_CAP);
        assertEq(vault.remainingCap(), TOTAL_CAP - spent);
        uint256 over = TOTAL_CAP - spent + 1;
        if (over <= PER_TX_CAP) {
            _createInvoice(keccak256("fuzz-over"), payee, over, block.timestamp + 4 days);
            vm.prank(agent);
            vm.expectRevert(PolicyVault.ExceedsTotalCap.selector);
            vault.payInvoice(address(escrow), keccak256("fuzz-over"), payee, over);
            assertEq(vault.session().spent, spent);
        }
    }
}

contract PolicyPayHandler is Test {
    MockPolicyUSD8 public immutable token;
    PolicyVault public immutable vault;
    InvoiceEscrow public immutable escrow;
    address public immutable payer;
    uint256 public immutable payerKey;
    address public immutable payee = address(0xBEE5);

    uint256 public totalFunded;
    uint256 public totalReleased;
    bytes32 public currentId;
    uint256 public currentAmount;
    uint256 private invoiceNonce;
    bytes32[] private settledIds;
    mapping(bytes32 => uint256) public outstanding;

    bytes32 private constant PERMIT_TYPEHASH =
        keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)");

    constructor(
        MockPolicyUSD8 token_,
        PolicyVault vault_,
        InvoiceEscrow escrow_,
        address payer_,
        uint256 payerKey_
    ) {
        token = token_;
        vault = vault_;
        escrow = escrow_;
        payer = payer_;
        payerKey = payerKey_;
    }

    function fund(uint256 amount) external {
        amount = bound(amount, 1, 500e6);
        token.mint(payer, amount);
        uint256 deadline = block.timestamp + 1 hours;
        bytes32 structHash = keccak256(
            abi.encode(PERMIT_TYPEHASH, payer, address(vault), amount, token.nonces(payer), deadline)
        );
        (uint8 v, bytes32 r, bytes32 s) =
            vm.sign(payerKey, keccak256(abi.encodePacked("\x19\x01", token.DOMAIN_SEPARATOR(), structHash)));
        vm.prank(payer);
        vault.fundWithPermit(amount, deadline, v, r, s);
        totalFunded += amount;
    }

    function openAndFund(uint256 amount) external {
        if (currentId != bytes32(0)) return;
        PolicyVault.Session memory s = vault.session();
        if (!s.active || s.revoked || block.timestamp > s.expiry || s.spent == s.totalCap) return;
        uint256 maximum = s.perTxCap;
        uint256 remaining = s.totalCap - s.spent;
        if (remaining < maximum) maximum = remaining;
        amount = bound(amount, 1, maximum);
        if (token.balanceOf(address(vault)) < amount) return;

        bytes32 id = keccak256(abi.encode(invoiceNonce++, block.timestamp));
        uint256 due = block.timestamp + 4 days;
        vm.prank(payer);
        escrow.createInvoice(id, payee, amount, due);
        vault.payInvoice(address(escrow), id, payee, amount);
        currentId = id;
        currentAmount = amount;
        outstanding[id] = amount;
    }

    function confirm() external {
        if (currentId == bytes32(0)) return;
        vm.prank(payer);
        escrow.confirmDelivery(currentId);
        totalReleased += currentAmount;
        _settle();
    }

    function release() external {
        if (currentId == bytes32(0)) return;
        vm.warp(_challengeDeadline(currentId));
        escrow.releaseAfterChallenge(currentId);
        totalReleased += currentAmount;
        _settle();
    }

    function dispute(bool releaseToPayee) external {
        if (currentId == bytes32(0)) return;
        vm.startPrank(payer);
        escrow.raiseDispute(currentId);
        escrow.resolveDispute(currentId, releaseToPayee);
        vm.stopPrank();
        if (releaseToPayee) totalReleased += currentAmount;
        _settle();
    }

    function refund() external {
        if (currentId == bytes32(0)) return;
        uint256 due = _dueTimestamp(currentId);
        uint256 timestamp = due + 1;
        uint256 challenge = _challengeDeadline(currentId);
        if (timestamp < challenge) timestamp = challenge;
        vm.warp(timestamp);
        escrow.refundAfterTimeout(currentId);
        _settle();
    }

    function settledCount() external view returns (uint256) {
        return settledIds.length;
    }

    function settledInvoice(uint256 index) external view returns (bytes32) {
        return settledIds[index];
    }

    function _settle() internal {
        outstanding[currentId] = 0;
        settledIds.push(currentId);
        currentId = bytes32(0);
        currentAmount = 0;
    }

    function _challengeDeadline(bytes32 id) internal view returns (uint256) {
        (,,,,, uint256 challengeDeadline,) = escrow.invoices(id);
        return challengeDeadline;
    }

    function _dueTimestamp(bytes32 id) internal view returns (uint256) {
        (,,, uint256 dueTimestamp,,,) = escrow.invoices(id);
        return dueTimestamp;
    }
}

contract PolicyPayInvariantTest is Test {
    uint256 internal constant INVARIANT_TOTAL_CAP = 1_000_000e6;
    uint256 internal constant INVARIANT_PER_TX_CAP = 100e6;

    MockPolicyUSD8 internal token;
    PolicyVault internal vault;
    InvoiceEscrow internal escrow;
    PolicyPayHandler internal handler;

    function setUp() public {
        (address payer, uint256 payerKey) = makeAddrAndKey("invariant-payer");
        token = new MockPolicyUSD8();
        vm.prank(payer);
        vault = new PolicyVault(IERC20(address(token)));
        escrow = new InvoiceEscrow(IERC20(address(token)), address(vault), payer);
        handler = new PolicyPayHandler(token, vault, escrow, payer, payerKey);

        address[] memory payees = new address[](1);
        payees[0] = handler.payee();
        vm.startPrank(payer);
        vault.approveEscrow(address(escrow));
        vault.createSession(
            address(handler), INVARIANT_TOTAL_CAP, INVARIANT_PER_TX_CAP, block.timestamp + 365 days, payees
        );
        vm.stopPrank();

        bytes4[] memory selectors = new bytes4[](6);
        selectors[0] = PolicyPayHandler.fund.selector;
        selectors[1] = PolicyPayHandler.openAndFund.selector;
        selectors[2] = PolicyPayHandler.confirm.selector;
        selectors[3] = PolicyPayHandler.release.selector;
        selectors[4] = PolicyPayHandler.dispute.selector;
        selectors[5] = PolicyPayHandler.refund.selector;
        targetSelector(FuzzSelector(address(handler), selectors));
        targetContract(address(handler));
    }

    function invariant_vaultEscrowAndReleasedEqualTotalFunded() public view {
        uint256 accounted = token.balanceOf(address(vault)) + token.balanceOf(address(escrow)) + handler.totalReleased();
        assertEq(accounted, handler.totalFunded());
    }

    function invariant_spentNeverExceedsTotalCap() public view {
        PolicyVault.Session memory current = vault.session();
        assertLe(current.spent, current.totalCap);
    }

    function invariant_terminalInvoicesHaveZeroOutstandingBalance() public view {
        assertEq(token.balanceOf(address(escrow)), handler.currentAmount());
        uint256 count = handler.settledCount();
        for (uint256 i = 0; i < count; ++i) {
            bytes32 id = handler.settledInvoice(i);
            (,,,,,, InvoiceEscrow.Status status) = escrow.invoices(id);
            assertTrue(status == InvoiceEscrow.Status.Released || status == InvoiceEscrow.Status.Refunded);
            assertEq(handler.outstanding(id), 0);
        }
    }
}
