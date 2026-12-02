// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// Six-decimal disposable test asset. There is no privileged mint or upgrade.
contract MockUSDC {
    string public constant name = "ZENO Local Mock USDC";
    string public constant symbol = "mUSDC";
    uint8 public constant decimals = 6;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(address => bool) public claimed;
    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    constructor() { require(block.chainid == 31337, "local canonical chain only"); }

    function faucet() external {
        require(!claimed[msg.sender], "already claimed");
        claimed[msg.sender] = true;
        uint256 amount = 1000 * 10 ** decimals;
        totalSupply += amount;
        balanceOf[msg.sender] += amount;
        emit Transfer(address(0), msg.sender, amount);
    }

    function approve(address spender, uint256 value) external returns (bool) {
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function transfer(address to, uint256 value) external returns (bool) {
        _move(msg.sender, to, value);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        uint256 available = allowance[from][msg.sender];
        if (available != type(uint256).max) allowance[from][msg.sender] = available - value;
        _move(from, to, value);
        return true;
    }

    function _move(address from, address to, uint256 value) private {
        require(to != address(0), "recipient");
        balanceOf[from] -= value;
        balanceOf[to] += value;
        emit Transfer(from, to, value);
    }
}

/// The local operator attests to admissible BFV arithmetic and to confirmed
/// peer-chain bridge debits. The chain enforces owners, request domains,
/// custody, optimistic locking and single execution. It does not verify FHE.
contract ConfidentialAssetEndpoint {
    enum Kind { Shield, Send, Bridge, Unshield }
    enum Status { Missing, Pending, Settled, Cancelled }
    struct Request {
        address owner;
        address recipient;
        Kind kind;
        bytes32 cipher;
        uint256 publicAmount;
        Status status;
    }
    bytes32 private constant DOMAIN = keccak256("zeno:confidential-asset:v1");
    uint256 public constant canonicalChain = 31337;
    uint256 public constant maxBacking = 10_000 * 10 ** 6;
    address public canonicalToken;
    address public operator;
    uint256 public peerChain;
    address public peer;

    /// Public escrow accounting excludes uncredited deposits in pendingDeposits.
    uint256 public backing;
    uint256 public pendingDeposits;
    mapping(address => bytes32) public balanceRef;
    mapping(address => mapping(bytes32 => bool)) private usedRef;
    mapping(bytes32 => Request) public requests;
    mapping(bytes32 => uint256) public requestedAt;
    mapping(bytes32 => uint256) public settledAt;
    mapping(bytes32 => uint256) public receivedAt;
    mapping(bytes32 => uint256) public cancelledAt;

    event Requested(bytes32 indexed id, address indexed owner, address indexed recipient,
        uint8 kind, bytes32 nonce, bytes32 cipher, uint256 publicAmount);
    event Settled(bytes32 indexed id, bytes32 ownerRef, bytes32 recipientRef);
    event BridgeReceived(bytes32 indexed id, address indexed recipient, bytes32 recipientRef);
    event Cancelled(bytes32 indexed id);

    constructor(address token, address relay) {
        require(block.chainid == canonicalChain || block.chainid == 31338, "local endpoints only");
        require(token != address(0) && relay != address(0), "configuration");
        if (block.chainid == canonicalChain) {
            require(token.codehash == keccak256(type(MockUSDC).runtimeCode), "local mock only");
        }
        canonicalToken = token;
        operator = relay;
        peerChain = block.chainid == canonicalChain ? 31338 : canonicalChain;
    }

    modifier onlyOperator() {
        require(msg.sender == operator, "operator only");
        _;
    }

    function pair(address remote) external onlyOperator {
        require(peer == address(0) && remote != address(0), "already paired or invalid peer");
        peer = remote;
    }

    function request(uint8 action, address recipient, bytes32 nonce, bytes32 cipher, uint256 publicAmount)
        external returns (bytes32 id)
    {
        require(peer != address(0) && action <= uint8(Kind.Unshield), "route");
        Kind kind = Kind(action);
        require(recipient != address(0) && nonce != bytes32(0) && cipher != bytes32(0), "request fields");
        if (kind == Kind.Shield || kind == Kind.Unshield) {
            require(block.chainid == canonicalChain && publicAmount != 0 && recipient == msg.sender, "custody");
        } else {
            require(publicAmount == 0, "private request");
            if (kind == Kind.Send) require(recipient != msg.sender, "self transfer");
        }
        id = keccak256(abi.encode(DOMAIN, block.chainid, address(this), peerChain, peer, canonicalToken,
            msg.sender, action, recipient, nonce, cipher, publicAmount));
        require(requestedAt[id] == 0, "request used");
        requestedAt[id] = block.number;
        requests[id] = Request(msg.sender, recipient, kind, cipher, publicAmount, Status.Pending);
        if (kind == Kind.Shield) {
            require(backing + pendingDeposits + publicAmount <= maxBacking, "custody capacity");
            MockUSDC token = MockUSDC(canonicalToken);
            uint256 beforeBalance = token.balanceOf(address(this));
            require(token.transferFrom(msg.sender, address(this), publicAmount), "deposit failed");
            require(token.balanceOf(address(this)) == beforeBalance + publicAmount, "deposit delta");
            pendingDeposits += publicAmount;
        }
        emit Requested(id, msg.sender, recipient, action, nonce, cipher, publicAmount);
    }

    /// Pending shields may be reclaimed by their owner. Settled debits cannot be
    /// undone, including debits whose matching remote credit is still in transit.
    function cancel(bytes32 id) external {
        Request storage item = requests[id];
        require(item.owner == msg.sender && item.status == Status.Pending, "pending owner only");
        item.status = Status.Cancelled;
        cancelledAt[id] = block.number;
        if (item.kind == Kind.Shield) {
            pendingDeposits -= item.publicAmount;
            _release(item.owner, item.publicAmount);
        }
        emit Cancelled(id);
    }

    function settle(bytes32 id, bytes32 prevOwner, bytes32 nextOwner, bytes32 prevRecipient, bytes32 nextRecipient)
        external onlyOperator
    {
        Request storage item = requests[id];
        require(item.status == Status.Pending, "request not pending");
        _commit(item.owner, prevOwner, nextOwner);
        if (item.kind == Kind.Send) {
            _commit(item.recipient, prevRecipient, nextRecipient);
        } else {
            require(prevRecipient == bytes32(0) && nextRecipient == bytes32(0), "unexpected recipient state");
        }
        item.status = Status.Settled;
        settledAt[id] = block.number;
        if (item.kind == Kind.Shield) {
            pendingDeposits -= item.publicAmount;
            backing += item.publicAmount;
        } else if (item.kind == Kind.Unshield) {
            backing -= item.publicAmount;
            _release(item.owner, item.publicAmount);
        }
        emit Settled(id, nextOwner, nextRecipient);
    }

    /// Only a confirmed, settled Bridge on the configured peer may be relayed.
    /// The Gateway verifies the canonical source receipt before attesting here.
    function receiveBridge(bytes32 id, address owner, address recipient, bytes32 nonce, bytes32 cipher,
        bytes32 prevRecipient, bytes32 nextRecipient) external onlyOperator
    {
        require(peer != address(0) && owner != address(0) && recipient != address(0), "origin or recipient");
        require(nonce != bytes32(0) && cipher != bytes32(0), "empty reference");
        bytes32 expected = keccak256(abi.encode(DOMAIN, peerChain, peer, block.chainid, address(this), canonicalToken,
            owner, uint8(Kind.Bridge), recipient, nonce, cipher, uint256(0)));
        require(id == expected && receivedAt[id] == 0, "domain or replay");
        _commit(recipient, prevRecipient, nextRecipient);
        receivedAt[id] = block.number;
        emit BridgeReceived(id, recipient, nextRecipient);
    }

    function _commit(address holder, bytes32 previous, bytes32 next) private {
        require(balanceRef[holder] == previous, "stale balance");
        require(next != bytes32(0) && !usedRef[holder][next], "new balance reference required");
        usedRef[holder][next] = true;
        balanceRef[holder] = next;
    }

    function _release(address owner, uint256 value) private {
        MockUSDC token = MockUSDC(canonicalToken);
        uint256 beforeEscrow = token.balanceOf(address(this));
        uint256 beforeRecipient = token.balanceOf(owner);
        require(token.transfer(owner, value), "release failed");
        require(token.balanceOf(address(this)) == beforeEscrow - value &&
            token.balanceOf(owner) == beforeRecipient + value, "release delta");
    }
}
