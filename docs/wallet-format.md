# Wallet record format

The ETHnym web wallet, browser extension, Swift app and Android app all read and write this
format. Keep this file identical in every repo.

## Shape

```jsonc
{
  // Ethereum v3 keystore (ox `Keystore`). Present for types that encrypt a secret.
  "crypto": { "...": "..." },
  "id": "8040b190-c567-4e54-a229-17bd073e4c2a",
  "version": 3,

  "meta": {
    "walletVersion": 1,
    "type": "secret-phrase",
    "path": "m/44'/60'/0'/0/0",
    "hasPassphrase": false,
    "note": "BIP-39 secret phrase, encrypted with the wallet password (Ethereum v3 keystore)."
  },
  "name": "Main",
  "address": "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"
}
```

`address` is the checksummed address of the account the wallet unlocks. A `passkey` record has
no keystore: it keeps `id` (a random UUID), `meta`, `name` and `address` (see below).

## Rules

1. **One record everywhere.** Stored wallets, wallet exports (`*-DO_NOT_DELETE.json`), keystore
   backups and the wallets inside a full-device backup all use this exact record. `meta` says
   what the wallet is, never where the file came from.
2. **`type` names the credential**, in kebab-case. Variants of the same credential are fields,
   not new types. A 12-word and a 24-word phrase are both `secret-phrase`, and so is a phrase
   with a 13th/25th word (a BIP-39 passphrase).

   | type | status |
   |---|---|
   | `secret-phrase`, `private-key`, `passkey` | in use |
   | `shamir-shares` | in use, never saved (see [Session wallets](#session-wallets)) |
   | `watch-only`, `hardware` | reserved, defined when built |

   An app that meets a `type` it doesn't know treats the record like a newer one (rule 4).

3. **`meta` holds only what an app needs before decrypting**: how to unlock the wallet and how
   to derive its address. Anything the secret itself reveals, such as the word count, stays out.
4. **`walletVersion` is an integer** for the shape of the record. Any change to `meta` fields
   bumps it. A record without an integer `walletVersion` is legacy (version 0).
   - Apps upgrade records older than the version they know.
   - Apps never upgrade or replace the `meta` of a record newer than the version they know.
     They leave it as it is and tell the user to update the app.
   - When an app saves a record for any other reason, such as a rename, it keeps every field,
     including ones it doesn't know. (In Swift, a plain `Codable` struct drops unknown keys.)
5. **`note` is for people who open the file.** Always write it; code never reads it.
6. **Readers first.** When the format changes, every app ships support for reading the new
   version before any app starts writing it.

## Types

### `secret-phrase` (walletVersion 1)

- **Encrypted plaintext:** the BIP-39 phrase, words separated by single spaces (12, 15, 18, 21
  or 24 words).
- **`path`:** BIP-32 derivation path of `address`. Default `m/44'/60'/0'/0/0`, the first account
  (see [More accounts](#more-accounts)).
- **`hasPassphrase`:** always `false` in a saved record. A phrase with a BIP-39 passphrase (the
  13th/25th word) is a [hidden wallet](#hidden-wallets), which is never saved. An app that meets
  a saved record with `true` asks for the passphrase at every unlock and checks it against
  `address`; an app that can't ask must refuse to unlock it.
- **Created as:** 12 words (128 bits) or 24 words (256 bits), English wordlist.

### `private-key` (walletVersion 1)

```jsonc
"meta": {
  "walletVersion": 1,
  "type": "private-key",
  "note": "Private key, encrypted with the wallet password (Ethereum v3 keystore)."
}
```

- **Encrypted plaintext:** the raw 32-byte secp256k1 private key. This is the standard Ethereum
  v3 keystore layout, so the `crypto` section reads like any other wallet's keystore file.
- **`address`:** the key's address. No other fields: a private key has one account.
- **Created as:** a random key, a vanity key (below), or imported. On import, input of 64 hex
  characters (with or without `0x`) is a private key; anything else is a secret phrase.

### More accounts

A secret phrase has many accounts. Account *n* (0 is the first) is on the path
`m/44'/60'/0'/0/n`, the accounts MetaMask, Rabby and most Ethereum wallets show for a phrase. It
applies to `secret-phrase` wallets and to `passkey` wallets of kind `12-words` or `24-words`; a
private key has exactly one account.

- **Each account is its own record:** the same secret as the wallet it came from (a copy of its
  keystore, so the same password opens it, or the same `credentialId`), the same `name` and
  `hasPassphrase`, a new `id`, and the account's `path` and `address`. Nothing else changes, so
  this needs no new `walletVersion`.
- **Apps show the account's number** from the path: the name alone for account 0, then
  "Main · Account 2", "Main · Account 3" and so on.
- **The next account** is the lowest *n* whose address isn't already on the device, so accounts
  come back in the same order, with the same addresses, wherever they're added.
- **Deleting an account** deletes only its record. Every record holds the whole secret.
- **Hidden and Shamir wallets' accounts aren't saved,** like the wallets themselves.

### Other derivation paths

Some wallets put a phrase's accounts elsewhere. A record's `path` can be any BIP-32 path (`m/`
then 1 to 10 indexes below 2^31, each hardened with `'` or not), so apps can save those accounts
too. They offer them as templates, with `{n}` for the account number (0 is the first):

| Scheme | Account *n* | Used by |
|---|---|---|
| Standard | `m/44'/60'/0'/0/n` | MetaMask, Rabby, Trezor and most wallets |
| Ledger Live | `m/44'/60'/n'/0/0` | Ledger Live |
| Ledger legacy | `m/44'/60'/0'/n` | Ledger's old Chrome app, MyEtherWallet, MyCrypto |
| Custom | a path the user types, with at most one `{n}` | |

- **Unlocking follows the record's path,** whatever it is. Nothing else about the record changes,
  so this needs no new `walletVersion`.
- **Labels name the scheme:** "Main · Ledger Live 3" for `m/44'/60'/2'/0/0`, "Main · Ledger
  legacy 1" for `m/44'/60'/0'/0`. A path on no scheme shows in full: "Main · m/44'/60'/1'/0/7".
  The schemes meet at `m/44'/60'/0'/0/0`, the standard first account, which is "Main".
- **The next account on a scheme** is its lowest *n* whose address isn't on the device, as on the
  standard path. A template without `{n}` is a single account.
- **Apps may let the user pick accounts by number** on any scheme, not only the next one, and
  browse a range of them first (with balances, to find the ones in use).

### Vanity addresses (password wallets)

A `private-key` wallet can have an address that starts and/or ends with hex characters the user
picks. The app tries random keys until one fits. The record is the same as any other private-key
wallet's; nothing in it says the key came from a search.

- **Each search starts from a fresh 256-bit random key** (the platform's CSPRNG) and tries the
  keys after it one by one. Never seed a search with fewer random bits: the Profanity tool's 2022
  losses came from a 32-bit seed, which let attackers recompute the keys.
- **Matching ignores case.** Each character makes the search 16 times longer on average; apps
  allow at most 7 characters in all, start and end together.
- **Before saving, the app derives the key's address again** and checks that it fits.

### Creating from dice (password wallets)

For people who'd rather not trust the app's randomness, a `secret-phrase` or `private-key` wallet
can come from dice. The record is the same as any other; nothing in it says dice were used.

| Die | Rolls | Secret |
|---|---|---|
| Six-sided (`1`–`6`) | At least 50 for 12 words, at least 99 for 24 words or a private key | SHA-256 of the rolls as ASCII text, such as `SHA-256("3615226…")`: its first 16 bytes for 12 words, all 32 for 24 words or a private key |
| 16-sided (`0`–`9`, `a`–`f`) | Exactly 32 for 12 words, exactly 64 for 24 words or a private key | The rolls themselves, as hex |

- **The six-sided method is Coldcard's and SeedSigner's,** so those devices give the same words
  from the same rolls. Each roll is about 2.58 bits: 50 rolls cover 128 bits, and 99 rolls
  (255.9 bits) is the hardware-wallet convention for 256.
- **Spaces and separators** in typed rolls are ignored; hex is case-insensitive.
- **A private key outside the curve** (practically only all `0`s or all `f`s on a 16-sided die)
  is refused: add a roll (six-sided) or roll again (16-sided).
- **Apps warn but don't block** on rolls that look made up: a long run of one face (8 on a
  six-sided die, 5 on a 16-sided one), counting (1, 2, 3, …) in more than half the steps, or a
  six-sided spread failing a chi-square test at about p = 0.001.
- **Rolls are never stored.** After creating, an app may show the steps (rolls, SHA-256, words or
  key, address) so the user can check them with a tool the app didn't write; checking is optional.

### `passkey` (walletVersion 1)

The passkey holds the wallet, and the record is only a cache of it: everything in the record can
be rebuilt from the passkey. There's no password; every use asks for the passkey (Face ID, Touch
ID or the device PIN).

```jsonc
{
  "id": "5b2f0c1e-8a6d-4f0e-9c3a-2d7b1e4f6a90",
  "meta": {
    "walletVersion": 1,
    "type": "passkey",
    "kind": "24-words",                // "12-words" | "24-words" | "private-key"
    "secretSource": "prf",             // "prf" | "user-id"
    "rpId": "ethnym.com",
    "credentialId": "0x…",             // the passkey's raw ID, hex
    "path": "m/44'/60'/0'/0/0",        // 12-words and 24-words only; any account's path
    "note": "ETHnym passkey wallet. Its secret lives in the passkey, not in this file."
  },
  "name": "coffeeshop.42",
  "address": "0x…"
}
```

- **The secret** is 32 bytes:
  - `secretSource: "prf"`: the passkey's PRF output for the input `ethnym wallet secret v1`
    (UTF-8). Changing that input changes every PRF wallet.
  - `secretSource: "user-id"`: bytes 3–34 of the passkey's user ID. Only used where PRF isn't
    available, because a user ID is ordinary data to password managers and passkey exports.
- **The kind** says what the secret becomes: `12-words` is the BIP-39 English phrase of its first
  16 bytes, `24-words` the phrase of all 32, and `private-key` the 32 bytes as a secp256k1 key.
- **`rpId`** is `ethnym.com` on `ethnym.com` and its subdomains. Development and preview hosts use
  their own hostname, and their passkeys only work there.

#### The passkey's user ID

The user ID is fixed when the passkey is created and holds at most 64 bytes:

| Bytes | Content |
|---|---|
| 0 | Layout version: `1` |
| 1 | Secret source: `1` = PRF, `2` = user ID |
| 2 | Kind: `1` = 12 words, `2` = 24 words, `3` = private key |
| 3–34 | 32 random bytes: the secret when the source is the user ID, unused with PRF |
| 35– | The name, ASCII, at most 23 bytes (58 bytes in all) |

The passkey's `user.name` and `user.displayName` are the name too, which is what password
managers and the passkey picker show.

#### Names

A name works like a username: a handle of 3–20 lowercase letters and digits starting with a
letter, a dot, and two random digits from `01` to `99`, such as `coffeeshop.42`. Input is
lowercased. The app picks a suffix no wallet on the same device uses; without a server, two
devices can still pick the same name, and the address stays the real identifier.

#### Creating

1. **Predict PRF.** `PublicKeyCredential.getClientCapabilities()["extension:prf"]` says whether the
   browser supports PRF, but not whether the password manager does. A browser without
   `getClientCapabilities()` gets a PRF attempt.
2. **Create the passkey:** a discoverable credential (`residentKey: "required"`),
   `userVerification: "required"`, and the PRF extension when it was predicted. The user ID's
   source byte records the prediction. The user picks where it goes:
   - **This device:** `authenticatorAttachment: "platform"` and `hints: ["client-device"]`.
   - **A phone:** `authenticatorAttachment: "cross-platform"` and `hints: ["hybrid"]`, so the
     browser shows a QR code to scan (WebAuthn's hybrid transport, over Bluetooth). `"platform"`
     would make Chrome hide it. The passkey stays on the phone, and using the wallet on the
     computer shows the QR code again. Every prompt of the creation, including the ones below,
     goes to the phone.
3. **Confirm PRF.** Some password managers return the PRF output at creation; otherwise one
   assertion right after creation gets it, which is a second prompt. If the passkey has no PRF,
   ask the password manager to drop it (WebAuthn Signal API, `signalUnknownCredential`) and create
   it again with source "user ID".
4. **Save the record,** and call `navigator.storage.persist()`.

#### Unlocking

Every payment or reveal asks for the passkey with `userVerification: "required"` and, for PRF
wallets, the PRF extension. The request lists the credential without `transports`, so the browser
can always offer a phone's QR code when the passkey isn't on this device. The user ID's kind and source must match the record, and the account
derived from the secret must have the record's address.

#### Restoring

Without a record (cleared storage, a new device with the synced passkey), an assertion with an
empty `allowCredentials` lets the user pick one of the relying party's passkeys. It always asks
for PRF, because the secret source is only known once the user ID is read. The credential ID,
user ID and PRF output give the kind, source, secret, name and address, so nothing needs typing.
A restore gives the passkey's first account; the user adds any others again, and they come back
with the same addresses. Apps offer to go straight to a phone (`hints: ["hybrid"]`), and to open
the wallet [for the session only](#session-wallets) instead of saving it, for a computer that
isn't the user's. A restored record gets a new `id`; an app that already has a record with
the same `credentialId` and `address` keeps that one instead.

#### Renaming (planned)

The name in the user ID can't change. A rename updates the record, the name the password manager
shows (Signal API, `signalCurrentUserDetails`, where supported) and, where the password manager
supports it, a copy in the passkey's `largeBlob`. A restore uses the `largeBlob` name if there is
one, otherwise the name in the user ID.

#### Keystores without wallet metadata

A v3 keystore with no `meta`, such as one exported from another Ethereum wallet, holds a private
key when its plaintext is exactly 32 bytes, and a secret phrase otherwise.

## Session wallets

Three kinds of wallet are opened for a session and **never saved**: hidden wallets, Shamir
wallets, and passkey wallets restored "just for this session". Nothing about them goes in the
wallet list, the selected wallet, activity history, backups or anything else on the device. Their records exist
only in memory, their secrets (a passphrase, a master secret) are kept apart from the records in
memory, and closing the wallet or the page forgets them. That's what makes them deniable: the
device shows no sign they exist.

- **Apps show that a session wallet is open,** and offer to close it. Selecting another wallet
  closes it.
- **Nothing to export or delete:** a session wallet has no file, and closing it is how it's
  forgotten.
- **Signing** uses the remembered secret: a hidden wallet still asks for the saved wallet's
  password or passkey, as that wallet does; a Shamir wallet asks for nothing more, since its
  shares were just combined; a passkey wallet asks for its passkey, as always.
- **Accounts** of a Shamir or passkey phrase wallet can be switched in the session (a passkey
  wallet asks for the passkey each time); they aren't saved either.

### Hidden wallets

A secret phrase with a BIP-39 passphrase is a different wallet, the way a Trezor's hidden wallets
work. It's opened from a saved phrase wallet (`secret-phrase`, or a `passkey` of kind `12-words`
or `24-words`) with the wallet's password or passkey and the passphrase, on the same account as
the saved record.

- **Every passphrase opens a wallet,** so a wrong one isn't an error: it opens a different, empty
  wallet. Apps say so, and suggest checking the address before receiving funds.
- **The passphrase is used exactly as typed** (BIP-39 normalizes it to NFKD): spaces and capitals
  count, and nothing is trimmed. An empty passphrase is the saved wallet itself.
- **In memory,** the record is a copy of the saved one with a new `id`, `hasPassphrase: true`
  and the hidden account's `address`. The passphrase is kept apart from it.
- **Revealing the secret phrase** shows only the phrase; the passphrase isn't part of it.
- **Password managers never see the passphrase:** its input isn't a password field (a masked
  text field, marked for managers to ignore), so no manager offers to save it. The saved
  wallet's password field is marked `current-password`, with the wallet's name as a hidden
  `username`, so managers fill that password and nothing else.

### `shamir-shares` (Shamir wallets)

The shares are the wallet: a [SLIP-39](https://github.com/satoshilabs/slips/blob/master/slip-0039.md)
backup, the scheme Trezor uses, so a Trezor or any SLIP-39 tool can restore it.

- **Creating** makes a random master secret of 128 bits (20-word shares) or 256 bits (33-word
  shares), splits it and forgets it. Shares are made without a passphrase, not extendable, with
  iteration exponent 1, so Trezor firmware old and new reads them. Apps read extendable shares
  too.
- **Any scheme SLIP-39 allows:** 1–16 groups, any number of which are needed, and 1–16 shares in
  each group, any number of which are needed. A group can't need 1 of more than 1 share (each
  would be a full copy); 1 of 1 is fine. Group names are labels printed on the shares, not part
  of them.
- **The address** comes from the master secret as the BIP-32 seed, on `m/44'/60'/0'/0/n`.
- **Opening** combines exactly enough shares (apps pick them from what's entered, and count the
  same share once) with an optional passphrase: none gives the wallet itself, any other a hidden
  wallet. SLIP-39 passphrases are printable ASCII only.
- **In memory,** the record is `{ id, meta, name, address }` with this `meta`, and the master
  secret is kept apart from it:

  ```jsonc
  "meta": {
    "walletVersion": 1,
    "type": "shamir-shares",
    "path": "m/44'/60'/0'/0/0",
    "hasPassphrase": false,
    "note": "ETHnym Shamir wallet (SLIP-39), open for this session only. It's never saved: its shares are the wallet."
  }
  ```

- **Handing out shares:** each share is offered as words to write down, a QR code (holding only
  the words), a printed page, a text file, the clipboard, the system share sheet and email. Text
  forms have a heading line, a line saying which share it is and what restoring takes, the words
  on a line of their own, and a closing line. Readers take any line of 20 or more share words as
  a share, or else the whole text; words may be typed in any case, or shortened to their first
  four letters.

## Legacy records (walletVersion 0)

| Written by | `meta` |
|---|---|
| web wallet, Swift app (stored wallets) | `type: "password-keystore-seedphrase"`, `umVersion: "0.0.1"` |
| extension (stored wallets), keystore tools in all apps | `type: "secret-phrase"`, no version |

All legacy wallets are secret-phrase wallets on the default path, so the upgrade needs no
password: set `walletVersion: 1`, `type: "secret-phrase"`, `path: "m/44'/60'/0'/0/0"`,
`hasPassphrase: false` and the current `note`, and delete `umVersion`.

## Full-device backup file

`format` is `"wallet-backup"`. Files written before the rename say `"um-wallet-backup"` with an
otherwise identical layout; readers accept both. The wallets inside follow the rules above.
