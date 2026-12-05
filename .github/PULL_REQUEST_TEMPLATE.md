## Summary

<!-- Briefly describe what this pull request changes and why. -->

## Related Issue

<!-- Closes #123 -->

## Verification Checklist

- [ ] `npm run lint` (`tsc --noEmit`) passes with zero errors
- [ ] `npm run test:unit` passes all unit, i18n, and release-audit tests (`49+` tests)
- [ ] `npm run build` succeeds cleanly
- [ ] `npm run test:e2e` passes (for UI or server route changes)
- [ ] **4-Locale i18n Parity**: All new UI keys added across `en`, `zh-TW`, `zh-CN`, and `ja` with zero missing keys
- [ ] **Privacy & Clean Open-Source Hygiene**: Zero personal names, institutional/lab identifiers, raw unpublished datasets, or hardcoded API keys/secrets
- [ ] **Trademark Neutrality**: Zero third-party commercial competitor trademarks in UI copy or localization files
- [ ] **Documentation**: Updated `README.md` / `CHANGELOG.md` if user-facing behavior or CLI flags changed
