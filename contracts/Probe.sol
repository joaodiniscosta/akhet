// SPDX-License-Identifier: AGPL-3.0-only
pragma solidity >=0.8.20;

interface IBalance {
    function balanceOf(address) external view returns (uint256);
}

/// @title Probe
/// @notice Measures what an exit really pays, instead of believing what the contract says it pays.
/// @dev Never deployed. A node is asked to pretend, for one eth_call, that this code lives at the
///      depositor's address. The exit then runs with the depositor as msg.sender and tx.origin, and
///      the probe counts the tokens that arrive. Nothing is signed and nothing is written.
contract Probe {
    /// Proves the node ran this code. A node that ignores the override can't produce it.
    bytes32 private constant MARK = keccak256("akhet.probe.v1");

    uint256 private constant REFUSED = 0;
    uint256 private constant PAID = 1;
    uint256 private constant OUT_OF_GAS = 2;

    receive() external payable {}

    function leave(address target, bytes memory exit, address asset)
        external
        returns (bytes32 mark, uint256 outcome, uint256 received, bytes memory said)
    {
        mark = MARK;
        uint256 before = IBalance(asset).balanceOf(address(this));
        (outcome, said) = _run(target, exit);
        if (outcome == PAID) {
            uint256 balance = IBalance(asset).balanceOf(address(this));
            if (balance > before) received = balance - before;
        }
    }

    function _run(address target, bytes memory exit) private returns (uint256, bytes memory said) {
        uint256 gasBefore = gasleft();
        bool ok;
        assembly {
            // Copy no answer here: a hostile contract could return megabytes to waste the gas.
            ok := call(gas(), target, 0, add(exit, 32), mload(exit), 0, 0)
        }
        if (ok) return (PAID, "");
        // Running out of gas says nothing about the exit. Each call keeps back 1/64 of its gas, so when a call deep inside
        // runs out, more is left here the deeper it was: a quarter is enough for eighteen calls, one inside the other.
        if (gasleft() < gasBefore / 4) return (OUT_OF_GAS, "");
        assembly {
            // Refusals are short, so 260 bytes are enough to read any of them.
            let size := returndatasize()
            if gt(size, 260) { size := 260 }
            said := mload(0x40)
            mstore(0x40, add(said, 320))
            mstore(said, size)
            returndatacopy(add(said, 32), 0, size)
        }
        return (REFUSED, said);
    }
}
