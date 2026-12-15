# Terminal Network Policy

This policy defines the network posture of NexPulse terminal containers and the
controls applied by the terminal Docker executor.

## Policy summary

- Terminal containers use Docker network mode `none` by default: no outbound
  network access is available.
- Development defaults to Docker network mode `bridge` so legitimate workflows
  (for example `npm install` inside the container) can reach the package registry.
- Production may select `bridge` only with
  `NEXPULSE_TERMINAL_EGRESS_POLICY=deployment-managed`, which is an acknowledgement
  that the operator has configured an egress allowlist outside the application.

## Why bridge exists

The development configuration uses `bridge` because the isolated terminal image
may need outbound access to `registry.npmjs.org` for package installation during
local development. The default production network is `none`, which removes
outbound access by default.

## Resolved policy

`resolveTerminalEgressPolicy` in
`backend/services/terminal/src/dockerExecutor.js` resolves the effective policy:

- `network: none` resolves to `egressPolicy: deny-all`.
- Development with `bridge` resolves to `egressPolicy: bridge`.
- Production with `bridge` and `NEXPULSE_TERMINAL_EGRESS_POLICY=deployment-managed`
  resolves to `egressPolicy: deployment-managed`.
- Production with `bridge` and without the acknowledgement fails closed with a
  deployment error.

The container runtime args therefore always receive the resolved network mode.

## Outbound destination requirements

| Destination | Development | Production |
| --- | --- | --- |
| Docker/npm registry (`registry.npmjs.org`) | Allowed via `bridge` | Not available under `deny-all`; image is prebuilt |
| Git hosting (`github.com`) | Optional via `bridge` | Not available under `deny-all` |
| DNS | Provided by Docker bridge | Not available under `deny-all` |
| External AI or API endpoints | Optional via `bridge` | Not available under `deny-all` |

Legitimate development workflows that need package installation remain functional
because development explicitly selects `bridge`. Production keeps deny-all unless
an operator-managed allowlist is configured.

## Metadata protection

With `network: none` the container has no route to link-local cloud metadata
endpoints such as the AWS metadata service. With development `bridge`, metadata
reachability depends on the Docker host network configuration; production never
selects `bridge` without an operator-managed egress policy.

## Host management interfaces

- Containers do not mount the Docker control socket.
- The terminal service invokes the Docker CLI as a child process; the container
  cannot drive host Docker operations.
- No host network mode is used; container networking is isolated.

## Internal services

Terminal internal endpoints are only callable by the gateway with the shared
internal secret; internal services bind to loopback by default. Container egress
to internal service ports is therefore denied under the default network policy.

## Enforcement and verification

- `resolveTerminalNetwork` and `resolveTerminalEgressPolicy` enforce the network
  selection and production acknowledgement requirement.
- Container args include the resolved network mode.
- Unit tests cover deny-all resolution, bridge resolution, and the production
  fail-closed acknowledgement check.

## Related documents

- [Terminal Security and Resource Limits](./TERMINAL_SECURITY_AND_RESOURCE_LIMITS.md)
- [Terminal Session Governance](./TERMINAL_GOVERNANCE.md)
- [Security Model](../backend/security.md)