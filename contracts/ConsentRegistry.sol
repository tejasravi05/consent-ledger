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

    /// @notice What a provider's access to a record looks like right now.
    /// @dev A caller that only needs a yes/no answer should use hasConsent;
    ///      this exists so a verifier can tell "never granted" from "revoked"
    ///      from "expired" and show the patient the right reason.
    enum ConsentState {
        None, // no consent was ever granted for this (patient, provider, record)
        Active,
        Expired,
        Revoked
    }

    /// @notice One entry in a patient's list of consents.
    struct ConsentKey {
        address provider;
        bytes32 recordHash;
    }

    mapping(address patient => mapping(address provider => mapping(bytes32 recordHash => Consent))) private _consents;

    /// @dev Every (provider, record) a patient has ever granted, so a patient's
    ///      app can list their consents without replaying events from block one.
    ///      Granting the same pair again reuses its entry.
    mapping(address patient => ConsentKey[]) private _grants;
    mapping(address patient => mapping(bytes32 grantKey => bool)) private _granted;

    event ConsentGranted(address indexed patient, address indexed provider, bytes32 indexed recordHash, uint64 expiresAt);
    event ConsentRevoked(address indexed patient, address indexed provider, bytes32 indexed recordHash);

    error InvalidProvider();
    error InvalidExpiry();
    error InvalidRecord();
    error NoActiveConsent();
    error NoSuchConsent(uint256 index);

    /// @notice Grant `provider` access to `recordHash` until `expiresAt`.
    /// @dev Granting again replaces the old expiry and clears an earlier revocation.
    function grant(address provider, bytes32 recordHash, uint64 expiresAt) external {
        if (provider == address(0) || provider == msg.sender) revert InvalidProvider();
        // A zero hash is almost always an uninitialised value in the caller, and
        // granting it would create a consent that can never match a real record.
        if (recordHash == bytes32(0)) revert InvalidRecord();
        if (expiresAt <= block.timestamp) revert InvalidExpiry();

        _consents[msg.sender][provider][recordHash] = Consent({expiresAt: expiresAt, revoked: false});
        bytes32 grantKey = _grantKey(provider, recordHash);
        if (!_granted[msg.sender][grantKey]) {
            _granted[msg.sender][grantKey] = true;
            _grants[msg.sender].push(ConsentKey({provider: provider, recordHash: recordHash}));
        }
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
        return consentState(patient, provider, recordHash) == ConsentState.Active;
    }

    /// @notice Current state of a consent: None, Active, Expired or Revoked.
    /// @dev Revocation outranks expiry: a consent that was revoked stays Revoked
    ///      after its expiry time passes, so the audit answer does not change later.
    function consentState(address patient, address provider, bytes32 recordHash) public view returns (ConsentState) {
        Consent storage c = _consents[patient][provider][recordHash];
        if (c.expiresAt == 0) return ConsentState.None;
        if (c.revoked) return ConsentState.Revoked;
        if (c.expiresAt <= block.timestamp) return ConsentState.Expired;
        return ConsentState.Active;
    }

    /// @notice Expiry timestamp of a consent, or 0 if none was ever granted.
    function consentExpiry(address patient, address provider, bytes32 recordHash) external view returns (uint64) {
        return _consents[patient][provider][recordHash].expiresAt;
    }

    /// @notice How many distinct (provider, record) pairs `patient` has granted.
    function consentCount(address patient) external view returns (uint256) {
        return _grants[patient].length;
    }

    /// @notice The pair at position `index` in a patient's list, with its current state.
    /// @dev Call consentCount first, then read 0..count-1. The order is the order of
    ///      first grant; an entry stays in the list after it is revoked or expires.
    ///      An index past the end reverts with NoSuchConsent rather than a bare panic,
    ///      so a front end can show the reason.
    function consentAt(address patient, uint256 index)
        external
        view
        returns (address provider, bytes32 recordHash, ConsentState state)
    {
        if (index >= _grants[patient].length) revert NoSuchConsent(index);
        ConsentKey storage key = _grants[patient][index];
        return (key.provider, key.recordHash, consentState(patient, key.provider, key.recordHash));
    }

    function _grantKey(address provider, bytes32 recordHash) private pure returns (bytes32) {
        return keccak256(abi.encodePacked(provider, recordHash));
    }
}
