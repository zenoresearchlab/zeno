// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// Faucet-only six-decimal demonstration token. Each standalone deployment has its own supply.
contract RobinhoodMockUSDC {
    string public constant name = "ZENO Robinhood Mock USDC";
    string public constant symbol = "mUSDC";
    uint8 public constant decimals = 6;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;
    mapping(address => bool) public claimed;
    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    constructor() { require(block.chainid == 4663 || block.chainid == 46630, "Robinhood network required"); }

    function faucet() external {
        require(!claimed[msg.sender], "already claimed");
        claimed[msg.sender] = true;
        uint256 amount = 1_000 * 10 ** decimals;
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
        uint256 permitted = allowance[from][msg.sender];
        if (permitted != type(uint256).max) allowance[from][msg.sender] = permitted - value;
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

/// Single-chain, operator-attested ZENO ledger. Preserves the local encrypted state
/// transition ABI and the onchain request/settlement evidence used by the asset SDK.
contract RobinhoodAssetEndpoint {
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
    uint256 public constant maxBacking = 10_000 * 10 ** 6;
    address public constant peer = address(0);
    uint256 public constant peerChain = 0;
    address public canonicalToken;
    address public operator;
    uint256 public backing;
    uint256 public pendingDeposits;
    mapping(address => bytes32) public balanceRef;
    mapping(address => mapping(bytes32 => bool)) private usedRef;
    mapping(bytes32 => Request) public requests;
    mapping(bytes32 => uint256) public requestedAt;
    mapping(bytes32 => uint256) public settledAt;
    mapping(bytes32 => uint256) public cancelledAt;

    event Requested(bytes32 indexed id, address indexed owner, address indexed recipient,
        uint8 kind, bytes32 nonce, bytes32 cipher, uint256 publicAmount);
    event Settled(bytes32 indexed id, bytes32 ownerRef, bytes32 recipientRef);
    event Cancelled(bytes32 indexed id);

    constructor(address token, address relay) {
        require(block.chainid == 4663 || block.chainid == 46630, "Robinhood network required");
        require(token.codehash == keccak256(type(RobinhoodMockUSDC).runtimeCode), "ZENO faucet token required");
        require(relay != address(0), "operator required");
        canonicalToken = token;
        operator = relay;
    }

    function canonicalChain() external view returns (uint256) { return block.chainid; }

    function request(uint8 action, address recipient, bytes32 nonce, bytes32 cipher, uint256 publicAmount)
        external returns (bytes32 id)
    {
        require(action <= uint8(Kind.Unshield) && action != uint8(Kind.Bridge), "unsupported operation");
        require(recipient != address(0) && nonce != bytes32(0) && cipher != bytes32(0), "request fields");
        Kind kind = Kind(action);
        if (kind == Kind.Send) require(recipient != msg.sender && publicAmount == 0, "confidential send");
        else require(publicAmount > 0 && publicAmount <= maxBacking && recipient == msg.sender, "custody");
        id = keccak256(abi.encode(DOMAIN, block.chainid, address(this), peerChain, peer, canonicalToken,
            msg.sender, action, recipient, nonce, cipher, publicAmount));
        require(requests[id].status == Status.Missing, "request used");
        requests[id] = Request(msg.sender, recipient, kind, cipher, publicAmount, Status.Pending);
        requestedAt[id] = block.number;
        if (kind == Kind.Shield) {
            RobinhoodMockUSDC token = RobinhoodMockUSDC(canonicalToken);
            uint256 previous = token.balanceOf(address(this));
            pendingDeposits += publicAmount;
            require(token.transferFrom(msg.sender, address(this), publicAmount), "deposit failed");
            require(token.balanceOf(address(this)) == previous + publicAmount, "deposit delta");
        }
        emit Requested(id, msg.sender, recipient, action, nonce, cipher, publicAmount);
    }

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
        external
    {
        require(msg.sender == operator, "operator only");
        Request storage item = requests[id];
        require(item.status == Status.Pending, "request not pending");
        _commit(item.owner, prevOwner, nextOwner);
        if (item.kind == Kind.Send) _commit(item.recipient, prevRecipient, nextRecipient);
        else require(prevRecipient == bytes32(0) && nextRecipient == bytes32(0), "unexpected recipient state");
        item.status = Status.Settled;
        settledAt[id] = block.number;
        if (item.kind == Kind.Shield) {
            // Anyone can submit a refundable request. Reserve issuance capacity
            // only for operator-accepted deposits on this standalone ledger.
            require(backing + item.publicAmount <= maxBacking, "custody capacity");
            pendingDeposits -= item.publicAmount;
            backing += item.publicAmount;
        } else if (item.kind == Kind.Unshield) {
            backing -= item.publicAmount;
            _release(item.owner, item.publicAmount);
        }
        emit Settled(id, nextOwner, nextRecipient);
    }

    function _commit(address holder, bytes32 previous, bytes32 next) private {
        require(balanceRef[holder] == previous && next != bytes32(0) && !usedRef[holder][next], "balance state");
        usedRef[holder][next] = true;
        balanceRef[holder] = next;
    }

    function _release(address owner, uint256 amount) private {
        RobinhoodMockUSDC token = RobinhoodMockUSDC(canonicalToken);
        uint256 escrow = token.balanceOf(address(this));
        uint256 balance = token.balanceOf(owner);
        require(token.transfer(owner, amount), "release failed");
        require(token.balanceOf(address(this)) == escrow - amount && token.balanceOf(owner) == balance + amount, "release delta");
    }
}

/// Atomic installation. The constructor deploys both contracts. Their addresses and
/// designated settlement operator are discoverable from a single canonical receipt.
contract RobinhoodAssetDeployment {
    address public token;
    address public endpoint;
    address public operator;
    event Installed(address indexed token, address indexed endpoint, address indexed operator);

    constructor(address relay) {
        require(relay != address(0), "operator required");
        token = address(new RobinhoodMockUSDC());
        endpoint = address(new RobinhoodAssetEndpoint(token, relay));
        operator = relay;
        emit Installed(token, endpoint, relay);
    }
}
