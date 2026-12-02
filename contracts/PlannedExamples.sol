// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

// Interface sketches only. These declarations provide no execution, custody,
// bid comparison, proof verification or transfer enforcement.
interface IConfidentialTokenDesign {
    function requestTransfer(address recipient, bytes32 amountCiphertext) external;
    function balanceReference(address account) external view returns (bytes32);
}

interface ISealedBidAuctionDesign {
    function submitBid(bytes32 encryptedBid, bytes32 keyContext) external;
    function closeAndRequestComparison() external;
}
