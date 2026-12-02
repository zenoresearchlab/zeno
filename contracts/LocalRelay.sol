// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// Experimental trusted relay for two local EVM test chains. The transport
/// operator checks confirmed source events and attests to the Engine output.
library MessageDomain {
    bytes32 internal constant VERSION = keccak256("zeno:encrypted-message:v1");

    function id(uint256 source, address outlet, uint256 destination, address receiver,
        address sender, bytes32 nonce, bytes32 payload, address recipient, bool compute)
        internal pure returns (bytes32)
    {
        return keccak256(abi.encode(VERSION, source, outlet, destination, receiver,
            sender, nonce, payload, recipient, compute));
    }
}

contract SourceGateway {
    uint256 public destinationChain;
    mapping(bytes32 => uint256) public sentAt;
    event Dispatched(bytes32 indexed id, address indexed sender, address indexed receiver,
        bytes32 nonce, bytes32 payload, address recipient, bool compute);

    constructor(uint256 destination) {
        require(destination != 0 && destination != block.chainid, "destination domain");
        destinationChain = destination;
    }

    function send(address receiver, bytes32 nonce, bytes32 payload, address recipient, bool compute)
        external returns (bytes32 id)
    {
        require(receiver != address(0) && recipient == msg.sender, "recipient");
        require(nonce != bytes32(0) && payload != bytes32(0), "empty reference");
        id = MessageDomain.id(block.chainid, address(this), destinationChain, receiver,
            msg.sender, nonce, payload, recipient, compute);
        require(sentAt[id] == 0, "already sent");
        sentAt[id] = block.number;
        emit Dispatched(id, msg.sender, receiver, nonce, payload, recipient, compute);
    }
}

contract CrossChainReceiver {
    uint256 public sourceChain;
    address public sourceGateway;
    address public operator;
    mapping(bytes32 => uint256) public receivedAt;
    mapping(bytes32 => address) public recipientOf;
    mapping(bytes32 => bool) public requiresCompute;
    mapping(bytes32 => bytes32) public resultOf;
    event Delivered(bytes32 indexed id, bytes32 indexed payload, address indexed recipient);
    event ResultRegistered(bytes32 indexed id, bytes32 indexed digest);

    constructor(uint256 source, address gateway, address relay) {
        require(source != 0 && source != block.chainid && gateway != address(0) && relay != address(0), "domain");
        sourceChain = source;
        sourceGateway = gateway;
        operator = relay;
    }

    function deliver(bytes32 id, address sender, bytes32 nonce, bytes32 payload, address recipient, bool compute) external {
        require(msg.sender == operator, "relay only");
        require(sender != address(0) && sender == recipient && nonce != bytes32(0) && payload != bytes32(0), "request");
        require(id == MessageDomain.id(sourceChain, sourceGateway, block.chainid, address(this),
            sender, nonce, payload, recipient, compute), "message domain");
        require(receivedAt[id] == 0, "already delivered");
        receivedAt[id] = block.number;
        recipientOf[id] = recipient;
        requiresCompute[id] = compute;
        emit Delivered(id, payload, recipient);
    }

    function registerResult(bytes32 id, bytes32 digest) external {
        require(msg.sender == operator, "relay only");
        require(receivedAt[id] != 0 && requiresCompute[id] && resultOf[id] == bytes32(0), "request state");
        require(digest != bytes32(0), "empty result");
        resultOf[id] = digest;
        emit ResultRegistered(id, digest);
    }
}

/// An operator-attested encrypted counter register. The trusted evaluator
/// checks increment semantics. The owner and previous reference are enforced
/// here. This example does not prove the arithmetic.
contract EncryptedCounter {
    address public owner;
    address public evaluator;
    bytes32 public encryptedState;
    mapping(bytes32 => bool) public applied;
    event Updated(bytes32 indexed request, bytes32 indexed encryptedState);

    constructor(address account, address trustedEvaluator) {
        require(account != address(0) && trustedEvaluator != address(0), "account");
        owner = account;
        evaluator = trustedEvaluator;
    }

    function setEvaluator(address next) external {
        require(msg.sender == owner && next != address(0), "owner");
        evaluator = next;
    }

    function publishIncrement(bytes32 request, bytes32 previous, bytes32 next) external {
        require(msg.sender == evaluator, "evaluator only");
        require(!applied[request] && request != bytes32(0), "request used");
        require(previous == encryptedState && next != bytes32(0) && next != previous, "state");
        applied[request] = true;
        encryptedState = next;
        emit Updated(request, next);
    }
}
