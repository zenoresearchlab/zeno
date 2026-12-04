// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Groth16Verifier} from "./GeneratedGroth16Verifier.sol";

interface IUsdGVaultDomain {
    function domainSeparator() external view returns (bytes32);
}

/// @notice Verifies one Shield/Unshield proof or both legs of a confidential transfer.
/// @dev The generated base contract embeds the circuit verification key in this runtime.
/// Deploy this contract directly with the reviewed key and circuit; the vault pins its code hash.
contract RobinhoodUsdGTransitionVerifier is Groth16Verifier {
    uint256 private constant SCALAR_FIELD = 21888242871839275222246405745257275088548364400416034343698204186575808495617;
    uint256 private constant BASE_FIELD = 21888242871839275222246405745257275088696311157297823662689037894645226208583;
    bytes32 private constant REQUEST_TYPEHASH = keccak256(
        "Request(uint8 kind,address owner,address recipient,bytes32 nonce,uint256 publicAmount,bytes32 amountCommitment)"
    );
    bytes32 private constant TRANSITION_TYPEHASH = keccak256(
        "Transition(bytes32 requestId,bytes32 previousOwner,bytes32 nextOwner,bytes32 previousRecipient,bytes32 nextRecipient)"
    );

    struct Transition {
        uint8 kind;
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

    struct Leg {
        uint256[2] a;
        uint256[2][2] b;
        uint256[2] c;
        uint256 bindingTag;
    }

    /// @dev encoded = abi.encode(Transition, Leg[]). The only user-supplied public signal is
    /// the circuit's output bindingTag. The remaining signals come from the authenticated tuple.
    /// As in the vault, malformed calldata or a failing verifier call can revert.
    function verifyTransition(bytes32 statement, bytes calldata encoded) external view returns (bool) {
        if (msg.sender.code.length == 0 || (encoded.length != 672 && encoded.length != 960)) return false;
        uint256 offset;
        uint256 count;
        assembly ("memory-safe") {
            // The ten-word transition is static. Its only sibling is the offset to the leg array.
            offset := calldataload(add(encoded.offset, 320))
            count := calldataload(add(encoded.offset, 352))
        }
        if (offset != 352 || count != (encoded.length == 672 ? 1 : 2)) return false;

        (Transition memory t, Leg[] memory legs) = abi.decode(encoded, (Transition, Leg[]));
        if (!_validTransition(t) || count != (t.kind == 1 ? 2 : 1)) return false;
        bytes32 domain = IUsdGVaultDomain(msg.sender).domainSeparator();
        if (statement != _statement(domain, t)) return false;

        uint256[15] memory signals;
        (signals[1], signals[2]) = _limbs(uint256(domain));
        (signals[3], signals[4]) = _limbs(uint256(statement));
        signals[6] = uint160(t.owner);
        signals[7] = uint160(t.recipient);
        (signals[8], signals[9]) = _limbs(uint256(t.nonce));
        (signals[10], signals[11]) = _limbs(t.publicAmount);
        signals[12] = uint256(t.amountCommitment);
        signals[13] = uint256(t.previousOwner);
        signals[14] = uint256(t.nextOwner);
        signals[5] = t.kind == 2 ? 3 : t.kind;
        if (!_verifyLeg(legs[0], signals)) return false;
        if (t.kind != 1) return true;
        signals[5] = 2;
        signals[13] = uint256(t.previousRecipient);
        signals[14] = uint256(t.nextRecipient);
        return _verifyLeg(legs[1], signals);
    }

    function _validTransition(Transition memory t) private view returns (bool) {
        if (t.kind > 2 || t.nonce == bytes32(0) || t.owner == address(0) || t.recipient == address(0) ||
            uint256(t.previousOwner) >= SCALAR_FIELD || t.nextOwner == bytes32(0) ||
            uint256(t.nextOwner) >= SCALAR_FIELD) return false;
        if (t.kind == 1) {
            return t.owner != t.recipient && t.recipient != msg.sender && t.publicAmount == 0 &&
                t.amountCommitment != bytes32(0) && uint256(t.amountCommitment) < SCALAR_FIELD &&
                uint256(t.previousRecipient) < SCALAR_FIELD && t.nextRecipient != bytes32(0) &&
                uint256(t.nextRecipient) < SCALAR_FIELD;
        }
        return t.owner == t.recipient && t.publicAmount > 0 && t.amountCommitment == bytes32(0) &&
            t.previousRecipient == bytes32(0) && t.nextRecipient == bytes32(0);
    }

    function _statement(bytes32 domain, Transition memory t) private pure returns (bytes32) {
        bytes32 fields = keccak256(abi.encode(REQUEST_TYPEHASH, t.kind, t.owner, t.recipient, t.nonce,
            t.publicAmount, t.amountCommitment));
        bytes32 id = keccak256(abi.encodePacked(hex"1901", domain, fields));
        fields = keccak256(abi.encode(TRANSITION_TYPEHASH, id, t.previousOwner, t.nextOwner,
            t.previousRecipient, t.nextRecipient));
        return keccak256(abi.encodePacked(hex"1901", domain, fields));
    }

    function _limbs(uint256 value) private pure returns (uint256 hi, uint256 lo) {
        return (value >> 128, uint128(value));
    }

    function _verifyLeg(Leg memory leg, uint256[15] memory signals) private view returns (bool) {
        if (leg.bindingTag >= SCALAR_FIELD) return false;
        for (uint256 i = 0; i < 2; i++) {
            if (leg.a[i] >= BASE_FIELD || leg.c[i] >= BASE_FIELD ||
                leg.b[i][0] >= BASE_FIELD || leg.b[i][1] >= BASE_FIELD) return false;
        }
        signals[0] = leg.bindingTag;
        // The generated verifier accepts calldata coordinates and uses this contract's embedded key.
        return this.verifyProof(leg.a, leg.b, leg.c, signals);
    }
}
