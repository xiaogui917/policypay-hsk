// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {PolicyVault} from "../src/PolicyVault.sol";
import {InvoiceEscrow} from "../src/InvoiceEscrow.sol";
import {MockToken} from "../src/mocks/MockToken.sol";

contract DeployPolicyPay is Script {
    uint256 constant HSK_TESTNET_CHAIN = 133;
    uint256 constant ANVIL_CHAIN = 31337;
    string constant ANVIL_MNEMONIC = "test test test test test test test test test test test junk";

    function run() external returns (PolicyVault vault, InvoiceEscrow escrow, address token) {
        // HSK Chain mainnet (chain ID 177) is forbidden.
        require(block.chainid == HSK_TESTNET_CHAIN || block.chainid == ANVIL_CHAIN, "Unsupported chain ID");

        vm.startBroadcast();
        (, address deployer,) = vm.readCallers();
        if (block.chainid == ANVIL_CHAIN) {
            require(!isAnvilAccount(deployer), "payer is a public anvil account. Use your own deployer.");
        }

        MockToken mock = new MockToken();
        mock.mint(deployer, 1_000_000e6);
        token = address(mock);

        vault = new PolicyVault(IERC20(token));
        escrow = new InvoiceEscrow(IERC20(token), address(vault), deployer);
        vault.approveEscrow(address(escrow));
        vm.stopBroadcast();

        console.log("chainId  ", block.chainid);
        console.log("token    ", token);
        console.log("vault    ", address(vault));
        console.log("escrow   ", address(escrow));
        console.log("payer    ", deployer);
    }

    function isAnvilAccount(address account) internal pure returns (bool) {
        for (uint32 i = 0; i < 10; i++) {
            if (vm.addr(vm.deriveKey(ANVIL_MNEMONIC, i)) == account) return true;
        }
        return false;
    }
}
