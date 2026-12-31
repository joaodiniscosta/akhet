// SPDX-License-Identifier: AGPL-3.0-only
pragma solidity >=0.8.20;

contract Coin {
    mapping(address => uint256) public balanceOf;
    function mint(address to, uint256 n) external { balanceOf[to] += n; }
    function transfer(address to, uint256 n) external { balanceOf[msg.sender] -= n; balanceOf[to] += n; }
}

contract Vault {
    Coin public coin;
    function set(Coin c) external { coin = c; }
    // Some vaults insist on a plain account. The probe has to look like one.
    function redeem(uint256 n, address to, address owner) external returns (uint256) {
        require(msg.sender == owner && tx.origin == owner, "not the owner");
        require(coin.balanceOf(address(this)) >= n, "insufficient liquidity");
        coin.transfer(to, n);
        return n;
    }
}

contract Liar { function redeem(uint256, address, address) external pure returns (uint256) { return 1e30; } }
contract Hog { function redeem(uint256, address, address) external pure returns (uint256 n) { while (true) n++; } }
contract Shouter { function redeem(uint256, address, address) external pure returns (uint256) { assembly { revert(0, 200000) } } }

/// Runs out of gas inside many calls, one inside the other, as a vault of vaults could.
contract Deep {
    function redeem(uint256 depth, address, address) external returns (uint256) { this.go(depth); return 0; }
    function go(uint256 depth) external { while (depth == 0) {} this.go(depth - 1); }
}

/// Pays a seventh less than asked, and says it paid a lot more.
contract Vague {
    Coin public coin;
    function set(Coin c) external { coin = c; }
    function redeem(uint256 n, address to, address) external returns (uint256) { coin.transfer(to, n - n / 7); return n * 3; }
}
