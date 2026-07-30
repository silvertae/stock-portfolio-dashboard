# Toss OpenAPI snapshot

The repository commits both the official Toss OpenAPI snapshot and generated TypeScript types so normal builds remain offline and reproducible.

## Update procedure

1. Run `bun run update:toss-spec`.
2. Review `packages/shared/openapi/toss.json` and `toss.meta.json`. Confirm the source URL, OpenAPI version, API version, and SHA-256 change are expected.
3. Run `bun run gen:toss-types`.
4. Review the generated type diff. Pay particular attention to removed required fields, enum changes, decimal fields, and endpoints used by the proxy.
5. Run `bun run verify`.
6. Commit the snapshot, metadata, generated types, and any deliberate domain-contract changes together.

Application code must import the narrow schemas and DTOs from `@stock-portfolio/shared`, not generated operation types directly. The generated file is the upstream transport contract; `src/contracts` is the application boundary.

## Enum compatibility policy

- Request values that change endpoint behavior are strict. For example, candle intervals accept only `1m` and `1d`; an unknown interval is rejected before an upstream request.
- Response enums are forward-compatible when an unknown value can be displayed or passed through safely. Stock market, security type, status, currency, rate-change type, and error code values are preserved as non-empty strings.
- A newly observed response value must be reviewed before application code branches on it. It should not silently receive the behavior of a known value.
