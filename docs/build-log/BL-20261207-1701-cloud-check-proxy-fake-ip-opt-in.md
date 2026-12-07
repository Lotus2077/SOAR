### BL-20261207-1701-cloud-check-proxy-fake-ip-opt-in -- 2026-12-07 -- The cloud check gets its own opt-in for a fake-IP proxy's DNS answers, so its call can leave a shell that resolves through one

Status: `Implemented`

Scope or hypothesis: Step 5's live probe, 16:51:31 to 16:51:32 UTC on 2026-12-07, held as `check_unavailable`/`transport_failed`. The broker refused the connection as `connection_failed` in 13 ms, before any request. The owner's system resolver answers the provider's host with a placeholder in 198.18.0.0/15, as fake-IP proxies do, and the cloud check's destination admits only public addresses. The broker already admits that range for a destination marked `proxyFakeIp`: over HTTPS to a hostname only, with the certificate verified for that hostname, and never with a fixture, the DoH route or an IP literal. The earlier cloud scripts take the mark as `--proxy-fake-ip true`. This change gives the cloud check the same mark, as its own opt-in. Step 5's entry will record the held attempt from the probe's own record.

Decisions:
1. **Its own field,** the coordinating session's decision of 2026-12-07, which the owner can correct: `SOAR_CLOUD_CHECK_PROXY_FAKE_IP`. Set to `true`, it puts `proxyFakeIp: true` on the check's destination and in the doctor's summary. Any other value, empty included, is invalid, and so is `true` beside the loopback fixture.
2. **Not the app-wide switch.** `SOAR_PROXY_FAKE_IP` stays scoped to approved public sources. Setting it changes neither the check's destination nor its identity.
3. **Identity.** The mark is part of the destination, so it is bound through `destinationSha256`. An opted-in profile has a new identity, and leaving the field out keeps every existing identity as it was.
4. **IP-literal endpoints,** this session's reading: `true` with an IP-literal endpoint is invalid too. The broker refuses that pairing when it builds the destination, so the profile now says so before any launch.

Changes: src/main/general-tasks/cloud-check-config.ts; tests/unit/general-task-cloud-check-config.test.ts; tests/unit/private-agent-proxy-fake-ip.test.ts; this file.

Evidence:
- **Profile tests:** absent, `true`, six other values, the fixture, and an IPv4 and an IPv6 literal. They also show that the identity changes with the mark but not with the app-wide switch, and that the summary gains only `proxyFakeIp: true`.
- **Broker tests:** two tests build the check's destination from a profile of fixture values, with the system resolver mocked to answer 198.18.0.251. Opted in, the lookup is pinned to that address, the request carries `servername` for the hostname with `rejectUnauthorized: true`, and the dispatch settles. Without the mark the request fails `connection_failed` with nothing sent, as the probe did.
- **The tests catch the bug:** taking the mark out of the destination fails three of them.
- **Runs:** the full unit suite passed, 4,656 tests in 220 files, with 88 tests in 14 files skipped. Both typechecks and both validators are clean.
- **Review:** one light review found no blocker or major. Its three minor findings and two nits are fixed, as the description lists.

Failures or blockers: None in this change. The probe's hold is the failure it answers.

Limitations and non-claims: No live call was made. The tests mock the resolver and the transport. They show that the broker pins the placeholder and asks for the hostname's certificate to be verified. They don't show that a connection is made, that a certificate is checked, that the owner's proxy forwards the call, or that the provider answers. The opt-in relies on the proxy to route the placeholder to the real host, while TLS still verifies that host's certificate.

Paid exposure: None. This change made no cloud-check or endpoint call, and the held probe it answers sent nothing.

Next gate: The coordinator's merge on green CI. Then the settings file gains the line and the owner re-sources it in tab c6. The doctor runs under the new identity, with one refusal. Its summary must show `proxyFakeIp: true`, because a build without this change ignores the field. Then the probe runs again on the coordinator's word.

References: BL-20261206-1653-cloud-check-trial-harness; docs/experiments/cloud-check-card-2026-12-05.md (section 9, step 5).
