# Light of Hope Guide

A standalone discovery and education hub for the Lightchain ecosystem and its builders.

## Directory governance

- Every public project must be part of the Lightchain ecosystem. Projects belonging only to another chain are not eligible.
- Current official Lightchain dApp Hub entries may be listed as hub-sourced entries.
- New projects must provide evidence of Lightchain integration and receive explicit approval from both the Guide developer and an authorized Lightchain reviewer before publication.
- Evidence may include a Lightchain mainnet/testnet contract address, a verifiable Lightchain transaction or deployment, or an official Lightchain ecosystem listing/integration reference.
- Lightchain mainnet is chain ID 9200; testnet is chain ID 8200.
- Official hub presence is a directory-source designation, not a security audit, endorsement, or guarantee.
- Submissions must never publish automatically. A submitted project remains pending until both approvals are recorded.
- A valid-looking address or transaction hash is not proof of Lightchain integration. Reviewers must independently verify the evidence.

## Project submission and review backend

The submission workflow stores records and supporting evidence in a private Vercel Blob store. Private evidence downloads require an authenticated reviewer role and the requested file must belong to the corresponding submission record.

Two independent reviewer roles are supported:

- `developer`: Guide developer review.
- `lightchain`: Lightchain's appointed reviewer.

The Lightchain reviewer role must remain unconfigured until Lightchain designates an authorized reviewer. Do not create or share a Lightchain reviewer token on Lightchain's behalf. Without both distinct reviewer approvals, a project remains pending and must not be published.

Configure these Vercel environment variables only in the intended project/environment:

- `BLOB_READ_WRITE_TOKEN`: provided by the Vercel Blob store integration.
- `GUIDE_DEVELOPER_REVIEW_TOKEN`: a randomly generated secret of at least 32 characters, shared only with the Guide developer reviewer.
- `LIGHTCHAIN_REVIEW_TOKEN`: leave unset until Lightchain formally appoints its reviewer and securely provides an authorization process.

Reviewer tokens are server-side secrets. Never commit them, put them in client-side variables, paste them into source code, or include them in screenshots. The reviewer portal accepts the token at runtime and does not persist it.

### Current verification limits

The backend validates submission fields, supported network IDs, file references, file size/type metadata, and reviewer authorization. It does **not** independently query a Lightchain RPC or explorer to prove that a supplied contract or transaction exists or belongs to the submitting project. That remains an explicit human-review task until a trusted verification source is implemented and tested.

The Vercel Blob store must be configured for private access. Preview deployments should be tested with non-sensitive sample submissions before enabling real public intake. Any rate limiting provided by platform controls should be configured before opening submissions broadly; application-instance memory is not a reliable distributed rate limiter.

## DEX Scanner

The scanner must show only pools and assets verified on Lightchain. Generic DEX Screener search results are cross-chain and must not be presented as Lightchain markets. The official Lightchain DEX source publishes its V2 factory/router configuration; the next implementation should read verified Lightchain pool contracts directly or use a trusted Lightchain-only indexer. Mainnet chain ID is 9200 and testnet is 8200. Do not silently substitute data from other networks.

## Safety and privacy

The Guide is informational. It does not connect wallets, sign transactions, custody assets, or request private keys or seed phrases. Listings do not imply an audit or endorsement. Verify project domains, contracts, and status through official sources.

## Lightchain AI

Ask the Guide uses the Lightchain Developer API through server-side Vercel functions. API secrets must remain server-side and must never be committed or exposed in browser code.

## Development

Requires Node.js 20+.

```bash
npm install
npm run dev
npm run build
npm run preview
```

## Program and ownership

Confirm applicable Lightchain hackathon/program requirements for repository ownership, licensing, and transfer before treating the repository as a final submission.
