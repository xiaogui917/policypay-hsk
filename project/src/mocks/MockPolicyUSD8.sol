// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MockUSD8} from "./MockUSD8.sol";

contract MockPolicyUSD8 is MockUSD8 {
    bytes32 public constant PERMIT_TYPEHASH =
        keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)");

    mapping(address owner => uint256 nonce) public nonces;
    address public transferCallbackTarget;

    error PermitExpired(uint256 deadline);
    error PermitInvalidSignature(address signer, address owner);

    function permit(
        address owner,
        address spender,
        uint256 value,
        uint256 deadline,
        uint8 v,
        bytes32 r,
        bytes32 s
    ) external {
        if (block.timestamp > deadline) revert PermitExpired(deadline);
        uint256 nonce = nonces[owner];
        bytes32 structHash = keccak256(abi.encode(PERMIT_TYPEHASH, owner, spender, value, nonce, deadline));
        address signer = ECDSA.recover(_hashTypedDataV4(structHash), v, r, s);
        if (owner == address(0) || signer != owner) revert PermitInvalidSignature(signer, owner);

        nonces[owner] = nonce + 1;
        _approve(owner, spender, value);
    }

    function setTransferCallbackTarget(address target) external {
        transferCallbackTarget = target;
    }

    function _update(address from, address to, uint256 value) internal override {
        super._update(from, to, value);
        if (to != address(0) && to == transferCallbackTarget) {
            (bool success, bytes memory returnData) = to.call("");
            if (!success) {
                assembly {
                    revert(add(returnData, 0x20), mload(returnData))
                }
            }
        }
    }
}
