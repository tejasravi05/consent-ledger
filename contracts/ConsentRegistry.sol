// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title ConsentRegistry
/// @notice Lets a patient grant and revoke a provider's access to a health
///         record. Records are referenced only by a hash (for example the
///         keccak256 of a document ID or of an encrypted file's CID), so no
///         patient data is ever stored on-chain.
/// @dev Consent is keyed by (patient, provider, recordHash). Only the patient
///      can change their own consents, because the patient is always msg.sender.
contract ConsentRegistry {
    struct Consent {
        uint64 expiresAt; // unix seconds; 0 means no consent has been granted
        bool revoked;
    }

    mapping(address patient => mapping(address provider => mapping(bytes32 recordHash => Consent))) private _consents;

    event ConsentGranted(address indexed patient, address indexed provider, bytes32 indexed recordHash, uint64 expiresAt);
    event ConsentRevoked(address indexed patient, address indexed provider, bytes32 indexed recordHash);

    error InvalidProvider();
    error InvalidExpiry();
    error NoActiveConsent();

    /// @notice Grant `provider` access to `recordHash` until `expiresAt`.
    /// @dev Granting again replaces the old expiry and clears an earlier revocation.
    function grant(address provider, bytes32 recordHash, uint64 expiresAt) external {
        if (provider == address(0) || provider == msg.sender) revert InvalidProvider();
        if (expiresAt <= block.timestamp) revert InvalidExpiry();

        _consents[msg.sender][provider][recordHash] = Consent({expiresAt: expiresAt, revoked: false});
        emit ConsentGranted(msg.sender, provider, recordHash, expiresAt);
    }

    /// @notice Revoke a consent before it expires.
    function revoke(address provider, bytes32 recordHash) external {
        if (!hasConsent(msg.sender, provider, recordHash)) revert NoActiveConsent();

        _consents[msg.sender][provider][recordHash].revoked = true;
        emit ConsentRevoked(msg.sender, provider, recordHash);
    }

    /// @notice True if `patient` currently allows `provider` to access `recordHash`.
    function hasConsent(address patient, address provider, bytes32 recordHash) public view returns (bool) {
        Consent storage c = _consents[patient][provider][recordHash];
        return !c.revoked && c.expiresAt > block.timestamp;
    }

    /// @notice Expiry timestamp of a consent, or 0 if none was ever granted.
    function consentExpiry(address patient, address provider, bytes32 recordHash) external view returns (uint64) {
        return _consents[patient][provider][recordHash].expiresAt;
    }
}
