# consent-ledger

![tests](https://github.com/tejasravi05/consent-ledger/actions/workflows/ci.yml/badge.svg)

A small Solidity project: an on-chain registry where a patient grants, scopes and revokes a healthcare provider's access to a health record.

I built it to practice access-control design for healthcare data, the kind of problem that comes up when blockchain is used for medical records.

## Design

- **No patient data on-chain.** A record is referenced only by a `bytes32` hash, for example the keccak256 of a document ID or of the CID of an encrypted file stored off-chain. The chain only answers "is this provider allowed to see this record right now?".
- **Consent is keyed by (patient, provider, recordHash).** Granting access to one record for one provider does not give access to anything else.
- **Only the patient controls their consents.** The patient is always `msg.sender`, so nobody else can grant or revoke on their behalf.
- **Consent expires.** Every grant has an expiry time. After it, `hasConsent` returns `false` without anyone sending a transaction.
- **Revocation is immediate.** A patient can revoke before expiry. Granting again later replaces the old consent.
- **A patient's app can list their consents.** Every new (provider, record) pair is added to a per-patient index, so the app does not have to replay events from the first block to know what exists. Revoked and expired entries stay in the list with their state, which is what a history screen wants.
- **A verifier can ask why access is missing.** `consentState` answers with `None`, `Active`, `Expired` or `Revoked` instead of a bare yes/no, so a provider's app can show the right reason. Revocation outranks expiry: a revoked consent stays `Revoked` after its expiry date, so the answer does not change later.
- **Events as an audit trail.** `ConsentGranted` and `ConsentRevoked` are emitted with indexed patient, provider and record hash, so off-chain services can reconstruct the history.

## Contract API

| Function | Who | What it does |
| --- | --- | --- |
| `grant(provider, recordHash, expiresAt)` | patient | Grant access until a future unix timestamp |
| `revoke(provider, recordHash)` | patient | Revoke an active consent |
| `hasConsent(patient, provider, recordHash)` | anyone | `true` if consent is active and not expired |
| `consentState(patient, provider, recordHash)` | anyone | `None`, `Active`, `Expired` or `Revoked` |
| `consentCount(patient)` | anyone | How many distinct consents the patient has granted |
| `consentAt(patient, index)` | anyone | Provider, record hash and current state of one entry |
| `consentExpiry(patient, provider, recordHash)` | anyone | Expiry timestamp, or 0 if never granted |

Errors: `InvalidProvider` (zero address or self), `InvalidRecord` (a zero record hash, which is nearly always an uninitialised value in the caller), `InvalidExpiry` (not in the future), `NoActiveConsent` (revoking something that is missing, expired or already revoked).

## Run it

```bash
npm install
npx hardhat test
```

Requires Node 18+. GitHub Actions runs the same tests on every push and pull request (`.github/workflows/ci.yml`).

## Deploy to Sepolia

`scripts/deploy.js` deploys the registry and prints its address. The network comes from `--network`, the RPC URL and key come from the environment, so nothing secret is in the repo.

```bash
export SEPOLIA_RPC_URL="https://sepolia.infura.io/v3/<your-key>"
export SEPOLIA_PRIVATE_KEY="0x<your-key>"
npx hardhat run scripts/deploy.js --network sepolia
```

Output:

```
ConsentRegistry deployed to 0x...
chainId 11155111
```

Without `--network` the same script deploys to Hardhat's in-process chain, which is the quick way to check it after a change. Use a throwaway key holding testnet ETH only; `.env` is gitignored if you prefer a file to `export`.

## From the terminal

Three Hardhat tasks cover the day-to-day calls. Point them at a deployed registry
with `CONSENT_REGISTRY`:

```bash
export CONSENT_REGISTRY=0x...    # the address deploy.js printed

npx hardhat consent:grant --provider 0xProvider --record patient-42 --days 30 --network sepolia
npx hardhat consent:check --patient 0xPatient --provider 0xProvider --record patient-42
npx hardhat consent:list  --patient 0xPatient
```

`--record` takes the identifier you already have (a document id, a CID) and hashes
it with keccak256 before it goes on-chain; a 0x 32-byte hash is used as it is.
`consent:check` prints one of `none`, `active`, `expired` or `revoked`, with the
expiry when there is one:

```
$ npx hardhat consent:check --patient 0xPatient --provider 0xProvider --record patient-42
active, expires 2027-01-17T09:15:00.000Z
```

Drop `--network` to run any of them against Hardhat's in-process chain.

## Gas

Measured on Hardhat's in-process chain with the optimizer at 200 runs:

| Call | Gas |
| --- | --- |
| First grant of a new (provider, record) pair | 136,751 |
| Granting the same pair again | 32,785 |
| Revoke | 30,260 |

The first grant pays for the patient's index entry, which is why a repeat grant is
cheaper: it reuses that entry. `test/gas.js` fails if a change pushes a first grant
past 150,000 gas or a revoke past 60,000.

## Known limits

- The registry does not enforce access itself. A provider's backend (or the key service holding the encrypted record) has to call `hasConsent` before releasing data.
- Consent records, and the addresses in them, are public on-chain. Pseudonymous, but not private.
- The per-patient index grows by one entry for every new (provider, record) pair and is never pruned, so listing is convenient but the storage is unbounded. A production design would keep listing off-chain and use the chain only as the source of truth.
- Emergency ("break glass") access and delegated guardians are not modeled yet.

## Roadmap

- Simple front end
- Gas report and a short threat model

## License

MIT
