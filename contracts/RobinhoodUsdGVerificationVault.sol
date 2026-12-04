// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

interface IRobinhoodUsdG {
    function decimals() external view returns (uint8);
    function balanceOf(address account) external view returns (uint256);
    function transfer(address to, uint256 amount) external returns (bool);
    function transferFrom(address from, address to, uint256 amount) external returns (bool);
}

/// @notice Interface for an independently reviewed proof system. This file supplies no verifier.
/// @dev A valid proof must authenticate the entire 256-bit statementHash as public input, including
/// its domain and request fields. Any field-element encoding must preserve all bits unambiguously.
/// Bind each balance commitment to the deployment, holder and a bounded nonnegative USDG amount
/// in six-decimal base units. The all-zero previous reference means an initial balance of zero.
/// Shield adds exactly publicAmount to the owner. Unshield subtracts exactly publicAmount.
/// Transfer opens the same positive amountCommitment for the owner's debit and recipient's credit.
/// Prove valid openings for all old/new commitments, sufficient funds, conservation and range
/// constraints excluding modular wraparound. The published prover/encoding must let each holder
/// obtain the opening of their new balance, including when receiving their first transfer.
/// A signature, digest match or the validity of an unrelated proof does not establish these facts.
interface IUsdGTransitionVerifier {
    function verifyTransition(bytes32 statement, bytes calldata proof) external view returns (bool);
}

/// @notice Single-chain candidate for proof-verified custody of issuer-listed Robinhood USDG.
/// @dev Deploy only with an independently reviewed fixed circuit, verification key and verifier.
/// Pinning EXTCODEHASH detects runtime replacement but cannot detect delegation, proxy upgrades,
/// mutable verification keys or changes to external dependencies. Inspect those before release.
/// Paxos controls the underlying upgradeable token and can pause, freeze or wipe balances.
/// Neither the guardian nor the verifier has a direct token transfer or surplus withdrawal entry.
contract RobinhoodUsdGVerificationVault {
    uint256 public constant CHAIN_ID = 4663;
    address public constant USDG = 0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168;

    enum Kind { Shield, Transfer, Unshield }
    struct Transition {
        Kind kind;
        address owner;
        address recipient;
        bytes32 nonce;
        uint256 publicAmount;
        bytes32 amountCommitment;
        bytes32 previousOwner;
        bytes32 nextOwner;
        bytes32 previousRecipient;
        bytes32 nextRecipient;
    }
    struct PendingShield {
        address owner;
        uint256 amount;
    }

    bytes32 private constant DOMAIN_TYPEHASH = keccak256(
        "EIP712Domain(string name,string version,uint256 chainId,address verifyingContract,bytes32 salt)"
    );
    bytes32 private constant NAME_HASH = keccak256("ZENO Robinhood USDG Vault");
    bytes32 private constant VERSION_HASH = keccak256("1");
    bytes32 private constant REQUEST_TYPEHASH = keccak256(
        "Request(uint8 kind,address owner,address recipient,bytes32 nonce,uint256 publicAmount,bytes32 amountCommitment)"
    );
    bytes32 private constant TRANSITION_TYPEHASH = keccak256(
        "Transition(bytes32 requestId,bytes32 previousOwner,bytes32 nextOwner,bytes32 previousRecipient,bytes32 nextRecipient)"
    );

    address public immutable verifier;
    bytes32 public immutable verifierCodeHash;
    address public immutable guardian;
    uint256 public immutable exposureCap;
    bytes32 public immutable domainSeparator;
    bool public paused = true;
    uint256 public pendingDeposits;
    uint256 public settledBacking;
    mapping(bytes32 => PendingShield) public pendingShields;
    mapping(address => bytes32) public balanceRef;
    mapping(address => mapping(bytes32 => bool)) public incomingApproval;
    mapping(address => mapping(bytes32 => bool)) private usedNonces;
    mapping(address => mapping(bytes32 => bool)) private usedBalanceRefs;
    bool private entered;

    error WrongChain();
    error InvalidConfiguration();
    error Unauthorized();
    error AdmissionsPaused();
    error InvalidOperation();
    error NonceUsed();
    error CapacityExceeded();
    error InvalidBalance();
    error MissingDeposit();
    error InvalidProof();
    error VerifierChanged();
    error IncomingApprovalRequired();
    error InsufficientReserves();
    error InvalidTokenTransfer();
    error Reentrancy();

    event AdmissionSet(bool paused);
    event IncomingApprovalSet(address indexed recipient, bytes32 indexed statement, bool approved);
    event ShieldRequested(bytes32 indexed id, address indexed owner, bytes32 indexed nonce, uint256 amount);
    event ShieldCancelled(bytes32 indexed id, address indexed owner, uint256 amount);
    event TransitionVerified(bytes32 indexed id, address indexed owner, address indexed recipient,
        Kind kind, bytes32 nonce, uint256 publicAmount, bytes32 amountCommitment, bytes32 statement);
    event BalanceUpdated(bytes32 indexed id, address indexed holder, bytes32 previous, bytes32 next);

    constructor(address verifier_, bytes32 expectedVerifierCodeHash, address guardian_, uint256 exposureCap_) {
        if (block.chainid != CHAIN_ID) revert WrongChain();
        if (USDG.code.length == 0 || IRobinhoodUsdG(USDG).decimals() != 6 ||
            verifier_ == USDG || verifier_.code.length == 0 || expectedVerifierCodeHash == bytes32(0) ||
            verifier_.codehash != expectedVerifierCodeHash || guardian_ == address(0) ||
            guardian_ == address(this) || exposureCap_ == 0) revert InvalidConfiguration();
        verifier = verifier_;
        verifierCodeHash = expectedVerifierCodeHash;
        guardian = guardian_;
        exposureCap = exposureCap_;
        bytes32 salt = keccak256(abi.encode(USDG, verifier_, expectedVerifierCodeHash, exposureCap_));
        domainSeparator = keccak256(abi.encode(DOMAIN_TYPEHASH, NAME_HASH, VERSION_HASH, CHAIN_ID, address(this), salt));
    }

    modifier guarded() {
        if (block.chainid != CHAIN_ID) revert WrongChain();
        if (entered) revert Reentrancy();
        entered = true;
        _;
        entered = false;
    }

    /// @notice Admission covers new Shield requests and confidential transfers.
    /// Pending deposits can still settle or be cancelled and holders can still redeem while paused.
    function setPaused(bool value) external guarded {
        if (msg.sender != guardian) revert Unauthorized();
        if (!value) {
            _checkVerifier();
            _checkReserves();
        }
        paused = value;
        emit AdmissionSet(value);
    }

    /// @notice Consent to one exact transfer statement, or revoke it before execution.
    /// @dev The receiving wallet should recompute the statement and validate and retain the
    /// opening for its proposed new balance before approving. Changing either holder's state,
    /// the sender, recipient, nonce or amount commitment changes the required approval.
    function setIncomingApproval(bytes32 statement, bool approved) external guarded {
        if (statement == bytes32(0)) revert InvalidOperation();
        incomingApproval[msg.sender][statement] = approved;
        emit IncomingApprovalSet(msg.sender, statement, approved);
    }

    function requestShield(bytes32 nonce, uint256 amount) external guarded returns (bytes32 id) {
        if (paused) revert AdmissionsPaused();
        if (amount == 0) revert InvalidOperation();
        if (amount > exposureCap - (settledBacking + pendingDeposits)) revert CapacityExceeded();
        _checkVerifier();
        _useNonce(msg.sender, nonce);
        id = _requestId(Kind.Shield, msg.sender, msg.sender, nonce, amount, bytes32(0));
        pendingShields[id] = PendingShield(msg.sender, amount);
        pendingDeposits += amount;
        _moveUnderlying(msg.sender, address(this), amount);
        _checkReserves();
        emit ShieldRequested(id, msg.sender, nonce, amount);
    }

    /// @notice A refund requires the underlying token to permit the transfer and cover liabilities.
    /// No proof, guardian approval or knowledge of a confidential balance opening is required.
    function cancelShield(bytes32 id) external guarded {
        PendingShield memory deposit = pendingShields[id];
        if (deposit.owner == address(0)) revert MissingDeposit();
        if (msg.sender != deposit.owner) revert Unauthorized();
        delete pendingShields[id];
        pendingDeposits -= deposit.amount;
        _moveUnderlying(address(this), deposit.owner, deposit.amount);
        _checkReserves();
        emit ShieldCancelled(id, deposit.owner, deposit.amount);
    }

    /// @notice The owner authorizes the exact proposed transition with their transaction.
    /// The external verifier must independently establish the committed private arithmetic.
    function execute(Transition calldata t, bytes calldata proof) external guarded returns (bytes32 id) {
        if (t.owner != msg.sender) revert Unauthorized();
        id = requestId(t);
        if (t.kind == Kind.Transfer) {
            if (paused) revert AdmissionsPaused();
            if (t.recipient == address(0) || t.recipient == address(this) || t.recipient == t.owner ||
                t.publicAmount != 0 || t.amountCommitment == bytes32(0)) revert InvalidOperation();
            _checkBalance(t.recipient, t.previousRecipient, t.nextRecipient);
        } else {
            if (t.recipient != t.owner || t.publicAmount == 0 || t.amountCommitment != bytes32(0) ||
                t.previousRecipient != bytes32(0) || t.nextRecipient != bytes32(0)) revert InvalidOperation();
            if (t.kind == Kind.Shield) {
                PendingShield storage deposit = pendingShields[id];
                if (deposit.owner != t.owner || deposit.amount != t.publicAmount) revert MissingDeposit();
            } else if (t.publicAmount > settledBacking) revert InsufficientReserves();
        }
        if (t.kind != Kind.Shield) _useNonce(t.owner, t.nonce);
        _checkBalance(t.owner, t.previousOwner, t.nextOwner);
        _checkVerifier();
        bytes32 statement = _statementHash(id, t);
        if (t.kind == Kind.Transfer && !incomingApproval[t.recipient][statement]) revert IncomingApprovalRequired();
        if (proof.length == 0 || !IUsdGTransitionVerifier(verifier).verifyTransition(statement, proof))
            revert InvalidProof();

        _recordBalance(id, t.owner, t.previousOwner, t.nextOwner);
        if (t.kind == Kind.Transfer) {
            delete incomingApproval[t.recipient][statement];
            emit IncomingApprovalSet(t.recipient, statement, false);
            _recordBalance(id, t.recipient, t.previousRecipient, t.nextRecipient);
        } else if (t.kind == Kind.Shield) {
            delete pendingShields[id];
            pendingDeposits -= t.publicAmount;
            settledBacking += t.publicAmount;
        } else {
            settledBacking -= t.publicAmount;
            _moveUnderlying(address(this), t.owner, t.publicAmount);
        }
        _checkReserves();
        emit TransitionVerified(id, t.owner, t.recipient, t.kind, t.nonce, t.publicAmount, t.amountCommitment, statement);
    }

    function requestId(Transition calldata t) public view returns (bytes32) {
        return _requestId(t.kind, t.owner, t.recipient, t.nonce, t.publicAmount, t.amountCommitment);
    }

    function statementHash(Transition calldata t) external view returns (bytes32) {
        return _statementHash(requestId(t), t);
    }

    function _requestId(Kind kind, address owner, address recipient, bytes32 nonce, uint256 amount, bytes32 commitment)
        private view returns (bytes32)
    {
        bytes32 fields = keccak256(abi.encode(REQUEST_TYPEHASH, kind, owner, recipient, nonce, amount, commitment));
        return keccak256(abi.encodePacked(hex"1901", domainSeparator, fields));
    }

    function _statementHash(bytes32 id, Transition calldata t) private view returns (bytes32) {
        bytes32 fields = keccak256(abi.encode(TRANSITION_TYPEHASH, id, t.previousOwner, t.nextOwner,
            t.previousRecipient, t.nextRecipient));
        return keccak256(abi.encodePacked(hex"1901", domainSeparator, fields));
    }

    function _useNonce(address owner, bytes32 nonce) private {
        if (nonce == bytes32(0)) revert InvalidOperation();
        if (usedNonces[owner][nonce]) revert NonceUsed();
        usedNonces[owner][nonce] = true;
    }

    function _checkBalance(address holder, bytes32 previous, bytes32 next) private view {
        if (balanceRef[holder] != previous || next == bytes32(0) || usedBalanceRefs[holder][next]) revert InvalidBalance();
    }

    function _recordBalance(bytes32 id, address holder, bytes32 previous, bytes32 next) private {
        usedBalanceRefs[holder][next] = true;
        balanceRef[holder] = next;
        emit BalanceUpdated(id, holder, previous, next);
    }

    function _checkVerifier() private view {
        if (verifier.code.length == 0 || verifier.codehash != verifierCodeHash) revert VerifierChanged();
    }

    function _checkReserves() private view {
        if (IRobinhoodUsdG(USDG).balanceOf(address(this)) < pendingDeposits + settledBacking) revert InsufficientReserves();
    }

    /// @dev The pinned ERC-20 must return true and both balances must change by exactly amount.
    function _moveUnderlying(address from, address to, uint256 amount) private {
        IRobinhoodUsdG token = IRobinhoodUsdG(USDG);
        uint256 fromBefore = token.balanceOf(from);
        uint256 toBefore = token.balanceOf(to);
        if (fromBefore < amount) revert InsufficientReserves();
        bool ok = from == address(this) ? token.transfer(to, amount) : token.transferFrom(from, to, amount);
        if (!ok || token.balanceOf(from) != fromBefore - amount || token.balanceOf(to) != toBefore + amount)
            revert InvalidTokenTransfer();
    }
}
