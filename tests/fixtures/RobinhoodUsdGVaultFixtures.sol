// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

// Test-only runtime installed at the issuer address on a fresh, unforked Anvil chain.
contract LocalUsdGTokenFixture {
    uint8 public constant decimals = 6;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    bool private shortDelivery;

    function mint(address to, uint256 amount) external {
        balanceOf[to] += amount;
    }

    function setShortDelivery(bool enabled) external {
        shortDelivery = enabled;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        allowance[msg.sender][spender] = amount;
        return true;
    }

    function transfer(address to, uint256 amount) external returns (bool) {
        move(msg.sender, to, amount);
        return true;
    }

    function transferFrom(address from, address to, uint256 amount) external returns (bool) {
        allowance[from][msg.sender] -= amount;
        move(from, to, amount);
        return true;
    }

    function move(address from, address to, uint256 amount) private {
        balanceOf[from] -= amount;
        balanceOf[to] += shortDelivery ? amount - 1 : amount;
    }
}

// This checks the vault's statement/verifier interface. It does not verify a cryptographic proof.
contract LocalExpectedStatementFixture {
    address private immutable controller = msg.sender;
    bytes32 private expected;
    bytes32 private proofHash;

    function expect(bytes32 statement, bytes calldata proof) external {
        require(msg.sender == controller && statement != bytes32(0));
        expected = statement;
        proofHash = keccak256(proof);
    }

    function verifyTransition(bytes32 statement, bytes calldata proof) external view returns (bool) {
        return expected != bytes32(0) && statement == expected && keccak256(proof) == proofHash;
    }
}
